import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, ExternalLink, Image as ImageIcon, Link2, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Thumb } from './MediaThumb';
import { useAuth } from '../../contexts/AuthContext';
import {
  MEDIA_PER_BATCH,
  MediaItem,
  MediaList,
  MediaTarget,
  NewMedia,
  PROVIDER_LABEL,
  addMedia,
  compressPhoto,
  deleteMedia,
  embedUrl,
  fetchMedia,
  mediaErrorText,
  mediaUrl,
  notifyMediaChanged,
  parseVideoUrl,
  setMediaCaption,
  uploadPhoto,
  MEDIA_BUCKET,
} from '../../utils/matchMedia';
import { supabase } from '../../lib/supabase';

interface Props extends MediaTarget {
  /** "Semifinal · Vuelta" */
  title: string;
  /** "Unión Ferroviario 2 – 2 Dep. Lautaro" */
  subtitle?: string;
  /** Abre con el formulario de subida desplegado. */
  startUpload?: boolean;
  onClose: () => void;
}

const btn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-mg-md font-extrabold text-sm disabled:opacity-50';
const primary = `${btn} bg-mg-pitch text-mg-on-pitch`;
const secondary = `${btn} border border-mg-line-strong bg-mg-surface text-mg-ink`;

interface Picked {
  file: File;
  preview: string;
}

