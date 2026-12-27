/* Minimal ZIP writer (store / no compression). WAV doesn't compress much anyway,
   and this keeps the app 100% offline with no external libraries. */
(function () {
  const SAT = (window.SAT = window.SAT || {});

  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }

  function crc32(data) {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** CRC of a (possibly large) Blob, read in 8 MB pieces so it never has to be in memory all at once. */
  async function crc32Blob(blob) {
    let c = 0xffffffff;
    const STEP = 8 * 1024 * 1024;
    for (let pos = 0; pos < blob.size; pos += STEP) {
      const d = new Uint8Array(await blob.slice(pos, pos + STEP).arrayBuffer());
      for (let i = 0; i < d.length; i++) c = table[(c ^ d[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  /**
   * files: [{ path: "tiv/hello.wav", data: Uint8Array }] -> Blob
   * An entry can instead be { path, blob, crc } (crc from crc32Blob): the Blob goes into the ZIP as it is, without
   * being copied into memory — for big backups.
   */
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    for (const f of files) {
      const name = enc.encode(f.path);
      const crc = f.blob ? f.crc : crc32(f.data);
      const size = f.blob ? f.blob.size : f.data.length;

      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true); // UTF-8 file names
      h.setUint16(8, 0, true);
      h.setUint16(10, dosTime, true);
      h.setUint16(12, dosDate, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, size, true);
      h.setUint32(22, size, true);
      h.setUint16(26, name.length, true);
      h.setUint16(28, 0, true);
      parts.push(h.buffer, name, f.blob || f.data);

      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, dosTime, true);
      c.setUint16(14, dosDate, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, size, true);
      c.setUint32(24, size, true);
      c.setUint16(28, name.length, true);
      c.setUint32(38, 0, true);
      c.setUint32(42, offset, true);
      central.push(c.buffer, name);

      offset += 30 + name.length + size;
    }

    let csize = 0;
    for (const p of central) csize += p.byteLength;
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, files.length, true);
    e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true);
    e.setUint32(16, offset, true);

    return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
  }

  /**
   * Read a ZIP written by makeZip (files stored, not compressed). Returns [{ path, blob }] — the file contents are
   * slices of the original blob, so even large archives are not copied into memory.
   * Throws a readable error for files that are not ZIPs or that another program has re-compressed.
   */
  async function readZip(blob, opts) {
    const inflate = opts && opts.inflate; // also read compressed (deflated) files, e.g. Word documents
    const tailLen = Math.min(blob.size, 66 * 1024); // the end record is within the last 64 KB (+ comment)
    const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
    let end = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('This is not a project file (it is not a ZIP archive).');
    const count = tail.getUint16(end + 10, true);
    const cdSize = tail.getUint32(end + 12, true);
    const cdOffset = tail.getUint32(end + 16, true);
    const cd = new DataView(await blob.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    const entries = [];
    let p = 0;
    for (let k = 0; k < count; k++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('The project file is damaged.');
      const method = cd.getUint16(p + 10, true);
      const size = cd.getUint32(p + 20, true);
      const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
      const offset = cd.getUint32(p + 42, true);
      const path = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (path.endsWith('/')) continue; // folder entry
      if (method !== 0 && !(inflate && method === 8)) throw new Error('This project file was re-packed by another program, so it cannot be opened. Send the original file again.');
      const local = new DataView(await blob.slice(offset, offset + 30).arrayBuffer());
      if (local.getUint32(0, true) !== 0x04034b50) throw new Error('The project file is damaged.');
      const start = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      const data = blob.slice(start, start + size);
      entries.push({ path, blob: method === 8 ? await inflateBlob(data) : data });
    }
    return entries;
  }

  /** Decompress a "deflate" stream with the browser's built-in DecompressionStream. */
  async function inflateBlob(blob) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to open this file. Please update it, or save the text as CSV or TXT.');
    return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  }

  SAT.zip = { makeZip, readZip, crc32, crc32Blob };
})();
