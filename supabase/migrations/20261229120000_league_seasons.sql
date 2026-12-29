/*
  Temporadas de una liga: la liga es una sola y cada año se abre una temporada nueva.

  1. championships.season: temporada de cada serie (se completa con la temporada actual de su liga).
     league_adjustments.season: los descuentos o premios de puntos valen solo en su temporada.
     teams.carried_from / roster_confirmed_at: equipo copiado de la temporada anterior y si su capitán
     ya revisó el plantel.
  2. league_season_status(liga): lo que necesita el asistente del administrador (series de la temporada
     actual, si está terminada y qué falta, clubes por serie, clubes de la liga y seguidores).
  3. league_start_season(liga, temporada, series): abre la temporada nueva en una sola transacción.
     Solo si la temporada actual está terminada (todos sus partidos y llaves jugados o la serie cerrada).
     Copia series (todas sus columnas), configuración de cobros y playoffs, encargados de turno,
     auspiciadores, equipos y planteles; los que seguían la liga siguen las series nuevas; los
     tesoreros por serie pasan a las series nuevas; publica el aviso en la liga.
  4. season_roster_review(equipo) / season_roster_confirm(equipo, quitar, agregar): el capitán revisa el
     plantel que pasó solo y quita o agrega jugadores (desde el plantel de su club).

  Idempotente.
*/

ALTER TABLE public.championships ADD COLUMN IF NOT EXISTS season text;
ALTER TABLE public.league_adjustments ADD COLUMN IF NOT EXISTS season text;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS carried_from uuid REFERENCES public.teams(id) ON DELETE SET NULL;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS roster_confirmed_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_championships_league_season ON public.championships (league_id, season);
CREATE INDEX IF NOT EXISTS idx_teams_carried_pending ON public.teams (captain_id) WHERE carried_from IS NOT NULL AND roster_confirmed_at IS NULL;

-- Temporada actual de cada liga (si no tenía, el año en que se creó) y de sus series y ajustes
UPDATE public.leagues SET season = to_char(created_at, 'YYYY') WHERE season IS NULL OR btrim(season) = '';
UPDATE public.championships c SET season = l.season
  FROM public.leagues l WHERE c.league_id = l.id AND c.season IS NULL;
UPDATE public.league_adjustments a SET season = l.season
  FROM public.leagues l WHERE a.league_id = l.id AND a.season IS NULL;

CREATE OR REPLACE FUNCTION public.league_can_manage(p_league uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles p
    WHERE p.id = auth.uid()
      AND (p.role = 'admin_sistema' OR EXISTS (SELECT 1 FROM leagues l WHERE l.id = p_league AND l.admin_id = p.id))
  );
$$;
REVOKE ALL ON FUNCTION public.league_can_manage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.league_can_manage(uuid) TO authenticated;

-- Siguiente temporada sugerida: "2026" → "2027", "2026-2027" → "2027-2028"; si no es un año, vacío
CREATE OR REPLACE FUNCTION public.league_next_season(p_season text)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_season ~ '^\s*\d{4}\s*$' THEN (btrim(p_season)::int + 1)::text
    WHEN p_season ~ '^\s*\d{4}\s*[-/]\s*\d{4}\s*$' THEN
      (substring(p_season FROM '(\d{4})')::int + 1)::text || '-' || (substring(p_season FROM '\d{4}\s*[-/]\s*(\d{4})')::int + 1)::text
    ELSE ''
  END;
$$;

