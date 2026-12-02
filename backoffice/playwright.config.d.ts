/**
 * Back-office UI e2e (CMSR-49 POS). The API is mocked in the browser (page.route), so the suite needs
 * no database or VSDC and gives the same result every run. Runs Google Chrome (channel "chrome"):
 * Playwright's own Chromium build no longer supports macOS 13.
 *   pnpm --filter @cmsr/backoffice test:e2e
 */
declare const _default: import("@playwright/test").PlaywrightTestConfig<{}, {}>;
export default _default;
