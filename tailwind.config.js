/** @type {import('tailwindcss').Config} */
// Tokens del MedioGol Design System (valores en src/index.css, :root)
export default {
  // hover solo en dispositivos con puntero (en el celular el hover queda pegado tras tocar)
  future: { hoverOnlyWhenSupported: true },
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        mg: {
          bg: 'var(--mg-surface-000)',
          surface: 'var(--mg-surface-100)',
          'surface-2': 'var(--mg-surface-200)',
          line: 'var(--mg-line)',
          'line-strong': 'var(--mg-line-strong)',
          ink: 'var(--mg-ink)',
          muted: 'var(--mg-ink-muted)',
          navy: 'var(--mg-navy)',
          'on-navy': 'var(--mg-on-navy)',
          'on-navy-muted': 'var(--mg-on-navy-muted)',
          pitch: 'var(--mg-pitch)',
          'on-pitch': 'var(--mg-on-pitch)',
          'pitch-deep': 'var(--mg-pitch-deep)',
          'pitch-tint': 'var(--mg-pitch-tint)',
          lime: 'var(--mg-lime)',
          gold: 'var(--mg-gold)',
          'on-gold': 'var(--mg-on-gold)',
          'gold-ink': 'var(--mg-gold-ink)',
          flame: 'var(--mg-flame)',
          danger: 'var(--mg-danger)',
          'danger-tint': 'var(--mg-danger-tint)',
          focus: 'var(--mg-focus)',
        },
      },
      fontFamily: {
        sans: ['Archivo', 'system-ui', 'sans-serif'],
        // Mismo Archivo, angosto (font-stretch en index.css): titulares, marcadores y fechas
        display: ['Archivo', '"Arial Narrow"', 'sans-serif'],
      },
      borderRadius: {
        'mg-sm': '6px',
        'mg-md': '10px',
        'mg-lg': '16px',
      },
      boxShadow: {
        // Sin sombras difusas: las tarjetas se separan con una línea fina
        'mg-card': '0 0 0 1px var(--mg-line)',
      },
    },
  },
  plugins: [],
};
