import { useEffect, useState } from 'react';
import { AlertCircle, Loader2, Plus, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Crest } from '../home/MyTeamHub';

/**
 * Temporada nueva: el plantel del equipo pasó solo. El capitán solo quita a los que no siguen
 * y agrega a los nuevos (desde el plantel de su club). Se muestra en "Mis equipos".
 */

interface Pending {
  team_id: string;
  team_name: string;
  logo: string | null;
  series: string;
  season: string;
  league_name: string | null;
}
interface Person {
  player_id: string;
  name: string;
  jersey: number | null;
}

const RosterReview = ({ team, onDone, onClose }: { team: Pending; onDone: () => void; onClose: () => void }) => {
  const [players, setPlayers] = useState<Person[] | null>(null);
  const [club, setClub] = useState<Person[]>([]);
  const [remove, setRemove] = useState<Set<string>>(new Set());
  const [add, setAdd] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.rpc('season_roster_review', { p_team: team.team_id }).then(({ data, error: err }) => {
      if (err || !data) {
        setError('No pudimos cargar el plantel. Intenta de nuevo.');
        setPlayers([]);
        return;
      }
      setPlayers(data.players ?? []);
      setClub(data.club ?? []);
    });
  }, [team.team_id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const toggle = (set: Set<string>, id: string, fn: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    fn(next);
  };

  const save = async () => {
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('season_roster_confirm', {
      p_team: team.team_id,
      p_remove: Array.from(remove),
      p_add: Array.from(add),
    });
    setBusy(false);
    if (err) {
      setError('No pudimos guardar el plantel. Intenta de nuevo.');
      return;
    }
    onDone();
  };

  const added = club.filter((p) => add.has(p.player_id));
  const count = (players?.length ?? 0) - remove.size + add.size;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="roster-title" className="fixed inset-0 z-[80] bg-mg-surface text-mg-ink flex flex-col overflow-y-auto">
      <header className="sticky top-0 z-10 bg-mg-surface flex items-center gap-3 px-4 sm:px-6 pt-[max(14px,env(safe-area-inset-top))] pb-3 max-w-xl w-full mx-auto">
        <button type="button" onClick={onClose} className="mg-press h-11 w-11 -ml-1.5 grid place-items-center rounded-full" aria-label="Cerrar">
          <X className="h-[22px] w-[22px]" aria-hidden="true" />
        </button>
        <span className="font-bold text-[17px]">Plantel {team.season}</span>
      </header>
      <main className="flex-1 px-5 sm:px-6 max-w-xl w-full mx-auto pb-6">
        <div className="rounded-mg-lg bg-mg-pitch-tint text-mg-pitch-deep p-4 mb-5">
          <p className="font-bold text-[16px]">Temporada {team.season}: tu plantel ya pasó</p>
          <p className="text-[14px] mt-1">Quita a los que no siguen y agrega a los nuevos. Nada más.</p>
        </div>
        <h1 id="roster-title" className="font-display font-black text-[30px] leading-none flex items-center gap-2.5">
          <Crest name={team.team_name} logo={team.logo} size={32} /> {team.team_name}
        </h1>
        <p className="text-[14px] text-mg-muted mt-1.5 mb-3">
          {team.series}
          {team.league_name ? ` en ${team.league_name}` : ''}, {count} jugadores
        </p>
        {error && (
          <p role="alert" className="mb-3 flex items-start gap-2 rounded-mg-md bg-mg-danger-tint text-mg-danger px-3 py-2.5 text-[14px] font-semibold">
            <AlertCircle className="h-5 w-5 flex-none" aria-hidden="true" /> {error}
          </p>
        )}
        {players === null ? (
          <div className="py-10 grid place-items-center" role="status">
            <Loader2 className="h-6 w-6 animate-spin text-mg-muted" aria-hidden="true" />
            <span className="sr-only">Cargando</span>
          </div>
        ) : (
          <ul>
            {players.map((p) => {
              const off = remove.has(p.player_id);
              return (
                <li key={p.player_id} className="flex items-center justify-between gap-3 min-h-[52px] border-b border-mg-line">
                  <span className={`text-[16px] ${off ? 'line-through text-mg-muted' : ''}`}>
                    {p.jersey != null && <span className="tabular-nums text-mg-muted mr-2">{p.jersey}</span>}
                    {p.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggle(remove, p.player_id, setRemove)}
                    className={`min-h-[44px] px-2 text-[14px] font-semibold ${off ? 'text-mg-pitch' : 'text-mg-danger'}`}
                    aria-label={off ? `Deshacer, ${p.name} sigue` : `Quitar a ${p.name}`}
                  >
                    {off ? 'Deshacer' : 'Quitar'}
                  </button>
                </li>
              );
            })}
            {added.map((p) => (
              <li key={p.player_id} className="flex items-center justify-between gap-3 min-h-[52px] border-b border-mg-line">
                <span className="text-[16px]">
                  {p.name} <span className="text-[13px] font-semibold text-mg-pitch ml-1">nuevo</span>
                </span>
                <button type="button" onClick={() => toggle(add, p.player_id, setAdd)} className="min-h-[44px] px-2 text-[14px] font-semibold text-mg-muted">
                  Deshacer
                </button>
              </li>
            ))}
          </ul>
        )}
        {players !== null && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setPicking(!picking)}
              aria-expanded={picking}
              className="inline-flex items-center gap-1.5 min-h-[44px] text-mg-pitch font-semibold"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Agregar jugador
            </button>
            {picking && (
              <div className="mt-2 rounded-mg-md bg-mg-surface-2 p-2 max-h-[280px] overflow-y-auto">
                {club.filter((p) => !add.has(p.player_id)).length === 0 ? (
                  <p className="text-[14px] text-mg-muted p-2">
                    No hay más jugadores en el plantel de tu club. Invítalos desde "Mis equipos" y después agrégalos aquí.
                  </p>
                ) : (
                  <ul>
                    {club
                      .filter((p) => !add.has(p.player_id))
                      .map((p) => (
                        <li key={p.player_id}>
                          <button
                            type="button"
                            onClick={() => toggle(add, p.player_id, setAdd)}
                            className="w-full flex items-center justify-between min-h-[44px] px-2 rounded-mg-sm text-left text-[15px] hover:bg-mg-surface"
                          >
                            {p.name}
                            <Plus className="h-4 w-4 text-mg-pitch" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </main>
      <footer className="sticky bottom-0 bg-mg-surface px-5 sm:px-6 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] max-w-xl w-full mx-auto">
        <button
          type="button"
          onClick={save}
          disabled={busy || players === null}
          className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          Listo
        </button>
      </footer>
    </div>
  );
};

/** Aviso en "Mis equipos" para cada equipo que pasó a la temporada nueva y falta revisar. */
export const SeasonRosterPrompt = () => {
  const [pending, setPending] = useState<Pending[]>([]);
  const [open, setOpen] = useState<Pending | null>(null);

  const load = () =>
    supabase.rpc('season_rosters_pending').then(({ data, error }) => {
      if (!error && Array.isArray(data)) setPending(data as Pending[]);
    });

  useEffect(() => {
    load();
  }, []);

  if (pending.length === 0) return null;

  return (
    <>
      <div className="space-y-2.5">
        {pending.map((p) => (
          <section key={p.team_id} className="rounded-mg-lg bg-mg-pitch-tint text-mg-pitch-deep p-4 flex flex-wrap items-center gap-3">
            <Crest name={p.team_name} logo={p.logo} size={36} />
            <div className="flex-1 min-w-[200px]">
              <p className="font-bold text-[16px]">
                Temporada {p.season}: el plantel de {p.team_name} ya pasó
              </p>
              <p className="text-[14px]">
                {p.series}
                {p.league_name ? ` en ${p.league_name}` : ''}. Revisa quién sigue y agrega a los nuevos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(p)}
              className="mg-press min-h-[44px] px-4 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-bold"
            >
              Revisar plantel
            </button>
          </section>
        ))}
      </div>
      {open && (
        <RosterReview
          team={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            load();
          }}
        />
      )}
    </>
  );
};
