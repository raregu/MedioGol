import { useCallback, useEffect, useState } from 'react';
import { Link2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { PendingPlayerClaim, notifyClaimsChanged } from '../../hooks/usePlayerClaims';
import { formatDateTime } from '../../hooks/useRosterRequests';

const btn = 'inline-flex items-center justify-center min-h-[40px] px-4 rounded-mg-md font-extrabold text-sm disabled:opacity-50';

/** Campanita del organizador: jugadores que piden unir su cuenta con una ficha sin fecha de nacimiento. */
export const PlayerClaimsModal = ({ onClose }: { onClose: () => void }) => {
  const [rows, setRows] = useState<PendingPlayerClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await supabase.rpc('player_claims_pending', { p_limit: 100 });
    setLoading(false);
    if (e) {
      setError('No pudimos cargar las solicitudes.');
      return;
    }
    setRows((data as PendingPlayerClaim[]) || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const review = async (r: PendingPlayerClaim, approve: boolean) => {
    if (!approve && !window.confirm(`¿Rechazar la solicitud de ${r.account_name || 'este usuario'}?`)) return;
    setBusy(r.id);
    setError('');
    const { error: e } = await supabase.rpc('review_player_claim', { p_id: r.id, p_approve: approve, p_note: null });
    setBusy(null);
    if (e) {
      const x = e as { code?: string; message?: string };
      setError(x.code === '22023' && x.message ? x.message : 'No se pudo guardar.');
      return;
    }
    setRows((prev) => prev.filter((x) => x.id !== r.id));
    notifyClaimsChanged();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center sm:p-4 z-50 font-sans text-mg-ink"
      role="dialog"
      aria-modal="true"
      aria-labelledby="claims-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-mg-surface w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-mg-lg sm:rounded-mg-lg shadow-mg-card">
        <div className="sticky top-0 bg-mg-surface border-b border-mg-line px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-mg-pitch-deep" aria-hidden="true" />
            <h2 id="claims-title" className="text-lg font-extrabold">
              Jugadores que reclaman su ficha
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="h-11 w-11 inline-flex items-center justify-center rounded-mg-md hover:bg-mg-surface-2">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-sm text-mg-muted">
            Estas fichas no tienen fecha de nacimiento cargada, por eso te toca confirmar que la cuenta es del jugador. Al aprobar, su cuenta queda con
            sus goles, tarjetas y equipos.
          </p>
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
                <p className="text-xs text-mg-muted">{formatDateTime(r.created_at)}</p>
                <p className="text-sm">
                  La cuenta <span className="font-extrabold">{r.account_name || 'sin nombre'}</span> dice ser <span className="font-extrabold">{r.player_name}</span>
                </p>
                {r.teams && <p className="text-sm text-mg-muted">{r.teams}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy === r.id} onClick={() => review(r, true)} className={`${btn} bg-mg-pitch text-mg-on-pitch`}>
                    Aprobar
                  </button>
                  <button type="button" disabled={busy === r.id} onClick={() => review(r, false)} className={`${btn} border border-mg-line-strong`}>
                    Rechazar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
