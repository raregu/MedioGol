import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export type ContactInterest = 'custom_app' | 'plan_liga' | 'plan_asociacion' | 'federacion' | 'otro';
export type ContactStatus = 'new' | 'read' | 'closed';

export interface ContactRequest {
  id: string;
  interest: ContactInterest;
  contact_name: string;
  organization: string;
  email: string;
  phone: string | null;
  message: string;
  status: ContactStatus;
  created_at: string;
}

export const INTEREST_LABEL: Record<ContactInterest, string> = {
  custom_app: 'Aplicación a medida',
  plan_liga: 'Plan Liga',
  plan_asociacion: 'Plan Asociación',
  federacion: 'Más de 12 series o varias ligas',
  otro: 'Otra consulta',
};

/**
 * Solicitudes nuevas desde /planes, para la campanita del admin del sistema.
 * Solo consulta cuando está habilitado (admin del sistema) y se refresca al volver a la pestaña.
 */
export const useNewContactRequests = (enabled: boolean) => {
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!enabled) {
      setCount(0);
      return;
    }
    const { count: c, error } = await supabase
      .from('contact_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'new');
    if (error) console.error('contact_requests (count)', error);
    else setCount(c ?? 0);
  }, [enabled]);

  useEffect(() => {
    load();
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled, load]);

  return { count, reload: load };
};
