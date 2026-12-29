import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Archive, ArrowLeft, Check, ChevronDown, Link2, Loader2, Plus, Shirt, Users, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Crest } from '../home/MyTeamHub';

/**
 * "Empezar temporada nueva" para el administrador de la liga (league_start_season).
 *   0. Temporada actual: si falta algo por jugar, no deja seguir y dice qué falta.
 *   1. ¿Qué series siguen? (y series nuevas)
 *   2. Clubes de cada serie (quitar o agregar)
 *   3. Confirmar: qué pasa con seguidores, planteles, historial y link
 */

interface Club {
  base_team_id: string;
  name: string;
  logo: string | null;
  players?: number;
}
interface SeriesStatus {
  id: string;
  label: string;
  done: boolean;
  pending_matches: number;
  pending_playoffs: number;
  pending_rounds: string | null;
  clubs: Club[];
}
interface Status {
  season: string | null;
  next_season: string;
  series: SeriesStatus[];
  all_done: boolean;
  followers: number;
  club_pool: Club[];
}
interface Draft {
  key: string;
  from: string | null;
  label: string;
  keep: boolean;
  clubs: Club[];
}

const field =
  'w-full h-[52px] px-4 rounded-mg-md border border-mg-line bg-mg-surface text-[16px] text-mg-ink placeholder:text-mg-muted focus:outline-none focus:border-mg-pitch focus:ring-2 focus:ring-mg-pitch/20';

const pendingText = (s: SeriesStatus) => {
  const parts: string[] = [];
  if (s.pending_matches > 0) parts.push(`${s.pending_matches} ${s.pending_matches === 1 ? 'partido' : 'partidos'} por jugar`);
  if (s.pending_playoffs > 0) parts.push(`falta ${s.pending_rounds ?? 'playoffs'}`);
  return parts.join(' y ');
};

