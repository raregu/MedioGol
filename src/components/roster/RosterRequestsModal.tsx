import { useCallback, useEffect, useState } from 'react';
import { Users, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { PendingRosterRequest, formatDateTime, notifyRosterChanged, rosterErrorText } from '../../hooks/useRosterRequests';

const btn = 'inline-flex items-center justify-center min-h-[40px] px-4 rounded-mg-md font-extrabold text-sm disabled:opacity-50';

/** Campanita del organizador: altas y bajas que piden los capitanes con la nómina cerrada. */
export const RosterRequestsModal = ({ onClose }: { onClose: () => void }) => {
  const [rows, setRows] = useState<PendingRosterRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await supabase.rpc('roster_requests_pending', { p_limit: 100 });
    setLoading(false);
    if (e) {
      setError(rosterErrorText(e, 'No pudimos cargar las solicitudes.'));
      return;
    }
    setRows((data as PendingRosterRequest[]) || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const review = async (r: PendingRosterRequest, approve: boolean) => {
    setBusy(r.id);
    setError('');
    const { error: e } = await supabase.rpc('review_roster_change', { p_id: r.id, p_approve: approve, p_note: approve ? null : reason.trim() || null });
    setBusy(null);
    if (e) {
      setError(rosterErrorText(e, 'No se pudo guardar.'));
      return;
    }
    setRejecting(null);
    setReason('');
    setRows((prev) => prev.filter((x) => x.id !== r.id));
    notifyRosterChanged();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center sm:p-4 z-50 font-sans text-mg-ink"
      role="dialog"
      aria-modal="true"
      aria-labelledby="roster-requests-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-mg-surface w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-mg-lg sm:rounded-mg-lg shadow-mg-card">
        <div className="sticky top-0 bg-mg-surface border-b border-mg-line px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-mg-pitch-deep" aria-hidden="true" />
            <h2 id="roster-requests-title" className="text-lg font-extrabold">
              Altas y bajas por aprobar
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="h-11 w-11 inline-flex items-center justify-center rounded-mg-md hover:bg-mg-surface-2">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          {error && (
            <p role="alert" className="bg-mg-danger-tint rounded-mg-md px-4 py-2 text-sm font-semibold">
              {error}
            </p>
          )}
          {loading && (
            <div className="flex justify-center py-8" role="status">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-mg-pitch" aria-hidden="true" />
              <span className="sr-only">Cargando…</span>
            </div>
          )}
          {!loading && rows.length === 0 && !error && <p className="text-sm text-mg-muted py-8 text-center">No hay solicitudes pendientes.</p>}

          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="border border-mg-line rounded-mg-md p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-xs font-extrabold px-2 py-1 rounded-full ${
                      r.kind === 'add' ? 'bg-mg-pitch-tint text-mg-pitch-deep' : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {r.kind === 'add' ? 'Alta' : 'Baja'}
                  </span>
                  <span className="text-xs text-mg-muted ml-auto">{formatDateTime(r.created_at)}</span>
                </div>
                <p className="font-extrabold">{r.player_name}</p>
                <p className="text-sm text-mg-muted">
                  {r.team_name} · {r.championship_name}
                  {r.requested_by_name && <> · pedido por {r.requested_by_name}</>}
                </p>
                {r.note && <p className="text-sm">“{r.note}”</p>}

                {rejecting === r.id ? (
                  <div className="space-y-2">
                    <label htmlFor={`reason-${r.id}`} className="block text-sm font-bold">
                      Motivo (opcional, lo ve el capitán)
                    </label>
                    <input
                      id={`reason-${r.id}`}
                      value={reason}
                      maxLength={300}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full min-h-[40px] px-3 border border-mg-line-strong rounded-mg-md bg-mg-surface text-sm"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy === r.id} onClick={() => review(r, false)} className={`${btn} bg-mg-danger text-white`}>
                        Rechazar
                      </button>
                      <button type="button" onClick={() => setRejecting(null)} className={`${btn} border border-mg-line-strong`}>
                        Volver
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy === r.id} onClick={() => review(r, true)} className={`${btn} bg-mg-pitch text-mg-on-pitch`}>
                      Aprobar
                    </button>
                    <button
                      type="button"
                      disabled={busy === r.id}
                      onClick={() => {
                        setRejecting(r.id);
                        setReason('');
                      }}
                      className={`${btn} border border-mg-line-strong`}
                    >
                      Rechazar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
