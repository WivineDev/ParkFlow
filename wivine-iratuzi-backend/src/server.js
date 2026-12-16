import app from './app.js';
import { db, initializeDatabase } from './db.js';

const port = Number(process.env.PORT) || 4000;
let server;

async function start() {
  await initializeDatabase();
  server = app.listen(port, () => {
    console.log(`ParkFlow API listening on http://localhost:${port}`);
  });
}

async function shutdown() {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  await db.close();
}

process.on('SIGINT', () => shutdown().then(() => process.exit(0)));
process.on('SIGTERM', () => shutdown().then(() => process.exit(0)));
start().catch((error) => {
  console.error('Unable to start ParkFlow API:', error);
  process.exitCode = 1;
});
