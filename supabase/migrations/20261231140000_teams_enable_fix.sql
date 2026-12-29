/*
  Equipos de una serie: arreglos.

  1. remove_championship_team fallaba cuando el capitán tenía un aviso de confirmación pendiente
     (championship_notifications apunta a la inscripción sin borrado en cascada). Ahora borra ese aviso.
  2. set_championship_team_enabled(equipo, habilitado): el administrador de la serie habilita o
     deshabilita un equipo a mano.
  3. Equipos deshabilitados solo porque su capitán aún no confirmaba: se habilitan. Un equipo deshabilitado
     ya no aparece al programar partidos; desde ahora la confirmación del capitán no lo bloquea.
     Se mantienen deshabilitados los que el capitán rechazó.

  Requiere 20261231130000_remove_championship_team.sql. Idempotente.
*/

CREATE OR REPLACE FUNCTION public.remove_championship_team(p_team uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_team teams%ROWTYPE;
  v_played int;
  v_pending int;
BEGIN
  SELECT * INTO v_team FROM teams WHERE id = p_team FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El equipo ya no existe' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL OR NOT public.can_manage_championship_payments(v_team.championship_id) THEN
    RAISE EXCEPTION 'Solo el administrador de la serie puede quitar equipos' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) FILTER (WHERE m.status IN ('finished', 'completed')),
         count(*) FILTER (WHERE m.status NOT IN ('finished', 'completed'))
    INTO v_played, v_pending
    FROM matches m
   WHERE m.championship_id = v_team.championship_id
     AND (m.home_team_id = p_team OR m.away_team_id = p_team);

  IF v_played > 0 THEN
    RAISE EXCEPTION '% ya jugó % partido(s) en esta serie. Quitarlo borraría esos resultados y cambiaría la tabla.', v_team.name, v_played
      USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM matches
   WHERE championship_id = v_team.championship_id
     AND (home_team_id = p_team OR away_team_id = p_team);

  IF v_team.base_team_id IS NOT NULL THEN
    -- Avisos de "confirma tu capitanía" de esa inscripción (no se borran en cascada)
    DELETE FROM championship_notifications
     WHERE team_registration_id IN (
       SELECT id FROM team_registrations
        WHERE championship_id = v_team.championship_id AND base_team_id = v_team.base_team_id);
    DELETE FROM team_registrations
     WHERE championship_id = v_team.championship_id AND base_team_id = v_team.base_team_id;
  END IF;

  DELETE FROM teams WHERE id = p_team;

  RETURN jsonb_build_object('removed', v_team.name, 'pending_matches_deleted', v_pending);
END;
$$;
REVOKE ALL ON FUNCTION public.remove_championship_team(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_championship_team(uuid) TO authenticated;


CREATE OR REPLACE FUNCTION public.set_championship_team_enabled(p_team uuid, p_enabled boolean)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_champ uuid;
BEGIN
  SELECT championship_id INTO v_champ FROM teams WHERE id = p_team;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El equipo ya no existe' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL OR NOT public.can_manage_championship_payments(v_champ) THEN
    RAISE EXCEPTION 'Solo el administrador de la serie puede habilitar equipos' USING ERRCODE = '42501';
  END IF;
  UPDATE teams SET is_enabled = COALESCE(p_enabled, true) WHERE id = p_team;
END;
$$;
REVOKE ALL ON FUNCTION public.set_championship_team_enabled(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_championship_team_enabled(uuid, boolean) TO authenticated;

-- Habilitar los que solo esperaban la confirmación del capitán (no los rechazados)
UPDATE public.teams t
   SET is_enabled = true
 WHERE NOT COALESCE(t.is_enabled, false)
   AND NOT COALESCE(t.captain_confirmed, false)
   AND NOT EXISTS (
     SELECT 1 FROM public.team_registrations r
      WHERE r.championship_id = t.championship_id AND r.base_team_id = t.base_team_id AND r.status = 'rejected');

NOTIFY pgrst, 'reload schema';
