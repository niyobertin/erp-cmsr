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
            // Compact type scale (one step below Tailwind's defaults).
            fontSize: {
                xs: ['11px', { lineHeight: '16px' }],
                sm: ['13px', { lineHeight: '20px' }],
                base: ['14px', { lineHeight: '22px' }],
                lg: ['16px', { lineHeight: '24px' }],
                xl: ['18px', { lineHeight: '26px' }],
                '2xl': ['21px', { lineHeight: '28px' }],
                '3xl': ['26px', { lineHeight: '32px' }],
                '4xl': ['32px', { lineHeight: '38px' }],
                '5xl': ['40px', { lineHeight: '46px' }],
            },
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
            boxShadow: {
                card: '0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.06)',
                pop: '0 12px 32px -8px rgba(16, 24, 40, 0.18)',
            },
        },
    },
    plugins: [],
};
//# sourceMappingURL=tailwind.config.js.map