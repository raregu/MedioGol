import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export interface RosterState {
  closes_at: string | null;
  locked: boolean;
  organizer: boolean;
  captain: boolean;
}

export interface PendingRosterRequest {
  id: string;
  kind: 'add' | 'remove';
  note: string | null;
  created_at: string;
  team_id: string;
  team_name: string;
  championship_id: string;
  championship_name: string;
  player_id: string;
  player_name: string;
  requested_by_name: string | null;
}

/** Mensaje legible para errores de las funciones de nómina. */
export const rosterErrorText = (e: unknown, fallback: string) => {
  const x = e as { code?: string; message?: string } | null;
  if (x?.code === 'PGRST202' || x?.code === '42883') return 'El cierre de nóminas aún no está activado en la base de datos.';
  if ((x?.code === '22023' || x?.code === '42501' || x?.code === 'P0002') && x.message) return x.message;
  return fallback;
};

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-CL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Solicitudes de nómina pendientes para la campanita del organizador.
 * Solo consulta si está habilitado y se refresca al volver a la pestaña.
 */
export const usePendingRosterRequests = (enabled: boolean) => {
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!enabled) {
      setCount(0);
      return;
    }
    const { data, error } = await supabase.rpc('roster_requests_pending_count');
    if (error) {
      // Antes de aplicar la migración la función no existe: sin aviso
      if (error.code !== 'PGRST202' && error.code !== '42883') console.error('roster_requests_pending_count', error);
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
    window.addEventListener('mg:roster-changed', load);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('mg:roster-changed', load);
    };
  }, [enabled, load]);

  return { count, reload: load };
};

/** Avisa a la campanita que cambió alguna solicitud de nómina. */
export const notifyRosterChanged = () => window.dispatchEvent(new Event('mg:roster-changed'));
