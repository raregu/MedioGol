import { useCallback, useEffect, useState } from 'react';
import { Bell, Mail, Phone, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ContactRequest, ContactStatus, INTEREST_LABEL } from '../hooks/useContactRequests';

const PAGE = 20;
const COLUMNS = 'id, interest, contact_name, organization, email, phone, message, status, created_at';

/** Campanita del admin del sistema: solicitudes de contacto llegadas desde /planes. */
export const ContactRequestsModal = ({
  onClose,
  onChanged,
  captainPending,
  onOpenCaptain,
}: {
  onClose: () => void;
  onChanged: () => void;
  captainPending: number;
  onOpenCaptain: () => void;
}) => {
  const [filter, setFilter] = useState<'new' | 'all'>('new');
  const [rows, setRows] = useState<ContactRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (offset = 0) => {
      setLoading(true);
      setError('');
      let q = supabase.from('contact_requests').select(COLUMNS).order('created_at', { ascending: false }).range(offset, offset + PAGE);
      q = filter === 'new' ? q.eq('status', 'new') : q.neq('status', 'closed');
      const { data, error: e } = await q;
      setLoading(false);
      if (e) {
        console.error('contact_requests (list)', e);
        setError('No pudimos cargar las solicitudes.');
        return;
      }
      const list = (data as ContactRequest[]) || [];
      setHasMore(list.length > PAGE);
      const page = list.slice(0, PAGE);
      setRows((prev) => (offset === 0 ? page : [...prev, ...page]));
    },
    [filter]
  );

  useEffect(() => {
    load(0);
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setStatus = async (id: string, status: ContactStatus) => {
    setBusy(id);
    const { error: e } = await supabase.rpc('set_contact_request_status', { p_id: id, p_status: status });
    setBusy(null);
    if (e) {
      setError('No se pudo actualizar. Intenta de nuevo.');
      return;
    }
    setRows((prev) =>
      prev.flatMap((r) => {
        if (r.id !== id) return [r];
        if (status === 'closed' || (filter === 'new' && status !== 'new')) return [];
        return [{ ...r, status }];
      })
    );
    onChanged();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center sm:p-4 z-50 font-sans text-mg-ink"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-mg-surface w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-mg-lg sm:rounded-mg-lg shadow-mg-card">
        <div className="sticky top-0 bg-mg-surface border-b border-mg-line px-5 py-4 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-mg-pitch-deep" aria-hidden="true" />
            <h2 id="contact-title" className="text-lg font-extrabold">
              Solicitudes de contacto
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="h-11 w-11 inline-flex items-center justify-center rounded-mg-md hover:bg-mg-surface-2">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {captainPending > 0 && (
            <button
              type="button"
              onClick={onOpenCaptain}
              className="w-full text-left min-h-[44px] px-4 py-2 rounded-mg-md bg-mg-pitch-tint text-mg-pitch-deep font-bold text-sm"
            >
              Tienes {captainPending} {captainPending === 1 ? 'notificación' : 'notificaciones'} de capitán. Ver
            </button>
          )}

          <div className="flex gap-2" role="group" aria-label="Filtrar solicitudes">
            {(['new', 'all'] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`min-h-[40px] px-4 rounded-full text-sm font-bold border ${
                  filter === f ? 'bg-mg-navy text-mg-on-navy border-mg-navy' : 'bg-mg-surface border-mg-line-strong'
                }`}
              >
                {f === 'new' ? 'Nuevas' : 'Todas las abiertas'}
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" className="bg-mg-danger-tint rounded-mg-md px-4 py-2 text-sm font-semibold">
              {error}
            </p>
          )}

          {!loading && rows.length === 0 && !error && (
            <p className="text-sm text-mg-muted py-8 text-center">{filter === 'new' ? 'No hay solicitudes nuevas.' : 'No hay solicitudes abiertas.'}</p>
          )}

          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="border border-mg-line rounded-mg-md p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold px-2 py-1 rounded-full bg-mg-pitch-tint text-mg-pitch-deep">{INTEREST_LABEL[r.interest]}</span>
                  {r.status === 'new' && <span className="text-xs font-extrabold px-2 py-1 rounded-full bg-amber-100 text-amber-900">Nueva</span>}
                  <span className="text-xs text-mg-muted ml-auto">
                    {new Date(r.created_at).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </div>
                <p className="font-extrabold">
                  {r.contact_name} <span className="font-semibold text-mg-muted">· {r.organization}</span>
                </p>
                <p className="text-sm whitespace-pre-line break-words">{r.message}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <a href={`mailto:${r.email}`} className="inline-flex items-center gap-1.5 min-h-[36px] font-bold text-mg-pitch-deep hover:underline break-all">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    {r.email}
                  </a>
                  {r.phone && (
                    <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 min-h-[36px] font-bold text-mg-pitch-deep hover:underline">
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      {r.phone}
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {r.status === 'new' ? (
                    <button
                      type="button"
                      disabled={busy === r.id}
                      onClick={() => setStatus(r.id, 'read')}
                      className="min-h-[40px] px-4 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-extrabold text-sm disabled:opacity-50"
                    >
                      Marcar como vista
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === r.id}
                      onClick={() => setStatus(r.id, 'new')}
                      className="min-h-[40px] px-4 rounded-mg-md border border-mg-line-strong font-extrabold text-sm disabled:opacity-50"
                    >
                      Volver a nueva
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy === r.id}
                    onClick={() => setStatus(r.id, 'closed')}
                    className="min-h-[40px] px-4 rounded-mg-md border border-mg-line-strong font-extrabold text-sm disabled:opacity-50"
                  >
                    Cerrar
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {loading && (
            <div className="flex justify-center py-6" role="status">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-mg-pitch" aria-hidden="true" />
              <span className="sr-only">Cargando…</span>
            </div>
          )}
          {hasMore && !loading && (
            <button type="button" onClick={() => load(rows.length)} className="w-full min-h-[44px] rounded-mg-md border border-mg-line-strong font-bold text-sm">
              Ver más
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
