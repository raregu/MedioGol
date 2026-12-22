import { useEffect, useState } from 'react';
import { ChevronRight, MapPin, Megaphone, Search, Trophy, User } from 'lucide-react';
import type { HubMatch, HubSide, MyTeamHome } from '../../types/homeMyTeams';
import { CallupButton } from '../callup/CallupButton';
import { MediaChip } from '../media/MediaChip';
import { shortTeamName } from '../../utils/teamName';

/**
 * Inicio de un jugador: su equipo primero.
 * Orden pensado para el celular: próximo partido (afiche), último resultado, su lugar en la tabla
 * y el último aviso de la liga. Lo demás queda a un toque en "Explorar".
 */

const TZ = 'America/Santiago';
const STORE_KEY = 'mg-home-team';

const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const weekday = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, weekday: 'short' });
const dayNum = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, day: 'numeric' });
const longDay = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, weekday: 'long', day: 'numeric' });
const hourFmt = new Intl.DateTimeFormat('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Hoy", "Mañana" o "Sáb 27" (hora de Chile). */
const posterDay = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  if (dayKey(d) === dayKey(today)) return 'Hoy';
  if (dayKey(d) === dayKey(tomorrow)) return 'Mañana';
  return `${cap(weekday.format(d).replace('.', ''))} ${dayNum.format(d)}`;
};

const ago = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days < 30) return `hace ${days} días`;
  return new Intl.DateTimeFormat('es-CL', { timeZone: TZ, day: 'numeric', month: 'long' }).format(new Date(iso));
};

