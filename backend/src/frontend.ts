import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { t } from './i18n/index.js';

/** Every file under `root`, as forward-slash paths relative to it. */
function listFiles(root: string, dir = root): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(root, full) : [path.relative(root, full).split(path.sep).join('/')];
  });
}

/**
 * Serve the built React app (vite build → dist/) from the API server, so the UI and
 * API share one origin: no CORS, plain SameSite cookies, one service to run.
 *
 * Only files that existed at startup are served (no path traversal surface); any
 * other GET outside /api/ returns index.html so client-side routes deep-link.
 * Returns false when there is no build to serve.
 */
export async function registerFrontend(app: FastifyInstance, root: string): Promise<boolean> {
  if (!existsSync(path.join(root, 'index.html'))) {
    return false;
  }

  const files = new Set(listFiles(root));
  // preCompressed: send the .br / .gz written at build time when the browser accepts them
  await app.register(fastifyStatic, { root, serve: false, preCompressed: true });

  app.get('/*', { config: { public: true } }, async (request, reply) => {
    const requested = (request.params as { '*': string })['*'] || ''; // already URL-decoded by the router

    // Unknown API paths keep the JSON error envelope instead of falling back to the UI
    if (requested === 'api' || requested.startsWith('api/')) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: t('error.routeNotFound') } });
    }

    if (files.has(requested) && requested !== 'index.html') {
      // Vite fingerprints everything under assets/, so those can be cached forever
      const immutable = requested.startsWith('assets/');
      return reply.sendFile(requested, immutable ? { maxAge: '1y', immutable: true } : { maxAge: 0 });
    }

    // index.html must always be revalidated so a deploy is picked up immediately
    return reply.header('Cache-Control', 'no-cache').sendFile('index.html', { cacheControl: false });
  });

  return true;
}
