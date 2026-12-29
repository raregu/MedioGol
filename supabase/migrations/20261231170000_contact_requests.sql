/*
  Solicitudes de contacto desde /planes ("¿Quieres una aplicación solo para ti?" y planes pagados).

  - contact_requests: privada. Solo el admin del sistema la lee; nadie escribe directo.
  - submit_contact_request: abierta a visitantes y usuarios. Valida largos y correo, ignora bots
    (campo trampa) y limita envíos por IP (3 por hora), por correo (3 por día) y en total (200 por día).
  - set_contact_request_status: el admin del sistema la marca como vista o cerrada.
  - El aviso sale en la campanita del admin del sistema (solicitudes con estado 'new').

  Idempotente.
*/

CREATE TABLE IF NOT EXISTS public.contact_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  interest text NOT NULL CHECK (interest IN ('custom_app', 'plan_liga', 'plan_asociacion', 'federacion', 'otro')),
  contact_name text NOT NULL CHECK (char_length(contact_name) BETWEEN 2 AND 120),
  organization text NOT NULL CHECK (char_length(organization) BETWEEN 2 AND 160),
  email text NOT NULL CHECK (char_length(email) BETWEEN 5 AND 200),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 30),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 3000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'closed')),
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  read_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_contact_requests_status ON public.contact_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contact_requests_ip ON public.contact_requests (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contact_requests_email ON public.contact_requests (lower(email), created_at DESC);

ALTER TABLE public.contact_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_requests FROM anon, authenticated;
GRANT SELECT ON public.contact_requests TO authenticated;

DROP POLICY IF EXISTS "Admin del sistema ve solicitudes de contacto" ON public.contact_requests;
CREATE POLICY "Admin del sistema ve solicitudes de contacto" ON public.contact_requests
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin_sistema'));

CREATE OR REPLACE FUNCTION public.submit_contact_request(
  p_interest text,
  p_contact_name text,
  p_organization text,
  p_email text,
  p_phone text,
  p_message text,
  p_website text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text := btrim(COALESCE(p_contact_name, ''));
  v_org text := btrim(COALESCE(p_organization, ''));
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_phone text := NULLIF(btrim(COALESCE(p_phone, '')), '');
  v_msg text := btrim(COALESCE(p_message, ''));
  v_ip text;
  v_hash text;
BEGIN
  -- Campo trampa: las personas no lo ven; si viene lleno es un bot. Se acepta sin guardar.
  IF NULLIF(btrim(COALESCE(p_website, '')), '') IS NOT NULL THEN
    RETURN;
  END IF;

  IF p_interest NOT IN ('custom_app', 'plan_liga', 'plan_asociacion', 'federacion', 'otro') THEN
    RAISE EXCEPTION 'Elige qué te interesa' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Escribe tu nombre' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_org) NOT BETWEEN 2 AND 160 THEN
    RAISE EXCEPTION 'Escribe el nombre de tu organización' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_email) > 200 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Revisa tu correo' USING ERRCODE = '22023';
  END IF;
  IF v_phone IS NOT NULL AND char_length(v_phone) > 30 THEN
    RAISE EXCEPTION 'Revisa tu teléfono' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_msg) NOT BETWEEN 10 AND 3000 THEN
    RAISE EXCEPTION 'Cuéntanos un poco más en el mensaje (mínimo 10 caracteres)' USING ERRCODE = '22023';
  END IF;

  -- IP del visitante (primer valor de x-forwarded-for), guardada solo como hash
  BEGIN
    v_ip := split_part(COALESCE(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1);
  EXCEPTION WHEN others THEN
    v_ip := '';
  END;
  v_hash := CASE WHEN btrim(v_ip) = '' THEN NULL ELSE md5('mg-contact:' || btrim(v_ip)) END;

  IF v_hash IS NOT NULL AND (SELECT count(*) FROM contact_requests
      WHERE ip_hash = v_hash AND created_at > now() - interval '1 hour') >= 3 THEN
    RAISE EXCEPTION 'Recibimos varios mensajes tuyos. Intenta de nuevo en una hora' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM contact_requests
      WHERE lower(email) = v_email AND created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'Ya recibimos tus mensajes de hoy. Te responderemos pronto' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM contact_requests WHERE created_at > now() - interval '24 hours') >= 200 THEN
    RAISE EXCEPTION 'No pudimos recibir tu mensaje ahora. Escríbenos a contacto@mediogol.cl' USING ERRCODE = '22023';
  END IF;

  INSERT INTO contact_requests (user_id, interest, contact_name, organization, email, phone, message, ip_hash)
  VALUES (auth.uid(), p_interest, v_name, v_org, v_email, v_phone, v_msg, v_hash);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_contact_request_status(p_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin_sistema') THEN
    RAISE EXCEPTION 'Solo el administrador del sistema' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('new', 'read', 'closed') THEN
    RAISE EXCEPTION 'Estado no válido' USING ERRCODE = '22023';
  END IF;
  UPDATE contact_requests
     SET status = p_status,
         read_at = CASE WHEN p_status = 'new' THEN NULL ELSE COALESCE(read_at, now()) END,
         read_by = CASE WHEN p_status = 'new' THEN NULL ELSE COALESCE(read_by, auth.uid()) END
   WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_contact_request(text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_contact_request_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_contact_request(text, text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_contact_request_status(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