// Escudo de reemplazo cuando el club no tiene logo: color estable según el nombre
const CREST_COLORS = ['#1d5fa8', '#b3261e', '#2f7d32', '#6a3fa0', '#a35a00', '#0f6e78', '#8a2f5b', '#c2410c'];
const crestColor = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return CREST_COLORS[h % CREST_COLORS.length];
};
const initials = (name: string) =>
  shortTeamName(name)
    .split(/\s+/)
    .filter((w) => w.length > 2 || /^[A-Z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || name.slice(0, 2).toUpperCase();

export const Crest = ({ name, logo, size = 44 }: { name: string; logo: string | null; size?: number }) =>
  logo ? (
    <img src={logo} alt="" width={size} height={size} loading="lazy" decoding="async" className="object-contain flex-none" style={{ width: size, height: size }} />
  ) : (
    <svg width={size} height={size} viewBox="0 0 40 44" aria-hidden="true" className="flex-none">
      <path d="M20 1 37 6v14c0 11-8 19-17 23C11 39 3 31 3 20V6z" fill={crestColor(name)} />
      <path d="M20 1 37 6v14c0 11-8 19-17 23z" fill="rgba(0,0,0,0.18)" />
      <text x="20" y="27" textAnchor="middle" fontWeight="800" fontSize="15" fill="#fff" style={{ fontStretch: '75%' }}>
        {initials(name)}
      </text>
    </svg>
  );

const matchHref = (m: HubMatch, championshipId: string) =>
  `/championship/${championshipId}?tab=${m.kind === 'playoff' ? 'playoffs' : 'matches'}`;

/* ---------- Próximo partido: el afiche ---------- */

const PosterSide = ({ side, mine }: { side: HubSide; mine: boolean }) => {
  const name = side.name ?? 'Por definir';
  return (
    <div className="flex flex-col items-center gap-2 text-center min-w-0">
      <Crest name={name} logo={side.logo} size={52} />
      <span className={`text-[16px] leading-tight font-bold break-words line-clamp-2 ${mine ? 'text-white' : 'text-[#d3ebdb]'}`} title={name}>
        {shortTeamName(name)}
      </span>
    </div>
  );
};

const NextPoster = ({ hub }: { hub: MyTeamHome }) => {
  const m = hub.next;
  const series = hub.championship.label;

  if (!m) {
    return (
      <section aria-labelledby="hub-next" className="mg-poster -mx-4 sm:-mx-6 md:mx-0 md:rounded-mg-lg px-5 sm:px-7 py-6">
        <h2 id="hub-next" className="text-[15px] font-semibold text-[#bfe3cb]">Tu próximo partido</h2>
        <p className="font-display font-black text-[40px] leading-[0.95] text-white mt-2">Sin fecha programada</p>
        <p className="text-[15px] text-[#d3ebdb] mt-2">Cuando la liga publique la próxima fecha de {series} aparece aquí.</p>
        <a href={`/championship/${hub.championship.id}?tab=matches`} className="mg-press mt-5 inline-flex items-center gap-2 min-h-[48px] px-5 rounded-mg-md border border-white/30 text-white font-bold">
          Ver calendario
        </a>
      </section>
    );
  }

  const homeMine = m.is_home;
  const callupHome = { id: m.home.id, name: m.home.name };
  const callupAway = { id: m.away.id, name: m.away.name };

  return (
    <section aria-labelledby="hub-next" className="mg-poster -mx-4 sm:-mx-6 md:mx-0 md:rounded-mg-lg px-5 sm:px-7 pt-6 pb-5">
      <h2 id="hub-next" className="text-[15px] font-semibold text-[#bfe3cb]">
        Tu próximo partido, {m.label.toLowerCase()} de {series}
      </h2>

      {m.date ? (
        <p className="font-display font-black text-white text-[64px] sm:text-[76px] leading-[0.9] tracking-[-0.01em] mt-2.5">
          <time dateTime={m.date}>
            {posterDay(m.date)} <span className="text-mg-gold">{hourFmt.format(new Date(m.date))}</span>
          </time>
          <span className="sr-only">, {longDay.format(new Date(m.date))}</span>
        </p>
      ) : (
        <p className="font-display font-black text-white text-[44px] leading-[0.95] mt-2.5">Fecha por confirmar</p>
      )}

      {m.venue && (
        <p className="mt-2 flex items-center gap-1.5 text-[15px] text-[#d3ebdb]">
          <MapPin className="h-4 w-4 flex-none" aria-hidden="true" />
          {m.venue}
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 mt-5 mb-5">
        <PosterSide side={m.home} mine={homeMine} />
        <span className="font-display font-extrabold text-[20px] text-[#bfe3cb]" aria-label="contra">
          vs
        </span>
        <PosterSide side={m.away} mine={!homeMine} />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <CallupButton
          matchId={m.kind === 'match' ? m.id : undefined}
          playoffId={m.kind === 'playoff' ? m.id : undefined}
          home={callupHome}
          away={callupAway}
          mine={homeMine ? m.home.id : m.away.id}
          className="mg-press !min-h-[48px] !text-[15px] !font-bold !bg-white !text-mg-pitch-deep !border-white w-full"
        />
        <a
          href={matchHref(m, hub.championship.id)}
          className="mg-press inline-flex items-center justify-center min-h-[48px] px-3 rounded-mg-md border border-white/30 text-white text-[15px] font-bold"
        >
          {m.kind === 'playoff' ? 'Ver llaves' : 'Ver fecha'}
        </a>
      </div>
    </section>
  );
};

/* ---------- Último resultado ---------- */

const ResultLine = ({ side, mine, won }: { side: HubSide; mine: boolean; won: boolean }) => {
  const name = side.name ?? 'Por definir';
  return (
    <div className={`grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 py-1.5 ${won || mine ? 'text-mg-ink' : 'text-mg-muted'}`}>
      <Crest name={name} logo={side.logo} size={24} />
      <span className={`text-[16px] truncate ${mine ? 'font-bold text-mg-pitch' : won ? 'font-semibold' : ''}`} title={name}>
        {shortTeamName(name)}
      </span>
      <span className={`font-display font-extrabold text-[28px] leading-none tabular-nums ${mine ? 'text-mg-pitch' : ''}`}>{side.score ?? 0}</span>
    </div>
  );
};

const LastResult = ({ hub }: { hub: MyTeamHome }) => {
  const m = hub.last;
  if (!m) return null;
  const hs = m.home.score ?? 0;
  const as = m.away.score ?? 0;
  const hp = m.home.pens;
  const ap = m.away.pens;
  const pens = hs === as && hp != null && ap != null && hp !== ap;
  const homeWon = hs > as || (pens && (hp ?? 0) > (ap ?? 0));
  const awayWon = as > hs || (pens && (ap ?? 0) > (hp ?? 0));
  const winner = homeWon ? m.home.name : awayWon ? m.away.name : null;
  const title = `${shortTeamName(m.home.name ?? '')} ${hs} - ${as} ${shortTeamName(m.away.name ?? '')}`;

  return (
    <section aria-labelledby="hub-last" className="py-6 border-b border-mg-line md:border md:rounded-mg-lg md:px-6">
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <h2 id="hub-last" className="font-display font-extrabold text-[24px] leading-tight">Último resultado</h2>
        <a href={matchHref(m, hub.championship.id)} className="text-[14px] font-semibold text-mg-pitch whitespace-nowrap">
          Ver partido
        </a>
      </div>
      <p className="text-[14px] text-mg-muted mb-2">
        {m.label}
        {m.date ? `, ${longDay.format(new Date(m.date))}` : ''}
      </p>
      <ResultLine side={m.home} mine={m.is_home} won={homeWon} />
      <ResultLine side={m.away} mine={!m.is_home} won={awayWon} />
      {pens && winner && (
        <p className="text-[14px] text-mg-muted mt-1">
          {shortTeamName(winner)} ganó {Math.max(hp ?? 0, ap ?? 0)} a {Math.min(hp ?? 0, ap ?? 0)} en penales
        </p>
      )}
      {(m.media?.n ?? 0) > 0 && (
        <MediaChip
          variant="button"
          className="mt-4"
          matchId={m.kind === 'match' ? m.id : undefined}
          playoffId={m.kind === 'playoff' ? m.id : undefined}
          preview={m.media}
          title={title}
          subtitle={m.label}
        />
      )}
    </section>
  );
};

/* ---------- Tabla alrededor de mi equipo ---------- */

const MiniTable = ({ hub }: { hub: MyTeamHome }) => {
  const t = hub.table;
  if (!t || !t.rows.length || !t.rows.some((r) => r.pj > 0)) return null;
  const title = hub.championship.in_playoffs ? 'Fase regular' : `Tabla de ${hub.championship.label}`;
  return (
    <section aria-labelledby="hub-table" className="py-6 border-b border-mg-line md:border md:rounded-mg-lg md:px-6">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 id="hub-table" className="font-display font-extrabold text-[24px] leading-tight">
          {title}
        </h2>
        <a href={`/championship/${hub.championship.id}?tab=standings`} className="text-[14px] font-semibold text-mg-pitch whitespace-nowrap">
          Tabla completa
        </a>
      </div>
      {t.position && t.total && (
        <p className="sr-only">
          {hub.team.name} va en el lugar {t.position} de {t.total}.
        </p>
      )}
      <table className="w-full table-fixed text-[15px] tabular-nums">
        <colgroup>
          <col className="w-9" />
          <col />
          <col className="w-10" />
          <col className="w-12" />
          <col className="w-12" />
        </colgroup>
        <thead>
          <tr className="text-[13px] text-mg-muted border-b border-mg-line">
            <th scope="col" className="text-left font-semibold py-2">
              <span aria-hidden="true">#</span>
              <span className="sr-only">Lugar</span>
            </th>
            <th scope="col" className="text-left font-semibold py-2">Equipo</th>
            <th scope="col" className="text-right font-semibold py-2">
              <abbr title="Partidos jugados" className="no-underline">PJ</abbr>
            </th>
            <th scope="col" className="text-right font-semibold py-2">
              <abbr title="Diferencia de goles" className="no-underline">DG</abbr>
            </th>
            <th scope="col" className="text-right font-semibold py-2">
              <abbr title="Puntos" className="no-underline">Pts</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => (
            <tr key={r.team_id} className={r.me ? 'text-mg-pitch font-bold shadow-[inset_3px_0_0_var(--mg-pitch)]' : ''} aria-current={r.me ? 'true' : undefined}>
              <td className={`py-2.5 ${r.me ? 'pl-2.5' : ''}`}>{r.pos}</td>
              <td className="py-2.5 pr-2 truncate" title={r.name}>
                {shortTeamName(r.name)}
              </td>
              <td className="py-2.5 text-right">{r.pj}</td>
              <td className="py-2.5 text-right">{r.dg > 0 ? `+${r.dg}` : r.dg < 0 ? `−${Math.abs(r.dg)}` : 0}</td>
              <td className="py-2.5 text-right font-display font-extrabold text-[19px]">{r.pts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};

/* ---------- Aviso de la liga ---------- */

const Notice = ({ hub }: { hub: MyTeamHome }) => {
  const n = hub.notice;
  if (!n || !hub.championship.league_id) return null;
  return (
    <section aria-label="Aviso de la liga" className="py-6 border-b border-mg-line md:border md:rounded-mg-lg md:px-6">
      <a href={`/league/${hub.championship.league_id}`} className="flex gap-3 items-start">
        <Megaphone className="h-5 w-5 mt-0.5 text-mg-pitch flex-none" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-[16px] font-bold leading-snug text-mg-ink">{n.title}</span>
          <span className="block text-[14px] text-mg-muted mt-0.5">
            {hub.championship.league_name}, {ago(n.created_at)}
          </span>
        </span>
      </a>
    </section>
  );
};

/* ---------- Explorar ---------- */

const Explore = ({ hub, profileId }: { hub: MyTeamHome; profileId: string }) => {
  const links = [
    hub.championship.league_id && { href: `/league/${hub.championship.league_id}`, label: `Todo ${hub.championship.league_name ?? 'tu liga'}`, icon: Trophy },
    { href: `/player/${profileId}`, label: 'Tu ficha de jugador', icon: User },
    { href: '/search', label: 'Buscar ligas y equipos', icon: Search },
  ].filter(Boolean) as { href: string; label: string; icon: typeof Trophy }[];
  return (
    <nav aria-labelledby="hub-explore" className="pt-6">
      <h2 id="hub-explore" className="font-display font-extrabold text-[24px] leading-tight mb-1">
        Explorar
      </h2>
      <ul>
        {links.map(({ href, label, icon: Icon }) => (
          <li key={href} className="border-b border-mg-line last:border-b-0">
            <a href={href} className="flex items-center gap-3 min-h-[52px] font-semibold text-[16px]">
              <Icon className="h-5 w-5 text-mg-muted flex-none" aria-hidden="true" />
              <span className="flex-1 min-w-0 truncate">{label}</span>
              <ChevronRight className="h-5 w-5 text-mg-muted flex-none" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
};

/* ---------- Selector de equipo ---------- */

const TeamPicker = ({ teams, current, onPick }: { teams: MyTeamHome[]; current: string; onPick: (id: string) => void }) => {
  if (teams.length < 2) {
    const t = teams[0];
    return (
      <div className="flex items-center gap-2.5 pb-4">
        <Crest name={t.team.name} logo={t.team.logo} size={28} />
        <p className="min-w-0 leading-tight">
          <span className="block font-bold text-[16px] truncate">{shortTeamName(t.team.name)}</span>
          <span className="block text-[13px] text-mg-muted truncate">
            {t.championship.label}
            {t.championship.league_name ? ` en ${t.championship.league_name}` : ''}
          </span>
        </p>
      </div>
    );
  }
  return (
    <div role="tablist" aria-label="Tus equipos" className="-mx-4 sm:-mx-6 md:mx-0 px-4 sm:px-6 md:px-0 pb-4 flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {teams.map((t) => {
        const on = t.team.id === current;
        return (
          <button
            key={t.team.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(t.team.id)}
            className={`mg-press flex-none flex items-center gap-2 min-h-[44px] pl-1.5 pr-3.5 rounded-full border text-[15px] font-semibold whitespace-nowrap ${
              on ? 'bg-mg-ink border-mg-ink text-white' : 'bg-mg-surface border-mg-line text-mg-ink'
            }`}
          >
            <Crest name={t.team.name} logo={t.team.logo} size={26} />
            {shortTeamName(t.team.name)}
            <span className={`font-normal text-[13px] ${on ? 'text-white/70' : 'text-mg-muted'}`}>{t.championship.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const MyTeamHub = ({ teams, profileId }: { teams: MyTeamHome[]; profileId: string }) => {
  const [current, setCurrent] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved && teams.some((t) => t.team.id === saved)) return saved;
    } catch {
      // almacenamiento bloqueado: se usa el primero
    }
    return teams[0].team.id;
  });

  useEffect(() => {
    if (!teams.some((t) => t.team.id === current)) setCurrent(teams[0].team.id);
  }, [teams, current]);

  const pick = (id: string) => {
    setCurrent(id);
    try {
      localStorage.setItem(STORE_KEY, id);
    } catch {
      // se ignora
    }
  };

  const hub = teams.find((t) => t.team.id === current) ?? teams[0];

  return (
    <div className="max-w-3xl mx-auto -mt-2 md:mt-0 text-mg-ink">
      <TeamPicker teams={teams} current={hub.team.id} onPick={pick} />
      <div role={teams.length > 1 ? 'tabpanel' : undefined} aria-label={teams.length > 1 ? shortTeamName(hub.team.name) : undefined}>
        <NextPoster hub={hub} />
        <div className="md:grid md:grid-cols-2 md:gap-5 md:mt-5">
          <LastResult hub={hub} />
          <MiniTable hub={hub} />
        </div>
        <div className="md:mt-5">
          <Notice hub={hub} />
        </div>
        <Explore hub={hub} profileId={profileId} />
      </div>
    </div>
  );
};
