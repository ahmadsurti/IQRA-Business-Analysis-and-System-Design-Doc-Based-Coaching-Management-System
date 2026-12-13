import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultWebDist } from '../src/modules/system/routes';
import { createTestContext, type TestContext } from './helpers';
import { seedOwner } from './seed';

const NAV = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
const INDEX_HTML = '<!doctype html><title>IQRA test app</title><div id="root"></div>';
const SECRET = 'TOP SECRET outside the web root';

let temp: string;
let dist: string;

beforeAll(() => {
  temp = mkdtempSync(join(tmpdir(), 'iqra-web-'));
  dist = join(temp, 'dist');
  for (const dir of ['assets', 'icons', 'downloads'])
    mkdirSync(join(dist, dir), { recursive: true });
  const files: Record<string, string> = {
    'index.html': INDEX_HTML,
    'sw.js': '// service worker',
    'workbox-1a2b3c.js': '// workbox',
    'manifest.webmanifest': '{"name":"IQRA"}',
    'assets/index-abc123.js': 'console.log("app")',
    'assets/index-abc123.css': 'body{}',
    'assets/big-abc123.js': `${'console.log("a long line of script");\n'.repeat(200)}`,
    'icons/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'downloads/test.apk': 'APK-BYTES',
    'downloads/notes.html': '<h1>must download, not render</h1>',
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, name), text);
  writeFileSync(join(temp, 'secret.txt'), SECRET);
});

afterAll(() => rmSync(temp, { recursive: true, force: true }));

/** Reads the whole body, so Windows can delete the temp folder afterwards. */
async function fetchPath(
  ctx: TestContext,
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
) {
  const res = await ctx.app.request(path, { method, headers });
  const body = await res.text();
  return { status: res.status, body, headers: res.headers };
}

const withDist = () => createTestContext({ WEB_DIST: dist });

describe('assetlinks.json', () => {
  const env = { ANDROID_PACKAGE: 'in.iqra.app', ANDROID_SHA256: 'AA:BB:CC' };

  it('describes the Android app when both variables are set', async () => {
    const res = await fetchPath(createTestContext(env), '/.well-known/assetlinks.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(JSON.parse(res.body)).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'in.iqra.app',
          sha256_cert_fingerprints: ['AA:BB:CC'],
        },
      },
    ]);
  });

  it('accepts several comma-separated fingerprints', async () => {
    const ctx = createTestContext({ ...env, ANDROID_SHA256: 'AA:BB, CC:DD ,' });
    const res = await fetchPath(ctx, '/.well-known/assetlinks.json');
    expect(JSON.parse(res.body)[0].target.sha256_cert_fingerprints).toEqual(['AA:BB', 'CC:DD']);
  });

  it.each([
    ['neither variable', {}],
    ['no package', { ANDROID_SHA256: 'AA:BB' }],
    ['no fingerprint', { ANDROID_PACKAGE: 'in.iqra.app' }],
    ['a blank fingerprint', { ANDROID_PACKAGE: 'in.iqra.app', ANDROID_SHA256: ' , ' }],
  ])('is 404 with %s, even for a browser that wants HTML', async (_name, vars) => {
    const ctx = createTestContext({ WEB_DIST: dist, ...vars });
    const res = await fetchPath(ctx, '/.well-known/assetlinks.json', NAV);
    expect(res.status).toBe(404);
    expect(res.body).not.toContain('IQRA test app');
  });

  it('is answered over HEAD too', async () => {
    const res = await fetchPath(createTestContext(env), '/.well-known/assetlinks.json', {}, 'HEAD');
    expect(res.status).toBe(200);
    expect(res.body).toBe('');
  });
});

