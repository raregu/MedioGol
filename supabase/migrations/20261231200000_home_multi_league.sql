/*
  Varias ligas en el registro guiado.

  - profiles.home_league_ids: las ligas que eligió (en orden). home_league_id sigue siendo la primera.
  - home_mode 'choose': eligió dos o más ligas; al entrar se le pregunta a cuál ir (pantalla /elegir-liga).
    Con una sola liga sigue como antes ('league' o 'all').
  - set_home_leagues(ligas[]): guarda la elección (1 a 10 ligas) y sigue las series de cada una.
  - set_home_preference(liga, modo): igual que antes; ahora también deja home_league_ids = [liga].
  - my_home_leagues(): las ligas del usuario con nombre, escudo y si siguen en juego.

  Requiere 20261228120000_home_league_onboarding.sql. Idempotente.
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS home_league_ids uuid[];

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_home_mode_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_home_mode_check CHECK (home_mode IS NULL OR home_mode IN ('league', 'all', 'choose'));

CREATE OR REPLACE FUNCTION public.set_home_leagues(p_league_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión' USING ERRCODE = '42501';
  END IF;
  -- Sin repetidos, en el orden elegido
  SELECT array_agg(x ORDER BY ord) INTO v_ids
  FROM (SELECT DISTINCT ON (x) x, ord FROM unnest(COALESCE(p_league_ids, '{}')) WITH ORDINALITY AS u(x, ord) WHERE x IS NOT NULL ORDER BY x, ord) d;
  IF v_ids IS NULL OR array_length(v_ids, 1) = 0 THEN
    RAISE EXCEPTION 'Elige al menos una liga' USING ERRCODE = '22023';
  END IF;
  IF array_length(v_ids, 1) > 10 THEN
    RAISE EXCEPTION 'Puedes elegir hasta 10 ligas' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM leagues WHERE id = ANY (v_ids) AND status <> 'draft') <> array_length(v_ids, 1) THEN
    RAISE EXCEPTION 'Alguna de esas ligas no está disponible' USING ERRCODE = '22023';
  END IF;

  UPDATE profiles
     SET home_league_ids = v_ids,
         home_league_id = v_ids[1],
         home_mode = CASE WHEN array_length(v_ids, 1) = 1 THEN 'league' ELSE 'choose' END,
         onboarded_at = now()
   WHERE id = v_uid;

  FOREACH v_id IN ARRAY v_ids LOOP
    PERFORM follow_league(v_id, true);
  END LOOP;

  RETURN jsonb_build_object('league_ids', v_ids, 'mode', CASE WHEN array_length(v_ids, 1) = 1 THEN 'league' ELSE 'choose' END);
END;
$$;
REVOKE ALL ON FUNCTION public.set_home_leagues(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_home_leagues(uuid[]) TO authenticated;

-- Una sola liga (como antes): también deja la lista con esa liga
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
     SET home_league_id = p_league_id, home_league_ids = ARRAY[p_league_id], home_mode = p_mode, onboarded_at = now()
   WHERE id = v_uid;

  -- Sigue sus series para tener avisos y resultados en el Inicio
  PERFORM follow_league(p_league_id, true);

  RETURN jsonb_build_object('league_id', p_league_id, 'mode', p_mode);
END;
$$;
REVOKE ALL ON FUNCTION public.set_home_preference(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_home_preference(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_home_leagues()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'league_id', l.id, 'name', l.name, 'logo_url', l.logo_url, 'location', l.location,
           'active', l.status = 'active' AND EXISTS (SELECT 1 FROM championships c WHERE c.league_id = l.id AND c.status = 'active')
         ) ORDER BY u.ord), '[]'::jsonb)
  FROM profiles p
  CROSS JOIN LATERAL unnest(COALESCE(p.home_league_ids, CASE WHEN p.home_league_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[p.home_league_id] END))
       WITH ORDINALITY AS u(id, ord)
  JOIN leagues l ON l.id = u.id
  WHERE p.id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_home_leagues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_home_leagues() TO authenticated;

NOTIFY pgrst, 'reload schema';