CREATE OR REPLACE FUNCTION public.league_season_status(p_league uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_season text;
  v jsonb;
BEGIN
  IF NOT league_can_manage(p_league) THEN
    RAISE EXCEPTION 'Solo el administrador de la liga puede ver esto' USING ERRCODE = '42501';
  END IF;
  SELECT season INTO v_season FROM leagues WHERE id = p_league;

  WITH cur AS (
    SELECT c.* FROM championships c
    WHERE c.league_id = p_league AND c.season IS NOT DISTINCT FROM v_season
  ),
  s AS (
    SELECT c.id, COALESCE(NULLIF(btrim(c.series_name), ''), c.name) AS label, c.status, c.display_order,
           (SELECT count(*) FROM matches m WHERE m.championship_id = c.id AND m.status IN ('scheduled', 'playing'))::int AS pending_matches,
           (SELECT count(*) FROM playoff_matches pm WHERE pm.championship_id = c.id AND pm.status <> 'finished')::int AS pending_playoffs,
           (SELECT string_agg(DISTINCT CASE pm.round WHEN 'final' THEN 'final' WHEN 'semifinals' THEN 'semifinales' WHEN 'quarterfinals' THEN 'cuartos'
                                                     WHEN 'third_place' THEN 'tercer lugar' ELSE 'playoffs' END, ', ')
              FROM playoff_matches pm WHERE pm.championship_id = c.id AND pm.status <> 'finished') AS pending_rounds,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('base_team_id', t.base_team_id, 'name', COALESCE(b.name, t.name), 'logo', COALESCE(b.logo_url, t.logo_url),
                                                 'players', (SELECT count(*) FROM team_players tp WHERE tp.team_id = t.id AND tp.is_active))
                              ORDER BY COALESCE(b.name, t.name))
             FROM teams t LEFT JOIN base_teams b ON b.id = t.base_team_id
             WHERE t.championship_id = c.id
           ), '[]'::jsonb) AS clubs
    FROM cur c
  )
  SELECT jsonb_build_object(
    'season', v_season,
    'next_season', league_next_season(v_season),
    'seasons', COALESCE((SELECT jsonb_agg(DISTINCT c.season) FROM championships c WHERE c.league_id = p_league AND c.season IS NOT NULL), '[]'::jsonb),
    'series', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', s.id, 'label', s.label, 'status', s.status, 'pending_matches', s.pending_matches,
                 'pending_playoffs', s.pending_playoffs, 'pending_rounds', s.pending_rounds,
                 'done', s.status = 'finished' OR (s.pending_matches = 0 AND s.pending_playoffs = 0),
                 'clubs', s.clubs) ORDER BY s.display_order, s.label) FROM s), '[]'::jsonb),
    'all_done', NOT EXISTS (SELECT 1 FROM s WHERE NOT (s.status = 'finished' OR (s.pending_matches = 0 AND s.pending_playoffs = 0))),
    'followers', (SELECT count(DISTINCT f.user_id) FROM championship_follows f JOIN cur c ON c.id = f.championship_id),
    'club_pool', COALESCE((
       SELECT jsonb_agg(x ORDER BY x->>'name') FROM (
         SELECT DISTINCT ON (b.id) jsonb_build_object('base_team_id', b.id, 'name', b.name, 'logo', b.logo_url) AS x
         FROM championships c JOIN teams t ON t.championship_id = c.id JOIN base_teams b ON b.id = t.base_team_id
         WHERE c.league_id = p_league
       ) q), '[]'::jsonb)
  ) INTO v;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.league_season_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.league_season_status(uuid) TO authenticated;

