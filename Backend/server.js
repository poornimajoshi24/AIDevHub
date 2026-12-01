import { config } from './src/config/env.js'; // must be first: loads .env
import http from 'http';
import { app } from './src/app.js';
import { connectDB } from './src/config/db.js';
import { logger } from './src/config/logger.js';
import { initSocketServer } from './src/socket/socketServer.js';
import { llmInfo } from './src/services/llm.js';

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception, shutting down', { message: err.message, stack: err.stack });
  process.exit(1);
});

const start = async () => {
  await connectDB();

  const server = http.createServer(app);
  initSocketServer(server);

  server.listen(config.port, '0.0.0.0', () => {
    const ai = llmInfo();
    logger.info(`Server running on port ${config.port} (${process.env.NODE_ENV || 'development'})`);
    logger.info(ai.configured ? `AI features enabled (model: ${ai.model})` : 'AI features disabled: set LLM_API_KEY to enable them');
  });

  process.on('unhandledRejection', (err) => {
    logger.error('Unhandled rejection, shutting down', { message: err?.message, stack: err?.stack });
    server.close(() => process.exit(1));
  });
};

start().catch((error) => {
  logger.error(`Failed to start: ${error.message}`);
  process.exit(1);
});
