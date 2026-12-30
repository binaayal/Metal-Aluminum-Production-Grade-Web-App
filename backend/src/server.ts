import './env.js'; // must stay first: loads .env before other modules read process.env
import { buildApp } from './app.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function start() {
  const app = await buildApp();
  const port = parseInt(process.env.PORT || '4000', 10);
  const host = '0.0.0.0';

  // Render (and most platforms) send SIGTERM before replacing an instance: stop
  // accepting connections, let in-flight requests finish, close DB pools, exit.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      app.log.info({ signal }, 'Shutting down gracefully');
      const force = setTimeout(() => {
        app.log.error('Graceful shutdown timed out; exiting');
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
      force.unref();
      app.close().then(
        () => process.exit(0),
        (err) => {
          app.log.error(err, 'Error during shutdown');
          process.exit(1);
        }
      );
    });
  }

  try {
    await app.listen({ port, host });
    console.log(`\n🏭 Metal & Aluminum Backend running at http://localhost:${port}`);
    console.log(`   Health check: http://localhost:${port}/health\n`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
