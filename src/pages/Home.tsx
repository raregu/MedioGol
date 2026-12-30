import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';
import { LeagueCard } from '../components/LeagueCard';
import { CreateTeamModal } from '../components/CreateTeamModal';
import { HomeHero } from '../components/home/HomeHero';
import { MatchPanels } from '../components/home/MatchPanels';
import { ChampionshipGrid } from '../components/home/ChampionshipGrid';
import { TopScorers } from '../components/home/TopScorers';
import { PlayerStrip } from '../components/home/PlayerStrip';
import { SectionHeader } from '../components/home/SectionHeader';
import { OrganizerCta, OrganizerCtaCompact } from '../components/home/OrganizerCta';
import { PlayerCta, PlayerCtaCompact } from '../components/home/PlayerCta';
import { useHomeData, usePlayerCareer } from '../hooks/useHomeData';
import { useAdminOnboarding } from '../hooks/useAdminOnboarding';
import { AdminOnboardingCard } from '../components/onboarding/AdminOnboarding';
import { FollowingSection } from '../components/home/FollowingSection';
import { HomeViewToggle } from '../components/home/HomeViewToggle';
import { NextPlayCard } from '../components/playgroups/NextPlayCard';
import { useFollows } from '../hooks/useFollows';
import { useHomeView } from '../hooks/useHomeView';
import { HomeChampionship } from '../types/home';
import { HomeSearch } from '../components/HomeSearch';
import { MyTeamHub } from '../components/home/MyTeamHub';
import { useMyTeamsHome } from '../hooks/useMyTeamsHome';
import { ClaimProfileCard } from '../components/claim/ClaimProfileCard';
import { useHomeRedirect } from '../hooks/useHomeRedirect';
import { Crest } from '../components/home/MyTeamHub';
import { SeasonRosterPrompt } from '../components/season/SeasonRosterPrompt';

/**
 * Inicio. Pensado para miles de visitas:
 *  - 5 consultas en paralelo, todas con LIMIT y servidas por índices (ver migración 20261009220000)
 *  - tabla general de las ligas y goleadores calculados en el servidor (RPC), no en el navegador
 *  - caché de 60 s en la sesión y cancelación de peticiones al salir de la página
 */
