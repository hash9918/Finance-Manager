import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        card: 'var(--bg-card)',
        surface: 'var(--bg-surface)',
        foreground: 'var(--text-primary)',
        muted: 'var(--text-muted)',
        income: '#10B981',
        expense: '#F43F5E',
        warning: '#F59E0B',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderColor: {
        subtle: 'var(--border-subtle)',
      },
      boxShadow: {
        'glow-brand': '0 8px 30px -4px rgba(99, 102, 241, 0.45)',
        'card-dark': '0 1px 0 0 rgba(255, 255, 255, 0.04) inset, 0 12px 32px -12px rgba(0, 0, 0, 0.6)',
      },
    },
  },
  plugins: [],
};

export default config;