/*
  p_series: [{ "from": uuid | null, "name": text (solo series nuevas), "clubs": [base_team_id, ...] }]
  - from: serie de la temporada actual que sigue (se copia con su configuración).
  - Series nuevas (from null): se crean con la configuración de la primera serie de la liga.
*/
CREATE OR REPLACE FUNCTION public.league_start_season(p_league uuid, p_season text, p_series jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_league leagues%ROWTYPE;
  v_new_season text := btrim(COALESCE(p_season, ''));
  v_item jsonb;
  v_from uuid;
  v_template championships%ROWTYPE;
  v_new_ch uuid;
  v_order int := 0;
  v_map jsonb := '{}'::jsonb;  -- serie antigua → serie nueva
  v_new_ids uuid[] := '{}';
  v_club uuid;
  v_old_team teams%ROWTYPE;
  v_new_team uuid;
  v_teams int := 0;
  v_players int := 0;
  v_followers int := 0;
  v_name text;
BEGIN
  IF v_uid IS NULL OR NOT league_can_manage(p_league) THEN
    RAISE EXCEPTION 'Solo el administrador de la liga puede empezar una temporada' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_new_season) NOT BETWEEN 2 AND 20 THEN
    RAISE EXCEPTION 'Escribe el nombre de la temporada (por ejemplo 2027)' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_series) <> 'array' OR jsonb_array_length(p_series) = 0 OR jsonb_array_length(p_series) > 30 THEN
    RAISE EXCEPTION 'Elige al menos una serie (máximo 30)' USING ERRCODE = '22023';
  END IF;

  -- Una temporada nueva a la vez por liga
  PERFORM pg_advisory_xact_lock(hashtext('league_start_season:' || p_league::text));
  SELECT * INTO v_league FROM leagues WHERE id = p_league FOR UPDATE;

  IF v_new_season = btrim(COALESCE(v_league.season, ''))
     OR EXISTS (SELECT 1 FROM championships WHERE league_id = p_league AND season = v_new_season) THEN
    RAISE EXCEPTION 'La temporada % ya existe en esta liga', v_new_season USING ERRCODE = '23505';
  END IF;

  -- La temporada actual debe estar terminada
  IF EXISTS (
    SELECT 1 FROM championships c
    WHERE c.league_id = p_league AND c.season IS NOT DISTINCT FROM v_league.season AND c.status <> 'finished'
      AND (EXISTS (SELECT 1 FROM matches m WHERE m.championship_id = c.id AND m.status IN ('scheduled', 'playing'))
           OR EXISTS (SELECT 1 FROM playoff_matches pm WHERE pm.championship_id = c.id AND pm.status <> 'finished'))
  ) THEN
    RAISE EXCEPTION 'Primero termina la temporada %: aún hay partidos o llaves por jugar', v_league.season USING ERRCODE = 'P0001';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_series) LOOP
    v_order := v_order + 1;
    v_from := NULLIF(v_item->>'from', '')::uuid;

    IF v_from IS NOT NULL THEN
      SELECT * INTO v_template FROM championships
       WHERE id = v_from AND league_id = p_league AND season IS NOT DISTINCT FROM v_league.season;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Una de las series no es de esta temporada' USING ERRCODE = '22023';
      END IF;
      v_name := COALESCE(NULLIF(btrim(v_template.series_name), ''), v_template.name);
    ELSE
      v_name := left(btrim(COALESCE(v_item->>'name', '')), 60);
      IF char_length(v_name) < 2 THEN
        RAISE EXCEPTION 'Escribe el nombre de la serie nueva' USING ERRCODE = '22023';
      END IF;
      SELECT * INTO v_template FROM championships
       WHERE league_id = p_league ORDER BY (season IS NOT DISTINCT FROM v_league.season) DESC, display_order, created_at LIMIT 1;
    END IF;

    -- Copia de la serie con todas sus columnas (también las que se agreguen en el futuro)
    v_new_ch := gen_random_uuid();
    INSERT INTO championships
    SELECT (jsonb_populate_record(NULL::championships,
              to_jsonb(v_template)
              || jsonb_build_object(
                   'id', v_new_ch, 'season', v_new_season, 'status', 'active', 'created_at', now(),
                   'display_order', v_order,
                   'series_name', v_name,
                   'name', v_name || ' ' || v_new_season,
                   'start_date', NULL, 'end_date', NULL))).*;
    v_new_ids := v_new_ids || v_new_ch;
    IF v_from IS NOT NULL THEN
      v_map := v_map || jsonb_build_object(v_from::text, v_new_ch);
    END IF;

    -- Configuración que se mantiene de un año a otro
    IF v_template.id IS NOT NULL THEN
      INSERT INTO championship_fee_settings
      SELECT (jsonb_populate_record(NULL::championship_fee_settings, to_jsonb(f) || jsonb_build_object('championship_id', v_new_ch))).*
      FROM championship_fee_settings f WHERE f.championship_id = v_template.id
      ON CONFLICT DO NOTHING;
      INSERT INTO playoff_config
      SELECT (jsonb_populate_record(NULL::playoff_config, to_jsonb(pc) || jsonb_build_object('id', gen_random_uuid(), 'championship_id', v_new_ch))).*
      FROM playoff_config pc WHERE pc.championship_id = v_template.id
      ON CONFLICT DO NOTHING;
      INSERT INTO shift_manager_assignments
      SELECT (jsonb_populate_record(NULL::shift_manager_assignments, to_jsonb(sm) || jsonb_build_object('id', gen_random_uuid(), 'championship_id', v_new_ch))).*
      FROM shift_manager_assignments sm WHERE sm.championship_id = v_template.id
      ON CONFLICT DO NOTHING;
      INSERT INTO sponsors
      SELECT (jsonb_populate_record(NULL::sponsors, to_jsonb(sp) || jsonb_build_object('id', gen_random_uuid(), 'championship_id', v_new_ch))).*
      FROM sponsors sp WHERE sp.championship_id = v_template.id
      ON CONFLICT DO NOTHING;
    END IF;

    -- Equipos: los clubes elegidos; si el club ya jugaba la serie, se copia su equipo y su plantel
    FOR v_club IN SELECT DISTINCT (x)::uuid FROM jsonb_array_elements_text(COALESCE(v_item->'clubs', '[]'::jsonb)) x LIMIT 60 LOOP
      v_old_team := NULL;
      IF v_from IS NOT NULL THEN
        SELECT * INTO v_old_team FROM teams WHERE championship_id = v_from AND base_team_id = v_club LIMIT 1;
      END IF;
      v_new_team := gen_random_uuid();
      IF v_old_team.id IS NOT NULL THEN
        INSERT INTO teams
        SELECT (jsonb_populate_record(NULL::teams,
                  to_jsonb(v_old_team) || jsonb_build_object(
                    'id', v_new_team, 'championship_id', v_new_ch, 'created_at', now(),
                    'carried_from', v_old_team.id, 'roster_confirmed_at', NULL))).*;
        INSERT INTO team_players (team_id, player_id, is_active)
        SELECT v_new_team, tp.player_id, true FROM team_players tp
        WHERE tp.team_id = v_old_team.id AND tp.is_active
        ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_players = ROW_COUNT;
      ELSE
        INSERT INTO teams (id, championship_id, name, logo_url, captain_id, base_team_id)
        SELECT v_new_team, v_new_ch, b.name, b.logo_url, b.owner_id, b.id
        FROM base_teams b WHERE b.id = v_club;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Uno de los clubes no existe' USING ERRCODE = '22023';
        END IF;
      END IF;
      v_teams := v_teams + 1;
    END LOOP;
  END LOOP;

  -- Cierra la temporada anterior
  UPDATE championships SET status = 'finished'
   WHERE league_id = p_league AND season IS NOT DISTINCT FROM v_league.season AND status <> 'finished';

  -- Quien seguía la liga (cualquier serie de la temporada anterior) sigue todas las series nuevas
  WITH fans AS (
    SELECT DISTINCT f.user_id FROM championship_follows f
    JOIN championships c ON c.id = f.championship_id
    WHERE c.league_id = p_league AND c.season IS NOT DISTINCT FROM v_league.season
      -- respeta el máximo de 200 series seguidas por persona
      AND (SELECT count(*) FROM championship_follows x WHERE x.user_id = f.user_id) + cardinality(v_new_ids) <= 200
  ), ins AS (
    INSERT INTO championship_follows (user_id, championship_id)
    SELECT fans.user_id, ch FROM fans, unnest(v_new_ids) ch
    ON CONFLICT DO NOTHING
    RETURNING user_id
  )
  SELECT count(DISTINCT user_id) INTO v_followers FROM ins;

  -- Tesoreros por serie: pasan a la serie nueva equivalente
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'league_treasurers' AND column_name = 'series') THEN
    EXECUTE $q$
      UPDATE league_treasurers t
         SET series = (SELECT COALESCE(array_agg((m.v)::uuid), '{}') FROM unnest(t.series) s(id), jsonb_each_text($1) m(k, v) WHERE m.k = s.id::text)
       WHERE t.league_id = $2 AND t.series IS NOT NULL AND cardinality(t.series) > 0
    $q$ USING v_map, p_league;
  END IF;

  UPDATE leagues SET season = v_new_season, status = CASE WHEN status = 'finished' THEN 'active' ELSE status END WHERE id = p_league;

  -- Aviso en la liga (aparece en el Inicio de sus seguidores)
  INSERT INTO league_posts (league_id, author_id, kind, title, body, pinned, expires_at)
  VALUES (p_league, v_uid, 'aviso', left('Empezó la temporada ' || v_new_season || ' de ' || v_league.name, 120),
          'Las tablas y resultados de la temporada ' || COALESCE(v_league.season, 'anterior') || ' siguen disponibles en el historial de la liga.',
          true, now() + interval '30 days');

  RETURN jsonb_build_object('season', v_new_season, 'series', cardinality(v_new_ids), 'teams', v_teams, 'followers', v_followers);
