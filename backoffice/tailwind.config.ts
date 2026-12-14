import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Inter Variable"',
          'Inter',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      // Compact type scale (size / line-height). 2xs = badges, xs = labels, table headers, helper text, sm = body, tables, inputs.
      fontSize: {
        '2xs': ['11px', { lineHeight: '16px' }],
        xs: ['12px', { lineHeight: '18px' }],
        sm: ['13px', { lineHeight: '20px' }],
        base: ['13px', { lineHeight: '20px' }],
        lg: ['16px', { lineHeight: '24px' }],
        xl: ['17px', { lineHeight: '24px' }],
        '2xl': ['21px', { lineHeight: '28px' }],
        '3xl': ['24px', { lineHeight: '30px' }],
        '4xl': ['32px', { lineHeight: '38px' }],
        '5xl': ['40px', { lineHeight: '46px' }],
      },
      // One step lighter: "bold" is 600 (headings, key figures); only extrabold stays heavy (POS totals).
      fontWeight: { bold: '600' },
      // Radii: inputs/buttons 6, dropdowns 8, cards/tables 10, dialogs/drawers 12, POS dialogs 16, tags 4.
      borderRadius: {
        DEFAULT: '4px',
        sm: '4px',
        md: '6px',
        lg: '6px',
        xl: '8px',
        '2xl': '10px',
        '3xl': '16px',
        control: '6px',
        popover: '8px',
        card: '10px',
        dialog: '12px',
      },
      // Control heights come from CSS variables (index.css) so a mobile or density change is one edit.
      height: {
        'control-xs': '26px',
        'control-sm': '30px',
        control: '34px',
        'control-lg': '38px',
        'topbar': '60px',
        'row': '40px',
      },
      width: { sidebar: '248px', 'sidebar-collapsed': '68px' },
      colors: {
        brand: {
          50: '#eef4ff',
          100: '#dbe7ff',
          200: '#bfd4ff',
          300: '#93b6fd',
          400: '#5f8ffa',
          500: '#3b6cf5',
          600: '#1f56e8',
          700: '#1844c6',
          800: '#183a9e',
          900: '#18337d',
        },
        navy: { 700: '#13265a', 800: '#0d1d47', 900: '#0a1636', 950: '#060e26' },
        canvas: '#f4f7fc',
        // Structural neutrals (design-tokens.md): borders, text, table surfaces.
        line: { DEFAULT: '#E4E7EC', subtle: '#EEF1F5', input: '#D8DEE8', row: '#EDF0F4', hover: '#B8C2D1' },
        ink: { DEFAULT: '#182230', label: '#344054', muted: '#667085' },
        surface: { head: '#F8FAFC', hover: '#F7F9FC' },
      },
      // Modal and popup motion. Used with motion-safe: so reduced-motion users get no animation.
      keyframes: {
        'overlay-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'overlay-out': { from: { opacity: '1' }, to: { opacity: '0' } },
        'dialog-in': {
          from: { opacity: '0', transform: 'translateY(12px) scale(0.96)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'dialog-out': {
          from: { opacity: '1', transform: 'translateY(0) scale(1)' },
          to: { opacity: '0', transform: 'translateY(8px) scale(0.97)' },
        },
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(-4px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'drawer-in': {
          from: { transform: 'translateX(100%)' },
          to: { transform: 'translateX(0)' },
        },
        'drawer-out': {
          from: { transform: 'translateX(0)' },
          to: { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'overlay-in': 'overlay-in 200ms ease-out both',
        'overlay-out': 'overlay-out 160ms ease-in both',
        'dialog-in': 'dialog-in 220ms cubic-bezier(0.16, 1, 0.3, 1) both',
        'dialog-out': 'dialog-out 160ms ease-in both',
        'pop-in': 'pop-in 140ms ease-out both',
        'drawer-in': 'drawer-in 260ms cubic-bezier(0.16, 1, 0.3, 1) both',
        'drawer-out': 'drawer-out 180ms ease-in both',
      },
      // Minimal shadows: cards 1px, dropdowns 4/12, dialogs 12/32.
      boxShadow: {
        sm: '0 1px 2px rgba(16, 24, 40, 0.04)',
        card: '0 1px 2px rgba(16, 24, 40, 0.04)',
        pop: '0 4px 12px rgba(16, 24, 40, 0.08)',
        dialog: '0 12px 32px rgba(16, 24, 40, 0.12)',
      },
    },
  },
  plugins: [],
} satisfies Config;
