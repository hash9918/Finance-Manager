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
        'surface-hover': 'var(--bg-surface-hover)',
        foreground: 'var(--text-primary)',
        muted: 'var(--text-muted)',
        subtle: 'var(--text-subtle)',
        brand: {
          DEFAULT: 'var(--brand-primary)',
          hover: 'var(--brand-primary-hover)',
          soft: 'var(--brand-soft)',
        },
        income: '#10B981',
        expense: '#F43F5E',
        warning: '#F59E0B',
        info: '#06B6D4',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        'display': ['2rem', { lineHeight: '2.375rem', letterSpacing: '-0.03em', fontWeight: '600' }],
        'title': ['1.375rem', { lineHeight: '1.875rem', letterSpacing: '-0.025em', fontWeight: '600' }],
        'heading': ['1rem', { lineHeight: '1.5rem', letterSpacing: '-0.015em', fontWeight: '600' }],
        'label': ['0.75rem', { lineHeight: '1rem', letterSpacing: '0.02em', fontWeight: '500' }],
        'caption': ['0.6875rem', { lineHeight: '1rem', letterSpacing: '0.01em', fontWeight: '500' }],
      },
      borderColor: {
        subtle: 'var(--border-subtle)',
        strong: 'var(--border-strong)',
      },
      borderRadius: {
        'card': '1rem',
        'panel': '1.25rem',
        'control': '0.625rem',
      },
      boxShadow: {
        'glow-brand': '0 4px 16px -4px rgba(99, 102, 241, 0.32)',
        'card-dark': '0 1px 0 0 rgba(255, 255, 255, 0.03) inset, 0 8px 24px -12px rgba(0, 0, 0, 0.45)',
        'card-light': '0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px -16px rgba(15, 23, 42, 0.08)',
        'sheet': '0 -8px 32px -8px rgba(0, 0, 0, 0.35)',
        'fab': '0 6px 20px -4px rgba(99, 102, 241, 0.42)',
      },
    },
  },
  plugins: [],
};

export default config;
