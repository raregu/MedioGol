import { supabase } from '../lib/supabase';

/** Fotos y videos de un partido (migración 20261130120000_match_media.sql). */
export type MediaProvider = 'youtube' | 'instagram' | 'facebook' | 'tiktok';

export interface MediaItem {
  id: string;
  kind: 'photo' | 'video';
  path: string | null;
  thumb: string | null;
  w: number | null;
  h: number | null;
  provider: MediaProvider | null;
  ext_id: string | null;
  url: string | null;
  caption: string | null;
  created_at: string;
  by: string | null;
  mine: boolean;
  championship_id?: string;
  match_id?: string | null;
  playoff_match_id?: string | null;
}

export interface MediaList {
  items: MediaItem[];
  can_upload: boolean;
  can_moderate: boolean;
  limit: number;
}

/** Un partido: de fase regular (matchId) o una pierna de playoffs (playoffId). */
export interface MediaTarget {
  matchId?: string | null;
  playoffId?: string | null;
}

export interface MediaPreview {
  n: number;
  thumbs: string[];
}

export const MEDIA_BUCKET = 'match-media';
export const MEDIA_LIMIT = 40;
export const MEDIA_PER_BATCH = 10;

export const PROVIDER_LABEL: Record<MediaProvider, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
};

export const mediaUrl = (path: string) => supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;

const rpcTarget = (t: MediaTarget) => ({ p_match: t.matchId ?? null, p_playoff: t.playoffId ?? null });

export const isMediaMissing = (err: unknown) => {
  const e = err as { code?: string } | null;
  return e?.code === 'PGRST202' || e?.code === '42883' || e?.code === '42P01';
};

export const mediaErrorText = (err: unknown, fallback: string) => {
  const e = err as { code?: string; message?: string; statusCode?: string } | null;
  if (!e) return fallback;
  if (isMediaMissing(e)) return 'Las fotos de partidos aún no están activadas.';
  if (e.code === '42501' || e.code === '22023' || e.code === 'P0002') return e.message && e.message !== 'No autorizado' ? e.message : 'No tienes permiso para esta acción.';
  if (e.statusCode === '413' || /exceeded the maximum allowed size/i.test(e.message || '')) return 'La foto es demasiado grande.';
  return fallback;
};

// ---------- Videos ----------

export interface ParsedVideo {
  provider: MediaProvider;
  ext_id: string;
  url: string;
}

