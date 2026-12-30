/*
  Reclamar la ficha: un jugador con cuenta une su cuenta con la ficha sin cuenta que cargó el organizador.

  La ficha nunca depende de la cuenta: el campeonato funciona igual si nadie la reclama.
  - claim_player_profile(rut, fecha de nacimiento):
      · si la ficha tiene fecha y calza → se une al instante;
      · si la ficha no tiene fecha → queda una solicitud para el organizador (campanita);
      · si la fecha no calza → se rechaza. Máximo 5 intentos por día.
  - Unir = todo lo de la ficha (nóminas, goles, tarjetas, sanciones, tesorería, etc.) pasa a la ficha de la cuenta
    y la ficha sin cuenta se elimina. No se pierde ni se duplica nada.
  - Aprueba quien cargó la ficha, el organizador de un campeonato donde está inscrita, o el admin del sistema.
  - El RUT no se muestra a nadie: el organizador ve nombres y equipos.

  Idempotente.
*/

CREATE TABLE IF NOT EXISTS public.player_claim_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  placeholder_id uuid NOT NULL REFERENCES public.player_profiles(id) ON DELETE CASCADE,
  birth_date date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note text CHECK (review_note IS NULL OR char_length(review_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_player_claim_pending ON public.player_claim_requests (placeholder_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_player_claim_user ON public.player_claim_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_player_claim_status ON public.player_claim_requests (status, created_at);

CREATE TABLE IF NOT EXISTS public.player_claim_attempts (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_player_claim_attempts ON public.player_claim_attempts (user_id, created_at DESC);

ALTER TABLE public.player_claim_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_claim_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_claim_requests FROM anon, authenticated;
REVOKE ALL ON public.player_claim_attempts FROM anon, authenticated;

-- ---------- ¿Quién puede aprobar el reclamo de una ficha? ----------
CREATE OR REPLACE FUNCTION public.player_claim_can_review(p_placeholder uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.current_user_role() = 'admin_sistema'
    OR EXISTS (SELECT 1 FROM player_profiles p WHERE p.id = p_placeholder AND p.created_by = auth.uid())
    OR EXISTS (
      SELECT 1 FROM team_players tp JOIN teams t ON t.id = tp.team_id
      WHERE tp.player_id = p_placeholder AND public.can_manage_championship_payments(t.championship_id)
    )
  );
$$;

-- ---------- Unir la ficha sin cuenta (p_from) con la ficha de la cuenta (p_to). Uso interno. ----------
CREATE OR REPLACE FUNCTION public.merge_player_profiles(p_from uuid, p_to uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  r record;
  f record;
  t record;
BEGIN
  IF p_from = p_to THEN RETURN; END IF;
  SELECT * INTO f FROM player_profiles WHERE id = p_from FOR UPDATE;
  SELECT * INTO t FROM player_profiles WHERE id = p_to FOR UPDATE;
  IF f.id IS NULL OR t.id IS NULL THEN
    RAISE EXCEPTION 'Ficha no encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF NOT COALESCE(f.is_placeholder, false) OR COALESCE(t.is_placeholder, false) THEN
    RAISE EXCEPTION 'Solo se puede unir una ficha sin cuenta con una cuenta' USING ERRCODE = '22023';
  END IF;

  -- La nómina cerrada no bloquea esta unión: es el mismo jugador
  PERFORM set_config('mg.roster_internal', '1', true);

  -- Filas que chocarían con un índice único: se queda la de la cuenta
  DELETE FROM team_players a USING team_players b
   WHERE a.player_id = p_from AND b.player_id = p_to AND a.team_id = b.team_id AND a.is_active = b.is_active;
  DELETE FROM base_team_players a USING base_team_players b
   WHERE a.player_id = p_from AND b.player_id = p_to AND a.base_team_id = b.base_team_id AND a.status = 'active' AND b.status = 'active';
  DELETE FROM match_statistics a USING match_statistics b
   WHERE a.player_id = p_from AND b.player_id = p_to AND a.match_id = b.match_id;
  DELETE FROM player_reviews a USING player_reviews b
   WHERE a.player_id = p_from AND b.player_id = p_to AND a.reviewer_id = b.reviewer_id;
  DELETE FROM team_treasurers a USING team_treasurers b
   WHERE a.player_id = p_from AND b.player_id = p_to AND a.base_team_id = b.base_team_id;
  DELETE FROM roster_change_requests a USING roster_change_requests b
   WHERE a.player_id = p_from AND b.player_id = p_to AND a.team_id = b.team_id AND a.status = 'pending' AND b.status = 'pending';

  -- Datos privados: la cuenta toma el RUT y la fecha de la ficha si no los tiene
  INSERT INTO player_private (player_id) VALUES (p_to) ON CONFLICT (player_id) DO NOTHING;
  UPDATE player_private pt
     SET rut = COALESCE(pt.rut, pf.rut),
         date_of_birth = COALESCE(pt.date_of_birth, pf.date_of_birth),
         updated_at = now()
    FROM player_private pf
   WHERE pt.player_id = p_to AND pf.player_id = p_from;
  DELETE FROM player_private WHERE player_id = p_from;

  -- Todas las demás referencias a la ficha (también tablas futuras con llave a player_profiles)
  FOR r IN
    SELECT k.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint k
    JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
    WHERE k.contype = 'f' AND k.confrelid = 'public.player_profiles'::regclass
      AND k.conrelid <> 'public.player_private'::regclass
      AND array_length(k.conkey, 1) = 1
  LOOP
    EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING p_to, p_from;
  END LOOP;
  -- Registro de accesos a datos personales (sin llave)
  IF to_regclass('public.personal_data_access_log') IS NOT NULL THEN
    EXECUTE 'UPDATE public.personal_data_access_log SET player_id = $1 WHERE player_id = $2' USING p_to, p_from;
  END IF;

  -- Datos de cancha que la cuenta no tenga
  UPDATE player_profiles
     SET jersey_number = COALESCE(jersey_number, f.jersey_number),
         position = COALESCE(position, f.position),
         photo_url = COALESCE(photo_url, f.photo_url),
         fecha_primer_partido = LEAST(fecha_primer_partido, f.fecha_primer_partido)
   WHERE id = p_to;

  DELETE FROM player_profiles WHERE id = p_from;
  PERFORM set_config('mg.roster_internal', '', true);
END;
$$;
REVOKE ALL ON FUNCTION public.merge_player_profiles(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ---------- Reclamar (jugador) ----------
CREATE OR REPLACE FUNCTION public.claim_player_profile(p_rut text, p_birth date)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rut text := public.normalize_rut(p_rut);
  v_ph uuid;
  v_ph_name text;
  v_ph_birth date;
  v_my_rut text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Inicia sesión para unir tu ficha' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM player_profiles WHERE id = v_uid AND NOT COALESCE(is_placeholder, false)) THEN
    RAISE EXCEPTION 'Tu cuenta no tiene perfil de jugador' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM player_claim_attempts WHERE user_id = v_uid AND created_at > now() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'Hiciste varios intentos hoy. Intenta de nuevo mañana o pide ayuda al organizador de tu liga.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO player_claim_attempts (user_id) VALUES (v_uid);

  IF v_rut IS NULL OR NOT public.rut_is_valid(v_rut) THEN
    RAISE EXCEPTION 'Revisa tu RUT' USING ERRCODE = '22023';
  END IF;
  IF p_birth IS NULL OR p_birth < DATE '1920-01-01' OR p_birth > CURRENT_DATE THEN
    RAISE EXCEPTION 'Revisa tu fecha de nacimiento' USING ERRCODE = '22023';
  END IF;

  SELECT rut INTO v_my_rut FROM player_private WHERE player_id = v_uid;
  IF v_my_rut IS NOT NULL AND v_my_rut <> v_rut THEN
    RAISE EXCEPTION 'Tu cuenta ya tiene otro RUT registrado. Escríbenos a contacto@mediogol.cl' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM player_private x JOIN player_profiles p ON p.id = x.player_id
    WHERE x.rut = v_rut AND NOT COALESCE(p.is_placeholder, false) AND p.id <> v_uid
  ) THEN
    RAISE EXCEPTION 'Ese RUT ya está unido a otra cuenta. Escríbenos a contacto@mediogol.cl' USING ERRCODE = '22023';
  END IF;

  SELECT p.id, p.full_name, x.date_of_birth INTO v_ph, v_ph_name, v_ph_birth
  FROM player_private x JOIN player_profiles p ON p.id = x.player_id
  WHERE x.rut = v_rut AND p.is_placeholder
  ORDER BY p.created_at
  LIMIT 1;

  IF v_ph IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_ph_birth IS NOT NULL THEN
    IF v_ph_birth <> p_birth THEN
      RETURN jsonb_build_object('status', 'mismatch');
    END IF;
    PERFORM public.merge_player_profiles(v_ph, v_uid);
    UPDATE player_claim_requests SET status = 'cancelled', reviewed_at = now()
     WHERE placeholder_id = v_ph AND status = 'pending';
    DELETE FROM player_claim_attempts WHERE user_id = v_uid;
    RETURN jsonb_build_object('status', 'linked', 'name', v_ph_name);
  END IF;

  -- La ficha no tiene fecha: lo aprueba el organizador
  IF EXISTS (SELECT 1 FROM player_claim_requests WHERE placeholder_id = v_ph AND status = 'pending') THEN
    IF EXISTS (SELECT 1 FROM player_claim_requests WHERE placeholder_id = v_ph AND status = 'pending' AND user_id = v_uid) THEN
      RETURN jsonb_build_object('status', 'pending', 'name', v_ph_name);
    END IF;
    RAISE EXCEPTION 'Ya hay una solicitud en revisión para esa ficha. Habla con el organizador de tu liga.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO player_claim_requests (user_id, placeholder_id, birth_date) VALUES (v_uid, v_ph, p_birth);
  RETURN jsonb_build_object('status', 'pending', 'name', v_ph_name);
END;
$$;

-- Estado para la pantalla del jugador
CREATE OR REPLACE FUNCTION public.my_player_claim()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'has_rut', EXISTS (SELECT 1 FROM player_private WHERE player_id = auth.uid() AND rut IS NOT NULL),
    'request', (
      SELECT jsonb_build_object('status', r.status, 'name', p.full_name, 'review_note', r.review_note, 'created_at', r.created_at)
      FROM player_claim_requests r LEFT JOIN player_profiles p ON p.id = r.placeholder_id
      WHERE r.user_id = auth.uid() AND r.status IN ('pending', 'rejected')
      ORDER BY r.created_at DESC LIMIT 1
    )
  )
  WHERE auth.uid() IS NOT NULL;
$$;

-- ---------- Organizador ----------
CREATE OR REPLACE FUNCTION public.player_claims_pending(p_limit int DEFAULT 50)
RETURNS TABLE (id uuid, created_at timestamptz, account_name text, player_name text, teams text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT r.id, r.created_at, pr.full_name, p.full_name,
         (SELECT string_agg(DISTINCT t.name || ' · ' || c.name, ', ')
            FROM team_players tp JOIN teams t ON t.id = tp.team_id JOIN championships c ON c.id = t.championship_id
           WHERE tp.player_id = r.placeholder_id)
  FROM player_claim_requests r
  JOIN player_profiles p ON p.id = r.placeholder_id
  JOIN profiles pr ON pr.id = r.user_id
  WHERE r.status = 'pending' AND public.player_claim_can_review(r.placeholder_id)
  ORDER BY r.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
$$;

CREATE OR REPLACE FUNCTION public.player_claims_pending_count()
RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT count(*)::int FROM (
    SELECT 1 FROM player_claim_requests r
    WHERE r.status = 'pending' AND public.player_claim_can_review(r.placeholder_id)
    LIMIT 200
  ) x;
$$;

CREATE OR REPLACE FUNCTION public.review_player_claim(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  r player_claim_requests%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  SELECT * INTO r FROM player_claim_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.player_claim_can_review(r.placeholder_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya fue revisada' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RAISE EXCEPTION 'El comentario es muy largo (máximo 300 caracteres)' USING ERRCODE = '22023';
  END IF;
  UPDATE player_claim_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
   WHERE id = p_id;
  IF p_approve THEN
    -- La fecha que dio el jugador queda en la ficha antes de unir
    UPDATE player_private SET date_of_birth = COALESCE(date_of_birth, r.birth_date), updated_at = now()
     WHERE player_id = r.placeholder_id;
    PERFORM public.merge_player_profiles(r.placeholder_id, r.user_id);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.player_claim_can_review(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_player_profile(text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_player_claim() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.player_claims_pending(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.player_claims_pending_count() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_player_claim(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_player_profile(text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_player_claim() TO authenticated;
GRANT EXECUTE ON FUNCTION public.player_claims_pending(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.player_claims_pending_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_player_claim(uuid, boolean, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
