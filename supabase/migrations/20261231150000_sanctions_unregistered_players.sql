/*
  Sanciones a jugadores sin cuenta en MedioGol.

  Muchas ligas publican listas de suspendidos con jugadores que no tienen cuenta. Antes una sanción
  exigía player_id (perfil de jugador con cuenta).

  - player_id deja de ser obligatorio; player_name guarda el nombre cuando no hay cuenta.
    Toda sanción debe tener uno de los dos.
  - team_id: equipo de la serie al que pertenece el jugador (opcional).
  - rounds_served: fechas ya cumplidas de la suspensión (se muestran "faltan N").

  Idempotente.
*/

ALTER TABLE public.sanctions ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE public.sanctions ADD COLUMN IF NOT EXISTS player_name text;
ALTER TABLE public.sanctions ADD COLUMN IF NOT EXISTS team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL;
ALTER TABLE public.sanctions ADD COLUMN IF NOT EXISTS rounds_served integer NOT NULL DEFAULT 0;

ALTER TABLE public.sanctions DROP CONSTRAINT IF EXISTS sanctions_player_present;
ALTER TABLE public.sanctions ADD CONSTRAINT sanctions_player_present
  CHECK (player_id IS NOT NULL OR char_length(btrim(COALESCE(player_name, ''))) BETWEEN 2 AND 120);
ALTER TABLE public.sanctions DROP CONSTRAINT IF EXISTS sanctions_rounds_served_valid;
ALTER TABLE public.sanctions ADD CONSTRAINT sanctions_rounds_served_valid
  CHECK (rounds_served >= 0 AND rounds_served <= 200);

CREATE INDEX IF NOT EXISTS idx_sanctions_championship ON public.sanctions (championship_id, created_at DESC);

NOTIFY pgrst, 'reload schema';
