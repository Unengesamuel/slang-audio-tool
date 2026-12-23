/* Reading sentence text from a file: Word (.docx), CSV / TSV, or plain text.

   read(file) → { kind: 'table', rows: [[cell, …], …] }   (a Word table, or a CSV/TSV — the first row may be a header)
              | { kind: 'lines', lines: ['…', …] }         (Word paragraphs or text lines, one sentence each)

   Word: a .docx file is a ZIP; the text is in word/document.xml. If it holds tables, the biggest table is used
   (and any other tables with the same number of columns are added after it, e.g. a table split over pages).
   Otherwise every non-empty paragraph is one sentence. */
(function () {
  const SAT = (window.SAT = window.SAT || {});
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  /** A paragraph's text: its w:t pieces; tabs and line breaks become spaces. */
  function paraText(p) {
    let t = '';
    p.querySelectorAll('*').forEach((el) => {
      if (el.namespaceURI !== W) return;
      if (el.localName === 't') t += el.textContent;
      else if (el.localName === 'tab' || el.localName === 'br') t += ' ';
    });
    return t.replace(/\s+/g, ' ').trim();
  }
  /** A table cell's text: its paragraphs joined with a space. */
  function cellText(node) {
    return [...node.getElementsByTagNameNS(W, 'p')].map(paraText).filter(Boolean).join(' ');
  }

  /** The nearest enclosing element called `name` (ignoring the "w:" prefix), or null. */
  function up(node, name) {
    for (let n = node.parentNode; n && n.nodeType === 1; n = n.parentNode) if (n.localName === name) return n;
    return null;
  }

  async function readDocx(file) {
    let entries;
    try { entries = await SAT.zip.readZip(file, { inflate: true }); } catch (e) { throw new Error(/too old/.test(e.message) ? e.message : 'This Word file could not be opened. Try saving it again in Word, or save it as CSV / TXT.'); }
    const doc = entries.find((e) => e.path === 'word/document.xml');
    if (!doc) throw new Error('This does not look like a Word (.docx) document. (Old .doc files are not supported — save as .docx.)');
    const xml = new DOMParser().parseFromString(await doc.blob.text(), 'application/xml');
    const tables = [...xml.getElementsByTagNameNS(W, 'tbl')].filter((t) => !up(t, 'tbl')); // not tables inside tables
    const tableRows = tables.map((tbl) =>
      [...tbl.getElementsByTagNameNS(W, 'tr')]
        .filter((tr) => up(tr, 'tbl') === tbl)
        .map((tr) => [...tr.children].filter((c) => c.localName === 'tc').map(cellText))
        .filter((r) => r.some((c) => c))
    ).filter((rows) => rows.length >= 2);
    if (tableRows.length) {
      const main = tableRows.reduce((a, b) => (b.length > a.length ? b : a));
      const width = Math.max(...main.map((r) => r.length));
      let rows = [];
      for (const t of tableRows) {
        if (Math.max(...t.map((r) => r.length)) !== width) continue;
        // a table continued on the next page often repeats the header row: skip it
        const start = rows.length && t[0].join('|') === rows[0].join('|') ? 1 : 0;
        rows = rows.concat(t.slice(start));
      }
      return { kind: 'table', rows };
    }
    const body = xml.getElementsByTagNameNS(W, 'body')[0] || xml;
    const lines = [...body.getElementsByTagNameNS(W, 'p')].map(paraText).filter(Boolean);
    return { kind: 'lines', lines };
  }

  async function read(file) {
    const name = (file.name || '').toLowerCase();
    if (/\.docx$/.test(name)) return readDocx(file);
    if (/\.doc$/.test(name)) throw new Error('Old Word files (.doc) cannot be read. Open it in Word and save it as .docx, then upload it again.');
    if (/\.(xlsx|xls)$/.test(name)) throw new Error('Excel files cannot be read directly. Save the sheet as CSV (File → Save as → CSV), then upload that.');
    const text = (await file.text()).replace(/^\uFEFF/, '');
    if (/\.(csv|tsv)$/.test(name) || text.split(/\r?\n/, 1)[0].includes('\t')) {
      const rows = SAT.csv.parse(text);
      if (rows.length && rows.some((r) => r.length > 1)) return { kind: 'table', rows };
    }
    return { kind: 'lines', lines: text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
  }

  SAT.textFile = { read };
})();
