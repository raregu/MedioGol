import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface PendingPlayerClaim {
  id: string;
  created_at: string;
  account_name: string | null;
  player_name: string;
  teams: string | null;
}

export const notifyClaimsChanged = () => window.dispatchEvent(new Event('mg:claims-changed'));

/** Reclamos de ficha pendientes para la campanita del organizador. */
export const usePendingPlayerClaims = (enabled: boolean) => {
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!enabled) {
      setCount(0);
      return;
    }
    const { data, error } = await supabase.rpc('player_claims_pending_count');
    if (error) {
      if (error.code !== 'PGRST202' && error.code !== '42883') console.error('player_claims_pending_count', error);
      return;
    }
    setCount(typeof data === 'number' ? data : 0);
  }, [enabled]);

  useEffect(() => {
    load();
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('mg:claims-changed', load);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('mg:claims-changed', load);
    };
  }, [enabled, load]);

  return { count, reload: load };
};
