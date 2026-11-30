-- =====================================================================
-- Fotos y videos de los partidos (fase regular y llaves de playoffs)
--
-- · Fotos: el celular las comprime antes de subir (WebP/JPEG ~300 KB + miniatura ~40 KB)
--   al bucket público "match-media". Ruta: m/<match_id>/<clave>.webp o p/<playoff_id>/<clave>.webp
--   (la miniatura es <clave>_t.webp).
-- · Videos: solo links de YouTube, Instagram, Facebook o TikTok (se ven embebidos, sin costo de tráfico).
-- · Suben: organizador de la serie/liga y capitanes de los dos equipos del partido.
--   Borran: quien subió y el organizador.
-- · Sin acceso directo a la tabla: todo pasa por funciones SECURITY DEFINER.
-- · Límites: 40 por partido, 10 por envío, 100 por persona al día.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.match_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  championship_id uuid NOT NULL REFERENCES public.championships(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE,
  playoff_match_id uuid REFERENCES public.playoff_matches(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('photo', 'video')),
  storage_path text,
  thumb_path text,
  width smallint,
  height smallint,
  provider text CHECK (provider IN ('youtube', 'instagram', 'facebook', 'tiktok')),
  ext_id text,
  url text,
  caption text CHECK (caption IS NULL OR char_length(caption) <= 140),
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_media_one_target CHECK ((match_id IS NULL) <> (playoff_match_id IS NULL)),
  CONSTRAINT match_media_shape CHECK (
    (kind = 'photo' AND storage_path IS NOT NULL AND thumb_path IS NOT NULL AND provider IS NULL)
    OR (kind = 'video' AND provider IS NOT NULL AND ext_id IS NOT NULL AND url IS NOT NULL AND storage_path IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS match_media_match_idx ON public.match_media (match_id, created_at DESC) WHERE match_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS match_media_playoff_idx ON public.match_media (playoff_match_id, created_at DESC) WHERE playoff_match_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS match_media_champ_idx ON public.match_media (championship_id, created_at DESC);
CREATE INDEX IF NOT EXISTS match_media_user_idx ON public.match_media (uploaded_by, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS match_media_path_idx ON public.match_media (storage_path) WHERE storage_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS match_media_thumb_idx ON public.match_media (thumb_path) WHERE thumb_path IS NOT NULL;

ALTER TABLE public.match_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_media FROM anon, authenticated;

-- ---------- Permisos ----------

-- Serie a la que pertenece el partido (o NULL si no existe)
CREATE OR REPLACE FUNCTION public.media_championship(p_match uuid, p_playoff uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE
    WHEN p_match IS NOT NULL AND p_playoff IS NULL THEN (SELECT championship_id FROM matches WHERE id = p_match)
    WHEN p_playoff IS NOT NULL AND p_match IS NULL THEN (SELECT championship_id FROM playoff_matches WHERE id = p_playoff)
  END;
$$;

-- Organizador de la serie (o de su liga) o capitán de uno de los dos equipos
CREATE OR REPLACE FUNCTION public.media_can_upload(p_match uuid, p_playoff uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    COALESCE(public.can_manage_championship_payments(public.media_championship(p_match, p_playoff)), false)
    OR (p_match IS NOT NULL AND p_playoff IS NULL AND EXISTS (
      SELECT 1 FROM matches m
      WHERE m.id = p_match AND (public.is_team_captain(m.home_team_id) OR public.is_team_captain(m.away_team_id))
    ))
    OR (p_playoff IS NOT NULL AND p_match IS NULL AND EXISTS (
      SELECT 1 FROM playoff_matches pm
      JOIN base_teams b ON b.id IN (pm.team1_id, pm.team2_id)
      WHERE pm.id = p_playoff
        AND (b.owner_id = auth.uid() OR EXISTS (
          SELECT 1 FROM teams t WHERE t.base_team_id = b.id AND t.championship_id = pm.championship_id AND public.is_team_captain(t.id)
        ))
    ))
  );
$$;

-- Ruta válida de una foto: m|p / uuid / clave(_t).webp|jpg
CREATE OR REPLACE FUNCTION public.media_path_target(p_name text, OUT is_match boolean, OUT target uuid)
LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE v text[];
BEGIN
  v := regexp_match(COALESCE(p_name, ''), '^([mp])/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-z]{10,40}(_t)?\.(webp|jpg)$');
  IF v IS NULL THEN RETURN; END IF;
  is_match := v[1] = 'm';
  target := v[2]::uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.media_can_upload_path(p_name text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.media_path_target(p_name);
  IF r.target IS NULL THEN RETURN false; END IF;
  IF r.is_match THEN RETURN public.media_can_upload(r.target, NULL); END IF;
  RETURN public.media_can_upload(NULL, r.target);
END;
$$;

-- Borrar un archivo: quien lo subió o el organizador (la fila todavía existe cuando se borra el archivo)
CREATE OR REPLACE FUNCTION public.media_can_delete_object(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM match_media x
    WHERE (x.storage_path = p_name OR x.thumb_path = p_name)
      AND (x.uploaded_by = auth.uid() OR public.can_manage_championship_payments(x.championship_id))
  );
$$;

-- ¿El archivo ya quedó registrado en una galería? (si no, es un resto de una subida fallida)
CREATE OR REPLACE FUNCTION public.media_is_registered(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM match_media x WHERE x.storage_path = p_name OR x.thumb_path = p_name);
$$;

REVOKE ALL ON FUNCTION public.media_is_registered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.media_is_registered(text) TO authenticated;
REVOKE ALL ON FUNCTION public.media_championship(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.media_can_upload(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.media_can_upload_path(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.media_can_delete_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.media_can_upload_path(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.media_can_delete_object(text) TO authenticated;

-- ---------- Bucket ----------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('match-media', 'match-media', true, 3145728, ARRAY['image/webp', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 3145728, allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

-- Bucket público: se lee por URL pública (con caché de CDN); no se puede listar.
DROP POLICY IF EXISTS "Fotos de partidos: subir" ON storage.objects;
CREATE POLICY "Fotos de partidos: subir" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'match-media' AND public.media_can_upload_path(name));
-- Storage exige poder "ver" la fila para borrarla: solo lo que uno mismo puede borrar
DROP POLICY IF EXISTS "Fotos de partidos: ver lo propio" ON storage.objects;
CREATE POLICY "Fotos de partidos: ver lo propio" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'match-media' AND (owner_id = (auth.uid())::text OR public.media_can_delete_object(name)));
DROP POLICY IF EXISTS "Fotos de partidos: borrar" ON storage.objects;
CREATE POLICY "Fotos de partidos: borrar" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'match-media' AND (
    public.media_can_delete_object(name)
    -- quien subió puede limpiar sus archivos que no alcanzaron a registrarse
    OR (owner_id = (auth.uid())::text AND NOT public.media_is_registered(name))
  ));

-- ---------- Videos: reconoce el link ----------
-- Devuelve provider, ext_id y url normalizada; NULL si no es un link aceptado.
CREATE OR REPLACE FUNCTION public.media_parse_video(p_url text, OUT provider text, OUT ext_id text, OUT url text)
LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE u text := btrim(COALESCE(p_url, '')); v text[];
BEGIN
  IF u = '' OR char_length(u) > 500 OR u ~ '\s' THEN RETURN; END IF;
  v := regexp_match(u, '^(?:https?://)?(?:www\.|m\.|music\.)?(?:youtube\.com/(?:watch\?(?:[^#]*&)?v=|shorts/|live/|embed/)|youtu\.be/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$');
  IF v IS NOT NULL THEN
    provider := 'youtube'; ext_id := v[1]; url := 'https://www.youtube.com/watch?v=' || v[1]; RETURN;
  END IF;
  v := regexp_match(u, '^(?:https?://)?(?:www\.)?instagram\.com/(?:[A-Za-z0-9_.]+/)?(p|reels?|tv)/([A-Za-z0-9_-]{5,40})/?(?:[?#].*)?$');
  IF v IS NOT NULL THEN
    provider := 'instagram';
    ext_id := (CASE WHEN v[1] = 'p' THEN 'p' WHEN v[1] = 'tv' THEN 'tv' ELSE 'reel' END) || '/' || v[2];
    url := 'https://www.instagram.com/' || ext_id || '/'; RETURN;
  END IF;
  v := regexp_match(u, '^(?:https?://)?(?:www\.|m\.)?tiktok\.com/@([A-Za-z0-9_.]{1,40})/video/([0-9]{8,25})(?:[/?#].*)?$');
  IF v IS NOT NULL THEN
    provider := 'tiktok'; ext_id := v[2]; url := 'https://www.tiktok.com/@' || v[1] || '/video/' || v[2]; RETURN;
  END IF;
  v := regexp_match(u, '^(?:https?://)?(?:www\.|m\.|web\.)?facebook\.com/([A-Za-z0-9_./?=&%-]{3,})$');
  IF v IS NOT NULL AND v[1] ~ '(videos/|watch|reel/|share/v/|share/r/|story\.php)' THEN
    provider := 'facebook'; url := 'https://www.facebook.com/' || v[1]; ext_id := md5(url); RETURN;
  END IF;
  v := regexp_match(u, '^(?:https?://)?fb\.watch/([A-Za-z0-9_-]{4,40})/?$');
  IF v IS NOT NULL THEN
    provider := 'facebook'; url := 'https://fb.watch/' || v[1] || '/'; ext_id := md5(url); RETURN;
  END IF;
END;
$$;

-- ---------- Lectura (pública) ----------
CREATE OR REPLACE FUNCTION public.media_item_json(x public.match_media)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', x.id, 'kind', x.kind, 'path', x.storage_path, 'thumb', x.thumb_path,
    'w', x.width, 'h', x.height, 'provider', x.provider, 'ext_id', x.ext_id, 'url', x.url,
    'caption', x.caption, 'created_at', x.created_at,
    'by', (SELECT split_part(btrim(p.full_name), ' ', 1) FROM profiles p WHERE p.id = x.uploaded_by),
    'mine', auth.uid() IS NOT NULL AND x.uploaded_by = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.media_item_json(public.match_media) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.media_list(p_match uuid DEFAULT NULL, p_playoff uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_champ uuid := public.media_championship(p_match, p_playoff);
BEGIN
  IF v_champ IS NULL THEN RAISE EXCEPTION 'Partido no encontrado' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object(
    'items', COALESCE((
      SELECT jsonb_agg(public.media_item_json(x) ORDER BY x.created_at DESC)
      FROM match_media x
      WHERE (p_match IS NOT NULL AND x.match_id = p_match) OR (p_playoff IS NOT NULL AND x.playoff_match_id = p_playoff)
    ), '[]'::jsonb),
    'can_upload', public.media_can_upload(p_match, p_playoff),
    'can_moderate', auth.uid() IS NOT NULL AND public.can_manage_championship_payments(v_champ),
    'limit', 40
  );
END;
$$;

-- Resumen para las tarjetas: cuántas hay y las 3 primeras miniaturas, por partido.
CREATE OR REPLACE FUNCTION public.media_preview(p_matches uuid[] DEFAULT '{}', p_playoffs uuid[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF COALESCE(cardinality(p_matches), 0) + COALESCE(cardinality(p_playoffs), 0) > 400 THEN
    RAISE EXCEPTION 'Demasiados partidos' USING ERRCODE = '22023';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', g.id, 'n', g.n, 'thumbs', g.thumbs))
    FROM (
      SELECT COALESCE(x.match_id, x.playoff_match_id) AS id,
             count(*) AS n,
             (array_agg(CASE WHEN x.kind = 'photo' THEN x.thumb_path ELSE x.provider || ':' || x.ext_id END ORDER BY x.created_at DESC))[1:3] AS thumbs
      FROM match_media x
      WHERE x.match_id = ANY (COALESCE(p_matches, '{}')) OR x.playoff_match_id = ANY (COALESCE(p_playoffs, '{}'))
      GROUP BY 1
    ) g
  ), '[]'::jsonb);
END;
$$;

-- Lo último subido en un grupo de series (portada de la liga)
CREATE OR REPLACE FUNCTION public.media_recent(p_championships uuid[], p_limit int DEFAULT 12)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF COALESCE(cardinality(p_championships), 0) > 60 THEN RAISE EXCEPTION 'Demasiadas series' USING ERRCODE = '22023'; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(public.media_item_json(x) || jsonb_build_object(
             'championship_id', x.championship_id, 'match_id', x.match_id, 'playoff_match_id', x.playoff_match_id
           ) ORDER BY x.created_at DESC)
    FROM (
      SELECT * FROM match_media
      WHERE championship_id = ANY (p_championships)
      ORDER BY created_at DESC
      LIMIT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 24)
    ) x
  ), '[]'::jsonb);
END;
$$;

-- ---------- Escritura ----------
-- p_items: [{ "kind":"photo", "path":"m/<id>/<k>.webp", "thumb":"m/<id>/<k>_t.webp", "w":1600, "h":1200, "caption":"…" }
--          | { "kind":"video", "url":"https://youtu.be/…", "caption":"…" }]
CREATE OR REPLACE FUNCTION public.media_add(p_match uuid, p_playoff uuid, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_champ uuid := public.media_championship(p_match, p_playoff);
  v_prefix text;
  v_count int;
  v_new int;
  e jsonb;
  v record;
  r record;
  v_caption text;
  v_out jsonb := '[]'::jsonb;
  v_row match_media;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Inicia sesión para subir' USING ERRCODE = '42501'; END IF;
  IF v_champ IS NULL THEN RAISE EXCEPTION 'Partido no encontrado' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.media_can_upload(p_match, p_playoff) THEN
    RAISE EXCEPTION 'Solo el organizador y los capitanes de estos equipos pueden subir fotos y videos' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No hay nada para subir' USING ERRCODE = '22023';
  END IF;
  v_new := jsonb_array_length(p_items);
  IF v_new > 10 THEN RAISE EXCEPTION 'Máximo 10 por envío' USING ERRCODE = '22023'; END IF;

  -- Serializa las cargas al mismo partido para que el tope no se pase con envíos simultáneos
  PERFORM pg_advisory_xact_lock(hashtextextended('match_media:' || COALESCE(p_match, p_playoff)::text, 0));
  SELECT count(*) INTO v_count FROM match_media WHERE match_id = p_match OR playoff_match_id = p_playoff;
  IF v_count + v_new > 40 THEN
    RAISE EXCEPTION 'Este partido ya tiene % de 40 fotos y videos', v_count USING ERRCODE = '22023';
  END IF;
  SELECT count(*) INTO v_count FROM match_media WHERE uploaded_by = auth.uid() AND created_at > now() - interval '1 day';
  IF v_count + v_new > 100 THEN
    RAISE EXCEPTION 'Llegaste al máximo de 100 subidas por día' USING ERRCODE = '22023';
  END IF;

  v_prefix := CASE WHEN p_match IS NOT NULL THEN 'm/' || p_match ELSE 'p/' || p_playoff END || '/';

  FOR e IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_caption := NULLIF(left(btrim(regexp_replace(COALESCE(e->>'caption', ''), '\s+', ' ', 'g')), 140), '');
    IF e->>'kind' = 'photo' THEN
      SELECT * INTO r FROM public.media_path_target(e->>'path');
      IF r.target IS NULL OR left(e->>'path', length(v_prefix)) <> v_prefix
         OR e->>'thumb' IS DISTINCT FROM regexp_replace(e->>'path', '\.(webp|jpg)$', '_t.\1')
         OR (e->>'path') ~ '_t\.(webp|jpg)$' THEN
        RAISE EXCEPTION 'Foto inválida' USING ERRCODE = '22023';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'match-media' AND o.name = e->>'path')
         OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'match-media' AND o.name = e->>'thumb') THEN
        RAISE EXCEPTION 'La foto no terminó de subir. Intenta de nuevo.' USING ERRCODE = '22023';
      END IF;
      INSERT INTO match_media (championship_id, match_id, playoff_match_id, kind, storage_path, thumb_path, width, height, caption, uploaded_by)
      VALUES (v_champ, p_match, p_playoff, 'photo', e->>'path', e->>'thumb',
              LEAST(GREATEST(COALESCE((e->>'w')::int, 0), 0), 10000), LEAST(GREATEST(COALESCE((e->>'h')::int, 0), 0), 10000),
              v_caption, auth.uid())
      ON CONFLICT DO NOTHING
      RETURNING * INTO v_row;
    ELSIF e->>'kind' = 'video' THEN
      SELECT * INTO v FROM public.media_parse_video(e->>'url');
      IF v.provider IS NULL THEN
        RAISE EXCEPTION 'Ese link no es de un video de YouTube, Instagram, Facebook o TikTok' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM match_media WHERE (match_id = p_match OR playoff_match_id = p_playoff) AND provider = v.provider AND ext_id = v.ext_id) THEN
        RAISE EXCEPTION 'Ese video ya está en este partido' USING ERRCODE = '22023';
      END IF;
      INSERT INTO match_media (championship_id, match_id, playoff_match_id, kind, provider, ext_id, url, caption, uploaded_by)
      VALUES (v_champ, p_match, p_playoff, 'video', v.provider, v.ext_id, v.url, v_caption, auth.uid())
      RETURNING * INTO v_row;
    ELSE
      RAISE EXCEPTION 'Tipo inválido' USING ERRCODE = '22023';
    END IF;
    IF v_row.id IS NOT NULL THEN v_out := v_out || jsonb_build_array(public.media_item_json(v_row)); END IF;
    v_row := NULL;
  END LOOP;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.media_set_caption(p_id uuid, p_caption text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE match_media x
     SET caption = NULLIF(left(btrim(regexp_replace(COALESCE(p_caption, ''), '\s+', ' ', 'g')), 140), '')
   WHERE x.id = p_id
     AND auth.uid() IS NOT NULL
     AND (x.uploaded_by = auth.uid() OR public.can_manage_championship_payments(x.championship_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
END;
$$;

-- Borra la fila (los archivos se borran antes desde el cliente con la política de storage)
CREATE OR REPLACE FUNCTION public.media_delete(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  DELETE FROM match_media x
   WHERE x.id = p_id
     AND auth.uid() IS NOT NULL
     AND (x.uploaded_by = auth.uid() OR public.can_manage_championship_payments(x.championship_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.media_list(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.media_preview(uuid[], uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.media_recent(uuid[], int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.media_add(uuid, uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.media_set_caption(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.media_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.media_list(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.media_preview(uuid[], uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.media_recent(uuid[], int) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.media_add(uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.media_set_caption(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.media_delete(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
