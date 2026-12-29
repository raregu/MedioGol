/*
  El administrador de una serie puede quitar un equipo.

  remove_championship_team(equipo):
  - Solo quien administra la serie (campeonato, su liga o sistema).
  - Si el equipo ya jugó partidos, no se quita: borrar el equipo borraría esos resultados y cambiaría la
    tabla de los rivales. Se informa cuántos jugó.
  - Si no jugó: se borran sus partidos por jugar, su inscripción en la serie y el equipo (plantel de la
    serie, cobros y demás se borran en cascada). El club y sus jugadores no se tocan.

  Idempotente.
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
    DELETE FROM team_registrations
     WHERE championship_id = v_team.championship_id AND base_team_id = v_team.base_team_id;
  END IF;

  DELETE FROM teams WHERE id = p_team;

  RETURN jsonb_build_object('removed', v_team.name, 'pending_matches_deleted', v_pending);
END;
$$;
REVOKE ALL ON FUNCTION public.remove_championship_team(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_championship_team(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
