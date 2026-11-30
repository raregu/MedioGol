import { lazy, Suspense, useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Championship } from '../../types/database';
import { seriesLabel } from '../../utils/leagueStandings';
import { MEDIA_EVENT, MediaItem } from '../../utils/matchMedia';
import { Thumb } from './MediaThumb';

const MatchMediaModal = lazy(() => import('./MatchMediaModal').then((m) => ({ default: m.MatchMediaModal })));

/** "Desde la cancha": lo último que se subió en las series de la liga. No se muestra si no hay nada. */
export const RecentMedia = ({ series }: { series: Championship[] }) => {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [open, setOpen] = useState<MediaItem | null>(null);
  const key = series.map((s) => s.id).join(',');

  useEffect(() => {
    let alive = true;
    const load = () =>
      supabase.rpc('media_recent', { p_championships: key ? key.split(',').slice(0, 60) : [], p_limit: 12 }).then(({ data, error }) => {
        if (!alive) return;
        if (error) return; // sin la migración simplemente no aparece
        setItems((data as MediaItem[]) || []);
      });
    if (key) load();
    window.addEventListener(MEDIA_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(MEDIA_EVENT, load);
    };
  }, [key]);

  if (!items.length) return null;

  return (
    <section aria-labelledby="recent-media-title" className="rounded-xl border border-mg-line bg-mg-surface p-4">
      <h3 id="recent-media-title" className="flex items-center gap-2 font-display text-lg font-extrabold uppercase text-mg-ink mb-3">
        <Camera className="h-5 w-5 text-mg-pitch-deep" aria-hidden="true" /> Desde la cancha
      </h3>
      <ul className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 snap-x">
        {items.map((it) => {
          const s = series.find((x) => x.id === it.championship_id);
          return (
            <li key={it.id} className="w-28 sm:w-32 flex-shrink-0 snap-start">
              <Thumb it={it} onClick={() => setOpen(it)} />
              <p className="mt-1 text-[11px] font-bold text-mg-muted truncate">{it.caption || (s ? seriesLabel(s) : '')}</p>
            </li>
          );
        })}
      </ul>
      {open && (
        <Suspense fallback={<div className="fixed inset-0 z-[70] bg-black/60" aria-hidden="true" />}>
          <MatchMediaModal
            matchId={open.match_id ?? undefined}
            playoffId={open.playoff_match_id ?? undefined}
            title={(() => {
              const s = series.find((x) => x.id === open.championship_id);
              return s ? seriesLabel(s) : 'Fotos del partido';
            })()}
            onClose={() => setOpen(null)}
          />
        </Suspense>
      )}
    </section>
  );
};
