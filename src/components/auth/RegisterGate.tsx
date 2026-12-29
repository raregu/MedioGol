import { ReactNode, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const LANDING_KEY = 'mg-landing';

/**
 * ¿Esta página fue la puerta de entrada de la visita? (link compartido por WhatsApp, Google, enlace
 * directo). Se guarda la primera ruta de la sesión del navegador; las páginas a las que se llega
 * navegando dentro del sitio no son la entrada.
 */
const isLandingPage = () => {
  const here = window.location.pathname;
  try {
    const first = sessionStorage.getItem(LANDING_KEY);
    if (!first) {
      sessionStorage.setItem(LANDING_KEY, here);
      return true;
    }
    return first === here;
  } catch {
    return true; // sin almacenamiento: no bloquear
  }
};

/** Marca la primera página de la visita (llamar una vez al cargar la app). */
export const rememberLanding = () => {
  isLandingPage();
};

interface Props {
  leagueId: string | null;
  leagueName: string;
  children: ReactNode;
}

/**
 * Para visitantes sin cuenta que llegaron navegando dentro de MedioGol: muestra un adelanto
 * (lo primero del contenido) y pide crear una cuenta gratis para ver el resto. Quien entra por un
 * link compartido ve la página completa. No es una barrera de seguridad: los datos públicos siguen
 * siendo públicos; es la invitación a registrarse.
 */
/**
 * Interruptor del muro de registro. Apagado temporalmente para demos: todos ven las ligas y series
 * completas sin cuenta. Para volver a pedir registro, cambiar a true.
 */
const REGISTER_GATE_ENABLED = false;

export const RegisterGate = ({ leagueId, leagueName, children }: Props) => {
  const { user, loading } = useAuth();
  const [landing] = useState(isLandingPage);

  const gated = REGISTER_GATE_ENABLED && !loading && !user && !landing;
  const preview = useRef<HTMLDivElement>(null);

  // El adelanto no se puede tocar ni recorrer con el teclado (inert aún no está en los tipos de React 18)
  useEffect(() => {
    preview.current?.setAttribute('inert', '');
  }, [gated]);

  if (!gated) return <>{children}</>;

  const here = window.location.pathname + window.location.search;
  const register = leagueId ? `/register?liga=${leagueId}&paso=2` : '/register';

  return (
    <div className="relative">
      {/* Adelanto: lo primero de la tabla o los partidos, sin poder interactuar */}
      <div ref={preview} className="max-h-[360px] overflow-hidden pointer-events-none select-none" aria-hidden="true">
        {children}
      </div>
      <div className="absolute inset-x-0 top-[200px] h-[160px] bg-gradient-to-b from-transparent to-mg-bg pointer-events-none" aria-hidden="true" />
      <section
        aria-labelledby="gate-title"
        className="relative -mt-6 mx-auto max-w-md rounded-mg-lg border border-mg-line bg-mg-surface p-5 sm:p-6 text-mg-ink"
      >
        <h2 id="gate-title" className="font-display font-black text-[30px] leading-none">
          Mira toda la liga gratis
        </h2>
        <p className="text-[15px] text-mg-muted mt-2 mb-4 leading-relaxed">
          Crea tu cuenta para ver tablas, resultados, llaves y fotos de {leagueName}. Toma menos de un minuto.
        </p>
        <a href={register} className="mg-press flex items-center justify-center h-[52px] rounded-[14px] bg-mg-pitch text-mg-on-pitch text-[17px] font-bold">
          Crear cuenta gratis
        </a>
        <a href={`/login?next=${encodeURIComponent(here)}`} className="flex items-center justify-center min-h-[44px] mt-2 text-mg-pitch font-semibold">
          Ya tengo cuenta
        </a>
      </section>
    </div>
  );
};
