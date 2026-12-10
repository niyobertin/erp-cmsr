import { createVsdcMockApp } from './app.js';

const port = Number(process.env.VSDC_MOCK_PORT ?? 8089);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('VSDC_MOCK_PORT must be a valid TCP port');
}
const stateFile = process.env.VSDC_SIM_STATE_FILE || undefined;

createVsdcMockApp({ stateFile }).listen(port, '0.0.0.0', () => {
  console.info(`VSDC simulator (synthetic, not a fiscal device) on http://localhost:${port}${stateFile ? ` · state in ${stateFile}` : ''}`);
});
