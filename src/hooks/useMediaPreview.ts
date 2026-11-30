import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { isMediaMissing, MEDIA_EVENT, MediaPreview } from '../utils/matchMedia';

/**
 * Cuántas fotos/videos tiene cada partido de una lista y sus primeras miniaturas.
 * Una sola llamada por lista (no una por tarjeta). Se refresca cuando alguien sube o borra.
 * `available` queda en false si la función no existe todavía (migración sin aplicar): así no se muestran botones rotos.
 */
export const useMediaPreview = (matchIds: string[], playoffIds: string[]) => {
  const [map, setMap] = useState<Record<string, MediaPreview>>({});
  const [available, setAvailable] = useState(true);
  const mKey = matchIds.filter(Boolean).sort().join(',');
  const pKey = playoffIds.filter(Boolean).sort().join(',');

  const load = useCallback(async () => {
    if (!mKey && !pKey) {
      setMap({});
      return;
    }
    const m = mKey ? mKey.split(',') : [];
    const p = pKey ? pKey.split(',') : [];
    const next: Record<string, MediaPreview> = {};
    // La base acepta hasta 400 por llamada
    for (let i = 0; i < Math.max(m.length, p.length); i += 200) {
      const { data, error } = await supabase.rpc('media_preview', { p_matches: m.slice(i, i + 200), p_playoffs: p.slice(i, i + 200) });
      if (error) {
        if (isMediaMissing(error)) setAvailable(false);
        else console.error('media_preview', error);
        return;
      }
      for (const r of (data as { id: string; n: number; thumbs: string[] }[]) || []) next[r.id] = { n: r.n, thumbs: r.thumbs || [] };
    }
    setAvailable(true);
    setMap(next);
  }, [mKey, pKey]);

  useEffect(() => {
    let alive = true;
    load().catch((e) => alive && console.error(e));
    const ids = new Set([...mKey.split(','), ...pKey.split(',')]);
    const onChange = (e: Event) => {
      if (ids.has((e as CustomEvent<string>).detail)) load();
    };
    window.addEventListener(MEDIA_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(MEDIA_EVENT, onChange);
    };
  }, [load, mKey, pKey]);

  return { map, available };
};
