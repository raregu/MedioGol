import type { MediaPreview } from '../utils/matchMedia';

export interface HubSide {
  id: string | null;
  name: string | null;
  logo: string | null;
  score?: number | null;
  pens?: number | null;
}

export interface HubMatch {
  kind: 'match' | 'playoff';
  id: string;
  date: string | null;
  venue?: string | null;
  label: string;
  home: HubSide;
  away: HubSide;
  is_home: boolean;
  media?: MediaPreview;
}

export interface HubTableRow {
  pos: number;
  team_id: string;
  name: string;
  logo: string | null;
  pj: number;
  dg: number;
  pts: number;
  me: boolean;
}

export interface MyTeamHome {
  team: { id: string; name: string; logo: string | null; base_team_id: string | null; role: 'player' | 'captain' };
  championship: {
    id: string;
    label: string;
    league_id: string | null;
    league_name: string | null;
    league_logo: string | null;
    in_playoffs: boolean;
  };
  next: HubMatch | null;
  last: HubMatch | null;
  table: { position: number | null; total: number | null; rows: HubTableRow[] } | null;
  notice: { id: string; kind: string; title: string; created_at: string } | null;
}
