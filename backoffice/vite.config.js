import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
const api = process.env.API_PROXY_TARGET ?? 'http://localhost:3000';
// The back office is an installable PWA (CMSR-49): installed on a till it opens on Sales › POS.
// The service worker caches the app shell and the till catalogue (/api/v1/pos/bootstrap, network first,
// refreshed by the till every 15 min); every other API call, and selling, always needs the network.
export default defineConfig({
    plugins: [
        react(),
        VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
            manifest: {
                name: 'ERP-CMSR',
                short_name: 'ERP-CMSR POS',
                description: 'ERP-CMSR back office and point of sale',
                start_url: '/sales/pos',
                scope: '/',
                display: 'standalone',
                orientation: 'any',
                background_color: '#f4f7fc',
                theme_color: '#0d1d47',
                icons: [
                    { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
                    { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
                    { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                ],
                shortcuts: [{ name: 'Point of sale', url: '/sales/pos', icons: [{ src: '/pwa-192.png', sizes: '192x192' }] }],
            },
            workbox: {
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//, /^\/docs/],
                runtimeCaching: [
                    {
                        urlPattern: ({ url }) => url.pathname === '/api/v1/pos/bootstrap',
                        handler: 'NetworkFirst',
                        options: { cacheName: 'pos-catalogue', networkTimeoutSeconds: 5, expiration: { maxEntries: 10, maxAgeSeconds: 24 * 60 * 60 } },
                    },
                ],
            },
            devOptions: { enabled: false },
        }),
    ],
    server: { port: 5173, proxy: { '/api': api, '/socket.io': { target: api, ws: true } } },
});
//# sourceMappingURL=vite.config.js.map