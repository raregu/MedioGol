/*
  Temporadas: la tabla general y las tarjetas de liga muestran solo la temporada en curso.

  1. Series y ajustes nuevos toman la temporada actual de su liga (trigger), aunque se creen desde
     pantallas que no la envían.
  2. Si el administrador corrige el nombre de la temporada en "Editar liga" (por ejemplo "2026" → "2026-1"),
     sus series y ajustes se renombran con ella. No pasa cuando se empieza una temporada nueva
     (league_start_season), porque esa temporada ya tiene series.
  3. league_general_standings: solo series y ajustes de la temporada actual.
  4. league_summaries: series, top 3 y "Playoffs en curso" de la temporada actual.

  Requiere 20261229120000_league_seasons.sql. Idempotente.
*/

-- ---------- 1. Temporada por defecto ----------
CREATE OR REPLACE FUNCTION public.trg_default_league_season()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF NEW.league_id IS NOT NULL AND (NEW.season IS NULL OR btrim(NEW.season) = '')
     AND (TG_OP = 'INSERT' OR NEW.league_id IS DISTINCT FROM OLD.league_id) THEN
    SELECT l.season INTO NEW.season FROM leagues l WHERE l.id = NEW.league_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS championships_default_season ON public.championships;
CREATE TRIGGER championships_default_season
  BEFORE INSERT OR UPDATE OF league_id ON public.championships
  FOR EACH ROW EXECUTE FUNCTION public.trg_default_league_season();

DROP TRIGGER IF EXISTS league_adjustments_default_season ON public.league_adjustments;
CREATE TRIGGER league_adjustments_default_season
  BEFORE INSERT OR UPDATE OF league_id ON public.league_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.trg_default_league_season();

-- Series que quedaron sin temporada (creadas entre una migración y otra)
UPDATE public.championships c SET season = l.season
  FROM public.leagues l WHERE c.league_id = l.id AND c.season IS NULL AND l.season IS NOT NULL;
UPDATE public.league_adjustments a SET season = l.season
  FROM public.leagues l WHERE a.league_id = l.id AND a.season IS NULL AND l.season IS NOT NULL;

-- ---------- 2. Corregir el nombre de la temporada en curso ----------
CREATE OR REPLACE FUNCTION public.trg_league_rename_season()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.season IS DISTINCT FROM OLD.season AND OLD.season IS NOT NULL AND NEW.season IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM championships WHERE league_id = NEW.id AND season = NEW.season) THEN
    UPDATE championships SET season = NEW.season WHERE league_id = NEW.id AND season = OLD.season;
    UPDATE league_adjustments SET season = NEW.season WHERE league_id = NEW.id AND season = OLD.season;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS leagues_rename_season ON public.leagues;
CREATE TRIGGER leagues_rename_season
  AFTER UPDATE OF season ON public.leagues
  FOR EACH ROW EXECUTE FUNCTION public.trg_league_rename_season();

