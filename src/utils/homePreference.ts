import { supabase } from '../lib/supabase';

/**
 * 'league': al entrar con sesión va directo a su liga.
 * 'all': Inicio normal.
 * 'choose': eligió dos o más ligas; al entrar elige a cuál ir (/elegir-liga).
 */
export type HomeMode = 'league' | 'all' | 'choose';

const PENDING_KEY = 'mg-pending-home';
const PICKED_KEY = 'mg-picked-league';

export interface PendingHome {
  leagueId: string;
  mode: HomeMode;
  leagueIds?: string[];
}

/** Guarda la elección del registro guiado para aplicarla al entrar (cuentas que confirman por correo). */
export const savePendingHome = (leagueId: string, mode: HomeMode, leagueIds?: string[]) => {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ leagueId, mode, leagueIds, at: Date.now() }));
  } catch {
    // almacenamiento bloqueado: queda en los datos de la cuenta (user_metadata)
  }
};

/** Elección pendiente (vale 30 días); la borra al leerla. */
export const takePendingHome = (): PendingHome | null => {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    localStorage.removeItem(PENDING_KEY);
    const v = JSON.parse(raw);
    if (!v?.leagueId || !['league', 'all', 'choose'].includes(v.mode) || Date.now() - (v.at ?? 0) > 30 * 86_400_000) return null;
    const ids = Array.isArray(v.leagueIds) ? v.leagueIds.filter((x: unknown) => typeof x === 'string').slice(0, 10) : undefined;
    return { leagueId: v.leagueId, mode: v.mode, leagueIds: ids };
  } catch {
    return null;
  }
};

/** Guarda la liga de inicio del usuario conectado y sigue sus series. null, null = "ahora no". */
export const saveHomePreference = (leagueId: string | null, mode: Exclude<HomeMode, 'choose'> | null) =>
  supabase.rpc('set_home_preference', { p_league_id: leagueId, p_mode: mode });

/** Varias ligas: las sigue todas y al entrar le pregunta a cuál ir. */
export const saveHomeLeagues = (leagueIds: string[]) => supabase.rpc('set_home_leagues', { p_league_ids: leagueIds });

/** Aplica una elección (una liga con su modo, o varias). */
export const applyHome = (p: PendingHome) =>
  p.leagueIds && p.leagueIds.length > 1 ? saveHomeLeagues(p.leagueIds) : saveHomePreference(p.leagueId, p.mode === 'choose' ? 'league' : p.mode);

export const homeDestination = (leagueId: string, mode: HomeMode, welcome = false) =>
  mode === 'choose' ? '/elegir-liga' : mode === 'league' ? `/league/${leagueId}${welcome ? '?bienvenida=1' : ''}` : '/';

/** Liga elegida en esta visita (modo 'choose'). 'all' = prefirió el Inicio con todas. */
export const getPickedLeague = (): string | null => {
  try {
    return sessionStorage.getItem(PICKED_KEY);
  } catch {
    return null;
  }
};

export const setPickedLeague = (value: string | null) => {
  try {
    if (value) sessionStorage.setItem(PICKED_KEY, value);
    else sessionStorage.removeItem(PICKED_KEY);
  } catch {
    // sin almacenamiento: se vuelve a preguntar
  }
};

/** Liga "mía" para accesos rápidos: la elegida en esta visita o la primera de su lista. */
export const currentHomeLeague = (profile: { home_mode?: string | null; home_league_id?: string | null; home_league_ids?: string[] | null } | null) => {
  if (!profile) return null;
  if (profile.home_mode === 'choose') {
    const picked = getPickedLeague();
    if (picked && picked !== 'all' && (profile.home_league_ids ?? []).includes(picked)) return picked;
    return profile.home_league_id ?? null;
  }
  return profile.home_mode === 'league' ? profile.home_league_id ?? null : null;
};