export const Home = () => {
  const { profile } = useAuth();
  const follows = useFollows();
  const { view, setView, available } = useHomeView(follows);
  // El Inicio general solo se pide en la vista "Todo"
  const { data, status, retry } = useHomeData(view === 'all');
  const showAll = view === 'all';
  const career = usePlayerCareer(profile?.id);
  const [teamFor, setTeamFor] = useState<HomeChampionship | null>(null);
  const onboarding = useAdminOnboarding();
  // Jugadores con equipo en una serie activa: su equipo primero (ver MyTeamHub)
  const myTeams = useMyTeamsHome(profile?.id);
  const hubReady = !!profile && myTeams.status === 'ready' && myTeams.teams.length > 0;
  const redirect = useHomeRedirect(profile);
  const hubPending = !!profile && (redirect.checking || myTeams.status === 'loading' || myTeams.status === 'idle');

  // Su liga terminó la temporada: le recordamos que puede elegir otra
  const endedBanner = redirect.ended && (
    <section aria-label="Tu liga terminó la temporada" className="max-w-3xl mx-auto rounded-mg-lg border border-mg-line p-4 sm:p-5 flex flex-wrap items-center gap-4">
      <Crest name={redirect.ended.name} logo={redirect.ended.logo_url} size={40} />
      <div className="flex-1 min-w-[200px]">
        <p className="font-bold text-[16px]">{redirect.ended.name} terminó la temporada</p>
        <p className="text-[14px] text-mg-muted">¿Este semestre juegas en otra liga? Elígela y entras directo a ella.</p>
      </div>
      <a href="/bienvenida?cambiar=1" className="mg-press inline-flex items-center min-h-[44px] px-4 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-bold">
        Cambiar mi liga
      </a>
    </section>
  );

  // Visitantes y usuarios sin rol de administración ven la invitación a organizar
  const canAskOrganizer = !profile || profile.role === 'usuario' || profile.role === 'capitan';
  // Jugadores con cuenta: invitación a unir su cuenta con la ficha que cargó su liga
  const claimCard =
    profile && (profile.role === 'usuario' || profile.role === 'capitan') ? (
      <div className="max-w-3xl">
        <ClaimProfileCard variant="home" userId={profile.id} onLinked={() => window.location.reload()} />
      </div>
    ) : null;
  // Visitantes y usuarios que todavía no juegan en ningún equipo ven la invitación para jugadores
  const canAskPlayer = !profile || !career;
  const canCreateTeam = (c: HomeChampionship) => !!profile && (profile.role === 'admin_sistema' || c.admin_id === profile.id);

  if (hubPending) {
    return (
      <Layout>
        <div className="max-w-3xl mx-auto space-y-4" role="status" aria-label="Cargando tu equipo">
          <div className="h-11 w-56 rounded-full bg-mg-surface-2" />
          <div className="h-[300px] -mx-4 sm:-mx-6 md:mx-0 md:rounded-mg-lg bg-mg-surface-2" />
          <div className="h-32 rounded-mg-lg bg-mg-surface-2" />
        </div>
      </Layout>
    );
  }

  if (hubReady && profile) {
    return (
      <Layout>
        <div className="space-y-8">
          {onboarding.enabled && onboarding.data && (
            <AdminOnboardingCard status={onboarding.data} onHide={() => onboarding.setHidden(true)} saving={onboarding.saving} />
          )}
          {endedBanner}
          {claimCard && <div className="max-w-3xl mx-auto">{claimCard}</div>}
          <div className="max-w-3xl mx-auto empty:hidden">
            <SeasonRosterPrompt />
          </div>
          <MyTeamHub teams={myTeams.teams} profileId={profile.id} />
          <div className="max-w-3xl mx-auto">
            <NextPlayCard />
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-10 font-sans text-mg-ink">
        {endedBanner}
        {claimCard}
        {profile ? (
          <div className="max-w-2xl">
            <HomeSearch />
          </div>
        ) : (
          <HomeHero leagues={data?.leagues ?? []} />
        )}

        {onboarding.enabled && onboarding.data && (
          <AdminOnboardingCard status={onboarding.data} onHide={() => onboarding.setHidden(true)} saving={onboarding.saving} />
        )}

        {career && <PlayerStrip career={career} />}

        {profile && <NextPlayCard />}

        {available && view !== 'pending' && <HomeViewToggle view={view} onChange={setView} />}

        {view === 'pending' && (
          <div className="h-24 rounded-mg-lg bg-mg-surface-2 animate-pulse" role="status" aria-label="Cargando lo que sigues" />
        )}

        {/* "Siguiendo": solo lo que sigo. En "Todo", si no sigue nada, la invitación a seguir */}
        {view === 'following' && <FollowingSection full />}
        {showAll && profile && follows.settled && follows.count === 0 && <FollowingSection />}

        {(canAskOrganizer || canAskPlayer) && (
          <div className="md:hidden space-y-3">
            {canAskOrganizer && <OrganizerCtaCompact />}
            {canAskPlayer && <PlayerCtaCompact loggedIn={!!profile} />}
          </div>
        )}

        {showAll && status === 'loading' && !data && (
          <div className="flex items-center justify-center py-16" role="status">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-mg-pitch" aria-hidden="true" />
            <span className="sr-only">Cargando…</span>
          </div>
        )}

        {showAll && status === 'error' && !data && (
          <div role="alert" className="bg-mg-danger-tint text-mg-ink rounded-mg-lg px-5 py-6 flex flex-wrap items-center justify-between gap-4">
            <p className="font-semibold">No pudimos cargar los partidos y las ligas. Revisa tu conexión.</p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-extrabold text-sm"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {showAll && data && (
          <>
            <MatchPanels results={data.results} upcoming={data.upcoming} />

            {data.leagues.length > 0 && (
              <section aria-labelledby="home-leagues">
                <SectionHeader id="home-leagues" title="Ligas" href="/leagues" linkText="Ver todas" />
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  {data.leagues.map((l) => (
                    <LeagueCard key={l.id} league={l} />
                  ))}
                </div>
              </section>
            )}

            <ChampionshipGrid championships={data.championships} canCreateTeam={canCreateTeam} onCreateTeam={setTeamFor} />

            <TopScorers scorers={data.scorers} />
          </>
        )}

        {(canAskOrganizer || canAskPlayer) && (
          <div className={`hidden md:grid gap-6 ${canAskOrganizer && canAskPlayer ? 'xl:grid-cols-2' : ''}`}>
            {canAskOrganizer && <OrganizerCta />}
            {canAskPlayer && <PlayerCta loggedIn={!!profile} />}
          </div>
        )}
      </div>

      {teamFor && (
        <CreateTeamModal
          championship={teamFor}
          onClose={() => setTeamFor(null)}
          onSuccess={() => {
            setTeamFor(null);
            window.location.href = '/my-teams';
          }}
        />
      )}
    </Layout>
  );
};
