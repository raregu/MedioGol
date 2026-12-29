import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Championship, League } from '../../types/database';
import { seriesLabel } from '../../utils/leagueStandings';

/**
 * Ajuste de la tabla general, en la misma vista de la tabla (solo el organizador):
 * si la liga la muestra y qué series suman en ella.
 */
export const GeneralTableSettings = ({
  league,
  series,
  onSaved,
  onCancel,
}: {
  league: League;
  series: Championship[];
  onSaved: () => void;
  onCancel: () => void;
}) => {
  const [enabled, setEnabled] = useState(league.general_table_enabled !== false);
  const [included, setIncluded] = useState<Set<string>>(
    () => new Set(series.filter((s) => s.in_general_table !== false).map((s) => s.id))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = (id: string) =>
    setIncluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    if (enabled && included.size === 0) {
      setError('Marca al menos una serie, o deja la liga sin tabla general.');
      return;
    }
    setSaving(true);
    setError('');
    const on = series.filter((s) => included.has(s.id) && s.in_general_table === false).map((s) => s.id);
    const off = series.filter((s) => !included.has(s.id) && s.in_general_table !== false).map((s) => s.id);
    const results = await Promise.all([
      enabled !== (league.general_table_enabled !== false)
        ? supabase.from('leagues').update({ general_table_enabled: enabled }).eq('id', league.id)
        : Promise.resolve({ error: null }),
      on.length ? supabase.from('championships').update({ in_general_table: true }).in('id', on) : Promise.resolve({ error: null }),
      off.length ? supabase.from('championships').update({ in_general_table: false }).in('id', off) : Promise.resolve({ error: null }),
    ]);
    setSaving(false);
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      setError('No se pudo guardar. Intenta de nuevo.');
      return;
    }
    onSaved();
  };

  return (
    <div className="p-5 border-b border-gray-200 bg-emerald-50/60 space-y-4">
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="mt-1 h-5 w-5 accent-emerald-700"
        />
        <span>
          <span className="block font-bold text-gray-900">Mostrar tabla general en la liga</span>
          <span className="block text-sm text-gray-600">Si la desactivas, la liga muestra solo la tabla de cada serie.</span>
        </span>
      </label>

      {enabled && (
        <fieldset>
          <legend className="text-sm font-bold text-gray-900 mb-2">Series que suman en la tabla general</legend>
          <div className="flex flex-wrap gap-2">
            {series.map((s) => {
              const on = included.has(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggle(s.id)}
                  aria-pressed={on}
                  className={`mg-press min-h-[40px] px-3 rounded-full text-sm font-bold border transition-colors ${
                    on ? 'bg-emerald-800 text-white border-emerald-800' : 'bg-white text-gray-600 border-gray-300'
                  }`}
                >
                  {seriesLabel(s)}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="min-h-[40px] px-4 rounded-lg bg-emerald-700 text-white font-bold text-sm hover:bg-emerald-800 disabled:opacity-50"
        >
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" onClick={onCancel} className="min-h-[40px] px-4 rounded-lg border border-gray-300 font-bold text-sm text-gray-700 hover:bg-white">
          Cancelar
        </button>
      </div>
    </div>
  );
};