/** Misma regla que media_parse_video en la base: solo links de video de estas cuatro redes. */
export const parseVideoUrl = (raw: string): ParsedVideo | null => {
  const u = raw.trim();
  if (!u || u.length > 500 || /\s/.test(u)) return null;
  let m = u.match(/^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/);
  if (m) return { provider: 'youtube', ext_id: m[1], url: `https://www.youtube.com/watch?v=${m[1]}` };
  m = u.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reels?|tv)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#].*)?$/);
  if (m) {
    const id = `${m[1] === 'p' ? 'p' : m[1] === 'tv' ? 'tv' : 'reel'}/${m[2]}`;
    return { provider: 'instagram', ext_id: id, url: `https://www.instagram.com/${id}/` };
  }
  m = u.match(/^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([A-Za-z0-9_.]{1,40})\/video\/([0-9]{8,25})(?:[/?#].*)?$/);
  if (m) return { provider: 'tiktok', ext_id: m[2], url: `https://www.tiktok.com/@${m[1]}/video/${m[2]}` };
  m = u.match(/^(?:https?:\/\/)?(?:www\.|m\.|web\.)?facebook\.com\/([A-Za-z0-9_./?=&%-]{3,})$/);
  if (m && /(videos\/|watch|reel\/|share\/v\/|share\/r\/|story\.php)/.test(m[1])) {
    return { provider: 'facebook', ext_id: '', url: `https://www.facebook.com/${m[1]}` };
  }
  m = u.match(/^(?:https?:\/\/)?fb\.watch\/([A-Za-z0-9_-]{4,40})\/?$/);
  if (m) return { provider: 'facebook', ext_id: '', url: `https://fb.watch/${m[1]}/` };
  return null;
};

/** Reproductor embebido de cada red (sin cookies cuando la red lo permite). */
export const embedUrl = (it: Pick<MediaItem, 'provider' | 'ext_id' | 'url'>): string | null => {
  switch (it.provider) {
    case 'youtube':
      return `https://www.youtube-nocookie.com/embed/${it.ext_id}?rel=0&playsinline=1`;
    case 'instagram':
      return `https://www.instagram.com/${it.ext_id}/embed/`;
    case 'tiktok':
      return `https://www.tiktok.com/embed/v2/${it.ext_id}`;
    case 'facebook':
      return it.url ? `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(it.url)}&show_text=false` : null;
    default:
      return null;
  }
};

/** Miniatura: foto propia, portada de YouTube o null (las otras redes no dan portada pública). */
export const thumbOf = (it: Pick<MediaItem, 'kind' | 'thumb' | 'provider' | 'ext_id'>): string | null => {
  if (it.kind === 'photo' && it.thumb) return mediaUrl(it.thumb);
  if (it.provider === 'youtube' && it.ext_id) return `https://i.ytimg.com/vi/${it.ext_id}/hqdefault.jpg`;
  return null;
};

/** Miniatura desde media_preview: ruta de storage o "proveedor:id". */
export const previewThumb = (t: string): { src: string | null; provider: MediaProvider | null } => {
  const m = t.match(/^(youtube|instagram|facebook|tiktok):(.+)$/);
  if (!m) return { src: mediaUrl(t), provider: null };
  const provider = m[1] as MediaProvider;
  return { src: provider === 'youtube' ? `https://i.ytimg.com/vi/${m[2]}/hqdefault.jpg` : null, provider };
};

/** Aviso entre componentes: cambió la galería de un partido (para refrescar contadores). */
export const MEDIA_EVENT = 'mg:media-changed';
export const notifyMediaChanged = (id: string) => window.dispatchEvent(new CustomEvent(MEDIA_EVENT, { detail: id }));

// ---------- Fotos: compresión en el celular ----------

const FULL_MAX = 1600;
const THUMB_MAX = 400;

const toBlob = (canvas: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));

const loadBitmap = async (file: File): Promise<ImageBitmap | HTMLImageElement> => {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      /* sigue con <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};

const draw = (src: ImageBitmap | HTMLImageElement | HTMLCanvasElement, max: number) => {
  const w0 = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const h0 = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const k = Math.min(1, max / Math.max(w0, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w0 * k));
  canvas.height = Math.max(1, Math.round(h0 * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
};

/** WebP si el navegador lo sabe escribir (Safari no siempre): si no, JPEG. */
const encode = async (canvas: HTMLCanvasElement, q: number) => {
  const webp = await toBlob(canvas, 'image/webp', q);
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp' as const };
  const jpg = await toBlob(canvas, 'image/jpeg', q);
  if (!jpg) throw new Error('encode');
  return { blob: jpg, ext: 'jpg' as const };
};

export interface CompressedPhoto {
  full: Blob;
  thumb: Blob;
  ext: 'webp' | 'jpg';
  w: number;
  h: number;
}

export const compressPhoto = async (file: File): Promise<CompressedPhoto> => {
  const bmp = await loadBitmap(file);
  try {
    const big = draw(bmp, FULL_MAX);
    const full = await encode(big, 0.8);
    const small = draw(big, THUMB_MAX);
    const thumbBlob = await toBlob(small, full.ext === 'webp' ? 'image/webp' : 'image/jpeg', 0.7);
    if (!thumbBlob) throw new Error('encode');
    return { full: full.blob, thumb: thumbBlob, ext: full.ext, w: big.width, h: big.height };
  } finally {
    if ('close' in bmp) bmp.close();
  }
};

const randomKey = () => {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join('');
};

// ---------- Llamadas ----------

export const fetchMedia = async (t: MediaTarget): Promise<MediaList> => {
  const { data, error } = await supabase.rpc('media_list', rpcTarget(t));
  if (error) throw error;
  return data as MediaList;
};

/** Sube una foto ya comprimida (y su miniatura). Devuelve el ítem para media_add. */
export const uploadPhoto = async (t: MediaTarget, p: CompressedPhoto) => {
  const dir = t.matchId ? `m/${t.matchId}` : `p/${t.playoffId}`;
  const key = randomKey();
  const path = `${dir}/${key}.${p.ext}`;
  const thumb = `${dir}/${key}_t.${p.ext}`;
  const type = p.ext === 'webp' ? 'image/webp' : 'image/jpeg';
  const opts = { contentType: type, cacheControl: '31536000', upsert: false };
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  const a = await bucket.upload(path, p.full, opts);
  if (a.error) throw a.error;
  const b = await bucket.upload(thumb, p.thumb, opts);
  if (b.error) {
    await bucket.remove([path]);
    throw b.error;
  }
  return { kind: 'photo' as const, path, thumb, w: p.w, h: p.h };
};

export type NewMedia =
  | { kind: 'photo'; path: string; thumb: string; w: number; h: number; caption?: string }
  | { kind: 'video'; url: string; caption?: string };

export const addMedia = async (t: MediaTarget, items: NewMedia[]): Promise<MediaItem[]> => {
  const { data, error } = await supabase.rpc('media_add', { ...rpcTarget(t), p_items: items });
  if (error) throw error;
  return (data as MediaItem[]) || [];
};

export const deleteMedia = async (it: MediaItem) => {
  const paths = [it.path, it.thumb].filter((p): p is string => !!p);
  if (paths.length) {
    // Primero los archivos (la política de storage revisa la fila); si falla, no se borra nada
    const { error } = await supabase.storage.from(MEDIA_BUCKET).remove(paths);
    if (error) throw error;
  }
  const { error } = await supabase.rpc('media_delete', { p_id: it.id });
  if (error) throw error;
};

export const setMediaCaption = async (id: string, caption: string) => {
  const { error } = await supabase.rpc('media_set_caption', { p_id: id, p_caption: caption });
  if (error) throw error;
};
