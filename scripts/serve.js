// Static file server for `tauri dev`. Unlike Tauri's built-in one it never live-reloads the page,
// so working on files inside the opened project (even Excalibur's own folder) can't reset the app.
const http = require('http');
const fs = require('fs');
const path = require('path');

require('./vendor.js');

const root = path.resolve(process.env.EX_SRC || path.join(__dirname, '..', 'src'));
const port = Number(process.env.EX_PORT) || 5191;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.map': 'application/json',
};

const monaco = require('./monaco.js');
const ready = !process.env.EX_SRC && !monaco.bundled() ? monaco.build() : Promise.resolve(); // first run: bundle the editor

ready.then(() => http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(root, rel);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log('serving', root, 'on http://127.0.0.1:' + port)));
