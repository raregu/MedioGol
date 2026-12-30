import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Layout } from '../components/Layout';
import { SeasonRosterPrompt } from '../components/season/SeasonRosterPrompt';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { Team, Player, Challenge, Invitation, BaseTeam } from '../types/database';
import { InvitePlayerModal } from '../components/InvitePlayerModal';
import { AddPlayerModal } from '../components/AddPlayerModal';
import { TeamRosterModal } from '../components/roster/TeamRosterModal';
import CreateBaseTeamModal from '../components/CreateBaseTeamModal';
import EditBaseTeamModal from '../components/EditBaseTeamModal';
import { PlayerManagement } from '../components/PlayerManagement';
import { JoinTeamSection } from '../components/JoinTeamSection';
import { PlayGroupsSection } from '../components/playgroups/NextPlayCard';
import { Plus, Send, UserPlus, AlertCircle, CheckCircle, XCircle, Eye, EyeOff, ChevronDown, Edit, Search, Wallet, PiggyBank } from 'lucide-react';

const BASE_PAGE = 20;
const BASE_FILTER_MIN = 8;

const btnPrimary =
  'mg-press inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-bold text-[15px] hover:bg-mg-pitch-deep disabled:opacity-50';
const btnOutline =
  'mg-press inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-mg-md border border-mg-line-strong bg-mg-bg text-mg-ink font-bold text-[15px] hover:border-mg-pitch disabled:opacity-50';
const btnSmallPrimary =
  'mg-press inline-flex items-center gap-1 min-h-[40px] px-3 rounded-mg-md bg-mg-pitch text-mg-on-pitch font-bold text-[14px] hover:bg-mg-pitch-deep';
const btnSmallOutline =
  'mg-press inline-flex items-center gap-1 min-h-[40px] px-3 rounded-mg-md border border-mg-line-strong bg-mg-bg text-mg-ink font-bold text-[14px] hover:border-mg-pitch';
const btnGhost =
  'mg-press inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-mg-md text-[14px] font-bold text-mg-pitch hover:bg-mg-pitch-tint flex-none';
const iconBtn =
  'mg-press inline-flex items-center justify-center w-11 h-11 rounded-mg-md text-mg-muted hover:text-mg-ink hover:bg-mg-surface flex-none';
const listBox = 'rounded-mg-lg shadow-mg-card bg-mg-bg divide-y divide-mg-line overflow-hidden';

function SectionTitle({ id, title, count }: { id: string; title: string; count?: number }) {
  return (
    <h2 id={id} className="font-display font-extrabold text-[26px] leading-tight text-mg-ink mb-3">
      {title}
      {count !== undefined && <span className="text-mg-muted font-bold"> {count}</span>}
    </h2>
  );
}

function TeamCrest({ url, name }: { url?: string | null; name?: string | null }) {
  if (url) {
    return <img src={url} alt="" width={44} height={44} loading="lazy" decoding="async" className="w-11 h-11 object-contain flex-none" />;
  }
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <span aria-hidden="true" className="w-11 h-11 rounded-mg-md bg-mg-pitch-tint text-mg-pitch-deep font-display font-black text-[20px] flex items-center justify-center flex-none">
      {initial}
    </span>
  );
}

function ExpandButton({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} aria-label={label} title={label} className={iconBtn}>
      <ChevronDown className={`h-5 w-5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
}

type ChipTone = 'pitch' | 'gold' | 'danger' | 'neutral';
const chipTone: Record<ChipTone, string> = {
  pitch: 'bg-mg-pitch-tint text-mg-pitch-deep',
  gold: 'bg-mg-gold/25 text-mg-gold-ink',
  danger: 'bg-mg-danger-tint text-mg-danger',
  neutral: 'bg-mg-surface-2 text-mg-muted',
};
function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-mg-sm text-[12px] font-bold ${chipTone[tone]}`}>{children}</span>;
}

function StatusChip({ status, female }: { status?: string | null; female: boolean }) {
  if (status === 'accepted') return <Chip tone="pitch">{female ? 'Aceptada' : 'Aceptado'}</Chip>;
  if (status === 'rejected') return <Chip tone="danger">{female ? 'Rechazada' : 'Rechazado'}</Chip>;
  return <Chip tone="gold">Pendiente</Chip>;
}

interface CaptainInvitation {
  id: string;
  team_id: string;
  subject: string;
  content: string;
  created_at: string;
  action_required: boolean;
  action_taken: boolean;
  metadata: {
    team_id: string;
    action: string;
  };
  team?: {
    id: string;
    name: string;
    championship: {
      name: string;
    };
  };
}

