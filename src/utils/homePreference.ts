import { supabase } from '../lib/supabase';

/** 'league': al entrar con sesión va directo a su liga. 'all': Inicio normal. */
export type HomeMode = 'league' | 'all';

const PENDING_KEY = 'mg-pending-home';

/** Guarda la elección del registro guiado para aplicarla al entrar (cuentas que confirman por correo). */
export const savePendingHome = (leagueId: string, mode: HomeMode) => {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ leagueId, mode, at: Date.now() }));
  } catch {
    // almacenamiento bloqueado: queda en los datos de la cuenta (user_metadata)
  }
};

/** Elección pendiente (vale 30 días); la borra al leerla. */
export const takePendingHome = (): { leagueId: string; mode: HomeMode } | null => {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    localStorage.removeItem(PENDING_KEY);
    const v = JSON.parse(raw);
    if (!v?.leagueId || (v.mode !== 'league' && v.mode !== 'all') || Date.now() - (v.at ?? 0) > 30 * 86_400_000) return null;
    return { leagueId: v.leagueId, mode: v.mode };
  } catch {
    return null;
  }
};

/** Guarda la liga de inicio del usuario conectado y sigue sus series. null, null = "ahora no". */
export const saveHomePreference = (leagueId: string | null, mode: HomeMode | null) =>
  supabase.rpc('set_home_preference', { p_league_id: leagueId, p_mode: mode });

export const homeDestination = (leagueId: string, mode: HomeMode, welcome = false) =>
  mode === 'league' ? `/league/${leagueId}${welcome ? '?bienvenida=1' : ''}` : '/';
