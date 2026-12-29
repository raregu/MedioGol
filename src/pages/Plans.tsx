import { FormEvent, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Smartphone } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { fieldClass, primaryBtn, secondaryBtn } from '../components/payments/PaymentsUi';
import { ContactInterest, INTEREST_LABEL } from '../hooks/useContactRequests';

type Plan = {
  id: 'gratis' | 'plan_liga' | 'plan_asociacion';
  name: string;
  price: string;
  period: string;
  scope: string;
  features: string[];
  featured?: boolean;
};

/** Precios mensuales con IVA incluido. Cambiar aquí si se ajustan. */
const PLANS: Plan[] = [
  {
    id: 'gratis',
    name: 'Gratis',
    price: '$0',
    period: 'por 6 meses',
    scope: '1 liga, hasta 2 series',
    features: ['Tablas, fixture y goleadores', 'Página pública de la liga', '5 papeletas leídas con IA'],
  },
  {
    id: 'plan_liga',
    name: 'Liga',
    price: '$14.990',
    period: 'al mes',
    scope: 'Hasta 4 series',
    featured: true,
    features: ['Todo lo del plan Gratis', 'Tabla general, sanciones y temporadas', 'Auspiciadores en la liga', 'Papeletas con IA (150 al mes)'],
  },
  {
    id: 'plan_asociacion',
    name: 'Asociación',
    price: '$29.990',
    period: 'al mes',
    scope: 'Hasta 12 series',
    features: ['Todo lo del plan Liga', 'Pagos de los equipos', 'Caja de la liga y tesoreros por serie', 'Papeletas con IA sin tope práctico'],
  },
];

const INTERESTS: ContactInterest[] = ['custom_app', 'plan_liga', 'plan_asociacion', 'federacion', 'otro'];

type Errors = Partial<Record<'contact_name' | 'organization' | 'email' | 'message', string>>;

