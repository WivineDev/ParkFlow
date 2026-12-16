import { preview } from 'vite';

const server = await preview();
server.printUrls();

const shutdown = () => {
  server.httpServer.close(() => process.exit(0));
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
