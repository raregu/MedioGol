import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { Crest } from '../components/home/MyTeamHub';
import { setPickedLeague } from '../utils/homePreference';

interface MyLeague {
  league_id: string;
  name: string;
  logo_url: string | null;
  location: string | null;
  active: boolean;
}

/**
 * /elegir-liga: quien eligió dos o más ligas en el registro elige, al entrar, a cuál ir.
 * La elección dura la visita (pestaña abierta); al volver a entrar se pregunta de nuevo.
 */
export const ChooseLeague = () => {
  const { user, profile, loading } = useAuth();
  const [leagues, setLeagues] = useState<MyLeague[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Elige tu liga · MedioGol';
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      window.location.replace('/login');
      return;
    }
    supabase.rpc('my_home_leagues').then(({ data, error: e }) => {
      if (e) {
        setError('No pudimos cargar tus ligas. Revisa tu conexión e intenta de nuevo.');
        setLeagues([]);
        return;
      }
      const list = (data as MyLeague[]) ?? [];
      // Una sola liga (o ninguna): no hay nada que elegir
      if (list.length === 1) {
        setPickedLeague(list[0].league_id);
        window.location.replace(`/league/${list[0].league_id}`);
        return;
      }
      if (list.length === 0) {
        window.location.replace('/?todo=1');
        return;
      }
      setLeagues(list);
    });
  }, [loading, user]);

  const go = (id: string) => {
    setPickedLeague(id);
    window.location.href = `/league/${id}`;
  };

  const goAll = () => {
    setPickedLeague('all');
    window.location.href = '/';
  };

  const first = profile?.full_name?.split(' ')[0];

  return (
    <div className="min-h-[100dvh] bg-mg-surface text-mg-ink font-sans flex flex-col">
      <main className="flex-1 w-full max-w-xl mx-auto px-5 sm:px-6 pt-[max(28px,env(safe-area-inset-top))] pb-8">
        <img src="/logo-mediogol.png" alt="MedioGol" className="h-9 w-auto mb-8" />
        <h1 className="font-display font-black text-[34px] leading-none">{first ? `Hola, ${first}` : 'Hola'}</h1>
        <p className="text-[17px] text-mg-muted mt-2 mb-6">¿A qué liga quieres entrar?</p>

        {error && (
          <p role="alert" className="mb-4 rounded-mg-md bg-mg-danger-tint px-3 py-2.5 text-[14px] font-semibold">
            {error}
          </p>
        )}

        {leagues === null ? (
          <div className="space-y-3" role="status" aria-label="Cargando tus ligas">
            {[0, 1].map((i) => (
              <div key={i} className="h-[76px] rounded-[14px] bg-mg-surface-2" />
            ))}
          </div>
        ) : (
          <ul className="space-y-3">
            {leagues.map((l) => (
              <li key={l.league_id}>
                <button
                  type="button"
                  onClick={() => go(l.league_id)}
                  className="mg-press w-full flex items-center gap-4 text-left rounded-[14px] border-[1.5px] border-mg-line bg-mg-surface p-4 hover:border-mg-pitch"
                >
                  <Crest name={l.name} logo={l.logo_url} size={44} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-[18px] leading-tight">{l.name}</span>
                    <span className="block text-[14px] text-mg-muted truncate">
                      {[l.location, l.active ? null : 'Temporada terminada'].filter(Boolean).join(' · ') || 'Entrar a la liga'}
                    </span>
                  </span>
                  <ChevronRight className="h-6 w-6 text-mg-muted flex-none" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {leagues && leagues.length > 0 && (
          <div className="mt-6 flex flex-col items-start gap-1 text-[15px] font-semibold">
            <button type="button" onClick={goAll} className="min-h-[44px] text-mg-pitch-deep">
              Ver todas juntas en el Inicio
            </button>
            <a href="/bienvenida?cambiar=1" className="min-h-[44px] inline-flex items-center text-mg-muted">
              Cambiar mis ligas
            </a>
          </div>
        )}
      </main>
    </div>
  );
};
