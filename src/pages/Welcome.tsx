import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, Compass, Loader2, Search, Target } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { Crest } from '../components/home/MyTeamHub';
import { HomeMode, savePendingHome, saveHomePreference, homeDestination, takePendingHome } from '../utils/homePreference';

/**
 * Registro guiado (/bienvenida y /register): una pregunta por pantalla.
 *   1. ¿Qué liga te interesa?
 *   2. ¿Solo esta liga o también otras?
 *   3. Crear cuenta (solo si aún no tiene sesión)
 * Con sesión sirve también para cambiar de liga (?cambiar=1) y para preguntar una vez a quienes ya
 * tenían cuenta. La elección se guarda en el perfil (set_home_preference) y sigue las series de la liga.
 */

interface LeagueOption {
  id: string;
  name: string;
  location: string | null;
  logo_url: string | null;
  series: number;
  teams: number;
}

const field =
  'w-full h-[52px] px-4 rounded-mg-md border border-mg-line bg-mg-surface text-[16px] text-mg-ink placeholder:text-mg-muted focus:outline-none focus:border-mg-pitch focus:ring-2 focus:ring-mg-pitch/20';

export const Welcome = () => {
  const { user, profile, signUp, loading: authLoading } = useAuth();
  const params = useRef(new URLSearchParams(window.location.search));
  const changing = params.current.get('cambiar') === '1';

  const [step, setStep] = useState(0);
  const [leagues, setLeagues] = useState<LeagueOption[] | null>(null);
  const [query, setQuery] = useState('');
  const [leagueId, setLeagueId] = useState<string | null>(params.current.get('liga'));
  const [mode, setMode] = useState<HomeMode>('league');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const signedIn = !!user;
  const totalSteps = signedIn ? 2 : 3;

  // Con sesión y cambiando de liga: parte con lo que ya tenía elegido
  useEffect(() => {
    if (!profile) return;
    if (!params.current.get('liga') && profile.home_league_id) setLeagueId(profile.home_league_id);
    if (profile.home_mode) setMode(profile.home_mode);
  }, [profile]);

  // Ligas activas (búsqueda en el servidor con una pequeña espera al escribir)
  useEffect(() => {
    let alive = true;
    const t = setTimeout(
      () => {
        supabase.rpc('onboarding_leagues', { p_q: query.trim() || null }).then(({ data, error: err }) => {
          if (!alive) return;
          if (err) {
            setLeagues([]);
            setError('No pudimos cargar las ligas. Revisa tu conexión e intenta de nuevo.');
            return;
          }
          setLeagues((data as LeagueOption[]) ?? []);
        });
      },
      query ? 250 : 0
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  const [chosen, setChosen] = useState<LeagueOption | null>(null);
  useEffect(() => {
    const found = leagues?.find((l) => l.id === leagueId);
    if (found) setChosen(found);
  }, [leagues, leagueId]);

  // Viene de "Crear cuenta gratis" en una liga (?liga=…&paso=2): la liga ya está elegida, parte en el paso 2
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !chosen || params.current.get('paso') !== '2') return;
    jumped.current = true;
    setStep(1);
  }, [chosen]);

  // Mueve el foco al título de cada paso (lectores de pantalla y teclado)
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const finish = async () => {
    if (!leagueId) return;
    setBusy(true);
    setError('');
    const { error: err } = await saveHomePreference(leagueId, mode);
    setBusy(false);
    if (err) {
      setError('No pudimos guardar tu elección. Intenta de nuevo.');
      return;
    }
    window.location.href = homeDestination(leagueId, mode, true);
  };

  const skip = async () => {
    setBusy(true);
    await saveHomePreference(null, null);
    window.location.href = '/?todo=1';
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leagueId) return;
    setError('');
    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    setBusy(true);
    // Si la cuenta necesita confirmar el correo, la elección queda guardada y se aplica al entrar
    savePendingHome(leagueId, mode);
    try {
      const session = await signUp(email.trim(), password, fullName.trim(), { homeLeagueId: leagueId, homeMode: mode });
      if (session) {
        takePendingHome();
        await saveHomePreference(leagueId, mode);
        window.location.href = homeDestination(leagueId, mode, true);
        return;
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'No pudimos crear la cuenta. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => leagues ?? [], [leagues]);

  if (authLoading) {
    return <div className="min-h-[100dvh] grid place-items-center text-mg-muted" role="status">Cargando…</div>;
  }

  if (sent) {
    return (
      <div className="min-h-[100dvh] flex flex-col justify-center px-6 max-w-xl mx-auto text-mg-ink" role="status">
        <h1 className="font-display font-black text-[36px] leading-none">Revisa tu correo</h1>
        <p className="text-[16px] text-mg-muted mt-3 leading-relaxed">
          Te enviamos un enlace a <b className="text-mg-ink">{email}</b> para activar tu cuenta. Cuando entres te llevamos directo a {chosen?.name ?? 'tu liga'}.
        </p>
        <p className="text-[14px] text-mg-muted mt-4">¿No llega? Revisa la carpeta de spam o promociones.</p>
      </div>
    );
  }

  const progress = ((step + 1) / totalSteps) * 100;
  const back = () => (step > 0 ? setStep(step - 1) : window.history.length > 1 ? window.history.back() : (window.location.href = '/'));

  return (
    <div className="min-h-[100dvh] flex flex-col bg-mg-surface text-mg-ink">
      <header className="flex items-center gap-3 px-4 sm:px-6 pt-[max(14px,env(safe-area-inset-top))] pb-3 max-w-xl w-full mx-auto">
        <button type="button" onClick={back} className="mg-press h-11 w-11 -ml-1.5 grid place-items-center rounded-full" aria-label="Volver">
          <ArrowLeft className="h-[22px] w-[22px]" aria-hidden="true" />
        </button>
        <div
          className="flex-1 h-1.5 rounded-full bg-mg-surface-2 overflow-hidden"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={totalSteps}
          aria-valuenow={step + 1}
          aria-label="Avance"
        >
          <div className="h-full rounded-full bg-mg-pitch transition-[width] duration-300 ease-out" style={{ width: `${progress}%` }} />
        </div>
        <span className="text-[13px] font-semibold text-mg-muted tabular-nums">
          {step + 1} de {totalSteps}
        </span>
      </header>

      <main className="flex-1 flex flex-col px-5 sm:px-6 max-w-xl w-full mx-auto">
        {error && (
          <p role="alert" className="mb-4 flex items-start gap-2 rounded-mg-md bg-mg-danger-tint text-mg-danger px-3 py-2.5 text-[14px] font-semibold">
            <AlertCircle className="h-5 w-5 flex-none" aria-hidden="true" /> {error}
          </p>
        )}

        {step === 0 && (
          <>
            <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[36px] leading-none mt-2 outline-none">
              {changing ? '¿A qué liga te cambias?' : '¿Qué liga te interesa?'}
            </h1>
            <p className="text-[16px] text-mg-muted mt-2 mb-5">
              {changing ? 'Elige la liga que vas a seguir ahora. Tus equipos y lo que ya sigues no se pierden.' : 'Elige la liga que quieres seguir. Después puedes sumar otras.'}
            </p>
            <label className="relative block mb-4">
              <span className="sr-only">Buscar liga</span>
              <Search className="h-5 w-5 text-mg-muted absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Busca por nombre o comuna"
                enterKeyHint="search"
                autoComplete="off"
                className={`${field} pl-12`}
              />
            </label>
            {leagues === null ? (
              <div className="space-y-2.5" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-[72px] rounded-[14px] bg-mg-surface-2" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-[15px] text-mg-muted py-6 text-center">
                No encontramos ligas con ese nombre. Prueba con la comuna o con otra palabra.
              </p>
            ) : (
              <ul role="radiogroup" aria-label="Ligas" className="space-y-2.5 pb-4">
                {filtered.map((l) => {
                  const on = l.id === leagueId;
                  return (
                    <li key={l.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setLeagueId(l.id)}
                        className={`mg-press w-full flex items-center gap-3.5 text-left rounded-[14px] border-[1.5px] p-3.5 ${
                          on ? 'border-mg-pitch bg-mg-pitch-tint shadow-[inset_0_0_0_1px_var(--mg-pitch)]' : 'border-mg-line bg-mg-surface'
                        }`}
                      >
                        <Crest name={l.name} logo={l.logo_url} size={40} />
                        <span className="flex-1 min-w-0">
                          <span className="block font-bold text-[17px] leading-tight truncate">{l.name}</span>
                          <span className="block text-[14px] text-mg-muted truncate">
                            {[l.location, `${l.series} ${l.series === 1 ? 'serie' : 'series'}`, `${l.teams} equipos`].filter(Boolean).join(', ')}
                          </span>
                        </span>
                        <span
                          className={`h-6 w-6 flex-none rounded-full border-[1.5px] grid place-items-center ${on ? 'bg-mg-pitch border-mg-pitch text-white' : 'border-mg-line-strong'}`}
                          aria-hidden="true"
                        >
                          {on && <Check className="h-4 w-4" />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        {step === 1 && chosen && (
          <>
            <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[36px] leading-none mt-2 outline-none">
              ¿Solo quieres ver esta liga?
            </h1>
            <p className="inline-flex self-start items-center gap-2 rounded-full bg-mg-pitch-tint text-mg-pitch-deep pl-1.5 pr-3.5 py-1.5 mt-4 mb-5 font-semibold text-[15px]">
              <Crest name={chosen.name} logo={chosen.logo_url} size={26} /> {chosen.name}
            </p>
            <div role="radiogroup" aria-label="Qué quieres ver al entrar" className="space-y-3">
              {([
                { value: 'league' as const, icon: Target, title: 'Solo esta liga', text: 'Al entrar vas directo a sus tablas, partidos y llaves.' },
                { value: 'all' as const, icon: Compass, title: 'También quiero ver otras', text: 'Entras al Inicio con esta liga y las demás que sigas.' },
              ]).map(({ value, icon: Icon, title, text }) => {
                const on = mode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setMode(value)}
                    className={`mg-press w-full flex items-center gap-4 text-left rounded-[14px] border-[1.5px] p-4 ${
                      on ? 'border-mg-pitch bg-mg-pitch-tint shadow-[inset_0_0_0_1px_var(--mg-pitch)]' : 'border-mg-line bg-mg-surface'
                    }`}
                  >
                    <span className={`h-12 w-12 flex-none rounded-mg-md grid place-items-center ${on ? 'bg-mg-pitch text-white' : 'bg-mg-surface-2 text-mg-ink'}`}>
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-[17px]">{title}</span>
                      <span className="block text-[14px] text-mg-muted leading-snug">{text}</span>
                    </span>
                    <span
                      className={`h-6 w-6 flex-none rounded-full border-[1.5px] grid place-items-center ${on ? 'bg-mg-pitch border-mg-pitch text-white' : 'border-mg-line-strong'}`}
                      aria-hidden="true"
                    >
                      {on && <Check className="h-4 w-4" />}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[14px] text-mg-muted mt-4 leading-relaxed">
              ¿El próximo semestre juegas en otra liga? La cambias cuando quieras en <b className="text-mg-ink">Más → Cambiar mi liga</b>, o con el botón{' '}
              <b className="text-mg-ink">Seguir</b> de cualquier liga si quieres ver varias.
            </p>
          </>
        )}

        {step === 2 && !signedIn && chosen && (
          <form id="welcome-account" onSubmit={createAccount} className="flex flex-col">
            <h1 ref={headingRef} tabIndex={-1} className="font-display font-black text-[36px] leading-none mt-2 outline-none">
              Crea tu cuenta
            </h1>
            <p className="text-[16px] text-mg-muted mt-2 mb-4">Último paso. Te llevamos a {chosen.name}.</p>
            <label htmlFor="w-name" className="text-[14px] font-semibold mt-2 mb-1.5">Tu nombre</label>
            <input id="w-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" className={field} />
            <label htmlFor="w-email" className="text-[14px] font-semibold mt-4 mb-1.5">Correo</label>
            <input
              id="w-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              autoCapitalize="none"
              inputMode="email"
              className={field}
            />
            <label htmlFor="w-pass" className="text-[14px] font-semibold mt-4 mb-1.5">Contraseña</label>
            <input
              id="w-pass"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              placeholder="Al menos 6 caracteres"
              enterKeyHint="done"
              className={field}
            />
          </form>
        )}
      </main>

      <footer className="sticky bottom-0 bg-mg-surface px-5 sm:px-6 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] max-w-xl w-full mx-auto">
        {step === 0 && (
          <button
            type="button"
            disabled={!leagueId || !chosen}
            onClick={() => setStep(1)}
            className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold disabled:bg-mg-line disabled:text-mg-muted"
          >
            Continuar
          </button>
        )}
        {step === 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => (signedIn ? finish() : setStep(2))}
            className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            {signedIn ? 'Listo' : 'Continuar'}
          </button>
        )}
        {step === 2 && (
          <button
            type="submit"
            form="welcome-account"
            disabled={busy}
            className="mg-press w-full h-[54px] rounded-[14px] bg-mg-pitch text-white text-[17px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            Crear cuenta
          </button>
        )}
        <div className="text-center mt-3.5 text-[15px] font-semibold">
          {signedIn ? (
            step === 0 && !changing && (
              <button type="button" onClick={skip} disabled={busy} className="text-mg-muted min-h-[44px] px-3">
                Ahora no
              </button>
            )
          ) : step === 0 ? (
            <a href="/register?organizador=1" className="text-mg-pitch inline-flex items-center min-h-[44px] px-3">
              Organizo una liga
            </a>
          ) : (
            <a href="/login" className="text-mg-pitch inline-flex items-center min-h-[44px] px-3">
              Ya tengo cuenta
            </a>
          )}
        </div>
      </footer>
    </div>
  );
};
