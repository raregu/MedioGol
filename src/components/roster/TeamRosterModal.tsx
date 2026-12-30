import { useCallback, useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Lock, Unlock, Search, UserMinus, UserPlus, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { RosterImportModal } from '../RosterImportModal';
import { RosterState, formatDateTime, notifyRosterChanged, rosterErrorText } from '../../hooks/useRosterRequests';

interface RosterRow {
  id: string;
  player_id: string;
  is_active: boolean;
  left_at: string | null;
  name: string;
  jersey: number | null;
}

interface RequestRow {
  id: string;
  kind: 'add' | 'remove';
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  note: string | null;
  review_note: string | null;
  created_at: string;
  player_id: string;
  name: string;
}

interface Found {
  id: string;
  full_name: string;
}

const btn = 'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-mg-md font-extrabold text-sm disabled:opacity-50';
const primary = `${btn} bg-mg-pitch text-mg-on-pitch`;
const secondary = `${btn} border border-mg-line-strong bg-mg-surface text-mg-ink`;

const STATUS_LABEL: Record<RequestRow['status'], string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  cancelled: 'Anulada',
};

const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

type RawRoster = { id: string; player_id: string; is_active: boolean | null; left_at: string | null; player_profiles: PP | PP[] | null };
type PP = { full_name?: string; jersey_number?: number | null };
type RawRequest = Omit<RequestRow, 'name'> & { player_profiles: PP | PP[] | null };

/**
 * Nómina de un equipo en un campeonato.
 * - Organizador: agrega, da de baja y reincorpora siempre; aprueba o rechaza lo que pide el capitán.
 * - Capitán: con la nómina abierta la maneja; cerrada, solo pide altas y bajas.
 * - Los demás: solo la ven.
 */
