import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import { compress } from 'hono/compress';
import type { Config } from '../../config';
import type { AppEnv, Ctx } from '../../lib/context';

const APK_TYPE = 'application/vnd.android.package-archive';
const NOT_BUILT = 'IQRA API is running. The web app is not built here: run "pnpm build".';

/** Never answered with the web app: the API, the health check and Android's asset links. */
const RESERVED = /^\/(api|healthz|\.well-known)(\/|$)/;
/** A missing file under these is a plain 404, never index.html. */
const FILES_ONLY = /^\/(assets|downloads)(\/|$)/;
const HAS_EXTENSION = /\.[^/]+$/;
/** Files the browser must re-check every time (paths relative to the web root). */
const REVALIDATE = /^(index\.html|sw\.js|workbox-[^/]+\.js|manifest\.webmanifest)$/;

/** apps/web/dist, found from the server package so it works from src/ (tsx) and from dist/ (bundle). */
export function defaultWebDist(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'package.json')) && dirname(dir) !== dir) dir = dirname(dir);
  return resolve(dir, '..', 'web', 'dist');
}

function cacheControl(file: string): string {
  if (file.startsWith('assets/')) return 'public, max-age=31536000, immutable'; // content-hashed names
  return REVALIDATE.test(file) ? 'no-cache' : 'public, max-age=3600';
}

interface WebApp {
  /** The file for this request (or index.html when `index`) with its headers; undefined if absent. */
  send(c: Ctx, index: boolean): Promise<Response | undefined>;
}

/** Static handlers for the built web app, or null when it has not been built. */
function openWebApp(config: Config): WebApp | null {
  const root = resolve(config.WEB_DIST ?? defaultWebDist());
  if (!existsSync(join(root, 'index.html'))) return null;

  // serveStatic calls onFound only after it has built the response, when c.header() can no
  // longer change it. So remember which file it picked and set the headers on the response
  // afterwards, from where that file sits under the web root, never from the request URL.
  const found = new WeakMap<Ctx, string>();
  const onFound = (path: string, c: Ctx) => {
    found.set(c, relative(root, path).split(sep).join('/'));
  };
  const files = serveStatic<AppEnv>({ root, onFound });
  const index = serveStatic<AppEnv>({ root, path: 'index.html', onFound });

  return {
    async send(c, wantIndex) {
      const res = await (wantIndex ? index : files)(c, async () => {});
      const file = found.get(c);
      if (!res || file === undefined) return undefined;
      res.headers.set('Cache-Control', cacheControl(file));
      if (file.startsWith('downloads/')) {
        res.headers.set('Content-Disposition', 'attachment');
        if (file.toLowerCase().endsWith('.apk')) res.headers.set('Content-Type', APK_TYPE);
      }
      return res;
    },
  };
}

function assetLinks(config: Config) {
  const fingerprints = (config.ANDROID_SHA256 ?? '')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  if (!config.ANDROID_PACKAGE || fingerprints.length === 0) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: config.ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

/**
 * Mounted LAST by createApp: Android asset links, then the built web app (static files and the
 * single-page-app fallback, gzipped when the browser accepts it: the first visit downloads ~2 MB
 * of script, which matters on a phone connection). Anything under /api, /healthz or /.well-known that has no route is
 * left to the app's 404, so the web app can never shadow them.
 */
export function mountSystem(app: Hono<AppEnv>): void {
  app.get('/.well-known/assetlinks.json', (c) => {
    const links = assetLinks(c.get('config'));
    return links ? c.json(links) : c.notFound();
  });

  // The config is only reachable per request, so the web app is looked up on first use.
  let web: WebApp | null | undefined;
  const webApp = (c: Ctx): WebApp | null => {
    if (web === undefined) web = openWebApp(c.get('config'));
    return web;
  };

  app.get('*', compress(), async (c, next) => {
    const { path } = c.req;
    if (RESERVED.test(path)) return c.notFound();
    const built = webApp(c);
    if (!built) return path === '/' ? c.text(NOT_BUILT) : next();

    const file = await built.send(c, false);
    if (file) return file;
    const isPage =
      c.req.header('accept')?.includes('text/html') &&
      !FILES_ONLY.test(path) &&
      !HAS_EXTENSION.test(path);
    return (isPage && (await built.send(c, true))) || next();
  });
}
