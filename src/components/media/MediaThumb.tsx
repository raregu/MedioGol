import { Play } from 'lucide-react';
import { MediaItem, PROVIDER_LABEL, thumbOf } from '../../utils/matchMedia';

/** Miniatura cuadrada: foto, portada de YouTube o tarjeta de la red social. */
export const Thumb = ({ it, onClick, size = 'md' }: { it: Pick<MediaItem, 'kind' | 'thumb' | 'provider' | 'ext_id' | 'caption'>; onClick?: () => void; size?: 'sm' | 'md' }) => {
  const src = thumbOf(it);
  const label = it.kind === 'video' ? `Video de ${PROVIDER_LABEL[it.provider!]}` : it.caption || 'Foto';
  const inner = (
    <>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-end justify-center pb-1.5 bg-emerald-950 text-[10px] font-extrabold text-emerald-100">{size === 'md' ? PROVIDER_LABEL[it.provider!] : ''}</span>
      )}
      {it.kind === 'video' && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className={`rounded-full bg-black/60 text-white flex items-center justify-center ${size === 'sm' ? 'h-5 w-5' : 'h-9 w-9'}`}>
            <Play className={size === 'sm' ? 'h-3 w-3' : 'h-4 w-4'} aria-hidden="true" />
          </span>
        </span>
      )}
    </>
  );
  const cls = 'relative block w-full aspect-square overflow-hidden rounded-mg-sm bg-mg-surface-2';
  if (!onClick) return <span className={cls}>{inner}</span>;
  return (
    <button type="button" onClick={onClick} className={`${cls} focus-visible:outline focus-visible:outline-2 focus-visible:outline-mg-focus`} aria-label={label}>
      {inner}
    </button>
  );
};

