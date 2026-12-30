import { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatDateTime, rosterErrorText } from '../../hooks/useRosterRequests';

const btn = 'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-mg-md font-extrabold text-sm disabled:opacity-50';

/** "YYYY-MM-DDTHH:mm" en hora local para un input datetime-local */
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * Cierre de nóminas del campeonato (solo organizador): cerrar ahora, programar una fecha o reabrir.
 * Con la nómina cerrada, los capitanes solo pueden pedir altas y bajas.
 */
export const RosterCloseControl = ({
  championshipId,
  closesAt,
  onChanged,
}: {
  championshipId: string;
  closesAt: string | null | undefined;
  onChanged: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState(() => toLocalInput(new Date(Date.now() + 7 * 864e5)));

  const locked = !!closesAt && new Date(closesAt).getTime() <= Date.now();
  const scheduled = !!closesAt && !locked;

  const save = async (value: string | null, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError('');
    const { error: e } = await supabase.rpc('set_championship_roster_close', { p_championship: championshipId, p_closes_at: value });
    setBusy(false);
    if (e) {
      setError(rosterErrorText(e, 'No se pudo guardar el cierre de nóminas.'));
      return;
    }
    setEditing(false);
    onChanged();
  };

  const program = () => {
    const d = new Date(when);
    if (Number.isNaN(d.getTime())) {
      setError('Elige una fecha y hora.');
      return;
    }
    save(d <= new Date() ? new Date().toISOString() : d.toISOString());
  };

  return (
    <section
      aria-labelledby="roster-close-title"
      className={`rounded-mg-lg border p-4 space-y-3 font-sans text-mg-ink ${locked ? 'bg-amber-50 border-amber-200' : 'bg-mg-surface border-mg-line'}`}
    >
      <div className="flex flex-wrap items-start gap-3">
        {locked ? (
          <Lock className="h-5 w-5 text-amber-800 mt-0.5" aria-hidden="true" />
        ) : (
          <Unlock className="h-5 w-5 text-mg-pitch-deep mt-0.5" aria-hidden="true" />
        )}
        <div className="flex-1 min-w-[14rem]">
          <h3 id="roster-close-title" className="font-extrabold">
            {locked ? `Nóminas cerradas desde ${formatDateTime(closesAt!)}` : scheduled ? `Las nóminas se cierran el ${formatDateTime(closesAt!)}` : 'Nóminas abiertas'}
          </h3>
          <p className="text-sm text-mg-muted">
            {locked
              ? 'Solo tú cambias las nóminas. Los capitanes te piden altas y bajas, y te llegan a la campanita.'
              : 'Los capitanes pueden armar su nómina. Al cerrar, solo tú podrás cambiarla.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && (
            <button
              type="button"
              disabled={busy}
              onClick={() => save(new Date().toISOString(), '¿Cerrar las nóminas ahora? Desde ese momento los capitanes solo podrán pedirte cambios.')}
              className={`${btn} bg-mg-navy text-mg-on-navy`}
            >
              <Lock className="h-4 w-4" aria-hidden="true" /> Cerrar ahora
            </button>
          )}
          {!locked && !editing && (
            <button type="button" disabled={busy} onClick={() => setEditing(true)} className={`${btn} border border-mg-line-strong bg-mg-surface`}>
              {scheduled ? 'Cambiar fecha' : 'Programar cierre'}
            </button>
          )}
          {(locked || scheduled) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => save(null, locked ? '¿Reabrir las nóminas? Los capitanes podrán volver a agregar y quitar jugadores.' : undefined)}
              className={`${btn} border border-mg-line-strong bg-mg-surface`}
            >
              {locked ? 'Reabrir' : 'Quitar fecha'}
            </button>
          )}
        </div>
      </div>
      {editing && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor="roster-close-when" className="block text-sm font-bold">
              Fecha y hora de cierre
            </label>
            <input
              id="roster-close-when"
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="min-h-[40px] px-3 border border-mg-line-strong rounded-mg-md bg-mg-surface"
            />
          </div>
          <button type="button" disabled={busy} onClick={program} className={`${btn} bg-mg-pitch text-mg-on-pitch`}>
            Guardar
          </button>
          <button type="button" onClick={() => setEditing(false)} className={`${btn} border border-mg-line-strong bg-mg-surface`}>
            Cancelar
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-mg-danger">
          {error}
        </p>
      )}
    </section>
  );
};
