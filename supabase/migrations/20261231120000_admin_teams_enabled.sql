/*
  Equipos agregados por el organizador quedan habilitados de inmediato.

  Antes, todo equipo registrado en una serie quedaba "deshabilitado" hasta que su capitán aceptaba,
  aunque lo agregara el propio administrador. Eso además lo ocultaba al programar partidos.

  1. Al insertar un equipo: si quien lo agrega administra la serie (admin del campeonato, de su liga o
     del sistema), queda habilitado. Si además el capitán es él mismo, queda confirmado (sin invitación).
     Si el capitán es otra persona, recibe igual la invitación para confirmar su rol, pero el equipo
     ya juega.
  2. La inscripción (team_registrations) queda confirmada cuando el administrador es el capitán.
  3. Equipos ya creados cuyo capitán es el administrador de la serie o de su liga: se habilitan y confirman.

  Idempotente.
*/

CREATE OR REPLACE FUNCTION public.trg_team_admin_enabled()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.can_manage_championship_payments(NEW.championship_id) THEN
    NEW.is_enabled := true;
    IF NEW.captain_id = auth.uid() AND NOT COALESCE(NEW.captain_confirmed, false) THEN
      NEW.captain_confirmed := true;
      NEW.captain_confirmed_at := now();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS teams_admin_enabled ON public.teams;
CREATE TRIGGER teams_admin_enabled
  BEFORE INSERT ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.trg_team_admin_enabled();

CREATE OR REPLACE FUNCTION public.trg_registration_admin_confirmed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.captain_id = auth.uid() AND NEW.status = 'pending'
     AND public.can_manage_championship_payments(NEW.championship_id) THEN
    NEW.status := 'confirmed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS team_registrations_admin_confirmed ON public.team_registrations;
CREATE TRIGGER team_registrations_admin_confirmed
  BEFORE INSERT ON public.team_registrations
  FOR EACH ROW EXECUTE FUNCTION public.trg_registration_admin_confirmed();

-- Equipos ya creados: el capitán es quien administra la serie o su liga
WITH fixed AS (
  UPDATE public.teams t
     SET is_enabled = true,
         captain_confirmed = true,
         captain_confirmed_at = COALESCE(t.captain_confirmed_at, now())
    FROM public.championships c
    LEFT JOIN public.leagues l ON l.id = c.league_id
   WHERE c.id = t.championship_id
     AND t.captain_id IS NOT NULL
     AND (t.captain_id = c.admin_id OR t.captain_id = l.admin_id)
     AND (NOT COALESCE(t.is_enabled, false) OR NOT COALESCE(t.captain_confirmed, false))
  RETURNING t.id, t.championship_id, t.base_team_id, t.captain_id
), regs AS (
  UPDATE public.team_registrations r
     SET status = 'confirmed'
    FROM fixed f
   WHERE r.championship_id = f.championship_id AND r.base_team_id = f.base_team_id
     AND r.captain_id = f.captain_id AND r.status = 'pending'
  RETURNING r.id
)
UPDATE public.messages m
   SET action_taken = true, action_taken_at = now(), is_read = true
  FROM fixed f
 WHERE m.team_id = f.id AND m.to_user_id = f.captain_id
   AND m.message_type = 'captain_invitation' AND m.action_taken = false;
