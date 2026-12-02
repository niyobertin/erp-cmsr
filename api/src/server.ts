import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './lib/config.js';
import { logger } from './lib/logger.js';
import { attachRealtime } from './lib/realtime.js';

const server = createServer(createApp());
attachRealtime(server);
server.listen(config.PORT, () => logger.info({ port: config.PORT }, 'API listening'));