export const TeamRosterModal = ({ teamId, teamName, onClose }: { teamId: string; teamName: string; onClose: () => void }) => {
  const [state, setState] = useState<RosterState | null>(null);
  const [rows, setRows] = useState<RosterRow[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [showBajas, setShowBajas] = useState(false);
  const searchSeq = useRef(0);

  const load = useCallback(async () => {
    setError('');
    const [st, tp, rq] = await Promise.all([
      supabase.rpc('team_roster_state', { p_team: teamId }),
      supabase
        .from('team_players')
        .select('id, player_id, is_active, left_at, player_profiles(full_name, jersey_number)')
        .eq('team_id', teamId)
        .order('joined_at', { ascending: true })
        .limit(200),
      supabase
        .from('roster_change_requests')
        .select('id, kind, status, note, review_note, created_at, player_id, player_profiles(full_name)')
        .eq('team_id', teamId)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);
    setLoading(false);
    if (tp.error) {
      console.error('team_players', tp.error);
      setError('No pudimos cargar la nómina.');
      return;
    }
    if (st.error) console.error('team_roster_state', st.error);
    setState((st.data as RosterState | null) ?? { closes_at: null, locked: false, organizer: false, captain: false });
    setRows(
      ((tp.data as unknown as RawRoster[]) || []).map((r) => {
        const pp = one(r.player_profiles);
        return { id: r.id, player_id: r.player_id, is_active: r.is_active !== false, left_at: r.left_at, name: pp?.full_name || 'Jugador', jersey: pp?.jersey_number ?? null };
      })
    );
    // Sin la migración (o sin permiso) la tabla de solicitudes no responde: se sigue sin ellas
    setRequests(
      rq.error
        ? []
        : ((rq.data as unknown as RawRequest[]) || []).map(({ player_profiles, ...r }) => ({ ...r, name: one(player_profiles)?.full_name || 'Jugador' }))
    );
  }, [teamId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !showImport && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, showImport]);

  const locked = !!state?.locked;
  const organizer = !!state?.organizer;
  const captain = !!state?.captain;
  const canEdit = organizer || (captain && !locked);
  const canRequest = !organizer && captain && locked;
  const active = rows.filter((r) => r.is_active);
  const bajas = rows.filter((r) => !r.is_active);
  const pending = requests.filter((r) => r.status === 'pending');
  const pendingFor = (playerId: string) => pending.find((r) => r.player_id === playerId);
  const activeIds = new Set(active.map((r) => r.player_id));

  // Búsqueda de jugadores para agregar o pedir alta
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !(canEdit || canRequest)) {
      setFound([]);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    const t = window.setTimeout(async () => {
      const safe = q.replace(/[%_\\]/g, (m) => `\\${m}`);
      const { data, error: e } = await supabase.from('player_profiles').select('id, full_name').ilike('full_name', `%${safe}%`).order('full_name').limit(10);
      if (seq !== searchSeq.current) return;
      setSearching(false);
      if (e) {
        console.error('player search', e);
        return;
      }
      setFound(((data as Found[]) || []).filter((p) => !activeIds.has(p.id)));
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, canEdit, canRequest, rows]);

  const run = async (key: string, fn: () => PromiseLike<{ error: unknown }>, ok: string, fail: string) => {
    setBusy(key);
    setError('');
    setNotice('');
    const { error: e } = await fn();
    setBusy(null);
    if (e) {
      setError(rosterErrorText(e, fail));
      return false;
    }
    setNotice(ok);
    notifyRosterChanged();
    await load();
    return true;
  };

  const setPlayer = (playerId: string, activeFlag: boolean, name: string) =>
    run(
      playerId,
      () => supabase.rpc('roster_set_player', { p_team: teamId, p_player: playerId, p_active: activeFlag }),
      activeFlag ? `${name} quedó en la nómina.` : `${name} quedó de baja. Sus goles y tarjetas se mantienen.`,
      'No se pudo actualizar la nómina.'
    );

  const requestChange = (playerId: string, kind: 'add' | 'remove', name: string) =>
    run(
      playerId,
      () => supabase.rpc('request_roster_change', { p_team: teamId, p_player: playerId, p_kind: kind, p_note: note.trim() || null }),
      kind === 'add' ? `Pediste el alta de ${name}. El organizador la revisará.` : `Pediste la baja de ${name}. El organizador la revisará.`,
      'No se pudo enviar la solicitud.'
    ).then((ok) => ok && setNote(''));

  const pick = async (p: Found) => {
    const ok = canRequest ? await requestChange(p.id, 'add', p.full_name) : await setPlayer(p.id, true, p.full_name);
    if (ok) {
      setQuery('');
      setFound([]);
    }
  };

  const statusLine = () => {
    if (!state) return null;
    if (locked)
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Nómina cerrada desde {formatDateTime(state.closes_at!)}
        </span>
      );
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold px-2.5 py-1 rounded-full bg-mg-pitch-tint text-mg-pitch-deep">
        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
        {state.closes_at ? `Nómina abierta hasta ${formatDateTime(state.closes_at)}` : 'Nómina abierta'}
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center sm:p-4 z-50 font-sans text-mg-ink"
      role="dialog"
      aria-modal="true"
      aria-labelledby="roster-modal-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-mg-surface w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-mg-lg sm:rounded-mg-lg shadow-mg-card">
        <div className="sticky top-0 z-10 bg-mg-surface border-b border-mg-line px-5 py-4 flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-bold text-mg-muted">Nómina</p>
            <h2 id="roster-modal-title" className="text-lg font-extrabold leading-tight break-words">
              {teamName}
            </h2>
            {statusLine()}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="h-11 w-11 flex-shrink-0 inline-flex items-center justify-center rounded-mg-md hover:bg-mg-surface-2">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {loading ? (
            <div className="flex justify-center py-10" role="status">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-mg-pitch" aria-hidden="true" />
              <span className="sr-only">Cargando…</span>
            </div>
          ) : (
            <>
              {canRequest && (
                <p className="text-sm bg-amber-50 border border-amber-200 rounded-mg-md px-4 py-3">
                  El organizador cerró la nómina. Puedes pedir altas y bajas; él las aprueba.
                </p>
              )}
              {!canEdit && !canRequest && locked && (
                <p className="text-sm text-mg-muted">La nómina está cerrada. Los cambios los hace el organizador del campeonato.</p>
              )}

              <p aria-live="polite" className={notice ? 'text-sm font-semibold text-mg-pitch-deep' : 'sr-only'}>
                {notice}
              </p>
              {error && (
                <p role="alert" className="bg-mg-danger-tint rounded-mg-md px-4 py-2 text-sm font-semibold">
                  {error}
                </p>
              )}

              {organizer && pending.length > 0 && (
                <section aria-labelledby="roster-req-title" className="space-y-2">
                  <h3 id="roster-req-title" className="text-sm font-extrabold">
                    Solicitudes del capitán ({pending.length})
                  </h3>
                  <ul className="space-y-2">
                    {pending.map((r) => (
                      <li key={r.id} className="bg-mg-surface-2 border border-mg-line rounded-mg-md p-3 flex flex-wrap items-center gap-2">
                        <span className="flex-1 min-w-[12rem] text-sm">
                          <span className="font-extrabold">{r.kind === 'add' ? 'Alta' : 'Baja'}:</span> {r.name}
                          {r.note && <span className="block text-xs text-mg-muted">“{r.note}”</span>}
                        </span>
                        <button
                          type="button"
                          disabled={busy === r.id}
                          onClick={() => run(r.id, () => supabase.rpc('review_roster_change', { p_id: r.id, p_approve: true, p_note: null }), `Solicitud de ${r.name} aprobada.`, 'No se pudo aprobar.')}
                          className={primary}
                        >
                          Aprobar
                        </button>
                        <button
                          type="button"
                          disabled={busy === r.id}
                          onClick={() => run(r.id, () => supabase.rpc('review_roster_change', { p_id: r.id, p_approve: false, p_note: null }), `Solicitud de ${r.name} rechazada.`, 'No se pudo rechazar.')}
                          className={secondary}
                        >
                          Rechazar
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {(canEdit || canRequest) && (
                <section aria-labelledby="roster-add-title" className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id="roster-add-title" className="text-sm font-extrabold">
                      {canRequest ? 'Pedir alta de un jugador' : 'Agregar jugador'}
                    </h3>
                    {canEdit && (
                      <button type="button" onClick={() => setShowImport(true)} className={secondary}>
                        <FileSpreadsheet className="h-4 w-4 text-mg-pitch-deep" aria-hidden="true" /> Cargar desde Excel
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Search className="h-4 w-4 text-mg-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <label htmlFor="roster-search" className="sr-only">
                      Buscar jugador por nombre
                    </label>
                    <input
                      id="roster-search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Buscar jugador por nombre"
                      autoComplete="off"
                      className="w-full min-h-[44px] pl-9 pr-3 border border-mg-line-strong rounded-mg-md bg-mg-surface"
                    />
                  </div>
                  {canRequest && (
                    <>
                      <label htmlFor="roster-note" className="sr-only">
                        Comentario para el organizador (opcional)
                      </label>
                      <input
                        id="roster-note"
                        value={note}
                        maxLength={300}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Comentario para el organizador (opcional)"
                        className="w-full min-h-[40px] px-3 border border-mg-line rounded-mg-md bg-mg-surface text-sm"
                      />
                    </>
                  )}
                  {searching && query.trim().length >= 2 && <p className="text-xs text-mg-muted">Buscando…</p>}
                  {found.length > 0 && (
                    <ul className="border border-mg-line rounded-mg-md divide-y divide-mg-line">
                      {found.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-sm font-semibold break-words">{p.full_name}</span>
                          <button type="button" disabled={busy === p.id || !!pendingFor(p.id)} onClick={() => pick(p)} className={secondary}>
                            <UserPlus className="h-4 w-4" aria-hidden="true" />
                            {pendingFor(p.id) ? 'Ya pedida' : canRequest ? 'Pedir alta' : 'Agregar'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!searching && query.trim().length >= 2 && found.length === 0 && (
                    <p className="text-xs text-mg-muted">
                      No encontramos jugadores con ese nombre.{canEdit ? ' Los jugadores sin cuenta se cargan con el Excel.' : ''}
                    </p>
                  )}
                </section>
              )}

              <section aria-labelledby="roster-list-title" className="space-y-2">
                <h3 id="roster-list-title" className="text-sm font-extrabold">
                  Jugadores ({active.length})
                </h3>
                {active.length === 0 ? (
                  <p className="text-sm text-mg-muted">Aún no hay jugadores en la nómina.</p>
                ) : (
                  <ul className="border border-mg-line rounded-mg-md divide-y divide-mg-line">
                    {active.map((r) => {
                      const req = pendingFor(r.player_id);
                      return (
                        <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 min-h-[48px]">
                          <span className="text-sm break-words">
                            {r.jersey != null && <span className="font-extrabold mr-1.5">{r.jersey}</span>}
                            {r.name}
                          </span>
                          {canEdit && (
                            <button type="button" disabled={busy === r.player_id} onClick={() => setPlayer(r.player_id, false, r.name)} className={secondary}>
                              <UserMinus className="h-4 w-4" aria-hidden="true" /> Dar de baja
                            </button>
                          )}
                          {canRequest &&
                            (req ? (
                              <span className="text-xs font-bold text-amber-900 bg-amber-100 px-2 py-1 rounded-full">{req.kind === 'remove' ? 'Baja pedida' : 'Pedida'}</span>
                            ) : (
                              <button type="button" disabled={busy === r.player_id} onClick={() => requestChange(r.player_id, 'remove', r.name)} className={secondary}>
                                Pedir baja
                              </button>
                            ))}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {bajas.length > 0 && (
                <section className="space-y-2">
                  <button
                    type="button"
                    aria-expanded={showBajas}
                    onClick={() => setShowBajas((v) => !v)}
                    className="min-h-[40px] text-sm font-bold text-mg-pitch-deep underline underline-offset-4"
                  >
                    {showBajas ? 'Ocultar' : 'Ver'} bajas ({bajas.length})
                  </button>
                  {showBajas && (
                    <ul className="border border-mg-line rounded-mg-md divide-y divide-mg-line">
                      {bajas.map((r) => (
                        <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 min-h-[48px]">
                          <span className="text-sm text-mg-muted">
                            <s>{r.name}</s>
                            {r.left_at && <span className="ml-2 text-xs">baja {new Date(r.left_at).toLocaleDateString('es-CL')}</span>}
                          </span>
                          {organizer && (
                            <button type="button" disabled={busy === r.player_id} onClick={() => setPlayer(r.player_id, true, r.name)} className={secondary}>
                              Reincorporar
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {captain && !organizer && requests.length > 0 && (
                <section aria-labelledby="roster-mine-title" className="space-y-2">
                  <h3 id="roster-mine-title" className="text-sm font-extrabold">
                    Tus solicitudes
                  </h3>
                  <ul className="space-y-2">
                    {requests.map((r) => (
                      <li key={r.id} className="border border-mg-line rounded-mg-md px-3 py-2 flex flex-wrap items-center gap-2 text-sm">
                        <span className="flex-1 min-w-[10rem]">
                          {r.kind === 'add' ? 'Alta' : 'Baja'}: {r.name}
                          {r.review_note && <span className="block text-xs text-mg-muted">Organizador: {r.review_note}</span>}
                        </span>
                        <span
                          className={`text-xs font-extrabold px-2 py-1 rounded-full ${
                            r.status === 'approved'
                              ? 'bg-mg-pitch-tint text-mg-pitch-deep'
                              : r.status === 'rejected'
                                ? 'bg-mg-danger-tint text-mg-danger'
                                : r.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-mg-surface-2 text-mg-muted'
                          }`}
                        >
                          {STATUS_LABEL[r.status]}
                        </span>
                        {r.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busy === r.id}
                            onClick={() => run(r.id, () => supabase.rpc('cancel_roster_change', { p_id: r.id }), 'Solicitud anulada.', 'No se pudo anular.')}
                            className="min-h-[36px] px-2 text-sm font-bold text-mg-danger"
                          >
                            Anular
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </div>
      {showImport && (
        <RosterImportModal
          teamId={teamId}
          teamName={teamName}
          onClose={() => setShowImport(false)}
          onDone={() => {
            load();
          }}
        />
      )}
    </div>
  );
};
