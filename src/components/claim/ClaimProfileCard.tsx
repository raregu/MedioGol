import { FormEvent, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Link2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatRut, rutIsValid } from '../../utils/rosterImport';

interface ClaimState {
  has_rut: boolean;
  request: { status: 'pending' | 'rejected'; name: string | null; review_note: string | null } | null;
}

type Result = { status: 'linked' | 'pending' | 'not_found' | 'mismatch'; name?: string };

const btn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-mg-md font-extrabold text-sm disabled:opacity-50';
const field = 'w-full min-h-[44px] px-3 border border-mg-line-strong rounded-mg-md bg-mg-surface text-mg-ink';

/**
 * En el perfil propio: unir la cuenta con la ficha que cargó el organizador (RUT + fecha de nacimiento).
 * Si la ficha no tiene fecha, la aprueba el organizador. La ficha funciona igual si nadie la reclama.
 */
export const ClaimProfileCard = ({ onLinked }: { onLinked: () => void }) => {
  const [state, setState] = useState<ClaimState | null>(null);
  const [rut, setRut] = useState('');
  const [birth, setBirth] = useState('');
  const [errors, setErrors] = useState<{ rut?: string; birth?: string }>({});
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkedName, setLinkedName] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_player_claim');
    if (error) {
      // Sin la migración aplicada no se muestra nada
      if (error.code !== 'PGRST202' && error.code !== '42883') console.error('my_player_claim', error);
      return;
    }
    setState((data as ClaimState) ?? null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (linkedName)
    return (
      <section role="status" className="bg-mg-pitch-tint rounded-mg-lg p-5 font-sans text-mg-pitch-deep flex items-start gap-3">
        <CheckCircle2 className="h-5 w-5 mt-0.5 flex-shrink-0" aria-hidden="true" />
        <p className="font-extrabold">¡Listo! Tu cuenta quedó unida a la ficha de {linkedName}. Ya ves tus goles, tarjetas y equipos.</p>
      </section>
    );
  if (!state) return null;
  // Ya unida (la cuenta tiene RUT) y sin solicitudes abiertas: nada que mostrar
  if (state.has_rut && !state.request) return null;

  const pending = state.request?.status === 'pending';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: { rut?: string; birth?: string } = {};
    if (!rutIsValid(rut)) errs.rut = 'Revisa tu RUT (ej.: 12.345.678-5).';
    if (!birth) errs.birth = 'Ingresa tu fecha de nacimiento.';
    setErrors(errs);
    setMessage(null);
    if (Object.keys(errs).length) {
      document.getElementById(errs.rut ? 'claim-rut' : 'claim-birth')?.focus();
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc('claim_player_profile', { p_rut: rut, p_birth: birth });
    setBusy(false);
    if (error) {
      const x = error as { code?: string; message?: string };
      setMessage({ tone: 'err', text: x.code === '22023' && x.message ? x.message : 'No pudimos revisar tus datos. Intenta de nuevo.' });
      return;
    }
    const r = data as Result;
    if (r.status === 'linked') {
      setLinkedName(r.name || 'tu ficha');
      onLinked();
    } else if (r.status === 'pending') {
      setMessage({ tone: 'warn', text: `Encontramos la ficha de ${r.name}. El organizador de tu liga la confirmará.` });
      load();
    } else if (r.status === 'mismatch') {
      setMessage({ tone: 'err', text: 'Los datos no calzan con la ficha. Revisa tu fecha de nacimiento o pide ayuda al organizador de tu liga.' });
    } else {
      setMessage({ tone: 'err', text: 'No encontramos una ficha con ese RUT. Si juegas en una liga, pide al organizador que te inscriba en la nómina.' });
    }
  };

  const tone = message?.tone === 'ok' ? 'bg-mg-pitch-tint text-mg-pitch-deep' : message?.tone === 'warn' ? 'bg-amber-50 text-amber-900' : 'bg-mg-danger-tint text-mg-ink';

  return (
    <section aria-labelledby="claim-title" className="bg-mg-surface border border-mg-line rounded-mg-lg p-5 space-y-3 font-sans text-mg-ink">
      <div className="flex items-start gap-3">
        {pending ? <Clock className="h-5 w-5 text-amber-700 mt-0.5" aria-hidden="true" /> : <Link2 className="h-5 w-5 text-mg-pitch-deep mt-0.5" aria-hidden="true" />}
        <div>
          <h2 id="claim-title" className="font-extrabold text-lg">
            {pending ? 'Tu ficha está en revisión' : '¿Ya juegas en una liga de MedioGol?'}
          </h2>
          <p className="text-sm text-mg-muted">
            {pending
              ? `Pediste unir tu cuenta con la ficha de ${state.request?.name || 'jugador'}. El organizador de tu liga la confirmará.`
              : 'Une tu cuenta con tu ficha para ver tus goles, tarjetas y sanciones.'}
          </p>
        </div>
      </div>

      {state.request?.status === 'rejected' && (
        <p className="text-sm bg-mg-danger-tint rounded-mg-md px-3 py-2">
          El organizador no aprobó tu solicitud anterior{state.request.review_note ? `: ${state.request.review_note}` : '.'}
        </p>
      )}

      {!pending && (
        <form onSubmit={submit} noValidate className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-start">
          <div className="space-y-1">
            <label htmlFor="claim-rut" className="block text-sm font-bold">
              RUT
            </label>
            <input
              id="claim-rut"
              inputMode="text"
              autoComplete="off"
              value={rut}
              maxLength={12}
              onChange={(e) => {
                setRut(e.target.value);
                if (errors.rut) setErrors((p) => ({ ...p, rut: undefined }));
              }}
              onBlur={() => rut && setRut(formatRut(rut))}
              placeholder="12.345.678-5"
              aria-invalid={!!errors.rut}
              aria-describedby="claim-rut-err"
              className={field}
            />
            <p id="claim-rut-err" aria-live="polite" className="text-sm font-semibold text-mg-danger">
              {errors.rut || ''}
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="claim-birth" className="block text-sm font-bold">
              Fecha de nacimiento
            </label>
            <input
              id="claim-birth"
              type="date"
              value={birth}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => {
                setBirth(e.target.value);
                if (errors.birth) setErrors((p) => ({ ...p, birth: undefined }));
              }}
              aria-invalid={!!errors.birth}
              aria-describedby="claim-birth-err"
              className={field}
            />
            <p id="claim-birth-err" aria-live="polite" className="text-sm font-semibold text-mg-danger">
              {errors.birth || ''}
            </p>
          </div>
          <button type="submit" disabled={busy} className={`${btn} bg-mg-pitch text-mg-on-pitch sm:mt-6`}>
            {busy ? 'Buscando…' : 'Buscar mi ficha'}
          </button>
        </form>
      )}

      <p aria-live="polite" className={message ? `text-sm font-semibold rounded-mg-md px-3 py-2 ${tone}` : 'sr-only'}>
        {message?.tone === 'ok' && <CheckCircle2 className="inline h-4 w-4 mr-1 -mt-0.5" aria-hidden="true" />}
        {message?.text || ''}
      </p>
      {!pending && <p className="text-xs text-mg-muted">Tu RUT no se muestra a nadie. Solo lo usamos para encontrar tu ficha.</p>}
    </section>
  );
};
