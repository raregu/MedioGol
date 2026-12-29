import type { Championship } from '../types/database';

/** Temporada de una serie; las antiguas sin temporada cuentan como la actual de su liga. */
export const seasonOf = (c: Pick<Championship, 'season'>, current: string | null) => c.season ?? current ?? '';

/** Temporadas distintas, la actual primero y luego de la más nueva a la más antigua. */
export const sortSeasons = (list: string[], current: string | null) => {
  const uniq = Array.from(new Set(list.filter(Boolean)));
  return uniq.sort((a, b) => {
    if (a === current) return -1;
    if (b === current) return 1;
    return b.localeCompare(a, 'es', { numeric: true });
  });
};
