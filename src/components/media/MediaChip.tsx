import { lazy, Suspense, useState } from 'react';
import { Camera, Plus } from 'lucide-react';
import { MediaPreview, MediaTarget, previewThumb } from '../../utils/matchMedia';

// El modal (y la compresión de fotos) se descarga solo cuando alguien lo abre
const MatchMediaModal = lazy(() => import('./MatchMediaModal').then((m) => ({ default: m.MatchMediaModal })));

interface Props extends MediaTarget {
  preview?: MediaPreview;
  title: string;
  subtitle?: string;
  /** "bar": franja al pie de una tarjeta de llave. "button": botón suelto en la lista de partidos. */
  variant?: 'bar' | 'button';
  className?: string;
  /** Organizador: muestra "Subir" y abre la galería con el formulario listo. */
  canUpload?: boolean;
}

/** Acceso a las fotos y videos de un partido: muestra cuántas hay y las primeras miniaturas. */
export const MediaChip = ({ matchId, playoffId, preview, title, subtitle, variant = 'bar', className = '', canUpload = false }: Props) => {
  const [open, setOpen] = useState<false | 'view' | 'upload'>(false);
  const n = preview?.n ?? 0;
  const label = n ? `${n} ${n === 1 ? 'foto o video' : 'fotos y videos'}` : 'Fotos y videos';

  const thumbs = (preview?.thumbs ?? []).slice(0, 3).map((t) => {
    const { src } = previewThumb(t);
    return src ? (
      <img key={t} src={src} alt="" loading="lazy" decoding="async" className="h-6 w-6 rounded-[4px] object-cover ring-2 ring-mg-surface bg-mg-surface-2" />
    ) : (
      <span key={t} className="h-6 w-6 rounded-[4px] ring-2 ring-mg-surface bg-emerald-950" />
    );
  });

  return (
    <>
      {variant === 'bar' ? (
        <div className={`flex items-stretch ${className}`}>
          <button
            type="button"
            onClick={() => setOpen('view')}
            className="flex-1 min-w-0 flex items-center justify-between gap-2 min-h-[36px] px-3 text-[12px] font-extrabold text-mg-pitch-deep hover:bg-mg-pitch-tint"
            aria-label={`${label} de ${title}`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="whitespace-nowrap">{n ? `Fotos · ${n}` : 'Fotos'}</span>
            </span>
            {thumbs.length > 0 && <span className="flex -space-x-1.5" aria-hidden="true">{thumbs}</span>}
          </button>
          {canUpload && (
            <button
              type="button"
              onClick={() => setOpen('upload')}
              className="flex items-center gap-1 min-h-[36px] px-3 text-[12px] font-extrabold text-mg-on-pitch bg-mg-pitch hover:opacity-90"
              aria-label={`Subir fotos o video a ${title}`}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Subir
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(canUpload && !n ? 'upload' : 'view')}
          className={`mg-press inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-mg-md border border-mg-line text-mg-ink bg-mg-surface hover:border-mg-pitch text-sm font-semibold ${className}`}
          aria-label={`${label} de ${title}`}
        >
          {thumbs.length > 0 ? <span className="flex -space-x-1.5" aria-hidden="true">{thumbs}</span> : <Camera className="h-4 w-4" aria-hidden="true" />}
          {n ? n : 'Fotos'}
        </button>
      )}
      {open && (
        <Suspense fallback={<div className="fixed inset-0 z-[70] bg-black/60" aria-hidden="true" />}>
          <MatchMediaModal matchId={matchId} playoffId={playoffId} title={title} subtitle={subtitle} startUpload={open === 'upload'} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
