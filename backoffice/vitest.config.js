import { defineConfig } from 'vitest/config';
export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
        exclude: ['src/shared/**', 'src/**/*.test.js'],
    },
});
//# sourceMappingURL=vitest.config.js.map