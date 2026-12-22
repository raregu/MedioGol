/**
 * Nombre corto de un club para espacios angostos (cuadros de llaves):
 * quita prefijos como "Club Deportivo", "CD", "Csd" o "CDI". El nombre completo va en el title.
 */
const PREFIX = /^(club\s+social\s+y\s+deportivo|club\s+deportivo|club\s+social|c\.?\s?s\.?\s?d\.?|c\.?\s?d\.?\s?i\.?|c\.?\s?d\.?)\s+/i;

export const shortTeamName = (name: string) => {
  const full = name.trim().replace(/\s+/g, ' ');
  const short = full.replace(PREFIX, '');
  return short.length >= 3 ? short : full;
};
