/*
  Registro guiado: "¿Qué liga te interesa?" → "¿Solo esta liga o también otras?".

  1. profiles.home_league_id / home_mode ('league' | 'all') / onboarded_at.
     - home_mode = 'league': al entrar con sesión, el Inicio lleva directo a esa liga.
     - onboarded_at: ya respondió (o saltó) las preguntas; no se le vuelven a hacer.
  2. onboarding_leagues(busqueda): ligas activas para elegir (público, máx. 30, con series y equipos).
  3. set_home_preference(liga, modo): guarda la elección del usuario conectado y sigue todas las
     series de la liga (follow_league). Con liga NULL solo marca que saltó las preguntas.
  4. needs_onboarding(): true si nunca respondió y no sigue nada ni juega en ningún equipo
     (para preguntar una vez a los usuarios que ya existían).
  5. my_home_league(): la liga de inicio del usuario y si sigue en juego (si la liga terminó o ya no
     tiene series activas, el Inicio no redirige y le propone elegir otra liga).

  Requiere 20261028150000_championship_follows.sql. Idempotente.
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS home_league_id uuid REFERENCES public.leagues(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS home_mode text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS onboarded_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_home_mode_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_home_mode_check CHECK (home_mode IS NULL OR home_mode IN ('league', 'all'));
  END IF;
END $$;

-- Ligas para elegir en el registro (también sin sesión)
CREATE OR REPLACE FUNCTION public.onboarding_leagues(p_q text DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(x ORDER BY x.teams DESC, x.name), '[]'::jsonb)
  FROM (
    SELECT l.id, l.name, l.location, l.logo_url,
           (SELECT count(*) FROM championships c WHERE c.league_id = l.id AND c.status = 'active')::int AS series,
           (SELECT count(*) FROM teams t JOIN championships c ON c.id = t.championship_id
             WHERE c.league_id = l.id AND c.status = 'active')::int AS teams
    FROM leagues l
    WHERE l.status = 'active'
      AND EXISTS (SELECT 1 FROM championships c WHERE c.league_id = l.id AND c.status = 'active')
      AND (p_q IS NULL OR btrim(p_q) = ''
           OR l.name ILIKE '%' || left(btrim(p_q), 60) || '%'
           OR l.location ILIKE '%' || left(btrim(p_q), 60) || '%')
    ORDER BY 6 DESC, l.name
    LIMIT 30
  ) x;
$$;
REVOKE ALL ON FUNCTION public.onboarding_leagues(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.onboarding_leagues(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_home_preference(p_league_id uuid, p_mode text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión' USING ERRCODE = '42501';
  END IF;

  -- Saltó las preguntas
  IF p_league_id IS NULL THEN
    UPDATE profiles SET onboarded_at = COALESCE(onboarded_at, now()) WHERE id = v_uid;
    RETURN jsonb_build_object('league_id', NULL, 'mode', NULL);
  END IF;

  IF p_mode IS NULL OR p_mode NOT IN ('league', 'all') THEN
    RAISE EXCEPTION 'Opción no válida' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM leagues WHERE id = p_league_id AND status <> 'draft') THEN
    RAISE EXCEPTION 'Esa liga no está disponible' USING ERRCODE = '22023';
  END IF;

  UPDATE profiles
     SET home_league_id = p_league_id, home_mode = p_mode, onboarded_at = now()
   WHERE id = v_uid;

  -- Sigue sus series para tener avisos y resultados en el Inicio
  PERFORM follow_league(p_league_id, true);

  RETURN jsonb_build_object('league_id', p_league_id, 'mode', p_mode);
END;
$$;
REVOKE ALL ON FUNCTION public.set_home_preference(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_home_preference(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.needs_onboarding()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM profiles p WHERE p.id = auth.uid() AND p.onboarded_at IS NULL AND p.role = 'usuario')
     AND NOT EXISTS (SELECT 1 FROM championship_follows f WHERE f.user_id = auth.uid())
     AND NOT EXISTS (SELECT 1 FROM team_players tp WHERE tp.player_id = auth.uid() AND tp.is_active)
     AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.captain_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.needs_onboarding() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.needs_onboarding() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_home_league()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'league_id', l.id, 'name', l.name, 'logo_url', l.logo_url, 'mode', p.home_mode,
    'active', l.status = 'active' AND EXISTS (SELECT 1 FROM championships c WHERE c.league_id = l.id AND c.status = 'active')
  )
  FROM profiles p JOIN leagues l ON l.id = p.home_league_id
  WHERE p.id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_home_league() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_home_league() TO authenticated;

NOTIFY pgrst, 'reload schema';
