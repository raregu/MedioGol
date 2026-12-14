// Tipos de la caja de la liga (supabase/migrations/20261127120000_league_cash.sql)
import { PaymentMethod } from './payments';

export type CashKind = 'in' | 'out';
/** admin de la liga | tesorero de toda la liga | tesorero de algunas series */
export type CashRole = 'admin' | 'treasurer' | 'series';
export type CashInCategory = 'opening' | 'sponsor' | 'tickets' | 'kiosk' | 'contribution' | 'other_in';
export type CashOutCategory = 'referees' | 'field' | 'prizes' | 'equipment' | 'association' | 'insurance' | 'admin' | 'other_out';
export type CashCategory = CashInCategory | CashOutCategory;

export interface CashTreasurer {
  user_id: string;
  name: string;
  can_collect: boolean;
  /** null = toda la liga */
  series: { id: string; label: string }[] | null;
}

export interface CashSeriesBalance {
  id: string;
  label: string;
  balance: number;
  receivable: number;
  treasurers: string[];
}

export interface CashOverview {
  role: CashRole;
  /** Serie que se está viendo (null = toda la liga) */
  series_id: string | null;
  /** La caja de la liga suma las series */
  merge: boolean;
  /** Vista de liga sin sumar series: solo movimientos generales */
  general_only: boolean;
  /** Quien mira puede registrar y aprobar pagos de los equipos de esta serie */
  can_collect: boolean;
  from: string | null;
  to: string;
  income_auto: number;
  income_manual: number;
  expense: number;
  /** Saldo de caja histórico hasta "to" */
  balance: number;
  /** Lo que los equipos deben hoy (cargos activos − pagos aprobados); null en la vista general sin series */
  receivable: number | null;
  months: { month: string; income: number; expense: number }[];
  categories: { kind: CashKind; category: CashCategory; total: number; count: number }[];
  auto: { month: string; championship_id: string; series: string; total: number; count: number }[];
  /** Series que quien mira puede ver */
  series: { id: string; label: string }[];
  /** Saldo de cada serie (admin y tesorero de toda la liga, en la vista de liga) */
  series_balances: CashSeriesBalance[] | null;
  /** Saldo de los movimientos sin serie */
  general_balance: number | null;
  treasurers: CashTreasurer[] | null;
}

export interface CashMovement {
  id: string;
  kind: CashKind;
  category: CashCategory;
  amount: number;
  occurred_on: string;
  championship_id: string | null;
  series: string | null;
  description: string;
  method: PaymentMethod;
  has_receipt: boolean;
  status: 'active' | 'void';
  void_reason: string | null;
  created_by_name: string | null;
  created_at: string;
}
