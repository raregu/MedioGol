import { FormEvent, useMemo, useState } from 'react';
import { ChevronRight, Download, Loader2, Minus, Paperclip, Pencil, Plus, UserPlus, Wallet, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLeagueCash } from '../../hooks/useLeagueCash';
import { CashCategory, CashKind, CashMovement, CashSeriesBalance, CashTreasurer } from '../../types/leagueCash';
import { downloadCsv, formatCLP, formatDay } from '../../utils/money';
import { CATEGORY_LABEL, IN_CATEGORIES, OUT_CATEGORIES, PERIOD_LABEL, PeriodKey, monthLabel, periodRange } from '../../utils/leagueCash';
import { CashMovementForm } from './CashMovementForm';
import { METHOD_LABEL, Tile, dangerLink, errorText, fieldClass, primaryBtn, secondaryBtn } from './PaymentsUi';

const CHIP = 'inline-flex px-2 py-0.5 rounded-full text-[11px] font-extrabold uppercase whitespace-nowrap';

/** Barras de ingresos y egresos por mes (sin librerías: liviano en celular). */
const MonthBars = ({ months }: { months: { month: string; income: number; expense: number }[] }) => {
  const shown = months.slice(-12);
  const max = Math.max(1, ...shown.flatMap((m) => [m.income, m.expense]));
  if (shown.length === 0) return null;
  return (
    <figure className="bg-mg-surface border border-mg-line rounded-mg-lg p-4">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-bold mb-3">
        Ingresos y egresos por mes
        <span className="inline-flex items-center gap-1.5 text-xs text-mg-muted font-semibold">
          <span className="h-2.5 w-2.5 rounded-sm bg-mg-pitch" aria-hidden="true" /> Ingresos
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-mg-muted font-semibold">
          <span className="h-2.5 w-2.5 rounded-sm bg-mg-danger" aria-hidden="true" /> Egresos
        </span>
      </figcaption>
      <div className="overflow-x-auto">
        <ol className="flex items-end gap-3 h-36 min-w-max">
          {shown.map((m) => (
            <li key={m.month} className="flex flex-col items-center gap-1 w-12">
              <span className="flex items-end gap-1 h-28" aria-label={`${monthLabel(m.month)}: ingresos ${formatCLP(m.income)}, egresos ${formatCLP(m.expense)}`}>
                <span className="w-4 rounded-t-sm bg-mg-pitch" style={{ height: `${Math.max(2, (m.income / max) * 100)}%` }} title={`Ingresos ${formatCLP(m.income)}`} />
                <span className="w-4 rounded-t-sm bg-mg-danger" style={{ height: `${Math.max(2, (m.expense / max) * 100)}%` }} title={`Egresos ${formatCLP(m.expense)}`} />
              </span>
              <span className="text-[11px] font-bold text-mg-muted">{monthLabel(m.month, false)}</span>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
};

/** Selector de series (todas = toda la liga). */
const SeriesPicker = ({ series, value, onChange, idPrefix }: { series: { id: string; label: string }[]; value: string[] | null; onChange: (v: string[] | null) => void; idPrefix: string }) => (
  <fieldset className="space-y-2">
    <legend className="text-xs font-bold text-mg-muted mb-1">Qué cuida</legend>
    <div className="flex flex-wrap gap-2">
      <label className={`inline-flex items-center gap-2 min-h-[40px] px-3 rounded-mg-md border text-sm font-bold cursor-pointer ${value === null ? 'border-mg-pitch bg-mg-pitch-tint' : 'border-mg-line-strong bg-mg-surface'}`}>
        <input type="radio" name={`${idPrefix}-scope`} checked={value === null} onChange={() => onChange(null)} className="h-4 w-4" /> Toda la liga
      </label>
      <label className={`inline-flex items-center gap-2 min-h-[40px] px-3 rounded-mg-md border text-sm font-bold cursor-pointer ${value !== null ? 'border-mg-pitch bg-mg-pitch-tint' : 'border-mg-line-strong bg-mg-surface'}`}>
        <input type="radio" name={`${idPrefix}-scope`} checked={value !== null} onChange={() => onChange(value ?? [])} className="h-4 w-4" /> Solo algunas series
      </label>
    </div>
    {value !== null && (
      <div className="flex flex-wrap gap-2">
        {series.map((s) => {
          const on = value.includes(s.id);
          return (
            <label key={s.id} className={`inline-flex items-center gap-2 min-h-[36px] px-3 rounded-full border text-sm font-semibold cursor-pointer ${on ? 'border-mg-pitch bg-mg-pitch-tint' : 'border-mg-line bg-mg-surface'}`}>
              <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== s.id) : [...value, s.id])} className="h-4 w-4" />
              {s.label}
            </label>
          );
        })}
      </div>
    )}
  </fieldset>
);

const scopeText = (t: CashTreasurer) => (t.series === null ? 'Toda la liga' : t.series.map((s) => s.label).join(', ') || 'Sin series');

/** Tesoreros de la liga y configuración de la caja (solo el administrador). */
const Treasurers = ({
  leagueId,
  list,
  series,
  merge,
  onChanged,
}: {
  leagueId: string;
  list: CashTreasurer[];
  series: { id: string; label: string }[];
  merge: boolean;
  onChanged: () => void;
}) => {
  const [email, setEmail] = useState('');
  const [scope, setScope] = useState<string[] | null>(null);
  const [collect, setCollect] = useState(false);
  const [editing, setEditing] = useState<{ user_id: string; scope: string[] | null; collect: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    if (scope !== null && scope.length === 0) return setMsg({ ok: false, text: 'Elige al menos una serie.' });
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.rpc('league_treasurer_add', { p_league: leagueId, p_email: email.trim(), ...(scope || collect ? { p_series: scope, p_can_collect: collect } : {}) });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: errorText(error, 'No se pudo agregar al tesorero.') });
    setEmail('');
    setScope(null);
    setCollect(false);
    setMsg({ ok: true, text: `${(data as { name: string }).name} ahora es tesorero${scope ? ' de sus series' : ' de la liga'}.` });
    onChanged();
  };
  const save = async () => {
    if (!editing) return;
    if (editing.scope !== null && editing.scope.length === 0) return setMsg({ ok: false, text: 'Elige al menos una serie.' });
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.rpc('league_treasurer_update', { p_league: leagueId, p_user: editing.user_id, p_series: editing.scope, p_can_collect: editing.collect });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: errorText(error, 'No se pudo guardar.') });
    setEditing(null);
    setMsg({ ok: true, text: 'Cambios guardados.' });
    onChanged();
  };
  const remove = async (t: CashTreasurer) => {
    if (!window.confirm(`¿Quitar a ${t.name} como tesorero?`)) return;
    const { error } = await supabase.rpc('league_treasurer_remove', { p_league: leagueId, p_user: t.user_id });
    if (error) return setMsg({ ok: false, text: errorText(error, 'No se pudo quitar al tesorero.') });
    onChanged();
  };
  const toggleMerge = async (v: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc('league_cash_set_merge', { p_league: leagueId, p_merge: v });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: errorText(error, 'No se pudo cambiar la configuración.') });
    onChanged();
  };

  return (
    <section aria-labelledby="treasurers-title" className="bg-mg-surface border border-mg-line rounded-mg-lg p-4 space-y-4">
      <div>
        <h3 id="treasurers-title" className="font-extrabold">Tesoreros y configuración</h3>
        <p className="text-sm text-mg-muted">
          El tesorero de toda la liga ve la caja completa. El tesorero de una serie solo ve y registra lo de sus series. Ninguno puede nombrar a otros tesoreros.
        </p>
      </div>

      <label className="flex items-start gap-3 rounded-mg-md border border-mg-line bg-mg-surface-2 p-3 cursor-pointer">
        <input type="checkbox" checked={merge} disabled={busy} onChange={(e) => toggleMerge(e.target.checked)} className="h-5 w-5 mt-0.5" />
        <span>
          <span className="block font-bold">Sumar las series a la caja de la liga</span>
          <span className="block text-sm text-mg-muted">
            {merge
              ? 'Una sola caja: el total de la liga incluye la plata de todas las series, con su saldo por separado.'
              : 'Cajas separadas: cada serie tiene su propia caja y la de la liga solo muestra los movimientos generales.'}
          </span>
        </span>
      </label>

      {list.length > 0 && (
        <ul className="divide-y divide-mg-line rounded-mg-md border border-mg-line">
          {list.map((t) =>
            editing?.user_id === t.user_id ? (
              <li key={t.user_id} className="p-3 space-y-3 bg-mg-surface-2">
                <p className="font-bold">{t.name}</p>
                <SeriesPicker series={series} value={editing.scope} onChange={(v) => setEditing({ ...editing, scope: v })} idPrefix={`edit-${t.user_id}`} />
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={editing.collect} onChange={(e) => setEditing({ ...editing, collect: e.target.checked })} className="h-4 w-4" />
                  Puede registrar y aprobar pagos de los equipos
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={save} disabled={busy} className={primaryBtn}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Guardar
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className={secondaryBtn}>
                    Cancelar
                  </button>
                </div>
              </li>
            ) : (
              <li key={t.user_id} className="flex flex-wrap items-center gap-2 p-3">
                <span className="flex-1 min-w-[10rem]">
                  <span className="block font-bold">{t.name}</span>
                  <span className="block text-xs text-mg-muted">
                    {scopeText(t)}
                    {t.can_collect ? ' · cobra a los equipos' : ''}
                  </span>
                </span>
                <button type="button" onClick={() => setEditing({ user_id: t.user_id, scope: t.series ? t.series.map((x) => x.id) : null, collect: t.can_collect })} className="inline-flex items-center gap-1 min-h-[36px] px-2 text-sm font-bold text-mg-pitch-deep">
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Editar
                </button>
                <button type="button" onClick={() => remove(t)} className="h-9 w-9 inline-flex items-center justify-center rounded-full hover:bg-mg-danger-tint text-mg-muted hover:text-mg-danger" aria-label={`Quitar a ${t.name}`}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            )
          )}
        </ul>
      )}

      <form onSubmit={add} className="space-y-3 rounded-mg-md border border-dashed border-mg-line-strong p-3">
        <p className="font-bold text-sm">Agregar tesorero</p>
        <div>
          <label htmlFor="treasurer-email" className="block text-xs font-bold text-mg-muted mb-1">Correo de su cuenta en MedioGol</label>
          <input id="treasurer-email" type="email" required placeholder="correo@ejemplo.cl" value={email} onChange={(e) => setEmail(e.target.value)} className={fieldClass} />
        </div>
        {series.length > 0 && <SeriesPicker series={series} value={scope} onChange={setScope} idPrefix="new" />}
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={collect} onChange={(e) => setCollect(e.target.checked)} className="h-4 w-4" />
          Puede registrar y aprobar pagos de los equipos{scope ? ' de sus series' : ''}
        </label>
        <button type="submit" disabled={busy} className={secondaryBtn}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
          Agregar tesorero
        </button>
      </form>
      {msg && (
        <p role={msg.ok ? 'status' : 'alert'} className={`text-sm font-bold ${msg.ok ? 'text-mg-pitch-deep' : 'text-mg-danger'}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
};

/** Saldo de cada serie (vista de toda la liga). */
const SeriesBalances = ({ rows, general, merge, onOpen }: { rows: CashSeriesBalance[]; general: number | null; merge: boolean; onOpen: (id: string) => void }) => (
  <section aria-labelledby="series-bal-title" className="bg-mg-surface border border-mg-line rounded-mg-lg overflow-hidden">
    <h2 id="series-bal-title" className="font-extrabold px-4 py-3 border-b border-mg-line">
      {merge ? 'Saldo por serie' : 'Cajas de las series'}
    </h2>
    <ul className="divide-y divide-mg-line">
      {rows.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onOpen(r.id)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-mg-surface-2">
            <span className="flex-1 min-w-[8rem]">
              <span className="block font-bold">{r.label}</span>
              <span className="block text-xs text-mg-muted">{r.treasurers.length ? `Tesorero: ${r.treasurers.join(', ')}` : 'Sin tesorero propio'}</span>
            </span>
            {r.receivable > 0 && <span className="text-xs font-bold text-[#8a5a00]">Por cobrar {formatCLP(r.receivable)}</span>}
            <span className={`mg-num font-extrabold ${r.balance < 0 ? 'text-mg-danger' : ''}`}>{formatCLP(r.balance)}</span>
            <ChevronRight className="h-4 w-4 text-mg-muted" aria-hidden="true" />
          </button>
        </li>
      ))}
      {general !== null && (
        <li className="flex items-center gap-3 px-4 py-3 bg-mg-surface-2">
          <span className="flex-1 font-bold">General de la liga <span className="font-normal text-xs text-mg-muted">(movimientos sin serie)</span></span>
          <span className={`mg-num font-extrabold ${general < 0 ? 'text-mg-danger' : ''}`}>{formatCLP(general)}</span>
        </li>
      )}
    </ul>
  </section>
);

/** Caja de la liga: ingresos automáticos (pagos de equipos aprobados) + movimientos manuales. */
export const LeagueCashView = ({ league }: { league: { id: string; name: string } }) => {
  const [period, setPeriod] = useState<PeriodKey>('year');
  const [kind, setKind] = useState<CashKind | null>(null);
  const [category, setCategory] = useState<CashCategory | null>(null);
  const [includeVoid, setIncludeVoid] = useState(false);
  const [form, setForm] = useState<CashKind | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // null = toda la liga; el tesorero de serie queda en la serie que devuelve la base
  const [series, setSeries] = useState<string | null>(null);
  const range = useMemo(() => periodRange(period), [period]);
  const { status, overview, movements, hasMore, loadingMore, loadMore, fetchAll, reload } = useLeagueCash(league.id, {
    from: range.from,
    to: range.to,
    kind,
    category,
    includeVoid,
    series,
  });

  if (status === 'loading') return <p role="status" className="py-16 text-center text-mg-muted">Cargando la caja…</p>;
  if (status === 'missing')
    return <p className="bg-[#fff4d6] border border-[#e0b84a] rounded-mg-md px-4 py-3 text-sm">La caja de la liga todavía no está activada en la base de datos (falta aplicar la migración 20261127120000_league_cash.sql).</p>;
  if (status === 'denied') return <p className="py-10 text-center text-mg-muted">Solo el administrador de la liga y sus tesoreros ven la caja.</p>;
  if (status === 'error' || !overview)
    return (
      <div role="alert" className="py-10 text-center space-y-2">
        <p className="font-bold">No se pudo cargar la caja.</p>
        <button type="button" onClick={reload} className={secondaryBtn}>Reintentar</button>
      </div>
    );

  const income = overview.income_auto + overview.income_manual;
  const full = overview.role !== 'series';
  const current = overview.series_id;
  const currentLabel = current ? overview.series.find((x) => x.id === current)?.label ?? 'Serie' : overview.general_only ? 'General de la liga' : 'Toda la liga';
  const showAuto = kind !== 'out' && !category;

  const openReceipt = async (m: CashMovement) => {
    const { data: path, error } = await supabase.rpc('league_cash_receipt', { p_id: m.id });
    if (error || !path) return setNotice('No se pudo abrir el comprobante.');
    const { data } = await supabase.storage.from('league-receipts').createSignedUrl(path as string, 120);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
  };
  const voidMovement = async (m: CashMovement) => {
    const reason = window.prompt(`Anular "${m.description}" (${formatCLP(m.amount)}). Escribe el motivo:`);
    if (reason == null) return;
    const { error } = await supabase.rpc('league_cash_void', { p_id: m.id, p_reason: reason });
    if (error) return setNotice(errorText(error, 'No se pudo anular el movimiento.'));
    setNotice('Movimiento anulado.');
    reload();
  };
  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows = await fetchAll();
      const out: (string | number)[][] = [['Fecha', 'Tipo', 'Categoría', 'Descripción', 'Serie', 'Medio', 'Monto', 'Estado', 'Registró']];
      rows.forEach((m) =>
        out.push([m.occurred_on, m.kind === 'in' ? 'Ingreso' : 'Egreso', CATEGORY_LABEL[m.category], m.description, m.series || 'Toda la liga', METHOD_LABEL[m.method], m.kind === 'in' ? m.amount : -m.amount, m.status === 'void' ? `Anulado: ${m.void_reason || ''}` : 'Vigente', m.created_by_name || ''])
      );
      if (showAuto) overview.auto.forEach((a) => out.push([`${a.month}`, 'Ingreso', 'Pagos de equipos (automático)', `${a.count} pagos aprobados`, a.series, '', a.total, 'Vigente', 'Cobros']));
      downloadCsv(`caja-${`${league.name}${current ? `-${currentLabel}` : ''}`.replace(/[^\w-]+/g, '-').toLowerCase()}-${range.to}.csv`, out);
    } catch (err) {
      console.error('export cash', err);
      setNotice('No se pudo exportar.');
    } finally {
      setExporting(false);
    }
  };

  // Ingresos automáticos agrupados por mes (una fila por mes con el detalle por serie)
  const autoByMonth = showAuto
    ? Object.entries(
        overview.auto.reduce<Record<string, { total: number; count: number; series: string[] }>>((acc, a) => {
          const r = (acc[a.month] ||= { total: 0, count: 0, series: [] });
          r.total += a.total;
          r.count += a.count;
          r.series.push(`${a.series} ${formatCLP(a.total)}`);
          return acc;
        }, {})
      ).sort((a, b) => (a[0] < b[0] ? 1 : -1))
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        {(full || overview.series.length > 1) && (
          <label className="space-y-1">
            <span className="block text-xs font-bold text-mg-muted">Caja</span>
            <select value={current ?? ''} onChange={(e) => setSeries(e.target.value || null)} className={`${fieldClass} w-auto`}>
              {full && <option value="">{overview.merge ? 'Toda la liga' : 'General de la liga'}</option>}
              {overview.series.map((x) => (
                <option key={x.id} value={x.id}>{x.label}</option>
              ))}
            </select>
          </label>
        )}
        {!full && overview.series.length === 1 && (
          <p className="space-y-1">
            <span className="block text-xs font-bold text-mg-muted">Caja</span>
            <span className="block font-extrabold min-h-[44px] leading-[44px]">{currentLabel}</span>
          </p>
        )}
        <label className="space-y-1">
          <span className="block text-xs font-bold text-mg-muted">Período</span>
          <select value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} className={`${fieldClass} w-auto`}>
            {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((k) => (
              <option key={k} value={k}>{PERIOD_LABEL[k]}</option>
            ))}
          </select>
        </label>
        <span className="flex-1" />
        <button type="button" onClick={exportCsv} disabled={exporting} className={secondaryBtn}>
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
          Excel
        </button>
        <button type="button" onClick={() => setForm('out')} className={secondaryBtn}>
          <Minus className="h-4 w-4" aria-hidden="true" /> Egreso
        </button>
        <button type="button" onClick={() => setForm('in')} className={primaryBtn}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Ingreso
        </button>
      </div>

      {form && (
        <CashMovementForm
          key={form}
          leagueId={league.id}
          kind={form}
          series={overview.series}
          defaultSeries={current}
          allowGeneral={full}
          onCancel={() => setForm(null)}
          onDone={() => {
            setForm(null);
            setNotice(form === 'in' ? 'Ingreso registrado.' : 'Egreso registrado.');
            reload();
          }}
        />
      )}
      {notice && (
        <p role="status" className="flex items-center justify-between gap-2 bg-mg-pitch-tint border border-[#bfe3cb] rounded-mg-md px-4 py-2 text-sm font-bold">
          {notice}
          <button type="button" onClick={() => setNotice(null)} className="h-8 w-8 inline-flex items-center justify-center" aria-label="Cerrar aviso">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </p>
      )}

      {overview.general_only && (
        <p className="text-sm text-mg-muted">Cada serie tiene su propia caja. Aquí solo están los movimientos generales de la liga; elige una serie arriba para ver la suya.</p>
      )}
      {current && overview.can_collect && (
        <a href={`/pagos?championship=${current}`} className={`${secondaryBtn} w-full sm:w-auto`}>
          <Wallet className="h-4 w-4" aria-hidden="true" /> Cobros a los equipos de {currentLabel}
        </a>
      )}

      <section aria-label="Resumen de la caja" className={`grid grid-cols-2 ${overview.receivable === null ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-3`}>
        <Tile label="Ingresos" value={formatCLP(income)} tone="good" hint={overview.general_only ? 'Movimientos generales' : `${formatCLP(overview.income_auto)} de pagos de equipos`} />
        <Tile label="Egresos" value={formatCLP(overview.expense)} tone={overview.expense > 0 ? 'danger' : 'default'} hint={PERIOD_LABEL[period]} />
        <Tile label="Saldo en caja" value={formatCLP(overview.balance)} tone={overview.balance < 0 ? 'danger' : 'default'} hint={`Al ${formatDay(overview.to)}`} />
        {overview.receivable !== null && <Tile label="Por cobrar a equipos" value={formatCLP(overview.receivable)} tone={overview.receivable > 0 ? 'warn' : 'default'} hint="Deudas de hoy" />}
      </section>

      {!current && overview.series_balances && overview.series_balances.length > 0 && (
        <SeriesBalances rows={overview.series_balances} general={overview.merge ? overview.general_balance : null} merge={overview.merge} onOpen={setSeries} />
      )}

      <MonthBars months={overview.months} />

      <section aria-labelledby="movements-title" className="bg-mg-surface border border-mg-line rounded-mg-lg overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-mg-line">
          <h2 id="movements-title" className="font-extrabold flex-1">Movimientos</h2>
          <label className="sr-only" htmlFor="cash-kind">Tipo</label>
          <select id="cash-kind" value={kind ?? ''} onChange={(e) => { setKind((e.target.value || null) as CashKind | null); setCategory(null); }} className={`${fieldClass} w-auto min-h-[40px] text-sm`}>
            <option value="">Ingresos y egresos</option>
            <option value="in">Solo ingresos</option>
            <option value="out">Solo egresos</option>
          </select>
          <label className="sr-only" htmlFor="cash-category">Categoría</label>
          <select id="cash-category" value={category ?? ''} onChange={(e) => setCategory((e.target.value || null) as CashCategory | null)} className={`${fieldClass} w-auto min-h-[40px] text-sm`}>
            <option value="">Todas las categorías</option>
            {[...(kind !== 'out' ? IN_CATEGORIES : []), ...(kind !== 'in' ? OUT_CATEGORIES : [])].map((c) => (
              <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 text-sm font-semibold min-h-[40px]">
            <input type="checkbox" checked={includeVoid} onChange={(e) => setIncludeVoid(e.target.checked)} className="h-4 w-4" /> Ver anulados
          </label>
        </div>
        {movements.length === 0 && autoByMonth.length === 0 ? (
          <p className="px-4 py-10 text-center text-mg-muted">No hay movimientos en este período. Registra el primero con "Ingreso" o "Egreso".</p>
        ) : (
          <ul className="divide-y divide-mg-line">
            {autoByMonth.map(([month, a]) => (
              <li key={`auto-${month}`} className="flex items-start gap-3 px-4 py-3 bg-mg-surface-2">
                <span className="w-16 flex-none text-xs font-bold text-mg-muted pt-0.5">{monthLabel(month)}</span>
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-bold">
                    Pagos de equipos aprobados ({a.count})
                    <span className={`${CHIP} bg-[#e3eefc] text-[#0c447c]`}>Automático</span>
                  </span>
                  <span className="block text-xs text-mg-muted truncate">{a.series.join(' · ')}</span>
                </span>
                <span className="mg-num font-extrabold text-mg-pitch-deep whitespace-nowrap">+{formatCLP(a.total)}</span>
              </li>
            ))}
            {movements.map((m) => (
              <li key={m.id} className={`flex items-start gap-3 px-4 py-3 ${m.status === 'void' ? 'opacity-60' : ''}`}>
                <span className="w-16 flex-none text-xs font-bold text-mg-muted pt-0.5">{formatDay(m.occurred_on).replace(/ de /g, ' ')}</span>
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-bold">
                    <span className={m.status === 'void' ? 'line-through' : ''}>{m.description}</span>
                    <span className={`${CHIP} ${m.kind === 'in' ? 'bg-mg-pitch-tint text-mg-pitch-deep' : 'bg-mg-danger-tint text-mg-danger'}`}>{CATEGORY_LABEL[m.category]}</span>
                    {m.status === 'void' && <span className={`${CHIP} bg-mg-surface-2 text-mg-muted`}>Anulado</span>}
                  </span>
                  <span className="block text-xs text-mg-muted">
                    {METHOD_LABEL[m.method]}
                    {m.series ? ` · ${m.series}` : ''}
                    {m.created_by_name ? ` · registró ${m.created_by_name}` : ''}
                    {m.status === 'void' && m.void_reason ? ` · motivo: ${m.void_reason}` : ''}
                  </span>
                  <span className="flex flex-wrap gap-1 -ml-2">
                    {m.has_receipt && (
                      <button type="button" onClick={() => openReceipt(m)} className="inline-flex items-center gap-1 min-h-[36px] px-2 text-sm font-bold text-mg-pitch-deep">
                        <Paperclip className="h-3.5 w-3.5" aria-hidden="true" /> Comprobante
                      </button>
                    )}
                    {m.status === 'active' && (
                      <button type="button" onClick={() => voidMovement(m)} className={dangerLink}>
                        Anular
                      </button>
                    )}
                  </span>
                </span>
                <span className={`mg-num font-extrabold whitespace-nowrap ${m.kind === 'in' ? 'text-mg-pitch-deep' : 'text-mg-danger'}`}>
                  {m.kind === 'in' ? '+' : '−'}
                  {formatCLP(m.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {hasMore && (
          <div className="px-4 py-3 border-t border-mg-line text-center">
            <button type="button" onClick={loadMore} disabled={loadingMore} className={secondaryBtn}>
              {loadingMore && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Ver más
            </button>
          </div>
        )}
      </section>

      {overview.role === 'admin' && overview.treasurers && !current && (
        <Treasurers leagueId={league.id} list={overview.treasurers} series={overview.series} merge={overview.merge} onChanged={reload} />
      )}
    </div>
  );
};
