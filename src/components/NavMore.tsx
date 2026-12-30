import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export interface NavMoreItem {
  href: string;
  label: string;
  icon: ReactNode;
}

/** Menú "Más" del escritorio: agrupa los enlaces menos usados para que la barra no se desborde. */
export function NavMore({ items }: { items: NavMoreItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const here = typeof window !== 'undefined' ? window.location.pathname : '';
  const active = items.some((i) => i.href === here);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`px-2 xl:px-2.5 py-2 text-[14px] xl:text-[15px] whitespace-nowrap rounded-mg-md transition-colors font-semibold flex items-center gap-1 ${
          active ? 'text-mg-pitch' : 'text-mg-ink hover:text-mg-pitch'
        }`}
      >
        Más
        <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-1 w-56 rounded-mg-md bg-mg-bg shadow-mg-card py-1 z-50 [box-shadow:0_0_0_1px_var(--mg-line),0_8px_24px_rgba(0,0,0,0.08)]">
          {items.map((i) => (
            <a
              key={i.href}
              href={i.href}
              role="menuitem"
              className={`flex items-center gap-2.5 px-3 min-h-[44px] text-[15px] font-semibold ${
                i.href === here ? 'text-mg-pitch bg-mg-pitch-tint' : 'text-mg-ink hover:bg-mg-surface'
              }`}
            >
              {i.icon}
              {i.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
