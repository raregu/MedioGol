/*
  Cierre de nóminas por campeonato.

  - championships.roster_closes_at: desde esa fecha y hora la nómina de los equipos queda cerrada.
    NULL = abierta. El organizador la cierra ahora, la programa o la reabre (set_championship_roster_close).
  - Nómina abierta: el capitán (o el dueño del club) agrega y quita jugadores como siempre.
  - Nómina cerrada: solo el organizador (admin del campeonato, de la liga o del sistema) la cambia.
    El capitán pide altas y bajas (roster_change_requests) y el organizador las aprueba o rechaza. Sin tope.
  - Las bajas no borran: el jugador queda inactivo con fecha de baja; sus goles, tarjetas y sanciones se mantienen.
  - Todo se aplica en la base de datos (trigger en team_players), también para la carga por Excel.
  - El organizador ahora puede manejar la nómina de cualquier equipo de su campeonato, aunque no tenga capitán.

  Idempotente.
*/

ALTER TABLE public.championships ADD COLUMN IF NOT EXISTS roster_closes_at timestamptz;

-- Una serie nueva (por ejemplo, al copiar una temporada) nunca nace con la nómina ya cerrada
CREATE OR REPLACE FUNCTION public.championships_roster_close_on_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.roster_closes_at IS NOT NULL AND NEW.roster_closes_at <= now() THEN
    NEW.roster_closes_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_championships_roster_close_on_insert ON public.championships;
CREATE TRIGGER trg_championships_roster_close_on_insert
  BEFORE INSERT ON public.championships
  FOR EACH ROW EXECUTE FUNCTION public.championships_roster_close_on_insert();

-- ---------- Permisos ----------
CREATE OR REPLACE FUNCTION public.team_roster_locked(p_team uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM teams t JOIN championships c ON c.id = t.championship_id
    WHERE t.id = p_team AND c.roster_closes_at IS NOT NULL AND c.roster_closes_at <= now()
  );
$$;

CREATE OR REPLACE FUNCTION public.team_roster_is_organizer(p_team uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM teams t WHERE t.id = p_team AND public.can_manage_championship_payments(t.championship_id)
  );
$$;

-- Capitán del equipo o dueño del club
CREATE OR REPLACE FUNCTION public.team_roster_is_captain(p_team uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_team_captain(p_team)
    OR EXISTS (SELECT 1 FROM teams t JOIN base_teams b ON b.id = t.base_team_id WHERE t.id = p_team AND b.owner_id = auth.uid())
  );
$$;