export const MyTeams = () => {
  const { profile } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [baseTeams, setBaseTeams] = useState<BaseTeam[]>([]);
  const [players, setPlayers] = useState<{ [teamId: string]: Player[] }>({});
  const [memberBaseTeams, setMemberBaseTeams] = useState<any[]>([]); // equipos base donde soy jugador
  const [memberChampTeams, setMemberChampTeams] = useState<any[]>([]); // equipos campeonato donde soy jugador
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [receivedInvitations, setReceivedInvitations] = useState<Invitation[]>([]);
  const [captainInvitations, setCaptainInvitations] = useState<CaptainInvitation[]>([]);
  const [expandedCaptainTeams, setExpandedCaptainTeams] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showAddPlayerModal, setShowAddPlayerModal] = useState(false);
  const [rosterTeam, setRosterTeam] = useState<{ id: string; name: string } | null>(null);
  const [showCreateBaseTeamModal, setShowCreateBaseTeamModal] = useState(false);
  const [showEditBaseTeamModal, setShowEditBaseTeamModal] = useState(false);
  const [showJoinSearch, setShowJoinSearch] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [selectedBaseTeam, setSelectedBaseTeam] = useState<BaseTeam | null>(null);
  const [expandedBaseTeams, setExpandedBaseTeams] = useState<Set<string>>(new Set());
  const [captainTotal, setCaptainTotal] = useState(0);
  const [loadingMoreCaptain, setLoadingMoreCaptain] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [baseFilter, setBaseFilter] = useState('');
  const [baseLimit, setBaseLimit] = useState(BASE_PAGE);
  const requestRef = useRef(0);

  // Depende del id (no del objeto profile, que cambia en cada refresco de sesión y relanzaba toda la carga)
  useEffect(() => {
    if (profile?.id) {
      fetchMyTeams();
    }
    return () => {
      requestRef.current++; // invalida respuestas en vuelo al salir de la página
    };
  }, [profile?.id]);

  const CAPTAIN_PAGE_SIZE = 20;
  const CAPTAIN_TEAM_SELECT = '*, championship:championships!teams_championship_id_fkey(id, name, status), team_players(count)';

  const playerCountOf = (team: any): number => team?.team_players?.[0]?.count ?? 0;

  /**
   * Carga "Mis Equipos" en ~8 consultas en paralelo, sin importar cuántos equipos tenga el usuario:
   *  - los equipos que capitaneo van paginados (20) con el conteo de jugadores incluido;
   *  - los jugadores de un equipo se piden recién al desplegarlo;
   *  - desafíos e invitaciones enviadas vienen de RPC (no se mandan cientos de ids en la URL).
   */
  const fetchMyTeams = async () => {
    const uid = profile?.id;
    if (!uid) return;
    const requestId = ++requestRef.current;
    setLoadError(null);
    try {
      const [baseTeamsRes, teamsRes, captainInvRes, challengesRes, sentInvRes, receivedRes, basePlayerRes, memberTeamsRes] =
        await Promise.all([
          supabase.from('base_teams').select('*').eq('owner_id', uid).order('created_at', { ascending: false }),
          supabase
            .from('teams')
            .select(CAPTAIN_TEAM_SELECT, { count: 'exact' })
            .eq('captain_id', uid)
            .order('created_at', { ascending: false })
            .range(0, CAPTAIN_PAGE_SIZE - 1),
          supabase
            .from('messages')
            .select('*, team:teams!messages_team_id_fkey(id, name, championship:championships!teams_championship_id_fkey(name))')
            .eq('to_user_id', uid)
            .eq('message_type', 'captain_invitation')
            .eq('action_required', true)
            .eq('action_taken', false)
            .order('created_at', { ascending: false })
            .limit(50),
          supabase.rpc('my_team_challenges', { p_limit: 50 }),
          supabase.rpc('my_sent_invitations', { p_limit: 50 }),
          supabase
            .from('invitations')
            .select('*, team:teams!invitations_team_id_fkey(name, championship:championships!teams_championship_id_fkey(name)), invited_by_user:profiles!invitations_invited_by_user_id_fkey(full_name)')
            .eq('invited_user_id', uid)
            .order('created_at', { ascending: false })
            .limit(50),
          // Equipos base donde soy jugador
          supabase
            .from('base_team_players')
            .select('id, role, joined_at, base_team_id, base_teams(id, name, logo_url, owner_id, owner:profiles!base_teams_owner_id_fkey(full_name))')
            .eq('player_id', uid)
            .eq('status', 'active')
            .limit(100),
          // Equipos de campeonato donde soy jugador (una sola consulta con el equipo embebido)
          supabase
            .from('team_players')
            .select('team:teams(id, name, logo_url, stamina, captain_id, championship:championships!teams_championship_id_fkey(name, status), captain:profiles!teams_captain_id_fkey(full_name))')
            .eq('player_id', uid)
            .eq('is_active', true)
            .limit(100),
        ]);

      if (requestId !== requestRef.current) return; // llegó una carga más nueva

      const firstError = [baseTeamsRes, teamsRes, captainInvRes, challengesRes, sentInvRes, receivedRes, basePlayerRes, memberTeamsRes].find(
        (r) => r.error
      )?.error;
      if (firstError) throw firstError;

      const baseTeamsData = (baseTeamsRes.data || []) as BaseTeam[];
      setBaseTeams(baseTeamsData);
      setTeams((teamsRes.data || []) as unknown as Team[]);
      setCaptainTotal(teamsRes.count ?? 0);
      setPlayers({});
      setCaptainInvitations((captainInvRes.data || []) as any);
      setChallenges((challengesRes.data || []) as Challenge[]);
      setInvitations((sentInvRes.data || []) as Invitation[]);
      setReceivedInvitations((receivedRes.data || []) as Invitation[]);

      const ownedIds = new Set(baseTeamsData.map((t) => t.id));
      setMemberBaseTeams((basePlayerRes.data || []).filter((m: any) => !ownedIds.has(m.base_team_id)));
      setMemberChampTeams(
        (memberTeamsRes.data || [])
          .map((r: any) => (Array.isArray(r.team) ? r.team[0] : r.team))
          .filter((t: any) => t && t.captain_id !== uid)
      );

      // Si había equipos desplegados, se recargan sus jugadores
      expandedCaptainTeams.forEach((teamId) => loadTeamPlayers(teamId, true));
    } catch (error) {
      if (requestId !== requestRef.current) return;
      console.error('Error fetching my teams:', error);
      setLoadError('No pudimos cargar tus equipos. Revisa tu conexión e intenta de nuevo.');
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  const loadMoreCaptainTeams = async () => {
    if (!profile?.id) return;
    setLoadingMoreCaptain(true);
    try {
      const { data, error } = await supabase
        .from('teams')
        .select(CAPTAIN_TEAM_SELECT)
        .eq('captain_id', profile.id)
        .order('created_at', { ascending: false })
        .range(teams.length, teams.length + CAPTAIN_PAGE_SIZE - 1);
      if (error) throw error;
      setTeams((prev) => [...prev, ...((data || []) as unknown as Team[])]);
    } catch (error) {
      console.error('Error loading more teams:', error);
    } finally {
      setLoadingMoreCaptain(false);
    }
  };

  /** Jugadores de un equipo: se piden solo al desplegarlo. */
  const loadTeamPlayers = async (teamId: string, force = false) => {
    if (!force && players[teamId]) return;
    const { data, error } = await supabase
      .from('team_players')
      .select('player_id, is_active, player_profiles(id, full_name, position, jersey_number, photo_url)')
      .eq('team_id', teamId)
      .limit(200);
    if (error) {
      console.error('Error fetching team players:', error);
      return;
    }
    const playersData = (data || [])
      .map((tp: any) => ({ ...tp, pp: Array.isArray(tp.player_profiles) ? tp.player_profiles[0] : tp.player_profiles }))
      .filter((tp: any) => tp.pp)
      .map((tp: any) => ({
        id: tp.pp.id,
        name: tp.pp.full_name,
        position: tp.pp.position,
        jersey_number: tp.pp.jersey_number,
        photo_url: tp.pp.photo_url,
        is_active: tp.is_active,
        team_id: teamId,
      }));
    setPlayers((prev) => ({ ...prev, [teamId]: playersData as any }));
  };

  const toggleCaptainTeam = (teamId: string) => {
    const opening = !expandedCaptainTeams.has(teamId);
    setExpandedCaptainTeams((prev) => {
      const s = new Set(prev);
      if (opening) s.add(teamId);
      else s.delete(teamId);
      return s;
    });
    if (opening) loadTeamPlayers(teamId);
  };

  const respondToChallenge = async (challengeId: string, accept: boolean) => {
    try {
      await supabase
        .from('challenges')
        .update({
          status: accept ? 'accepted' : 'rejected',
          responded_at: new Date().toISOString(),
        })
        .eq('id', challengeId);

      fetchMyTeams();
    } catch (error) {
      console.error('Error responding to challenge:', error);
    }
  };

  const toggleBaseTeamStatus = async (teamId: string, currentStatus: string) => {
    try {
      const newStatus = currentStatus === 'active' ? 'inactive' : 'active';
      const { data, error } = await supabase
        .from('base_teams')
        .update({ status: newStatus })
        .eq('id', teamId)
        .select();

      if (error) {
        console.error('Error updating team status:', error);
        alert(`Error al actualizar el estado del equipo: ${error.message}`);
        return;
      }

      if (!data || data.length === 0) {
        console.error('No se pudo actualizar el equipo');
        alert('No tienes permiso para modificar este equipo');
        return;
      }

      fetchMyTeams();
    } catch (error: any) {
      console.error('Error updating team status:', error);
      alert(`Error al actualizar el estado del equipo: ${error.message}`);
    }
  };

  const respondToInvitation = async (invitationId: string, accept: boolean) => {
    try {
      if (accept) {
        const playerName = profile?.full_name || 'Jugador';

        const { data, error } = await supabase.rpc('accept_invitation_and_create_player', {
          invitation_id_param: invitationId,
          player_name_param: playerName,
        });

        if (error) throw error;
      } else {
        await supabase
          .from('invitations')
          .update({
            status: 'rejected',
            responded_at: new Date().toISOString(),
          })
          .eq('id', invitationId);
      }

      fetchMyTeams();
    } catch (error) {
      console.error('Error responding to invitation:', error);
      alert('Error al procesar la invitación. Por favor intenta de nuevo.');
    }
  };

  const confirmCaptainRole = async (teamId: string) => {
    try {
      const { data, error } = await supabase.rpc('confirm_captain_role', {
        p_team_id: teamId,
      });

      if (error) throw error;

      const result = data as { success: boolean; message: string };
      if (result.success) {
        alert('¡Has confirmado tu rol como capitán! Ahora puedes gestionar el equipo.');
        fetchMyTeams();
      } else {
        alert(result.message);
      }
    } catch (error: any) {
      console.error('Error confirming captain role:', error);
      alert(error.message || 'Error al confirmar el rol de capitán.');
    }
  };

  const rejectCaptainRole = async (teamId: string) => {
    try {
      const reason = prompt('¿Por qué rechazas esta invitación? (opcional)');

      const { data, error } = await supabase.rpc('reject_captain_role', {
        p_team_id: teamId,
        p_reason: reason || null,
      });

      if (error) throw error;

      const result = data as { success: boolean; message: string };
      if (result.success) {
        alert('Has rechazado la invitación como capitán.');
        fetchMyTeams();
      } else {
        alert(result.message);
      }
    } catch (error: any) {
      console.error('Error rejecting captain role:', error);
      alert(error.message || 'Error al rechazar la invitación.');
    }
  };

  const handleInvitePlayer = (team: Team) => {
    setSelectedTeam(team);
    setShowInviteModal(true);
  };

  const handleAddPlayer = (team: Team) => {
    setSelectedTeam(team);
    setShowAddPlayerModal(true);
  };

  const toggleBaseTeamExpanded = (teamId: string) => {
    setExpandedBaseTeams((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(teamId)) {
        newSet.delete(teamId);
      } else {
        newSet.add(teamId);
      }
      return newSet;
    });
  };

  const pendingReceived = receivedInvitations.filter((inv) => inv.status === 'pending');
  const filteredBase = useMemo(() => {
    const q = baseFilter.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!q) return baseTeams;
    return baseTeams.filter((t) =>
      (t.name || '').toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q)
    );
  }, [baseTeams, baseFilter]);
  const visibleBase = filteredBase.slice(0, baseLimit);

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <div role="status" aria-label="Cargando tus equipos" className="animate-spin rounded-full h-10 w-10 border-2 border-mg-line border-t-mg-pitch"></div>
        </div>
      </Layout>
    );
  }

  if (loadError) {
    return (
      <Layout>
        <div role="alert" className="max-w-xl mx-auto mt-12 bg-mg-danger-tint rounded-mg-lg p-6 text-center">
          <p className="font-semibold text-mg-ink mb-4">{loadError}</p>
          <button
            onClick={() => {
              setLoading(true);
              fetchMyTeams();
            }}
            className={btnPrimary}
          >
            Reintentar
          </button>
        </div>
      </Layout>
    );
  }

  return (
    <ProtectedRoute>
      <Layout>
        <div className="space-y-10">
          <SeasonRosterPrompt />
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display font-black text-[40px] sm:text-[48px] leading-[0.95] text-mg-ink">Mis equipos</h1>
              <p className="text-[16px] text-mg-muted mt-2">Tus equipos, sus jugadores y tus partidos.</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowJoinSearch(!showJoinSearch)}
                aria-expanded={showJoinSearch}
                className={`${btnOutline} flex-1 sm:flex-none`}
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                Buscar equipo
              </button>
              <button type="button" onClick={() => setShowCreateBaseTeamModal(true)} className={`${btnPrimary} flex-1 sm:flex-none`}>
                <Plus className="h-5 w-5" aria-hidden="true" />
                Crear equipo
              </button>
            </div>
          </header>

          <PlayGroupsSection />

          {(baseTeams.length === 0 || showJoinSearch) && (
            <JoinTeamSection
              onCreateTeam={() => {
                setShowJoinSearch(false);
                setShowCreateBaseTeamModal(true);
              }}
              onJoinedTeam={() => {
                setShowJoinSearch(false);
                fetchMyTeams();
              }}
            />
          )}

          {captainInvitations.length > 0 && (
            <section aria-labelledby="mt-capinv" className="rounded-mg-lg border-2 border-mg-pitch p-5">
              <SectionTitle id="mt-capinv" title="Te invitaron a ser capitán" count={captainInvitations.length} />
              <p className="text-[15px] text-mg-muted -mt-2 mb-4">Acepta para poder manejar la nómina y los pagos del equipo.</p>
              <ul className="divide-y divide-mg-line">
                {captainInvitations.map((invitation) => (
                  <li key={invitation.id} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-[17px] text-mg-ink truncate">{invitation.team?.name}</p>
                      <p className="text-[14px] text-mg-muted truncate">{invitation.team?.championship?.name}</p>
                      {invitation.content && <p className="text-[14px] text-mg-ink mt-1.5">{invitation.content}</p>}
                      <p className="text-[13px] text-mg-muted mt-1">Recibida el {new Date(invitation.created_at).toLocaleDateString('es-CL')}</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => confirmCaptainRole(invitation.team_id)} className={`${btnPrimary} flex-1 sm:flex-none`}>
                        <CheckCircle className="h-4 w-4" aria-hidden="true" /> Aceptar
                      </button>
                      <button type="button" onClick={() => rejectCaptainRole(invitation.team_id)} className={`${btnOutline} flex-1 sm:flex-none`}>
                        <XCircle className="h-4 w-4" aria-hidden="true" /> Rechazar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {pendingReceived.length > 0 && (
            <section aria-labelledby="mt-plinv">
              <SectionTitle id="mt-plinv" title="Te invitaron a jugar" count={pendingReceived.length} />
              <ul className={listBox}>
                {pendingReceived.map((invitation) => (
                  <li key={invitation.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-[16px] text-mg-ink truncate">{invitation.team?.name}</p>
                      <p className="text-[14px] text-mg-muted truncate">
                        {[invitation.team?.championship?.name, invitation.invited_by_user?.full_name && `invita ${invitation.invited_by_user.full_name}`].filter(Boolean).join(', ')}
                      </p>
                      {invitation.message && <p className="text-[14px] text-mg-ink mt-1">"{invitation.message}"</p>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => respondToInvitation(invitation.id, true)} className={`${btnPrimary} flex-1 sm:flex-none`}>Aceptar</button>
                      <button type="button" onClick={() => respondToInvitation(invitation.id, false)} className={`${btnOutline} flex-1 sm:flex-none`}>Rechazar</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {teams.length > 0 && (
            <section aria-labelledby="mt-cap" className="space-y-4">
              <SectionTitle id="mt-cap" title="Soy capitán" count={Math.max(captainTotal, teams.length)} />
              <ul className={listBox}>
                {teams.map((team) => {
                  const open = expandedCaptainTeams.has(team.id);
                  return (
                    <li key={team.id}>
                      <div className="flex items-center gap-3 p-3 sm:p-4">
                        <TeamCrest url={team.logo_url} name={team.name} />
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-[16px] text-mg-ink truncate">{team.name}</p>
                          <p className="text-[14px] text-mg-muted truncate">
                            {team.championship?.name}
                            <span aria-hidden="true"> </span>
                            <span className="whitespace-nowrap">({playerCountOf(team)} jug.)</span>
                          </p>
                          {(!team.captain_confirmed || !team.is_enabled) && (
                            <div className="flex gap-1.5 mt-1">
                              {!team.captain_confirmed && <Chip tone="gold">Falta que aceptes</Chip>}
                              {!team.is_enabled && <Chip tone="danger">Deshabilitado</Chip>}
                            </div>
                          )}
                        </div>
                        {team.captain_confirmed && (
                          <a href={`/pagos?team=${team.id}`} className={btnGhost}>
                            <Wallet className="h-4 w-4" aria-hidden="true" />
                            <span className="hidden sm:inline">Estado de cuenta</span>
                            <span className="sm:hidden">Pagos</span>
                          </a>
                        )}
                        <ExpandButton open={open} onClick={() => toggleCaptainTeam(team.id)} label={open ? 'Ocultar jugadores' : 'Ver jugadores'} />
                      </div>

                      {open && (
                        <div className="border-t border-mg-line bg-mg-surface p-4">
                          {team.captain_confirmed ? (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <h3 className="font-bold text-[15px] text-mg-ink">Jugadores</h3>
                                <div className="flex gap-2">
                                  <button type="button" onClick={() => setRosterTeam({ id: team.id, name: team.name })} className={btnSmallOutline}>
                                    Nómina
                                  </button>
                                  <button type="button" onClick={() => handleAddPlayer(team)} className={btnSmallOutline}>
                                    <Plus className="h-4 w-4" aria-hidden="true" /> Agregar
                                  </button>
                                  <button type="button" onClick={() => handleInvitePlayer(team)} className={btnSmallPrimary}>
                                    <UserPlus className="h-4 w-4" aria-hidden="true" /> Invitar
                                  </button>
                                </div>
                              </div>
                              {!players[team.id] ? (
                                <p className="text-[14px] text-mg-muted text-center py-4">Cargando jugadores…</p>
                              ) : players[team.id].length === 0 ? (
                                <p className="text-[14px] text-mg-muted text-center py-4">Todavía no hay jugadores. Agrégalos o invítalos.</p>
                              ) : (
                                <ul className="rounded-mg-md bg-mg-bg shadow-mg-card divide-y divide-mg-line">
                                  {players[team.id].map((player) => (
                                    <li key={player.id} className="px-3 py-2.5 flex items-center gap-3">
                                      <span className="mg-num w-8 text-center text-[18px] font-extrabold text-mg-pitch flex-none">{player.number || '–'}</span>
                                      <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-[15px] text-mg-ink truncate">{player.name}</p>
                                        <p className="text-[13px] text-mg-muted">{player.position || 'Sin posición'}</p>
                                      </div>
                                      <div className="flex gap-3 text-[13px] text-mg-muted tabular-nums flex-none">
                                        <span title="Goles">{player.goals || 0} g</span>
                                        <span title="Asistencias">{player.assists || 0} a</span>
                                        {(player.yellow_cards || 0) > 0 && (
                                          <span title="Amarillas" className="inline-flex items-center gap-1"><span className="inline-block w-2 h-3 rounded-[2px] bg-mg-gold" aria-hidden="true" />{player.yellow_cards}</span>
                                        )}
                                        {(player.red_cards || 0) > 0 && (
                                          <span title="Rojas" className="inline-flex items-center gap-1"><span className="inline-block w-2 h-3 rounded-[2px] bg-mg-danger" aria-hidden="true" />{player.red_cards}</span>
                                        )}
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </>
                          ) : (
                            <p className="text-[14px] text-mg-muted text-center py-3 flex items-center justify-center gap-2">
                              <AlertCircle className="h-4 w-4 flex-none" aria-hidden="true" />
                              Acepta la capitanía arriba para manejar este equipo.
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {teams.length < captainTotal && (
                <div className="flex flex-col items-center gap-1">
                  <button type="button" onClick={loadMoreCaptainTeams} disabled={loadingMoreCaptain} className={btnOutline}>
                    {loadingMoreCaptain ? 'Cargando…' : 'Ver más equipos'}
                  </button>
                  <span className="text-[13px] text-mg-muted">Mostrando {teams.length} de {captainTotal}</span>
                </div>
              )}

              {challenges.length > 0 && (
                <div>
                  <h3 className="font-bold text-[16px] text-mg-ink mb-2 flex items-center gap-2">
                    <Send className="h-4 w-4 text-mg-pitch" aria-hidden="true" /> Desafíos ({challenges.length})
                  </h3>
                  <ul className={listBox}>
                    {challenges.map((challenge) => {
                      const isChallenged = !!(challenge as any).i_am_challenged;
                      return (
                        <li key={challenge.id} className="p-3 flex items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-[15px] text-mg-ink truncate">
                              {challenge.challenger_team?.name} vs {challenge.challenged_team?.name}
                            </p>
                            {challenge.message && <p className="text-[13px] text-mg-muted truncate">{challenge.message}</p>}
                          </div>
                          {challenge.status === 'pending' && isChallenged ? (
                            <div className="flex gap-2 flex-none">
                              <button type="button" onClick={() => respondToChallenge(challenge.id, true)} className={btnSmallPrimary}>Aceptar</button>
                              <button type="button" onClick={() => respondToChallenge(challenge.id, false)} className={btnSmallOutline}>Rechazar</button>
                            </div>
                          ) : (
                            <StatusChip status={challenge.status} female={false} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {invitations.length > 0 && (
                <div>
                  <h3 className="font-bold text-[16px] text-mg-ink mb-2 flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-mg-pitch" aria-hidden="true" /> Invitaciones enviadas ({invitations.length})
                  </h3>
                  <ul className={listBox}>
                    {invitations.map((invitation) => (
                      <li key={invitation.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[15px] text-mg-ink truncate">
                            {invitation.invited_user?.full_name}, {invitation.team?.name}
                          </p>
                          <p className="text-[13px] text-mg-muted">{new Date(invitation.created_at).toLocaleDateString('es-CL')}</p>
                        </div>
                        <StatusChip status={invitation.status} female />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {(memberBaseTeams.length > 0 || memberChampTeams.length > 0) && (
            <section aria-labelledby="mt-player" className="space-y-4">
              <SectionTitle id="mt-player" title="Juego en" count={memberBaseTeams.length + memberChampTeams.length} />
              <ul className={listBox}>
                {memberBaseTeams.map((m: any) => (
                  <li key={m.id} className="flex items-center gap-3 p-3 sm:p-4">
                    <TeamCrest url={m.base_teams?.logo_url} name={m.base_teams?.name} />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-[16px] text-mg-ink truncate">{m.base_teams?.name}</p>
                      <p className="text-[14px] text-mg-muted truncate">Equipo propio, capitán {m.base_teams?.owner?.full_name || 'sin nombre'}</p>
                    </div>
                    <a href={`/tesoreria?team=${m.base_team_id || m.base_teams?.id}`} className={btnGhost}>
                      <PiggyBank className="h-4 w-4" aria-hidden="true" /> {m.role === 'captain' ? 'Tesorería' : 'Mis cuotas'}
                    </a>
                  </li>
                ))}
                {memberChampTeams.map((team: any) => (
                  <li key={team.id} className="flex items-center gap-3 p-3 sm:p-4">
                    <TeamCrest url={team.logo_url} name={team.name} />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-[16px] text-mg-ink truncate">{team.name}</p>
                      <p className="text-[14px] text-mg-muted truncate">
                        {team.championship?.name}
                        {team.captain?.full_name ? `, capitán ${team.captain.full_name}` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {baseTeams.length > 0 && (
            <section aria-labelledby="mt-base" className="space-y-4">
              <SectionTitle id="mt-base" title="Equipos que administro" count={baseTeams.length} />
              <p className="text-[15px] text-mg-muted -mt-2">Los organizadores de una liga pueden inscribirlos en sus campeonatos.</p>
              {baseTeams.length > BASE_FILTER_MIN && (
                <label className="relative block max-w-sm">
                  <span className="sr-only">Buscar entre mis equipos</span>
                  <Search className="h-4 w-4 text-mg-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    type="search"
                    value={baseFilter}
                    onChange={(e) => {
                      setBaseFilter(e.target.value);
                      setBaseLimit(BASE_PAGE);
                    }}
                    placeholder={`Buscar entre ${baseTeams.length} equipos`}
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-mg-md border border-mg-line-strong bg-mg-bg text-[16px] text-mg-ink placeholder:text-mg-muted focus:outline-none focus:ring-2 focus:ring-mg-focus"
                  />
                </label>
              )}
              {visibleBase.length === 0 ? (
                <p className="text-[15px] text-mg-muted py-6 text-center rounded-mg-lg shadow-mg-card">Ningún equipo se llama así.</p>
              ) : (
                <ul className={listBox}>
                  {visibleBase.map((team) => {
                    const open = expandedBaseTeams.has(team.id);
                    const inactive = team.status === 'inactive';
                    return (
                      <li key={team.id}>
                        <div className={`flex items-center gap-3 p-3 sm:p-4 ${inactive ? 'opacity-60' : ''}`}>
                          <TeamCrest url={team.logo_url} name={team.name} />
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-[16px] text-mg-ink truncate">{team.name}</p>
                            {team.description && <p className="text-[14px] text-mg-muted truncate">{team.description}</p>}
                            {inactive && <div className="mt-1"><Chip tone="neutral">Desactivado</Chip></div>}
                          </div>
                          <a href={`/tesoreria?team=${team.id}`} className={btnGhost} title="Tesorería interna del equipo">
                            <PiggyBank className="h-4 w-4" aria-hidden="true" />
                            <span className="hidden sm:inline">Tesorería</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBaseTeam(team);
                              setShowEditBaseTeamModal(true);
                            }}
                            className={iconBtn}
                            aria-label={`Editar ${team.name}`}
                            title="Editar equipo"
                          >
                            <Edit className="h-5 w-5" aria-hidden="true" />
                          </button>
                          <ExpandButton open={open} onClick={() => toggleBaseTeamExpanded(team.id)} label={open ? 'Ocultar jugadores' : 'Ver jugadores'} />
                        </div>
                        {open && (
                          <div className="border-t border-mg-line bg-mg-surface p-4 space-y-4">
                            <PlayerManagement baseTeamId={team.id} baseTeamName={team.name} />
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-mg-line">
                              <span className="text-[13px] text-mg-muted">Creado el {new Date(team.created_at).toLocaleDateString('es-CL')}</span>
                              <button
                                type="button"
                                onClick={() => toggleBaseTeamStatus(team.id, team.status || 'active')}
                                className={`mg-press inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-mg-md text-[14px] font-semibold ${
                                  inactive ? 'text-mg-pitch hover:bg-mg-pitch-tint' : 'text-mg-danger hover:bg-mg-danger-tint'
                                }`}
                              >
                                {inactive ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                                {inactive ? 'Activar equipo' : 'Desactivar equipo'}
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {filteredBase.length > visibleBase.length && (
                <div className="flex flex-col items-center gap-1">
                  <button type="button" onClick={() => setBaseLimit((n) => n + BASE_PAGE)} className={btnOutline}>
                    Ver más equipos
                  </button>
                  <span className="text-[13px] text-mg-muted">Mostrando {visibleBase.length} de {filteredBase.length}</span>
                </div>
              )}
            </section>
          )}
        </div>

        {showCreateBaseTeamModal && (
          <CreateBaseTeamModal
            onClose={() => setShowCreateBaseTeamModal(false)}
            onSuccess={() => {
              setShowCreateBaseTeamModal(false);
              fetchMyTeams();
            }}
          />
        )}

        {showInviteModal && selectedTeam && (
          <InvitePlayerModal
            team={selectedTeam}
            onClose={() => {
              setShowInviteModal(false);
              setSelectedTeam(null);
            }}
            onSuccess={() => {
              fetchMyTeams();
            }}
          />
        )}

        {rosterTeam && (
          <TeamRosterModal
            teamId={rosterTeam.id}
            teamName={rosterTeam.name}
            onClose={() => {
              setRosterTeam(null);
              loadTeamPlayers(rosterTeam.id, true);
            }}
          />
        )}
        {showAddPlayerModal && selectedTeam && (
          <AddPlayerModal
            team={selectedTeam}
            onClose={() => {
              setShowAddPlayerModal(false);
              setSelectedTeam(null);
            }}
            onSuccess={() => {
              fetchMyTeams();
            }}
          />
        )}

        {showEditBaseTeamModal && selectedBaseTeam && (
          <EditBaseTeamModal
            team={selectedBaseTeam}
            onClose={() => {
              setShowEditBaseTeamModal(false);
              setSelectedBaseTeam(null);
            }}
            onSuccess={() => {
              setShowEditBaseTeamModal(false);
              setSelectedBaseTeam(null);
              fetchMyTeams();
            }}
          />
        )}
      </Layout>
    </ProtectedRoute>
  );
};
