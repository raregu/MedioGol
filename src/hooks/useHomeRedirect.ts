import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Profile } from '../types/database';
import { getPickedLeague } from '../utils/homePreference';

export interface EndedLeague {
  league_id: string;
  name: string;
  logo_url: string | null;
}

/**
 * Registro guiado en el Inicio:
 * - "Solo esta liga": con sesión, el Inicio lleva directo a su liga (salvo /?todo=1).
 *   Si la liga terminó la temporada, no redirige y devuelve `ended` para proponer otra liga.
 * - Usuarios que ya existían, sin liga ni equipo y que nunca respondieron: van una vez a /bienvenida.
 */
export const useHomeRedirect = (profile: Profile | null) => {
  const [checking, setChecking] = useState(!!profile);
  const [ended, setEnded] = useState<EndedLeague | null>(null);

  useEffect(() => {
    if (!profile) {
      setChecking(false);
      return;
    }
    const all = new URLSearchParams(window.location.search).get('todo') === '1';
    let alive = true;

    const run = async () => {
      // Varias ligas: la elegida en esta visita, o la pantalla para elegir
      if (profile.home_mode === 'choose' && !all) {
        const picked = getPickedLeague();
        if (picked === 'all') {
          setChecking(false);
          return;
        }
        if (picked && (profile.home_league_ids ?? []).includes(picked)) {
          window.location.replace(`/league/${picked}`);
          return;
        }
        window.location.replace('/elegir-liga');
        return;
      }
      if (profile.home_mode === 'league' && profile.home_league_id) {
        const { data } = await supabase.rpc('my_home_league');
        if (!alive) return;
        if (data?.active && !all) {
          window.location.replace(`/league/${data.league_id}`);
          return;
        }
        if (data && !data.active) setEnded({ league_id: data.league_id, name: data.name, logo_url: data.logo_url });
      } else if (!profile.onboarded_at && profile.role === 'usuario' && !all) {
        const { data } = await supabase.rpc('needs_onboarding');
        if (!alive) return;
        if (data === true) {
          window.location.replace('/bienvenida');
          return;
        }
      }
      setChecking(false);
    };
    setChecking(true);
    run().catch(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, [profile?.id, profile?.home_mode, profile?.home_league_id, profile?.home_league_ids?.join(','), profile?.onboarded_at, profile?.role]); // eslint-disable-line react-hooks/exhaustive-deps

  return { checking, ended };
};