-- ---------- 3. Tabla general: temporada actual ----------
-- Misma regla que generalStandings en src/utils/leagueStandings.ts (que recibe ya las series de la temporada).
-- Una serie sin temporada cuenta como de la temporada actual.
CREATE OR REPLACE FUNCTION public.league_general_standings(p_league_id uuid, p_phase_id uuid DEFAULT NULL)
RETURNS TABLE (
  club_key text,
  club_name text,
  logo_url text,
  played int,
  goal_difference int,
  points int,
  adjustment_points int,
  adjustment_gd int,
  by_series jsonb,
  has_pending boolean
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH lg AS (
    SELECT l.points_win, l.points_draw, l.points_loss, l.season FROM leagues l WHERE l.id = p_league_id
  ),
  ph AS (
    SELECT p.round_from, p.round_to FROM league_phases p WHERE p.id = p_phase_id AND p.league_id = p_league_id
  ),
  ser AS (
    SELECT c.id FROM championships c, lg
    WHERE c.league_id = p_league_id AND COALESCE(c.season, lg.season) IS NOT DISTINCT FROM lg.season
  ),
  tm AS (
    SELECT t.id, t.championship_id, btrim(t.name) AS name,
           COALESCE(t.base_team_id::text, 'name:' || lower(btrim(t.name))) AS club_key,
           COALESCE(bt.logo_url, t.logo_url) AS logo
    FROM teams t
    JOIN ser ON ser.id = t.championship_id
    LEFT JOIN base_teams bt ON bt.id = t.base_team_id
  ),
  clubs AS (
    SELECT tm.club_key,
           (array_agg(tm.name ORDER BY tm.id))[1] AS club_name,
           (array_agg(tm.logo ORDER BY tm.id) FILTER (WHERE tm.logo IS NOT NULL))[1] AS logo_url
    FROM tm GROUP BY tm.club_key
  ),
  mt AS (
    SELECT m.id, m.championship_id, m.home_team_id, m.away_team_id, m.home_score, m.away_score, m.status, m.match_date
    FROM matches m
    JOIN ser ON ser.id = m.championship_id
    WHERE p_phase_id IS NULL OR EXISTS (SELECT 1 FROM ph WHERE m.round BETWEEN ph.round_from AND ph.round_to)
  ),
  fin AS (
    SELECT mt.* FROM mt
    JOIN tm th ON th.id = mt.home_team_id AND th.championship_id = mt.championship_id
    JOIN tm ta ON ta.id = mt.away_team_id AND ta.championship_id = mt.championship_id
    WHERE mt.status IN ('finished', 'completed')
  ),
  side AS (
    SELECT f.championship_id, f.home_team_id AS team_id, COALESCE(f.home_score, 0) AS gf, COALESCE(f.away_score, 0) AS ga FROM fin f
    UNION ALL
    SELECT f.championship_id, f.away_team_id, COALESCE(f.away_score, 0), COALESCE(f.home_score, 0) FROM fin f
  ),
  per_series AS (
    SELECT s.championship_id, tm.club_key,
           count(*)::int AS played,
           sum(s.gf - s.ga)::int AS gd,
           sum(CASE WHEN s.gf > s.ga THEN lg.points_win WHEN s.gf = s.ga THEN lg.points_draw ELSE lg.points_loss END)::int AS pts
    FROM side s
    JOIN tm ON tm.id = s.team_id
    CROSS JOIN lg
    GROUP BY s.championship_id, tm.club_key
  ),
  team_series AS (
    SELECT DISTINCT tm.championship_id, tm.club_key FROM tm
  ),
  series_pts AS (
    SELECT c.club_key,
           jsonb_object_agg(ser.id::text, CASE WHEN ts.club_key IS NULL THEN NULL ELSE COALESCE(ps.pts, 0) END) AS by_series
    FROM clubs c
    CROSS JOIN ser
    LEFT JOIN team_series ts ON ts.club_key = c.club_key AND ts.championship_id = ser.id
    LEFT JOIN per_series ps ON ps.club_key = c.club_key AND ps.championship_id = ser.id
    GROUP BY c.club_key
  ),
  totals AS (
    SELECT ps.club_key, sum(ps.played)::int AS played, sum(ps.gd)::int AS gd, sum(ps.pts)::int AS pts
    FROM per_series ps GROUP BY ps.club_key
  ),
  adj AS (
    SELECT a.base_team_id::text AS club_key, sum(a.points)::int AS ap, sum(a.goal_difference)::int AS agd
    FROM league_adjustments a, lg
    WHERE a.league_id = p_league_id AND (a.phase_id IS NULL OR a.phase_id = p_phase_id)
      AND COALESCE(a.season, lg.season) IS NOT DISTINCT FROM lg.season
    GROUP BY a.base_team_id
  ),
  pending AS (
    SELECT DISTINCT tm.club_key
    FROM mt
    JOIN tm ON tm.id IN (mt.home_team_id, mt.away_team_id)
    WHERE mt.status NOT IN ('finished', 'completed', 'cancelled') AND mt.match_date < now()
  )
  SELECT c.club_key,
         c.club_name,
         c.logo_url,
         COALESCE(t.played, 0),
         COALESCE(t.gd, 0) + COALESCE(a.agd, 0),
         COALESCE(t.pts, 0) + COALESCE(a.ap, 0),
         COALESCE(a.ap, 0),
         COALESCE(a.agd, 0),
         COALESCE(sp.by_series, '{}'::jsonb),
         p.club_key IS NOT NULL
  FROM clubs c
  LEFT JOIN totals t ON t.club_key = c.club_key
  LEFT JOIN adj a ON a.club_key = c.club_key
  LEFT JOIN series_pts sp ON sp.club_key = c.club_key
  LEFT JOIN pending p ON p.club_key = c.club_key
  ORDER BY 6 DESC, 5 DESC, c.club_name;
$$;
GRANT EXECUTE ON FUNCTION public.league_general_standings(uuid, uuid) TO anon, authenticated;

-- ---------- 4. Tarjetas de liga: temporada actual ----------
CREATE OR REPLACE FUNCTION public.league_summaries(p_league_ids uuid[] DEFAULT NULL, p_limit int DEFAULT 4)
RETURNS TABLE (
  id uuid,
  name text,
  season text,
  location text,
  logo_url text,
  status text,
  phase_name text,
  series jsonb,
  club_count int,
  top jsonb,
  notice jsonb,
  in_playoffs boolean
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH picked AS (
    SELECT l.*, array_position(p_league_ids, l.id) AS pos
    FROM leagues l
    WHERE p_league_ids IS NOT NULL AND l.id = ANY (p_league_ids[1:50])
    UNION ALL
    SELECT x.*, NULL::int FROM (
      SELECT l.* FROM leagues l
      WHERE p_league_ids IS NULL AND l.status = 'active'
      ORDER BY l.created_at DESC
      LIMIT LEAST(GREATEST(COALESCE(p_limit, 4), 1), 50)
    ) x
  )
  SELECT pk.id, pk.name, pk.season, pk.location, pk.logo_url, pk.status::text,
         dp.name,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'series_name', c.series_name)
                            ORDER BY c.display_order NULLS LAST, c.name)
           FROM championships c
           WHERE c.league_id = pk.id AND COALESCE(c.season, pk.season) IS NOT DISTINCT FROM pk.season
         ), '[]'::jsonb),
         COALESCE(st.n, 0),
         COALESCE(st.top, '[]'::jsonb),
         league_active_notice(pk.id),
         EXISTS (SELECT 1 FROM championships c
                 WHERE c.league_id = pk.id AND c.phase = 'playoffs'
                   AND COALESCE(c.season, pk.season) IS NOT DISTINCT FROM pk.season)
  FROM picked pk
  LEFT JOIN LATERAL (
    SELECT p.id, p.name FROM league_phases p
    WHERE p.league_id = pk.id AND p.is_default
    ORDER BY p.display_order LIMIT 1
  ) dp ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS n,
           jsonb_agg(jsonb_build_object('club_key', g.club_key, 'name', g.club_name, 'points', g.points) ORDER BY g.rn)
             FILTER (WHERE g.rn <= 3) AS top
    FROM (
      SELECT s.*, row_number() OVER (ORDER BY s.points DESC, s.goal_difference DESC, s.club_name) AS rn
      FROM league_general_standings(pk.id, dp.id) s
    ) g
  ) st ON true
  ORDER BY pk.pos NULLS LAST, pk.created_at DESC;
$$;
GRANT EXECUTE ON FUNCTION public.league_summaries(uuid[], int) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