describe('web app files', () => {
  it('serves index.html at / and revalidates it every time', async () => {
    const res = await fetchPath(withDist(), '/', NAV);
    expect(res.status).toBe(200);
    expect(res.body).toBe(INDEX_HTML);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });

  it('keeps the API security headers on pages', async () => {
    const res = await fetchPath(withDist(), '/', NAV);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('caches hashed assets for a year, immutable', async () => {
    for (const path of ['/assets/index-abc123.js', '/assets/index-abc123.css']) {
      const res = await fetchPath(withDist(), path);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    }
    const js = await fetchPath(withDist(), '/assets/index-abc123.js');
    expect(js.body).toBe('console.log("app")');
    expect(js.headers.get('content-type')).toContain('javascript');
  });

  it.each(['/index.html', '/sw.js', '/workbox-1a2b3c.js', '/manifest.webmanifest'])(
    'revalidates %s on every load',
    async (path) => {
      const res = await fetchPath(withDist(), path);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-cache');
    },
  );

  it('serves a web manifest with its own content type', async () => {
    const res = await fetchPath(withDist(), '/manifest.webmanifest');
    expect(res.headers.get('content-type')).toContain('application/manifest+json');
  });

  it('caches everything else for an hour', async () => {
    const res = await fetchPath(withDist(), '/icons/icon.svg');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it('answers HEAD for a file with its length and no body', async () => {
    const res = await fetchPath(withDist(), '/assets/index-abc123.js', {}, 'HEAD');
    expect(res.status).toBe(200);
    expect(res.body).toBe('');
    expect(res.headers.get('content-length')).toBe(String('console.log("app")'.length));
  });

  it('only answers GET and HEAD', async () => {
    const ctx = withDist();
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await ctx.app.request('/', { method, headers: NAV });
      expect(res.status).toBe(404);
      await res.text();
    }
  });
});

describe('compression', () => {
  const gzip = { 'accept-encoding': 'gzip, deflate, br' };
  const BIG = 'console.log("a long line of script");\n'.repeat(200);

  it('gzips big text files for browsers that accept it', async () => {
    const res = await withDist().app.request('/assets/big-abc123.js', { headers: gzip });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('vary')).toContain('Accept-Encoding');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(BIG);
  });

  it('gzips the page itself too, and keeps it uncached', async () => {
    const big = join(temp, 'big-dist');
    mkdirSync(big, { recursive: true });
    const page = `<!doctype html><title>IQRA big</title>${'<p>hello</p>'.repeat(200)}`;
    writeFileSync(join(big, 'index.html'), page);
    const ctx = createTestContext({ WEB_DIST: big });
    const res = await ctx.app.request('/students', { headers: { ...NAV, ...gzip } });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(page);
  });

  it('sends plain bytes when the browser does not ask for gzip', async () => {
    const res = await fetchPath(withDist(), '/assets/big-abc123.js');
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.body).toBe(BIG);
  });

  it('leaves small files and already-compressed downloads alone', async () => {
    for (const path of ['/sw.js', '/downloads/test.apk']) {
      const res = await withDist().app.request(path, { headers: gzip });
      expect(res.headers.get('content-encoding')).toBeNull();
      await res.arrayBuffer();
    }
  });
});

describe('downloads', () => {
  it('serves the APK as an attachment with the Android package type', async () => {
    const res = await fetchPath(withDist(), '/downloads/test.apk');
    expect(res.status).toBe(200);
    expect(res.body).toBe('APK-BYTES');
    expect(res.headers.get('content-type')).toBe('application/vnd.android.package-archive');
    expect(res.headers.get('content-disposition')).toBe('attachment');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it('never renders anything inline, whatever the file type', async () => {
    const res = await fetchPath(withDist(), '/downloads/notes.html', NAV);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment');
  });

  it('has no directory listing and no index fallback', async () => {
    for (const path of [
      '/downloads',
      '/downloads/',
      '/downloads/missing.apk',
      '/downloads/missing',
    ]) {
      const res = await fetchPath(withDist(), path, NAV);
      expect(res.status).toBe(404);
      expect(res.body).not.toContain('IQRA test app');
      expect(res.body).not.toContain('test.apk');
    }
  });
});

describe('single-page-app fallback', () => {
  it('serves index.html for client-side routes a browser asks for', async () => {
    for (const path of ['/students', '/students/01HX/fees', '/login', '/fees/?tab=dues']) {
      const res = await fetchPath(withDist(), path, NAV);
      expect(res.status).toBe(200);
      expect(res.body).toBe(INDEX_HTML);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(res.headers.get('cache-control')).toBe('no-cache');
    }
  });

  it('does the same for HEAD', async () => {
    const res = await fetchPath(withDist(), '/students', NAV, 'HEAD');
    expect(res.status).toBe(200);
    expect(res.body).toBe('');
    expect(res.headers.get('content-type')).toContain('text/html');
  });

  it('is 404 for callers that do not accept HTML', async () => {
    for (const headers of [{}, { accept: 'application/json' }, { accept: '*/*' }] as Record<
      string,
      string
    >[]) {
      const res = await fetchPath(withDist(), '/students', headers);
      expect(res.status).toBe(404);
      expect(res.body).not.toContain('IQRA test app');
    }
  });

  it('is 404 for unknown paths with a file extension, never index.html', async () => {
    for (const path of ['/missing.js', '/nope.png', '/assets/missing.js', '/a/b/c.map', '/.env']) {
      const res = await fetchPath(withDist(), path, NAV);
      expect(res.status).toBe(404);
      expect(res.body).not.toContain('IQRA test app');
    }
  });

  it('does not fall back for the assets folder', async () => {
    for (const path of ['/assets', '/assets/', '/assets/unknown']) {
      const res = await fetchPath(withDist(), path, NAV);
      expect(res.status).toBe(404);
    }
  });
});

describe('what the web app must never shadow', () => {
  it('leaves /api to the API, including its JSON 404', async () => {
    const ctx = withDist();
    const unknown = await fetchPath(ctx, '/api/does-not-exist', NAV);
    expect(unknown.status).toBe(404);
    expect(JSON.parse(unknown.body).error.code).toBe('NOT_FOUND');
    expect((await fetchPath(ctx, '/api', NAV)).body).not.toContain('IQRA test app');

    const signedOut = await fetchPath(ctx, '/api/auth/me', NAV);
    expect(signedOut.status).toBe(401);
    expect(signedOut.headers.get('cache-control')).toBe('no-store');
  });

  it('still serves real API routes', async () => {
    const ctx = withDist();
    const owner = await seedOwner(ctx);
    const me = await ctx.http(owner.cookie).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.json.user.role).toBe('owner');
  });

  it('leaves /healthz alone', async () => {
    const ctx = withDist();
    const ok = await fetchPath(ctx, '/healthz', NAV);
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({ ok: true });
    expect((await fetchPath(ctx, '/healthz/extra', NAV)).status).toBe(404);
  });

  it('answers unknown /.well-known paths with 404, not the web app', async () => {
    const res = await fetchPath(withDist(), '/.well-known/security.txt', NAV);
    expect(res.status).toBe(404);
    expect(res.body).not.toContain('IQRA test app');
  });
});

describe('path traversal', () => {
  const attempts = [
    '/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/%2e%2e%2fsecret.txt',
    '/assets/..%2f..%2fsecret.txt',
    '/assets/%2e%2e/%2e%2e/secret.txt',
    '/downloads/..%2f..%2fsecret.txt',
    '/..%5csecret.txt',
    '/%2e%2e%5csecret.txt',
    '/assets/..%5c..%5csecret.txt',
    '/%252e%252e/secret.txt',
    '/%252e%252e%252fsecret.txt',
    '//secret.txt',
    '/assets//..//secret.txt',
    '/assets/%00',
    '/index.html%00.js',
    '/%c0%ae%c0%ae/secret.txt',
  ];

  it.each(attempts)('cannot reach a file outside the web root via %s', async (path) => {
    for (const headers of [{}, NAV] as Record<string, string>[]) {
      const res = await fetchPath(withDist(), path, headers);
      expect(res.body).not.toContain(SECRET);
      expect(res.status).toBeLessThan(500);
    }
  });

  it('cannot reach it from the real server either', async () => {
    const ctx = withDist();
    // The same attempts as raw bytes on the wire, not normalised by the Request constructor.
    const res = await ctx.app.fetch(new Request('http://localhost/assets/..%2f..%2fsecret.txt'));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain(SECRET);
  });
});

describe('without a built web app', () => {
  const unbuilt = () => createTestContext({ WEB_DIST: join(temp, 'does-not-exist') });

  it('says so at /', async () => {
    const res = await fetchPath(unbuilt(), '/', NAV);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.body).toContain('not built');
  });

  it('is a plain 404 everywhere else, and the API still works', async () => {
    const ctx = unbuilt();
    for (const path of ['/students', '/assets/index-abc123.js', '/downloads/test.apk']) {
      expect((await fetchPath(ctx, path, NAV)).status).toBe(404);
    }
    expect((await fetchPath(ctx, '/healthz')).status).toBe(200);
    expect((await fetchPath(ctx, '/api/auth/me')).status).toBe(401);
  });

  it('treats a folder without index.html as not built', async () => {
    const empty = join(temp, 'empty-dist');
    mkdirSync(empty);
    const res = await fetchPath(createTestContext({ WEB_DIST: empty }), '/', NAV);
    expect(res.body).toContain('not built');
  });
});

describe('default web folder', () => {
  it('is apps/web/dist, found from the server package', () => {
    expect(defaultWebDist()).toBe(resolve(__dirname, '..', '..', 'web', 'dist'));
  });
});