/** Galería de fotos y videos de un partido, con subida para organizador y capitanes. */
export const MatchMediaModal = ({ matchId, playoffId, title, subtitle, startUpload = false, onClose }: Props) => {
  const { user } = useAuth();
  const target: MediaTarget = { matchId, playoffId };
  const targetId = (matchId || playoffId)!;
  const [data, setData] = useState<MediaList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      setData(await fetchMedia({ matchId, playoffId }));
    } catch (e) {
      setLoadError(mediaErrorText(e, 'No pudimos cargar las fotos. Intenta de nuevo.'));
    }
  }, [matchId, playoffId]);

  useEffect(() => {
    load();
  }, [load]);

  // Bloquea el scroll de la página y cierra con Esc
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open === null && !uploading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, open, uploading]);

  const items = data?.items ?? [];
  const remaining = Math.max(0, (data?.limit ?? 40) - items.length);

  const changed = (next: MediaItem[]) => {
    setData((d) => (d ? { ...d, items: next } : d));
    notifyMediaChanged(targetId);
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center sm:p-4 z-[70] font-sans text-mg-ink" role="dialog" aria-modal="true" aria-labelledby="media-title">
      <div className="bg-mg-surface w-full sm:max-w-3xl max-h-[95vh] rounded-t-mg-lg sm:rounded-mg-lg overflow-hidden flex flex-col">
        <header className="flex items-center gap-3 px-4 py-3 bg-emerald-950 text-white">
          <Camera className="h-5 w-5 text-amber-400 flex-shrink-0" aria-hidden="true" />
          <div className="flex-1 min-w-0">
            <h2 id="media-title" className="font-black leading-tight truncate">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-emerald-100 truncate">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={uploading} className="p-2 -mr-2 rounded-full hover:bg-white/10 disabled:opacity-50" aria-label="Cerrar">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="overflow-y-auto p-4 space-y-4">
          {data?.can_upload && remaining > 0 && (
            <Uploader target={target} remaining={remaining} busy={uploading} setBusy={setUploading} startOpen={startUpload || items.length === 0} onAdded={(added) => changed([...added, ...items])} />
          )}
          {data?.can_upload && remaining === 0 && (
            <p className="rounded-mg-md bg-mg-surface-2 px-3 py-2 text-sm text-mg-muted">Este partido llegó al máximo de {data.limit} fotos y videos.</p>
          )}

          {loadError && (
            <div role="alert" className="rounded-mg-md bg-mg-danger-tint px-3 py-2 text-sm font-bold text-mg-danger flex items-center justify-between gap-2">
              {loadError}
              <button type="button" onClick={load} className="underline">
                Reintentar
              </button>
            </div>
          )}

          {!data && !loadError && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5" role="status" aria-label="Cargando fotos">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="aspect-square rounded-mg-sm bg-mg-surface-2 animate-pulse" />
              ))}
            </div>
          )}

          {data && items.length === 0 && (
            <div className="text-center py-10">
              <ImageIcon className="h-10 w-10 mx-auto text-mg-line-strong" aria-hidden="true" />
              <p className="mt-2 font-extrabold">Todavía no hay fotos de este partido</p>
              <p className="text-sm text-mg-muted">
                {data.can_upload
                  ? 'Sube las primeras: quedan guardadas para todos.'
                  : user
                    ? 'El organizador y los capitanes de los equipos pueden subirlas.'
                    : 'El organizador y los capitanes pueden subirlas desde su cuenta.'}
              </p>
            </div>
          )}

          {items.length > 0 && (
            <ul className="grid grid-cols-3 sm:grid-cols-4 gap-1.5" aria-label="Fotos y videos">
              {items.map((it, i) => (
                <li key={it.id}>
                  <Thumb it={it} onClick={() => setOpen(i)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {open !== null && items[open] && (
        <Lightbox
          items={items}
          index={open}
          canModerate={!!data?.can_moderate}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          onDeleted={(id) => {
            const next = items.filter((x) => x.id !== id);
            changed(next);
            setOpen(next.length ? Math.min(open, next.length - 1) : null);
          }}
          onCaption={(id, caption) => setData((d) => (d ? { ...d, items: d.items.map((x) => (x.id === id ? { ...x, caption } : x)) } : d))}
        />
      )}
    </div>
  );
};

// ---------- Subida ----------

const Uploader = ({
  target,
  remaining,
  busy,
  setBusy,
  startOpen,
  onAdded,
}: {
  target: MediaTarget;
  remaining: number;
  busy: boolean;
  setBusy: (b: boolean) => void;
  startOpen: boolean;
  onAdded: (items: MediaItem[]) => void;
}) => {
  const [expanded, setExpanded] = useState(startOpen);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [link, setLink] = useState('');
  const [caption, setCaption] = useState('');
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const max = Math.min(MEDIA_PER_BATCH, remaining);
  const video = link.trim() ? parseVideoUrl(link) : null;
  const linkBad = !!link.trim() && !video;
  const total = picked.length + (video ? 1 : 0);

  useEffect(() => () => picked.forEach((p) => URL.revokeObjectURL(p.preview)), [picked]);

  const pick = (files: FileList | null) => {
    setError(null);
    setNotice(null);
    const imgs = Array.from(files || []).filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    const room = max - picked.length - (video ? 1 : 0);
    if (imgs.length > room) setNotice(`Se agregaron ${Math.max(room, 0)}: el máximo es ${max} por vez.`);
    const big = imgs.filter((f) => f.size > 40 * 1024 * 1024);
    if (big.length) setNotice('Algunas fotos pesan más de 40 MB y se omitieron.');
    const ok = imgs.filter((f) => f.size <= 40 * 1024 * 1024).slice(0, Math.max(room, 0));
    setPicked((p) => [...p, ...ok.map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
    if (input.current) input.current.value = '';
  };

  const reset = () => {
    picked.forEach((p) => URL.revokeObjectURL(p.preview));
    setPicked([]);
    setLink('');
    setCaption('');
    setProgress(null);
  };

  const publish = async () => {
    if (!total || busy) return;
    if (linkBad) {
      setError('Ese link no es de un video de YouTube, Instagram, Facebook o TikTok.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const uploaded: string[] = [];
    const items: NewMedia[] = [];
    let skipped = 0;
    try {
      for (let i = 0; i < picked.length; i++) {
        setProgress(`Subiendo foto ${i + 1} de ${picked.length}…`);
        let photo;
        try {
          photo = await compressPhoto(picked[i].file);
        } catch {
          skipped++;
          continue;
        }
        const it = await uploadPhoto(target, photo);
        uploaded.push(it.path, it.thumb);
        items.push({ ...it, caption: caption.trim() || undefined });
      }
      if (video) items.push({ kind: 'video', url: video.url, caption: caption.trim() || undefined });
      if (!items.length) throw { code: '22023', message: 'No pudimos leer esas fotos. Prueba con otras.' };
      setProgress('Publicando…');
      const added = await addMedia(target, items);
      onAdded(added);
      reset();
      setExpanded(false);
      if (skipped) setNotice(`${skipped} ${skipped === 1 ? 'foto no se pudo leer' : 'fotos no se pudieron leer'} y se omitieron.`);
    } catch (e) {
      // Si no quedó publicado, limpia los archivos que alcanzaron a subir
      if (uploaded.length) await supabase.storage.from(MEDIA_BUCKET).remove(uploaded).catch(() => undefined);
      setError(mediaErrorText(e, 'No pudimos subir. Revisa tu conexión e intenta de nuevo.'));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (!expanded) {
    return (
      <div className="space-y-2">
        <button type="button" onClick={() => setExpanded(true)} className={`${primary} w-full sm:w-auto`}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Subir fotos o video
        </button>
        {notice && <p className="text-sm text-mg-muted">{notice}</p>}
      </div>
    );
  }

  return (
    <section className="rounded-mg-md border border-mg-line bg-mg-surface-2 p-3 space-y-3" aria-label="Subir fotos o video">
      <input ref={input} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => pick(e.target.files)} disabled={busy} id="media-files" />
      {picked.length === 0 ? (
        <label htmlFor="media-files" className="flex flex-col items-center justify-center gap-1 rounded-mg-md border-2 border-dashed border-mg-line-strong bg-mg-surface px-4 py-6 text-center cursor-pointer hover:border-mg-pitch">
          <Camera className="h-7 w-7 text-mg-pitch-deep" aria-hidden="true" />
          <span className="font-extrabold">Elegir fotos</span>
          <span className="text-xs text-mg-muted">Hasta {max} por vez. Se achican solas para que suban rápido.</span>
        </label>
      ) : (
        <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
          {picked.map((p, i) => (
            <div key={p.preview} className="relative aspect-square overflow-hidden rounded-mg-sm bg-mg-surface">
              <img src={p.preview} alt="" className="h-full w-full object-cover" />
              {!busy && (
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(p.preview);
                    setPicked((x) => x.filter((_, j) => j !== i));
                  }}
                  className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center"
                  aria-label="Quitar foto"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {picked.length + (video ? 1 : 0) < max && !busy && (
            <label htmlFor="media-files" className="aspect-square rounded-mg-sm border-2 border-dashed border-mg-line-strong flex items-center justify-center cursor-pointer text-mg-muted hover:border-mg-pitch" aria-label="Agregar más fotos">
              <Plus className="h-5 w-5" aria-hidden="true" />
            </label>
          )}
        </div>
      )}

      <div>
        <label htmlFor="media-link" className="flex items-center gap-1.5 text-xs font-extrabold text-mg-muted mb-1">
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> O pega el link de un video
        </label>
        <input
          id="media-link"
          type="url"
          inputMode="url"
          value={link}
          disabled={busy}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://youtu.be/…"
          className={`w-full min-h-[44px] rounded-mg-md border px-3 text-sm bg-mg-surface ${linkBad ? 'border-mg-danger' : 'border-mg-line-strong'}`}
          aria-invalid={linkBad}
          aria-describedby="media-link-help"
        />
        <p id="media-link-help" className={`mt-1 text-xs ${linkBad ? 'text-mg-danger font-bold' : 'text-mg-muted'}`}>
          {linkBad ? 'Ese link no es de un video. Abre el video y copia su link.' : video ? `Video de ${PROVIDER_LABEL[video.provider]} listo.` : 'YouTube, Instagram, Facebook o TikTok.'}
        </p>
      </div>

      <div>
        <label htmlFor="media-caption" className="text-xs font-extrabold text-mg-muted">
          Descripción (opcional)
        </label>
        <input
          id="media-caption"
          value={caption}
          maxLength={140}
          disabled={busy}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Gol de tiro libre, minuto 78"
          className="mt-1 w-full min-h-[44px] rounded-mg-md border border-mg-line-strong px-3 text-sm bg-mg-surface"
        />
      </div>

      {error && (
        <p role="alert" className="text-sm font-bold text-mg-danger">
          {error}
        </p>
      )}
      {notice && <p className="text-sm text-mg-muted">{notice}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={publish} disabled={busy || !total || linkBad} className={primary}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {busy ? progress || 'Subiendo…' : total ? `Publicar ${total === 1 ? '1' : total}` : 'Publicar'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            reset();
            setError(null);
            setExpanded(false);
          }}
          className={secondary}
        >
          Cancelar
        </button>
      </div>
    </section>
  );
};

// ---------- Vista grande ----------

const Lightbox = ({
  items,
  index,
  canModerate,
  onIndex,
  onClose,
  onDeleted,
  onCaption,
}: {
  items: MediaItem[];
  index: number;
  canModerate: boolean;
  onIndex: (i: number) => void;
  onClose: () => void;
  onDeleted: (id: string) => void;
  onCaption: (id: string, caption: string | null) => void;
}) => {
  const it = items[index];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(it.caption ?? '');
  const touch = useRef<number | null>(null);
  const canEdit = it.mine || canModerate;
  const go = useCallback((d: number) => onIndex((index + d + items.length) % items.length), [index, items.length, onIndex]);

  useEffect(() => {
    setEditing(false);
    setError(null);
    setDraft(it.caption ?? '');
  }, [it.id, it.caption]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose, editing]);

  const remove = async () => {
    if (!window.confirm(it.kind === 'photo' ? '¿Borrar esta foto? No se puede deshacer.' : '¿Quitar este video de la galería?')) return;
    setBusy(true);
    setError(null);
    try {
      await deleteMedia(it);
      onDeleted(it.id);
    } catch (e) {
      setError(mediaErrorText(e, 'No pudimos borrarla. Intenta de nuevo.'));
    } finally {
      setBusy(false);
    }
  };

  const saveCaption = async () => {
    setBusy(true);
    setError(null);
    try {
      await setMediaCaption(it.id, draft);
      onCaption(it.id, draft.trim().replace(/\s+/g, ' ') || null);
      setEditing(false);
    } catch (e) {
      setError(mediaErrorText(e, 'No pudimos guardar la descripción.'));
    } finally {
      setBusy(false);
    }
  };

  const embed = it.kind === 'video' ? embedUrl(it) : null;
  const tall = it.provider === 'tiktok' || it.provider === 'instagram';

  return (
    <div className="fixed inset-0 z-[80] bg-black text-white flex flex-col" role="dialog" aria-modal="true" aria-label="Foto o video">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-sm font-bold tabular-nums">
          {index + 1} / {items.length}
        </span>
        <div className="flex items-center gap-1">
          {it.url && (
            <a href={it.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold hover:bg-white/10">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Abrir en {PROVIDER_LABEL[it.provider!]}
            </a>
          )}
          {canEdit && (
            <button type="button" onClick={remove} disabled={busy} className="p-2 rounded-full hover:bg-white/10 disabled:opacity-50" aria-label="Borrar">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Trash2 className="h-5 w-5" aria-hidden="true" />}
            </button>
          )}
          <button type="button" onClick={onClose} className="p-2 rounded-full hover:bg-white/10" aria-label="Cerrar">
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className="relative flex-1 min-h-0 flex items-center justify-center px-2"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch.current === null || it.kind === 'video') return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        }}
      >
        {it.kind === 'photo' && it.path ? (
          <img
            key={it.id}
            src={mediaUrl(it.path)}
            alt={it.caption || 'Foto del partido'}
            width={it.w || undefined}
            height={it.h || undefined}
            className="max-h-full max-w-full object-contain select-none"
            style={{ backgroundImage: it.thumb ? `url(${mediaUrl(it.thumb)})` : undefined, backgroundSize: 'cover' }}
          />
        ) : embed ? (
          <iframe
            key={it.id}
            src={embed}
            title={`Video de ${PROVIDER_LABEL[it.provider!]}`}
            className={`bg-black rounded-mg-md ${tall ? 'h-full max-h-[80vh] aspect-[9/16]' : 'w-full max-w-4xl aspect-video'}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
          />
        ) : null}
        {items.length > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white/10 hover:bg-white/20 items-center justify-center" aria-label="Anterior">
              <ChevronLeft className="h-6 w-6" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => go(1)} className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white/10 hover:bg-white/20 items-center justify-center" aria-label="Siguiente">
              <ChevronRight className="h-6 w-6" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <div className="px-4 py-3 space-y-2 max-w-3xl w-full mx-auto">
        {editing ? (
          <div className="flex gap-2">
            <input
              value={draft}
              maxLength={140}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && saveCaption()}
              className="flex-1 min-h-[44px] rounded-mg-md px-3 text-sm text-mg-ink bg-white"
              aria-label="Descripción"
            />
            <button type="button" onClick={saveCaption} disabled={busy} className="min-h-[44px] px-4 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-extrabold text-sm disabled:opacity-50">
              Guardar
            </button>
          </div>
        ) : (
          <p className="text-sm">
            {it.caption && <span className="font-bold">{it.caption}</span>}
            <span className="text-white/60">
              {it.caption ? ' · ' : ''}
              {it.by ? `Subida por ${it.by}` : 'Subida'} el {new Date(it.created_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', timeZone: 'America/Santiago' })}
            </span>
            {canEdit && (
              <button type="button" onClick={() => setEditing(true)} className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-white/80 underline">
                <Pencil className="h-3 w-3" aria-hidden="true" /> {it.caption ? 'Editar' : 'Agregar descripción'}
              </button>
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm font-bold text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
};
