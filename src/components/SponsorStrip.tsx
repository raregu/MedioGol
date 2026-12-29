import { Sponsor } from '../types/database';

/**
 * Auspiciadores de la serie: todos los logos a la vista a la vez, en una franja compacta.
 * Hasta 6 van en grilla (3 por fila en el celular, 6 en escritorio); con más, una fila que se desliza.
 */
export const SponsorStrip = ({ sponsors }: { sponsors: Sponsor[] }) => {
  if (sponsors.length === 0) return null;
  const many = sponsors.length > 6;

  return (
    <section aria-label="Auspiciadores" className="bg-white rounded-2xl border border-gray-200 shadow-sm px-3 py-3 sm:px-4">
      <h2 className="text-xs font-bold text-gray-500 mb-2">Auspician</h2>
      <ul
        className={
          many
            ? 'flex gap-2 overflow-x-auto snap-x snap-mandatory -mx-1 px-1 pb-1 [scrollbar-width:none]'
            : 'grid grid-cols-3 sm:grid-cols-6 gap-2'
        }
      >
        {sponsors.map((s) => {
          const tile = (
            <span className="flex h-14 items-center justify-center rounded-xl border border-gray-200 bg-white px-2">
              {s.logo_url ? (
                <img
                  src={s.logo_url}
                  alt={s.name}
                  loading="lazy"
                  decoding="async"
                  className="max-h-10 w-auto max-w-full object-contain"
                />
              ) : (
                <span className="text-sm font-bold text-gray-700 text-center leading-tight line-clamp-2">{s.name}</span>
              )}
            </span>
          );
          return (
            <li key={s.id} className={many ? 'snap-start shrink-0 w-[30%] sm:w-[15%]' : ''}>
              {s.website_url ? (
                <a
                  href={s.website_url}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  title={s.name}
                  className="mg-press block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
                >
                  {tile}
                </a>
              ) : (
                <div title={s.name}>{tile}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