export const SeasonWizard = ({
  leagueId,
  leagueName,
  onClose,
  onStarted,
}: {
  leagueId: string;
  leagueName: string;
  onClose: () => void;
  onStarted: (season: string) => void;
}) => {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [newSeries, setNewSeries] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    supabase.rpc('league_season_status', { p_league: leagueId }).then(({ data, error: err }) => {
      if (err || !data) {
        setError('No pudimos cargar la temporada. Revisa tu conexión e intenta de nuevo.');
        return;
      }
      const st = data as Status;
      setStatus(st);
      setName(st.next_season || '');
      setDrafts(st.series.map((s) => ({ key: s.id, from: s.id, label: s.label, keep: true, clubs: s.clubs.filter((c) => c.base_team_id) })));
      setOpen(st.series[0]?.id ?? null);
    });
  }, [leagueId]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  // Cerrar con Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const kept = drafts.filter((d) => d.keep);
  const totalClubs = kept.reduce((n, d) => n + d.clubs.length, 0);
  const nameOk = name.trim().length >= 2 && name.trim() !== (status?.season ?? '');

  const addSeries = () => {
    const label = newSeries.trim();
    if (label.length < 2) return;
    const key = `new-${Date.now()}`;
    setDrafts((d) => [...d, { key, from: null, label, keep: true, clubs: [] }]);
    setNewSeries('');
  };

  const setClubs = (key: string, fn: (c: Club[]) => Club[]) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, clubs: fn(x.clubs) } : x)));

  const start = async () => {
    setBusy(true);
    setError('');
    const payload = kept.map((d) => ({ from: d.from, name: d.from ? undefined : d.label, clubs: d.clubs.map((c) => c.base_team_id) }));
    const { error: err } = await supabase.rpc('league_start_season', { p_league: leagueId, p_season: name.trim(), p_series: payload });
    setBusy(false);
    if (err) {
      setError(err.message || 'No pudimos empezar la temporada. Intenta de nuevo.');
      return;
    }
    onStarted(name.trim());
  };

  const poolFor = useMemo(
    () => (d: Draft) => (status?.club_pool ?? []).filter((c) => !d.clubs.some((x) => x.base_team_id === c.base_team_id)),
    [status]
  );

  const back = () => (step > 0 ? setStep(step - 1) : onClose());
  const total = 4;

  return (
    <div role="dialog" aria-modal="true" aria-label="Temporadas de la liga" className="fixed inset-0 z-[80] bg-mg-surface text-mg-ink flex flex-col overflow-y-auto">
      <header className="sticky top-0 z-10 bg-mg-surface flex items-center gap-3 px-4 sm:px-6 pt-[max(14px,env(safe-area-inset-top))] pb-3 max-w-xl w-full mx-auto">
        <button type="button" onClick={back} disabled={busy} className="mg-press h-11 w-11 -ml-1.5 grid place-items-center rounded-full" aria-label={step > 0 ? 'Volver' : 'Cerrar'}>
          {step > 0 ? <ArrowLeft className="h-[22px] w-[22px]" aria-hidden="true" /> : <X className="h-[22px] w-[22px]" aria-hidden="true" />}
        </button>
        {step === 0 ? (
          <span className="font-bold text-[17px]">Temporadas</span>
        ) : (
          <>
            <div className="flex-1 h-1.5 rounded-full bg-mg-surface-2 overflow-hidden" role="progressbar" aria-valuemin={1} aria-valuemax={total - 1} aria-valuenow={step} aria-label="Avance">
              <div className="h-full rounded-full bg-mg-pitch transition-[width] duration-300 ease-out" style={{ width: `${(step / (total - 1)) * 100}%` }} />
            </div>
            <span className="text-[13px] font-semibold text-mg-muted tabular-nums">
              {step} de {total - 1}
            </span>
          </>
        )}
      </header>

      <main className="flex-1 px-5 sm:px-6 max-w-xl w-full mx-auto pb-6">
        {error && (
          <p role="alert" className="mb-4 flex items-start gap-2 rounded-mg-md bg-mg-danger-tint text-mg-danger px-3 py-2.5 text-[14px] font-semibold">
            <AlertCircle className="h-5 w-5 flex-none" aria-hidden="true" /> {error}
          </p>
        )}
        {!status && !error && (
          <div className="py-16 grid place-items-center text-mg-muted" role="status">
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            <span className="sr-only">Cargando</span>
          </div>
        )}

        {status && step === 0 && (
          <>
            <p className="inline-flex items-center gap-2 rounded-full bg-mg-pitch-tint text-mg-pitch-deep pl-1.5 pr-3.5 py-1.5 mt-1 mb-4 font-semibold text-[15px]">
              <Crest name={leagueName} logo={null} size={24} /> {leagueName}
            </p>
            <section className="rounded-mg-lg border border-mg-line p-5">
              <p className="text-[13px] font-semibold text-mg-muted">Temporada actual</p>
              <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[40px] leading-none mt-1 outline-none">
                {status.season ?? 'Sin nombre'}
              </h1>
              <p className="text-[15px] text-mg-muted mt-1">
                {status.series.length} series, {status.series.reduce((n, s) => n + s.clubs.length, 0)} equipos, {status.followers} seguidores
              </p>
              <div className="h-px bg-mg-line my-4" />
              {status.all_done ? (
                <>
                  <p className="font-bold text-[17px]">La temporada {status.season} terminó</p>
                  <p className="text-[15px] text-mg-muted mt-1 mb-4">
                    Empieza la siguiente copiando series, clubes y planteles. La {status.season} queda guardada en el historial.
                  </p>
                  <label htmlFor="season-name" className="block text-[14px] font-semibold mb-1.5">
                    Nombre de la temporada nueva
                  </label>
                  <input
                    id="season-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={20}
                    inputMode="text"
                    placeholder="Por ejemplo 2027"
                    className={field}
                  />
                  {!nameOk && name.trim() === status.season && (
                    <p className="text-[13px] text-mg-danger mt-1.5">Debe ser distinto de la temporada actual.</p>
                  )}
                </>
              ) : (
                <>
                  <p className="font-bold text-[17px]">Primero termina la temporada {status.season}</p>
                  <p className="text-[15px] text-mg-muted mt-1 mb-3">
                    La temporada nueva se puede empezar cuando todos los partidos y llaves estén jugados. Falta:
                  </p>
                  <ul className="space-y-2">
                    {status.series
                      .filter((s) => !s.done)
                      .map((s) => (
                        <li key={s.id} className="flex items-start gap-2 text-[15px]">
                          <span className="mt-1.5 h-2 w-2 rounded-full bg-mg-flame flex-none" aria-hidden="true" />
                          <span>
                            <b>{s.label}:</b> {pendingText(s)}
                          </span>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </section>
          </>
        )}

        {status && step === 1 && (
          <>
            <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[34px] leading-none mt-2 outline-none">
              ¿Qué series siguen en {name.trim()}?
            </h1>
            <p className="text-[16px] text-mg-muted mt-2 mb-5">
              Copiamos las series de {status.season} con sus clubes y planteles. Quita las que no van.
            </p>
            <ul className="space-y-2.5">
              {drafts.map((d) => (
                <li key={d.key}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={d.keep}
                    onClick={() => setDrafts((all) => all.map((x) => (x.key === d.key ? { ...x, keep: !x.keep } : x)))}
                    className={`mg-press w-full flex items-center gap-3 text-left rounded-[14px] border-[1.5px] px-4 py-3 ${
                      d.keep ? 'border-mg-pitch bg-mg-pitch-tint shadow-[inset_0_0_0_1px_var(--mg-pitch)]' : 'border-mg-line bg-mg-surface'
                    }`}
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-[16px]">{d.label}</span>
                      <span className="block text-[14px] text-mg-muted">
                        {d.from ? `${d.clubs.length} clubes, planteles copiados` : 'Serie nueva'}
                      </span>
                    </span>
                    <span
                      className={`h-6 w-6 flex-none rounded-md border-[1.5px] grid place-items-center ${d.keep ? 'bg-mg-pitch border-mg-pitch text-white' : 'border-mg-line-strong'}`}
                      aria-hidden="true"
                    >
                      {d.keep && <Check className="h-4 w-4" />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2 mt-4">
              <label className="flex-1">
                <span className="sr-only">Nombre de la serie nueva</span>
                <input
                  value={newSeries}
                  onChange={(e) => setNewSeries(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSeries())}
                  maxLength={60}
                  placeholder="Agregar una serie nueva"
                  enterKeyHint="done"
                  className={field}
                />
              </label>
              <button
                type="button"
                onClick={addSeries}
                disabled={newSeries.trim().length < 2}
                className="mg-press h-[52px] px-4 rounded-mg-md border border-mg-pitch text-mg-pitch-deep font-bold disabled:opacity-40"
              >
                Agregar
              </button>
            </div>
          </>
        )}

        {status && step === 2 && (
          <>
            <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[34px] leading-none mt-2 outline-none">
              Revisa los clubes
            </h1>
            <p className="text-[16px] text-mg-muted mt-2 mb-5">Toca una serie para quitar o agregar clubes.</p>
            <div className="space-y-2.5">
              {kept.map((d) => {
                const isOpen = open === d.key;
                const pool = poolFor(d);
                return (
                  <section key={d.key} className="rounded-[14px] border border-mg-line overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : d.key)}
                      className={`w-full flex items-center justify-between gap-3 px-4 min-h-[52px] text-left font-bold ${isOpen ? 'bg-mg-surface-2' : ''}`}
                    >
                      <span>{d.label}</span>
                      <span className="flex items-center gap-1 font-normal text-mg-muted text-[15px]">
                        {d.clubs.length} clubes <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </span>
                    </button>
                    {isOpen && (
                      <div className="p-3.5">
                        <ul className="flex flex-wrap gap-2">
                          {d.clubs.map((c) => (
                            <li key={c.base_team_id}>
                              <button
                                type="button"
                                onClick={() => setClubs(d.key, (cl) => cl.filter((x) => x.base_team_id !== c.base_team_id))}
                                className="mg-press inline-flex items-center gap-1.5 rounded-full border border-mg-line pl-1.5 pr-2.5 min-h-[36px] text-[14px]"
                                aria-label={`Quitar ${c.name} de ${d.label}`}
                              >
                                <Crest name={c.name} logo={c.logo} size={20} />
                                {c.name}
                                <X className="h-3.5 w-3.5 text-mg-muted" aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                          <li>
                            <button
                              type="button"
                              onClick={() => setAdding(adding === d.key ? null : d.key)}
                              aria-expanded={adding === d.key}
                              className="mg-press inline-flex items-center gap-1 rounded-full border-[1.5px] border-dashed border-mg-pitch text-mg-pitch font-semibold px-3 min-h-[36px] text-[14px]"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" /> Agregar club
                            </button>
                          </li>
                        </ul>
                        {adding === d.key && (
                          <div className="mt-3 rounded-mg-md bg-mg-surface-2 p-2 max-h-[260px] overflow-y-auto">
                            {pool.length === 0 ? (
                              <p className="text-[14px] text-mg-muted p-2">
                                Todos los clubes de la liga ya están en esta serie. Los clubes nuevos se agregan en "Administrar liga".
                              </p>
                            ) : (
                              <ul>
                                {pool.map((c) => (
                                  <li key={c.base_team_id}>
                                    <button
                                      type="button"
                                      onClick={() => setClubs(d.key, (cl) => [...cl, c].sort((a, b) => a.name.localeCompare(b.name, 'es')))}
                                      className="w-full flex items-center gap-2.5 min-h-[44px] px-2 rounded-mg-sm text-left text-[15px] hover:bg-mg-surface"
                                    >
                                      <Crest name={c.name} logo={c.logo} size={22} />
                                      <span className="flex-1">{c.name}</span>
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
                  </section>
                );
              })}
            </div>
          </>
        )}

        {status && step === 3 && (
          <>
            <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[34px] leading-none mt-2 outline-none">
              Todo listo para la {name.trim()}
            </h1>
            <p className="text-[16px] text-mg-muted mt-2 mb-3">
              {kept.length} series y {totalClubs} equipos. Esto pasa al confirmar:
            </p>
            <ul>
              {[
                {
                  icon: Users,
                  title: `${status.followers} ${status.followers === 1 ? 'seguidor pasa' : 'seguidores pasan'} a la ${name.trim()}`,
                  text: `Reciben el aviso "Empezó la temporada ${name.trim()}". Nadie tiene que volver a seguir la liga.`,
                },
                { icon: Shirt, title: 'Planteles copiados', text: 'Cada capitán ve su plantel y solo quita o agrega a los que cambian.' },
                { icon: Archive, title: `La ${status.season} queda en el historial`, text: 'Tablas, campeones, llaves y fotos se siguen viendo.' },
                { icon: Link2, title: 'Mismo link de la liga', text: 'Los links compartidos siguen funcionando.' },
              ].map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-3 py-3 border-b border-mg-line last:border-b-0">
                  <Icon className="h-5 w-5 text-mg-pitch flex-none mt-0.5" aria-hidden="true" />
                  <span>
                    <span className="block font-bold text-[16px]">{title}</span>
                    <span className="block text-[14px] text-mg-muted">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>

      {status && (
        <footer className="sticky bottom-0 bg-mg-surface px-5 sm:px-6 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] max-w-xl w-full mx-auto">
          {step === 0 && (
            <button
              type="button"
              disabled={!status.all_done || !nameOk}
              onClick={() => setStep(1)}
              className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold disabled:bg-mg-line disabled:text-mg-muted"
            >
              {status.all_done ? `Empezar temporada ${name.trim()}` : `Falta terminar la ${status.season}`}
            </button>
          )}
          {(step === 1 || step === 2) && (
            <button
              type="button"
              disabled={kept.length === 0}
              onClick={() => setStep(step + 1)}
              className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold disabled:bg-mg-line disabled:text-mg-muted"
            >
              Continuar
            </button>
          )}
          {step === 3 && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={start}
                className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
                Empezar temporada {name.trim()}
              </button>
              <button type="button" onClick={back} disabled={busy} className="w-full min-h-[44px] mt-2 text-mg-pitch font-semibold">
                Volver
              </button>
            </>
          )}
        </footer>
      )}
    </div>
  );
};
