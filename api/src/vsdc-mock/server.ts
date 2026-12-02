import { createVsdcMockApp } from './app.js';

const port = Number(process.env.VSDC_MOCK_PORT ?? 8089);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('VSDC_MOCK_PORT must be a valid TCP port');
}

createVsdcMockApp().listen(port, '0.0.0.0', () => {
  console.info(`Development VSDC mock listening on http://localhost:${port}`);
});
