import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './lib/config.js';
import { logger } from './lib/logger.js';
import { attachRealtime } from './lib/realtime.js';
import { installRraContactHook } from './lib/rraContact.js';

// CMSR-33: every VSDC answer (receipt signing included) counts as RRA contact for the 24-hour offline watch.
installRraContactHook();
const server = createServer(createApp());
attachRealtime(server);
server.listen(config.PORT, () => logger.info({ port: config.PORT }, 'API listening'));