-- ---------- Candado en team_players ----------
CREATE OR REPLACE FUNCTION public.team_players_roster_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_team uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.team_id ELSE NEW.team_id END;
BEGIN
  -- SQL directo / procesos sin sesión / cambios internos de las funciones de nómina
  IF auth.uid() IS NULL OR current_setting('mg.roster_internal', true) = '1' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF NOT public.team_roster_locked(v_team) THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF NOT public.team_roster_is_organizer(v_team) THEN
    RAISE EXCEPTION 'La nómina de este equipo está cerrada. Pide el alta o la baja al organizador.' USING ERRCODE = '42501';
  END IF;
  -- El organizador con la nómina cerrada: borrar = dar de baja (se conserva el historial)
  IF TG_OP = 'DELETE' THEN
    PERFORM public.roster_apply(OLD.team_id, OLD.player_id, false);
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- Aplica un alta (true) o una baja (false) dejando una sola fila por jugador y equipo.
-- Uso interno: no se expone a la API.
CREATE OR REPLACE FUNCTION public.roster_apply(p_team uuid, p_player uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_keep uuid;
  v_champ uuid;
  v_other text;
BEGIN
  PERFORM set_config('mg.roster_internal', '1', true);
  SELECT championship_id INTO v_champ FROM teams WHERE id = p_team;

  IF p_active THEN
    SELECT t2.name INTO v_other
    FROM team_players tp JOIN teams t2 ON t2.id = tp.team_id
    WHERE tp.player_id = p_player AND tp.is_active AND t2.championship_id = v_champ AND t2.id <> p_team
    LIMIT 1;
    IF v_other IS NOT NULL THEN
      PERFORM set_config('mg.roster_internal', '', true);
      RAISE EXCEPTION 'El jugador ya está inscrito en % en este campeonato', v_other USING ERRCODE = '22023';
    END IF;
    IF (SELECT count(*) FROM team_players WHERE team_id = p_team AND is_active) >= 60
       AND NOT EXISTS (SELECT 1 FROM team_players WHERE team_id = p_team AND player_id = p_player AND is_active) THEN
      PERFORM set_config('mg.roster_internal', '', true);
      RAISE EXCEPTION 'El equipo ya tiene 60 jugadores activos' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Se conserva la fila activa si existe; si no, la más reciente
  SELECT id INTO v_keep FROM team_players
   WHERE team_id = p_team AND player_id = p_player
   ORDER BY is_active DESC, joined_at DESC NULLS LAST LIMIT 1;

  IF v_keep IS NULL THEN
    IF p_active THEN
      INSERT INTO team_players (team_id, player_id, is_active, joined_at) VALUES (p_team, p_player, true, now());
    END IF;
  ELSE
    DELETE FROM team_players WHERE team_id = p_team AND player_id = p_player AND id <> v_keep;
    IF p_active THEN
      UPDATE team_players SET is_active = true, left_at = NULL,
             joined_at = CASE WHEN is_active THEN joined_at ELSE now() END
       WHERE id = v_keep;
    ELSE
      UPDATE team_players SET is_active = false, left_at = COALESCE(left_at, now())
       WHERE id = v_keep AND is_active;
    END IF;
  END IF;

  PERFORM set_config('mg.roster_internal', '', true);
END;
$$;
REVOKE ALL ON FUNCTION public.roster_apply(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_team_players_roster_guard ON public.team_players;
CREATE TRIGGER trg_team_players_roster_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.team_players
  FOR EACH ROW EXECUTE FUNCTION public.team_players_roster_guard();

-- El organizador maneja la nómina de los equipos de su campeonato (aunque no tengan capitán)
DROP POLICY IF EXISTS "Organizadores manejan la nómina de su campeonato" ON public.team_players;
CREATE POLICY "Organizadores manejan la nómina de su campeonato" ON public.team_players
  FOR ALL TO authenticated
  USING (public.team_roster_is_organizer(team_id))
  WITH CHECK (public.team_roster_is_organizer(team_id));

-- ---------- Estado de la nómina para la pantalla ----------
CREATE OR REPLACE FUNCTION public.team_roster_state(p_team uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'closes_at', c.roster_closes_at,
    'locked', c.roster_closes_at IS NOT NULL AND c.roster_closes_at <= now(),
    'organizer', public.team_roster_is_organizer(t.id),
    'captain', public.team_roster_is_captain(t.id)
  )
  FROM teams t JOIN championships c ON c.id = t.championship_id
  WHERE t.id = p_team;
$$;

-- ---------- Altas y bajas directas (organizador siempre; capitán solo con la nómina abierta) ----------
CREATE OR REPLACE FUNCTION public.roster_set_player(p_team uuid, p_player uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.team_roster_is_organizer(p_team) THEN
    IF NOT public.team_roster_is_captain(p_team) THEN
      RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
    IF public.team_roster_locked(p_team) THEN
      RAISE EXCEPTION 'La nómina de este equipo está cerrada. Pide el alta o la baja al organizador.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM player_profiles WHERE id = p_player) THEN
    RAISE EXCEPTION 'Jugador no encontrado' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.roster_apply(p_team, p_player, p_active);
  -- Si había una solicitud pendiente para ese jugador, ya no hace falta
  UPDATE roster_change_requests
     SET status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now()
   WHERE team_id = p_team AND player_id = p_player AND status = 'pending';
END;
$$;

-- ---------- Cierre de nóminas (organizador) ----------
CREATE OR REPLACE FUNCTION public.set_championship_roster_close(p_championship uuid, p_closes_at timestamptz)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_championship_payments(p_championship) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_closes_at IS NOT NULL AND p_closes_at > now() + interval '2 years' THEN
    RAISE EXCEPTION 'Elige una fecha más cercana' USING ERRCODE = '22023';
  END IF;
  UPDATE championships SET roster_closes_at = p_closes_at WHERE id = p_championship;
  RETURN p_closes_at;
END;
$$;

-- ---------- Solicitudes del capitán con la nómina cerrada ----------
CREATE TABLE IF NOT EXISTS public.roster_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  championship_id uuid NOT NULL REFERENCES public.championships(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.player_profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('add', 'remove')),
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note text CHECK (review_note IS NULL OR char_length(review_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_roster_requests_pending ON public.roster_change_requests (team_id, player_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_roster_requests_champ ON public.roster_change_requests (championship_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_roster_requests_team ON public.roster_change_requests (team_id, created_at DESC);

ALTER TABLE public.roster_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.roster_change_requests FROM anon, authenticated;
GRANT SELECT ON public.roster_change_requests TO authenticated;
DROP POLICY IF EXISTS "Organizador y capitán ven las solicitudes de nómina" ON public.roster_change_requests;
CREATE POLICY "Organizador y capitán ven las solicitudes de nómina" ON public.roster_change_requests
  FOR SELECT TO authenticated
  USING (public.team_roster_is_organizer(team_id) OR public.team_roster_is_captain(team_id));

CREATE OR REPLACE FUNCTION public.request_roster_change(p_team uuid, p_player uuid, p_kind text, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_champ uuid;
  v_active boolean;
  v_other text;
  v_id uuid;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF NOT public.team_roster_is_captain(p_team) THEN
    RAISE EXCEPTION 'Solo el capitán del equipo puede pedir cambios en la nómina' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('add', 'remove') THEN
    RAISE EXCEPTION 'Tipo de solicitud no válido' USING ERRCODE = '22023';
  END IF;
  IF NOT public.team_roster_locked(p_team) THEN
    RAISE EXCEPTION 'La nómina está abierta: puedes hacer el cambio directamente' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RAISE EXCEPTION 'El comentario es muy largo (máximo 300 caracteres)' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM player_profiles WHERE id = p_player) THEN
    RAISE EXCEPTION 'Jugador no encontrado' USING ERRCODE = 'P0002';
  END IF;
  SELECT championship_id INTO v_champ FROM teams WHERE id = p_team;
  v_active := EXISTS (SELECT 1 FROM team_players WHERE team_id = p_team AND player_id = p_player AND is_active);
  IF p_kind = 'remove' AND NOT v_active THEN
    RAISE EXCEPTION 'El jugador no está activo en el equipo' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'add' THEN
    IF v_active THEN
      RAISE EXCEPTION 'El jugador ya está en el equipo' USING ERRCODE = '22023';
    END IF;
    SELECT t2.name INTO v_other FROM team_players tp JOIN teams t2 ON t2.id = tp.team_id
     WHERE tp.player_id = p_player AND tp.is_active AND t2.championship_id = v_champ LIMIT 1;
    IF v_other IS NOT NULL THEN
      RAISE EXCEPTION 'El jugador ya está inscrito en % en este campeonato', v_other USING ERRCODE = '22023';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM roster_change_requests WHERE team_id = p_team AND player_id = p_player AND status = 'pending') THEN
    RAISE EXCEPTION 'Ya hay una solicitud pendiente para este jugador' USING ERRCODE = '22023';
  END IF;
  -- Freno contra abusos (no es un tope de altas): solicitudes pendientes por equipo
  IF (SELECT count(*) FROM roster_change_requests WHERE team_id = p_team AND status = 'pending') >= 40 THEN
    RAISE EXCEPTION 'Hay muchas solicitudes pendientes. Espera a que el organizador las revise.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO roster_change_requests (team_id, championship_id, player_id, kind, note, requested_by)
  VALUES (p_team, v_champ, p_player, p_kind, v_note, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_roster_change(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE r roster_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM roster_change_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_roster_is_captain(r.team_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya fue revisada' USING ERRCODE = '22023';
  END IF;
  UPDATE roster_change_requests SET status = 'cancelled', reviewed_at = now() WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_roster_change(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  r roster_change_requests%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  SELECT * INTO r FROM roster_change_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.team_roster_is_organizer(r.team_id) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya fue revisada' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
    RAISE EXCEPTION 'El comentario es muy largo (máximo 300 caracteres)' USING ERRCODE = '22023';
  END IF;
  IF p_approve THEN
    PERFORM public.roster_apply(r.team_id, r.player_id, r.kind = 'add');
  END IF;
  UPDATE roster_change_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note
   WHERE id = p_id;
END;
$$;

-- Pendientes para el organizador (campanita). Solo campeonatos que maneja.
CREATE OR REPLACE FUNCTION public.roster_requests_pending(p_limit int DEFAULT 50)
RETURNS TABLE (
  id uuid, kind text, note text, created_at timestamptz,
  team_id uuid, team_name text, championship_id uuid, championship_name text,
  player_id uuid, player_name text, requested_by_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT r.id, r.kind, r.note, r.created_at, t.id, t.name, c.id, c.name, pp.id, pp.full_name, pr.full_name
  FROM roster_change_requests r
  JOIN teams t ON t.id = r.team_id
  JOIN championships c ON c.id = r.championship_id
  JOIN player_profiles pp ON pp.id = r.player_id
  LEFT JOIN profiles pr ON pr.id = r.requested_by
  WHERE r.status = 'pending' AND auth.uid() IS NOT NULL
    AND public.can_manage_championship_payments(r.championship_id)
  ORDER BY r.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
$$;

CREATE OR REPLACE FUNCTION public.roster_requests_pending_count()
RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT count(*)::int FROM (
    SELECT 1 FROM roster_change_requests r
    WHERE r.status = 'pending' AND auth.uid() IS NOT NULL
      AND public.can_manage_championship_payments(r.championship_id)
    LIMIT 200
  ) x;
$$;

REVOKE ALL ON FUNCTION public.team_roster_state(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.roster_set_player(uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_championship_roster_close(uuid, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_roster_change(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_roster_change(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_roster_change(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.roster_requests_pending(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.roster_requests_pending_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_roster_state(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.roster_set_player(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_championship_roster_close(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_roster_change(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_roster_change(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_roster_change(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.roster_requests_pending(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.roster_requests_pending_count() TO authenticated;

NOTIFY pgrst, 'reload schema';