END;
$$;
REVOKE ALL ON FUNCTION public.league_start_season(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.league_start_season(uuid, text, jsonb) TO authenticated;

-- ¿Puede este usuario revisar el plantel del equipo? (capitán, dueño del club o administrador de la liga)
CREATE OR REPLACE FUNCTION public.season_can_edit_roster(p_team uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM teams t
    JOIN championships c ON c.id = t.championship_id
    LEFT JOIN base_teams b ON b.id = t.base_team_id
    WHERE t.id = p_team
      AND (t.captain_id = auth.uid() OR b.owner_id = auth.uid() OR league_can_manage(c.league_id))
  );
$$;

-- Equipos del capitán que pasaron a la temporada nueva y falta revisar
CREATE OR REPLACE FUNCTION public.season_rosters_pending()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'team_id', t.id, 'team_name', COALESCE(b.name, t.name), 'logo', COALESCE(b.logo_url, t.logo_url),
           'series', COALESCE(NULLIF(btrim(c.series_name), ''), c.name), 'season', c.season,
           'league_name', l.name) ORDER BY l.name, c.display_order), '[]'::jsonb)
  FROM teams t
  JOIN championships c ON c.id = t.championship_id AND c.status = 'active'
  LEFT JOIN leagues l ON l.id = c.league_id
  LEFT JOIN base_teams b ON b.id = t.base_team_id
  WHERE t.carried_from IS NOT NULL AND t.roster_confirmed_at IS NULL
    AND (t.captain_id = auth.uid() OR b.owner_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.season_rosters_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.season_rosters_pending() TO authenticated;

-- Plantel que pasó (activos) y jugadores del club que se pueden agregar
CREATE OR REPLACE FUNCTION public.season_roster_review(p_team uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_base uuid;
BEGIN
  IF NOT season_can_edit_roster(p_team) THEN
    RAISE EXCEPTION 'Solo el capitán del equipo puede revisar el plantel' USING ERRCODE = '42501';
  END IF;
  SELECT base_team_id INTO v_base FROM teams WHERE id = p_team;
  RETURN jsonb_build_object(
    'players', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('player_id', pp.id, 'name', pp.full_name, 'jersey', pp.jersey_number) ORDER BY pp.full_name)
      FROM team_players tp JOIN player_profiles pp ON pp.id = tp.player_id
      WHERE tp.team_id = p_team AND tp.is_active), '[]'::jsonb),
    'club', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('player_id', pp.id, 'name', pp.full_name, 'jersey', COALESCE(bp.jersey_number, pp.jersey_number)) ORDER BY pp.full_name)
      FROM base_team_players bp JOIN player_profiles pp ON pp.id = bp.player_id
      WHERE v_base IS NOT NULL AND bp.base_team_id = v_base AND bp.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM team_players tp WHERE tp.team_id = p_team AND tp.player_id = pp.id AND tp.is_active)), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.season_roster_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.season_roster_review(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.season_roster_confirm(p_team uuid, p_remove uuid[], p_add uuid[])
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_base uuid;
  v_removed int := 0;
  v_added int := 0;
BEGIN
  IF NOT season_can_edit_roster(p_team) THEN
    RAISE EXCEPTION 'Solo el capitán del equipo puede revisar el plantel' USING ERRCODE = '42501';
  END IF;
  IF cardinality(COALESCE(p_remove, '{}')) > 80 OR cardinality(COALESCE(p_add, '{}')) > 80 THEN
    RAISE EXCEPTION 'Demasiados cambios de una vez' USING ERRCODE = '22023';
  END IF;
  SELECT base_team_id INTO v_base FROM teams WHERE id = p_team;

  -- Quitar: se marcan inactivos (no se borra su historia)
  UPDATE team_players SET is_active = false, left_at = now()
   WHERE team_id = p_team AND is_active AND player_id = ANY (COALESCE(p_remove, '{}'))
     AND NOT EXISTS (SELECT 1 FROM team_players x WHERE x.team_id = p_team AND x.player_id = team_players.player_id AND NOT x.is_active);
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  -- Si ya tenía un registro inactivo de antes, se elimina el activo para no chocar con la clave única
  DELETE FROM team_players
   WHERE team_id = p_team AND is_active AND player_id = ANY (COALESCE(p_remove, '{}'));
  GET DIAGNOSTICS v_added = ROW_COUNT;
  v_removed := v_removed + v_added;
  v_added := 0;

  -- Agregar: solo jugadores activos del plantel del club
  INSERT INTO team_players (team_id, player_id, is_active)
  SELECT p_team, bp.player_id, true
  FROM base_team_players bp
  WHERE v_base IS NOT NULL AND bp.base_team_id = v_base AND bp.status = 'active'
    AND bp.player_id = ANY (COALESCE(p_add, '{}'))
    AND NOT EXISTS (SELECT 1 FROM team_players tp WHERE tp.team_id = p_team AND tp.player_id = bp.player_id AND tp.is_active)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;

  UPDATE teams SET roster_confirmed_at = now() WHERE id = p_team;
  RETURN jsonb_build_object('removed', v_removed, 'added', v_added);
END;
$$;
REVOKE ALL ON FUNCTION public.season_roster_confirm(uuid, uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.season_roster_confirm(uuid, uuid[], uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
