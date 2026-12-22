/*
  Inicio "Mi equipo primero": una sola llamada con lo que un jugador quiere ver de cada equipo
  en que juega (o capitanea) en una serie activa.

  home_my_teams() → [{
    team: { id, name, logo, base_team_id, role: 'player'|'captain' },
    championship: { id, label, league_id, league_name, league_logo, in_playoffs },
    next:  partido siguiente (fase regular o playoffs; los de fecha conocida primero),
    last:  último partido jugado (con penales si hubo),
    table: { position, total, rows: [hasta 5 filas alrededor del equipo] },
    notice: último aviso vigente de la liga (fijados primero)
  }]

  - Solo lee lo del usuario que llama (auth.uid()); máximo 6 equipos.
  - Series 'active' de ligas que no están en borrador.
  - La tabla se calcula igual que en la página de la serie (todos los partidos terminados).
  Idempotente.
*/

-- Llaves de playoffs por serie (próximo y último partido del equipo)
CREATE INDEX IF NOT EXISTS idx_playoff_matches_championship ON public.playoff_matches (championship_id);

CREATE OR REPLACE FUNCTION public.home_my_teams()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN '[]'::jsonb; END IF;

  -- Equipos del usuario: tres búsquedas por índice (jugador activo, capitán, dueño del club)
  WITH cand AS (
    SELECT tp.team_id AS id FROM team_players tp WHERE tp.player_id = v_uid AND tp.is_active
    UNION SELECT t.id FROM teams t WHERE t.captain_id = v_uid
    UNION SELECT t.id FROM teams t JOIN base_teams b ON b.id = t.base_team_id WHERE b.owner_id = v_uid
  ),
  mine AS (
    SELECT DISTINCT ON (t.id)
      t.id, t.name, t.championship_id, t.base_team_id,
      COALESCE(bt.logo_url, t.logo_url) AS logo,
      CASE WHEN t.captain_id = v_uid OR bt.owner_id = v_uid THEN 'captain' ELSE 'player' END AS role,
      c.name AS c_name, c.series_name, c.league_id, c.display_order,
      l.name AS league_name, l.logo_url AS league_logo
    FROM cand
    JOIN teams t ON t.id = cand.id
    JOIN championships c ON c.id = t.championship_id AND c.status = 'active'
    LEFT JOIN leagues l ON l.id = c.league_id
    LEFT JOIN base_teams bt ON bt.id = t.base_team_id
    WHERE l.id IS NULL OR l.status IS DISTINCT FROM 'draft'
    ORDER BY t.id
    LIMIT 6
  )
  SELECT COALESCE(jsonb_agg(x.j ORDER BY x.sort_date NULLS LAST, x.league_name NULLS LAST, x.display_order), '[]'::jsonb)
  INTO v
  FROM (
    SELECT
      m.league_name, m.display_order,
      (nx.j ->> 'date')::timestamptz AS sort_date,
      jsonb_build_object(
        'team', jsonb_build_object('id', m.id, 'name', m.name, 'logo', m.logo, 'base_team_id', m.base_team_id, 'role', m.role),
        'championship', jsonb_build_object(
          'id', m.championship_id,
          'label', COALESCE(NULLIF(btrim(m.series_name), ''), m.c_name),
          'league_id', m.league_id, 'league_name', m.league_name, 'league_logo', m.league_logo,
          'in_playoffs', EXISTS (SELECT 1 FROM playoff_matches pm WHERE pm.championship_id = m.championship_id)
        ),
        'next', nx.j,
        'last', ls.j,
        'table', tb.j,
        'notice', nt.j
      ) AS j
    FROM mine m
    -- Próximo partido: el más cercano con fecha; si no hay, una llave sin fecha
    LEFT JOIN LATERAL (
      SELECT q.j FROM (
        SELECT jsonb_build_object(
                 'kind', 'match', 'id', mt.id, 'date', mt.match_date, 'venue', mt.venue,
                 'label', 'Fecha ' || mt.round,
                 'home', jsonb_build_object('id', mt.home_team_id, 'name', th.name, 'logo', COALESCE(bh.logo_url, th.logo_url)),
                 'away', jsonb_build_object('id', mt.away_team_id, 'name', ta.name, 'logo', COALESCE(ba.logo_url, ta.logo_url)),
                 'is_home', mt.home_team_id = m.id
               ) AS j, mt.match_date AS d
        FROM matches mt
        LEFT JOIN teams th ON th.id = mt.home_team_id LEFT JOIN base_teams bh ON bh.id = th.base_team_id
        LEFT JOIN teams ta ON ta.id = mt.away_team_id LEFT JOIN base_teams ba ON ba.id = ta.base_team_id
        WHERE mt.championship_id = m.championship_id
          AND (mt.home_team_id = m.id OR mt.away_team_id = m.id)
          AND mt.status IN ('scheduled', 'playing')
          AND mt.match_date >= now() - interval '3 hours'
        UNION ALL
        SELECT jsonb_build_object(
                 'kind', 'playoff', 'id', pm.id, 'date', pm.match_date, 'venue', pm.venue,
                 'label', CASE pm.round WHEN 'final' THEN 'Final' WHEN 'semifinals' THEN 'Semifinal' WHEN 'quarterfinals' THEN 'Cuartos de final'
                                        WHEN 'round_of_16' THEN 'Octavos de final' WHEN 'third_place' THEN 'Tercer lugar' ELSE 'Playoffs' END
                          || CASE pm.leg WHEN 'first_leg' THEN ' · ida' WHEN 'second_leg' THEN ' · vuelta' ELSE '' END,
                 'home', jsonb_build_object('id', pm.team1_id, 'name', b1.name, 'logo', b1.logo_url),
                 'away', jsonb_build_object('id', pm.team2_id, 'name', b2.name, 'logo', b2.logo_url),
                 'is_home', pm.team1_id = m.base_team_id
               ), pm.match_date
        FROM playoff_matches pm
        LEFT JOIN base_teams b1 ON b1.id = pm.team1_id
        LEFT JOIN base_teams b2 ON b2.id = pm.team2_id
        WHERE m.base_team_id IS NOT NULL
          AND pm.championship_id = m.championship_id
          AND (pm.team1_id = m.base_team_id OR pm.team2_id = m.base_team_id)
          AND pm.status <> 'finished'
          AND (pm.match_date IS NULL OR pm.match_date >= now() - interval '3 hours')
      ) q
      ORDER BY q.d NULLS LAST
      LIMIT 1
    ) nx ON true
    -- Último partido jugado (fase regular o playoffs)
    LEFT JOIN LATERAL (
      SELECT q.j FROM (
        SELECT jsonb_build_object(
                 'kind', 'match', 'id', mt.id, 'date', mt.match_date, 'label', 'Fecha ' || mt.round,
                 'home', jsonb_build_object('id', mt.home_team_id, 'name', th.name, 'logo', COALESCE(bh.logo_url, th.logo_url), 'score', mt.home_score),
                 'away', jsonb_build_object('id', mt.away_team_id, 'name', ta.name, 'logo', COALESCE(ba.logo_url, ta.logo_url), 'score', mt.away_score),
                 'is_home', mt.home_team_id = m.id,
                 'media', (SELECT jsonb_build_object('n', count(*), 'thumbs', COALESCE((array_agg(CASE WHEN x.kind = 'photo' THEN x.thumb_path ELSE x.provider || ':' || x.ext_id END ORDER BY x.created_at DESC))[1:3], '{}')) FROM match_media x WHERE x.match_id = mt.id)
               ) AS j, mt.match_date AS d
        FROM matches mt
        LEFT JOIN teams th ON th.id = mt.home_team_id LEFT JOIN base_teams bh ON bh.id = th.base_team_id
        LEFT JOIN teams ta ON ta.id = mt.away_team_id LEFT JOIN base_teams ba ON ba.id = ta.base_team_id
        WHERE mt.championship_id = m.championship_id
          AND (mt.home_team_id = m.id OR mt.away_team_id = m.id)
          AND mt.status IN ('finished', 'completed')
        UNION ALL
        SELECT jsonb_build_object(
                 'kind', 'playoff', 'id', pm.id, 'date', pm.match_date,
                 'label', CASE pm.round WHEN 'final' THEN 'Final' WHEN 'semifinals' THEN 'Semifinal' WHEN 'quarterfinals' THEN 'Cuartos de final'
                                        WHEN 'round_of_16' THEN 'Octavos de final' WHEN 'third_place' THEN 'Tercer lugar' ELSE 'Playoffs' END,
                 'home', jsonb_build_object('id', pm.team1_id, 'name', b1.name, 'logo', b1.logo_url, 'score', pm.team1_score, 'pens', pm.team1_penalties),
                 'away', jsonb_build_object('id', pm.team2_id, 'name', b2.name, 'logo', b2.logo_url, 'score', pm.team2_score, 'pens', pm.team2_penalties),
                 'is_home', pm.team1_id = m.base_team_id,
                 'media', (SELECT jsonb_build_object('n', count(*), 'thumbs', COALESCE((array_agg(CASE WHEN x.kind = 'photo' THEN x.thumb_path ELSE x.provider || ':' || x.ext_id END ORDER BY x.created_at DESC))[1:3], '{}')) FROM match_media x WHERE x.playoff_match_id = pm.id)
               ), pm.match_date
        FROM playoff_matches pm
        LEFT JOIN base_teams b1 ON b1.id = pm.team1_id
        LEFT JOIN base_teams b2 ON b2.id = pm.team2_id
        WHERE m.base_team_id IS NOT NULL
          AND pm.championship_id = m.championship_id
          AND (pm.team1_id = m.base_team_id OR pm.team2_id = m.base_team_id)
          AND pm.status = 'finished'
      ) q
      ORDER BY q.d DESC NULLS LAST
      LIMIT 1
    ) ls ON true
    -- Tabla: posición y hasta 5 filas alrededor del equipo
    LEFT JOIN LATERAL (
      WITH st AS (
        SELECT t.id, t.name, COALESCE(b.logo_url, t.logo_url) AS logo,
               count(r.*) AS pj,
               COALESCE(sum(CASE WHEN r.gf > r.gc THEN 3 WHEN r.gf = r.gc THEN 1 ELSE 0 END), 0) AS pts,
               COALESCE(sum(r.gf - r.gc), 0) AS dg,
               COALESCE(sum(r.gf), 0) AS gf
        FROM teams t
        LEFT JOIN base_teams b ON b.id = t.base_team_id
        LEFT JOIN LATERAL (
          SELECT CASE WHEN mt.home_team_id = t.id THEN COALESCE(mt.home_score, 0) ELSE COALESCE(mt.away_score, 0) END AS gf,
                 CASE WHEN mt.home_team_id = t.id THEN COALESCE(mt.away_score, 0) ELSE COALESCE(mt.home_score, 0) END AS gc
          FROM matches mt
          WHERE mt.championship_id = m.championship_id
            AND (mt.home_team_id = t.id OR mt.away_team_id = t.id)
            AND mt.status IN ('finished', 'completed')
        ) r ON true
        WHERE t.championship_id = m.championship_id
        GROUP BY t.id, t.name, b.logo_url, t.logo_url
      ),
      ranked AS (
        SELECT st.*, row_number() OVER (ORDER BY pts DESC, dg DESC, gf DESC, name) AS pos, count(*) OVER () AS total FROM st
      ),
      me AS (SELECT pos, total FROM ranked WHERE id = m.id)
      SELECT jsonb_build_object(
        'position', (SELECT pos FROM me),
        'total', (SELECT total FROM me),
        'rows', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('pos', r.pos, 'team_id', r.id, 'name', r.name, 'logo', r.logo, 'pj', r.pj, 'dg', r.dg, 'pts', r.pts, 'me', r.id = m.id) ORDER BY r.pos)
          FROM ranked r, me
          WHERE r.pos BETWEEN GREATEST(1, LEAST(me.pos - 2, me.total - 4)) AND GREATEST(1, LEAST(me.pos - 2, me.total - 4)) + 4
        ), '[]'::jsonb)
      ) AS j
    ) tb ON true
    -- Último aviso vigente de la liga
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object('id', p.id, 'kind', p.kind, 'title', p.title, 'created_at', p.created_at) AS j
      FROM league_posts p
      WHERE m.league_id IS NOT NULL AND p.league_id = m.league_id AND (p.expires_at IS NULL OR p.expires_at > now())
      ORDER BY p.pinned DESC, p.created_at DESC
      LIMIT 1
    ) nt ON true
  ) x;

  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION public.home_my_teams() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.home_my_teams() TO authenticated;

NOTIFY pgrst, 'reload schema';
