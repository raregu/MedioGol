import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { saveHomePreference, setPickedLeague } from '../../utils/homePreference';

/**
 * Franja sobre la portada de la liga para quien eligió "Solo esta liga" en el registro guiado:
 * - En su liga: bienvenida (la primera vez) y accesos para cambiar de liga o ver todo MedioGol.
 * - En otra liga: le recuerda que puede hacerla su liga (por ejemplo, si el próximo semestre se cambia).
 */
export const HomeLeagueBar = ({ leagueId, leagueName }: { leagueId: string; leagueName: string }) => {
  const { profile, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [welcome, setWelcome] = useState(() => new URLSearchParams(window.location.search).get('bienvenida') === '1');

  if (!profile) return null;

  // Varias ligas: en una de las suyas, acceso para cambiar a otra de sus ligas
  if (profile.home_mode === 'choose') {
    if (!(profile.home_league_ids ?? []).includes(leagueId)) return null;
    return (
      <section aria-label="Tus ligas" className="rounded-mg-lg bg-mg-surface-2 px-4 py-3 text-[14px] text-mg-muted flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="flex-1 min-w-[220px]">Estás en {leagueName}, una de tus ligas.</p>
        <span className="flex gap-4 font-semibold">
          <a
            href="/elegir-liga"
            onClick={() => setPickedLeague(null)}
            className="text-mg-pitch min-h-[36px] inline-flex items-center"
          >
            Ir a otra de mis ligas
          </a>
          <a href="/bienvenida?cambiar=1" className="text-mg-pitch min-h-[36px] inline-flex items-center">Cambiar mis ligas</a>
        </span>
      </section>
    );
  }

  if (profile.home_mode !== 'league' || !profile.home_league_id) return null;

  const mine = profile.home_league_id === leagueId;

  const makeMine = async () => {
    setBusy(true);
    const { error } = await saveHomePreference(leagueId, 'league');
    if (!error) await refreshProfile();
    setBusy(false);
  };

  if (mine) {
    const first = profile.full_name?.split(' ')[0];
    return (
      <section aria-label="Tu liga" className="rounded-mg-lg bg-mg-surface-2 px-4 py-3 text-[14px] text-mg-muted flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="flex-1 min-w-[220px]">
          {welcome ? (
            <>
              {first ? `Bienvenido, ${first}. ` : ''}Esta es tu liga: entras directo aquí cada vez. ¿Otra liga el próximo semestre? La cambias cuando quieras.
            </>
          ) : (
            <>Esta es tu liga de inicio.</>
          )}
        </p>
        <span className="flex gap-4 font-semibold">
          <a href="/bienvenida?cambiar=1" className="text-mg-pitch min-h-[36px] inline-flex items-center">Cambiar mi liga</a>
          <a href="/?todo=1" className="text-mg-pitch min-h-[36px] inline-flex items-center">Ver todo MedioGol</a>
          {welcome && (
            <button type="button" onClick={() => setWelcome(false)} className="text-mg-muted min-h-[36px]">
              Entendido
            </button>
          )}
        </span>
      </section>
    );
  }

  return (
    <section aria-label="Cambiar de liga" className="rounded-mg-lg border border-mg-line px-4 py-3 text-[14px] flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="flex-1 min-w-[220px] text-mg-muted">¿Ahora juegas en {leagueName}? Hazla tu liga y entras directo aquí.</p>
      <button
        type="button"
        onClick={makeMine}
        disabled={busy}
        className="mg-press inline-flex items-center gap-2 min-h-[40px] px-4 rounded-mg-md border border-mg-pitch text-mg-pitch-deep font-bold disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Hacerla mi liga
      </button>
    </section>
  );
};