export const Plans = () => {
  const { user, profile } = useAuth();
  const [interest, setInterest] = useState<ContactInterest>('custom_app');
  const [name, setName] = useState('');
  const [org, setOrg] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  const firstFieldRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    document.title = 'Planes · MedioGol';
  }, []);

  // Con sesión, se llenan nombre y correo
  useEffect(() => {
    if (profile?.full_name) setName((n) => n || profile.full_name);
    if (user?.email) setEmail((e) => e || user.email || '');
  }, [profile?.full_name, user?.email]);

  const goToForm = (i: ContactInterest) => {
    setInterest(i);
    setSent(false);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => firstFieldRef.current?.focus({ preventScroll: true }), 400);
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (name.trim().length < 2) e.contact_name = 'Escribe tu nombre.';
    if (org.trim().length < 2) e.organization = 'Escribe el nombre de tu liga, club u organización.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) e.email = 'Revisa tu correo: ahí te responderemos.';
    if (message.trim().length < 10) e.message = 'Cuéntanos un poco más (mínimo 10 caracteres).';
    return e;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    setServerError('');
    if (Object.keys(e).length) {
      const first = Object.keys(e)[0];
      document.getElementById(`cf-${first}`)?.focus();
      return;
    }
    setSending(true);
    const { error } = await supabase.rpc('submit_contact_request', {
      p_interest: interest,
      p_contact_name: name.trim(),
      p_organization: org.trim(),
      p_email: email.trim(),
      p_phone: phone.trim() || null,
      p_message: message.trim(),
      p_website: website,
    });
    setSending(false);
    if (error) {
      setServerError(error.code === '22023' && error.message ? error.message : 'No pudimos enviar tu mensaje. Intenta de nuevo.');
      return;
    }
    setSent(true);
    setMessage('');
  };

  const clear = (k: keyof Errors) => errors[k] && setErrors((prev) => ({ ...prev, [k]: undefined }));
  const describedBy = (k: keyof Errors) => (errors[k] ? `cf-${k}-err` : undefined);
  const errorLine = (k: keyof Errors) => (
    <p id={`cf-${k}-err`} aria-live="polite" className="text-sm font-semibold text-mg-danger min-h-0">
      {errors[k] || ''}
    </p>
  );

  return (
    <Layout>
      <div className="font-sans text-mg-ink space-y-10">
        <header className="space-y-3 max-w-2xl">
          <p className="mg-label text-mg-pitch-deep">Para organizadores</p>
          <h1 className="font-display text-[40px] sm:text-[52px] leading-none font-extrabold uppercase">Planes</h1>
          <p className="text-lg text-mg-muted">
            Precios mensuales por liga, con IVA incluido. La puesta en marcha es gratis: cargamos tus equipos, series y fixture.
          </p>
        </header>

        <section aria-label="Planes" className="grid gap-4 md:grid-cols-3">
          {PLANS.map((p) => (
            <article
              key={p.id}
              className={`bg-mg-surface rounded-mg-lg p-5 flex flex-col gap-4 ${
                p.featured ? 'border-2 border-mg-pitch shadow-mg-card' : 'border border-mg-line'
              }`}
            >
              <div>
                {p.featured && (
                  <span className="inline-block mb-2 text-xs font-extrabold px-2.5 py-1 rounded-full bg-mg-pitch-tint text-mg-pitch-deep">Más elegido</span>
                )}
                <h2 className="text-xl font-extrabold">{p.name}</h2>
                <p className="mt-2">
                  <span className="font-display text-4xl font-extrabold">{p.price}</span>{' '}
                  <span className="text-sm text-mg-muted font-semibold">{p.period}</span>
                </p>
                <p className="text-sm font-bold text-mg-pitch-deep mt-1">{p.scope}</p>
              </div>
              <ul className="space-y-1.5 text-sm flex-1">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2 items-start">
                    <CheckCircle2 className="h-4 w-4 text-mg-pitch-deep flex-shrink-0 mt-0.5" aria-hidden="true" />
                    {f}
                  </li>
                ))}
              </ul>
              {p.id === 'gratis' ? (
                <a href="/organizar" className={secondaryBtn}>
                  Empezar gratis
                </a>
              ) : (
                <button type="button" onClick={() => goToForm(p.id as ContactInterest)} className={p.featured ? primaryBtn : secondaryBtn}>
                  Quiero el plan {p.name}
                </button>
              )}
            </article>
          ))}
        </section>

        <section aria-labelledby="custom-title" className="bg-mg-navy text-mg-on-navy rounded-mg-lg p-5 sm:p-7 flex flex-col sm:flex-row gap-5 sm:items-center">
          <Smartphone className="h-9 w-9 flex-shrink-0 text-mg-lime" aria-hidden="true" />
          <div className="flex-1 space-y-1.5">
            <h2 id="custom-title" className="text-2xl font-extrabold">
              ¿Quieres una aplicación solo para ti?
            </h2>
            <p className="text-mg-on-navy-muted">
              Tu marca, tu dominio y tus reglas. Somos consultores: diseñamos y desarrollamos la plataforma que tu asociación, club o recinto necesita.
            </p>
          </div>
          <button
            type="button"
            onClick={() => goToForm('custom_app')}
            className="inline-flex items-center justify-center min-h-[48px] px-6 rounded-mg-md bg-mg-lime text-mg-navy font-extrabold"
          >
            Conversemos
          </button>
        </section>
        <p className="text-sm text-mg-muted -mt-6">
          ¿Más de 12 series o varias ligas?{' '}
          <button type="button" onClick={() => goToForm('federacion')} className="font-bold text-mg-pitch-deep underline underline-offset-4 min-h-[44px]">
            Conversemos también
          </button>
        </p>

        <section ref={formRef} id="contacto" aria-labelledby="form-title" className="scroll-mt-28 max-w-2xl bg-mg-surface border border-mg-line rounded-mg-lg p-5 sm:p-6">
          <h2 id="form-title" className="font-display text-2xl font-extrabold uppercase">
            Conversemos
          </h2>
          <p className="text-sm text-mg-muted mt-1 mb-5">Déjanos tus datos y te respondemos por correo.</p>

          {sent ? (
            <div role="status" className="bg-mg-pitch-tint rounded-mg-md p-4 space-y-3">
              <p className="font-extrabold text-mg-pitch-deep flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> Recibimos tu mensaje
              </p>
              <p className="text-sm">Te responderemos a {email.trim()} lo antes posible.</p>
              <button type="button" onClick={() => setSent(false)} className={secondaryBtn}>
                Enviar otro mensaje
              </button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="cf-interest" className="block text-sm font-bold">
                  ¿Qué te interesa?
                </label>
                <select ref={firstFieldRef} id="cf-interest" value={interest} onChange={(e) => setInterest(e.target.value as ContactInterest)} className={fieldClass}>
                  {INTERESTS.map((i) => (
                    <option key={i} value={i}>
                      {INTEREST_LABEL[i]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label htmlFor="cf-contact_name" className="block text-sm font-bold">
                    Tu nombre
                  </label>
                  <input
                    id="cf-contact_name"
                    value={name}
                    maxLength={120}
                    autoComplete="name"
                    onChange={(e) => {
                      setName(e.target.value);
                      clear('contact_name');
                    }}
                    aria-invalid={!!errors.contact_name}
                    aria-describedby={describedBy('contact_name')}
                    className={fieldClass}
                  />
                  {errorLine('contact_name')}
                </div>
                <div className="space-y-1">
                  <label htmlFor="cf-organization" className="block text-sm font-bold">
                    Liga, club u organización
                  </label>
                  <input
                    id="cf-organization"
                    value={org}
                    maxLength={160}
                    autoComplete="organization"
                    onChange={(e) => {
                      setOrg(e.target.value);
                      clear('organization');
                    }}
                    aria-invalid={!!errors.organization}
                    aria-describedby={describedBy('organization')}
                    className={fieldClass}
                  />
                  {errorLine('organization')}
                </div>
                <div className="space-y-1">
                  <label htmlFor="cf-email" className="block text-sm font-bold">
                    Correo
                  </label>
                  <input
                    id="cf-email"
                    type="email"
                    inputMode="email"
                    value={email}
                    maxLength={200}
                    autoComplete="email"
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clear('email');
                    }}
                    aria-invalid={!!errors.email}
                    aria-describedby={describedBy('email')}
                    className={fieldClass}
                  />
                  {errorLine('email')}
                </div>
                <div className="space-y-1">
                  <label htmlFor="cf-phone" className="block text-sm font-bold">
                    Teléfono <span className="font-semibold text-mg-muted">(opcional)</span>
                  </label>
                  <input
                    id="cf-phone"
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    maxLength={30}
                    autoComplete="tel"
                    onChange={(e) => setPhone(e.target.value)}
                    className={fieldClass}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="cf-message" className="block text-sm font-bold">
                  Cuéntanos qué necesitas
                </label>
                <textarea
                  id="cf-message"
                  rows={5}
                  value={message}
                  maxLength={3000}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    clear('message');
                  }}
                  placeholder="Ej.: somos una asociación con 10 clubes y 8 series, queremos nuestra propia app con credenciales…"
                  aria-invalid={!!errors.message}
                  aria-describedby={describedBy('message')}
                  className={`${fieldClass} py-2`}
                />
                {errorLine('message')}
              </div>

              {/* Campo trampa para bots: oculto para las personas */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label htmlFor="cf-website">No llenar</label>
                <input id="cf-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </div>

              {serverError && (
                <p role="alert" className="bg-mg-danger-tint rounded-mg-md px-4 py-2 text-sm font-semibold">
                  {serverError}
                </p>
              )}

              <button type="submit" disabled={sending} className={`${primaryBtn} w-full sm:w-auto`}>
                {sending ? 'Enviando…' : 'Enviar mensaje'}
              </button>
            </form>
          )}
        </section>
      </div>
    </Layout>
  );
};
