/* Shared pieces for the browser tests: a tiny web server for the app, test audio, PASS/FAIL checks, ZIP reading. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

/** Serve the app folder on a free port. Returns { server, url }. */
async function serveApp() {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  return { server, url: `http://localhost:${server.address().port}/` };
}

/** Write a 16-bit mono WAV: quiet hiss, plus a 300 Hz tone wherever isSpeech(t) is true.
    opts.amp = tone loudness (0.5; above 1 it is clipped like an overloaded recorder), opts.noise = hiss loudness (0.01). */
function writeWav(file, seconds, sr, isSpeech, opts) {
  const amp = opts && opts.amp != null ? opts.amp : 0.5;
  const noise = opts && opts.noise != null ? opts.noise : 0.01;
  const n = Math.round(seconds * sr);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = (Math.random() * 2 - 1) * noise;
    if (isSpeech(t)) v += amp * Math.sin(2 * Math.PI * 300 * t);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

/** Counts failures; call report() at the end to print a summary and get the exit code. */
function checker() {
  let failures = 0;
  const check = (name, ok, detail) => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  → ' + detail}`);
    if (!ok) failures++;
  };
  check.report = () => {
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
    return failures ? 1 : 0;
  };
  check.fail = () => failures++;
  return check;
}

/** File names inside a ZIP (from its central directory), sorted. */
function zipNames(file) {
  const b = fs.readFileSync(file);
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = b.readUInt32LE(end + 16);
  const names = [];
  for (let i = 0, n = b.readUInt16LE(end + 10); i < n; i++) {
    const len = b.readUInt16LE(p + 28), extra = b.readUInt16LE(p + 30), comment = b.readUInt16LE(p + 32);
    names.push(b.toString('utf8', p + 46, p + 46 + len));
    p += 46 + len + extra + comment;
  }
  return names.sort();
}

module.exports = { ROOT, serveApp, writeWav, checker, zipNames };
