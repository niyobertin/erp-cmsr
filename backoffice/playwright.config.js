import { defineConfig } from '@playwright/test';
/**
 * Back-office UI e2e (CMSR-49 POS). The API is mocked in the browser (page.route), so the suite needs
 * no database or VSDC and gives the same result every run. Runs Google Chrome (channel "chrome"):
 * Playwright's own Chromium build no longer supports macOS 13.
 *   pnpm --filter @cmsr/backoffice test:e2e
 */
export default defineConfig({
    testDir: './e2e',
    testMatch: '**/*.e2e.ts',
    timeout: 60_000,
    fullyParallel: false,
    reporter: [['list']],
    use: {
        baseURL: 'http://localhost:5181',
        channel: process.env.PW_CHANNEL ?? 'chrome',
        viewport: { width: 1366, height: 768 },
        trace: 'retain-on-failure',
    },
    webServer: {
        command: 'pnpm exec vite --port 5181 --strictPort',
        url: 'http://localhost:5181',
        reuseExistingServer: false,
        timeout: 120_000,
    },
});
//# sourceMappingURL=playwright.config.js.map