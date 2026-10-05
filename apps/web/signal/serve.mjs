// Optional loopback-only preview. Serves only this mockup's public assets.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/signal.css', ['signal.css', 'text/css; charset=utf-8']],
  ['/studio.css', ['studio.css', 'text/css; charset=utf-8']],
  ['/navigation.css', ['navigation.css', 'text/css; charset=utf-8']],
  ['/navigation.js', ['navigation.js', 'text/javascript; charset=utf-8']],
  ['/preferences.js', ['preferences.js', 'text/javascript; charset=utf-8']],
  ['/tenancy.js', ['tenancy.js', 'text/javascript; charset=utf-8']],
  ['/tenancy.css', ['tenancy.css', 'text/css; charset=utf-8']],
  ['/palette.css', ['palette.css', 'text/css; charset=utf-8']],
  ['/refinements.css', ['refinements.css', 'text/css; charset=utf-8']],
  ['/module-views.js', ['module-views.js', 'text/javascript; charset=utf-8']],
  ['/signal.js', ['signal.js', 'text/javascript; charset=utf-8']],
  ['/module-data.js', ['module-data.js', 'text/javascript; charset=utf-8']],
  ['/workspace.js', ['workspace.js', 'text/javascript; charset=utf-8']],
  ['/vendor/d3-path.min.js', ['vendor/d3-path.min.js', 'text/javascript; charset=utf-8']],
  ['/vendor/d3-shape.min.js', ['vendor/d3-shape.min.js', 'text/javascript; charset=utf-8']],
]);
const port = Number(process.env.PORT || 4310);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer from 1024 to 65535');
const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }
  let pathname;
  try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; }
  catch { res.writeHead(400).end('Bad request'); return; }
  const asset = assets.get(pathname);
  if (!asset) { res.writeHead(404).end('Not found'); return; }
  try {
    const contents = await readFile(fileURLToPath(new URL(asset[0], import.meta.url)));
    res.writeHead(200, {
      'Content-Type': asset[1],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : contents);
  } catch { res.writeHead(500).end('Could not read preview asset'); }
});
server.listen(port, '127.0.0.1', () => console.log(`3EO fresh direction: http://127.0.0.1:${port}`));
