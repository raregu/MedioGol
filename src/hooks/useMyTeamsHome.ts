import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { MyTeamHome } from '../types/homeMyTeams';

export type MyTeamsStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

/**
 * Lo que un jugador quiere ver de sus equipos (próximo partido, último resultado, tabla y aviso).
 * Una sola llamada al servidor (RPC home_my_teams, ~2 ms) que solo lee los equipos del usuario conectado.
 * Si la función aún no existe en la base, devuelve "unavailable" y el Inicio sigue como antes.
 */
export const useMyTeamsHome = (userId: string | null | undefined) => {
  const [teams, setTeams] = useState<MyTeamHome[]>([]);
  const [status, setStatus] = useState<MyTeamsStatus>(userId ? 'loading' : 'idle');

  useEffect(() => {
    if (!userId) {
      setTeams([]);
      setStatus('idle');
      return;
    }
    let alive = true;
    setStatus('loading');
    supabase.rpc('home_my_teams').then(({ data, error }) => {
      if (!alive) return;
      if (error || !Array.isArray(data)) {
        setTeams([]);
        setStatus('unavailable');
        return;
      }
      setTeams(data as MyTeamHome[]);
      setStatus('ready');
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  return { teams, status };
};
