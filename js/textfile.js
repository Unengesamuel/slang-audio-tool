/* Reading sentence text from a file: Excel (.xlsx), Word (.docx), CSV / TSV, or plain text.

   read(file) → { kind: 'table', rows: [[cell, …], …] }   (an Excel sheet, a Word table, or a CSV/TSV — the first
                                                              row may be a header)
              | { kind: 'table', sheets: [{ name, rows }], rows }   (Excel with several sheets: rows = the first one)
              | { kind: 'lines', lines: ['…', …] }         (Word paragraphs or text lines, one sentence each)

   Excel: an .xlsx file is a ZIP; xl/workbook.xml lists the sheets, xl/_rels/workbook.xml.rels says which file each
   sheet is, xl/sharedStrings.xml holds the text cells, and xl/worksheets/sheetN.xml the cells themselves.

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

  // ---------------------------------------------------------------- Excel (.xlsx)
  const allText = (el) => [...el.getElementsByTagName('*')].filter((n) => n.localName === 't').map((n) => n.textContent).join('');
  const byLocal = (el, name) => [...el.getElementsByTagName('*')].filter((n) => n.localName === name);
  /** "B12" → column index 1 */
  function colIndex(ref) {
    const letters = (String(ref).match(/^[A-Z]+/i) || ['A'])[0].toUpperCase();
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  async function readXlsx(file) {
    let entries;
    try { entries = await SAT.zip.readZip(file, { inflate: true }); } catch (e) { throw new Error(/too old/.test(e.message) ? e.message : 'This Excel file could not be opened. Try saving it again in Excel, or save the sheet as CSV.'); }
    const get = async (path) => { const e = entries.find((x) => x.path === path); return e ? new DOMParser().parseFromString(await e.blob.text(), 'application/xml') : null; };
    const wb = await get('xl/workbook.xml');
    if (!wb) throw new Error('This does not look like an Excel (.xlsx) file. (Old .xls files are not supported — save as .xlsx or CSV.)');
    const rels = await get('xl/_rels/workbook.xml.rels');
    const target = {};
    if (rels) byLocal(rels, 'Relationship').forEach((r) => (target[r.getAttribute('Id')] = r.getAttribute('Target')));
    const sst = await get('xl/sharedStrings.xml');
    const strings = sst ? byLocal(sst, 'si').map(allText) : [];
    const sheets = [];
    for (const [i, sh] of byLocal(wb, 'sheet').entries()) {
      const rid = [...sh.attributes].find((a) => a.localName === 'id' && /relationships/.test(a.namespaceURI || a.name));
      let path = rid && target[rid.value] ? target[rid.value] : `worksheets/sheet${i + 1}.xml`;
      path = path.replace(/^\//, '').replace(/^xl\//, '');
      const ws = await get('xl/' + path);
      if (!ws) continue;
      const rows = [];
      byLocal(ws, 'row').forEach((row) => {
        const r = [];
        byLocal(row, 'c').forEach((c) => {
          const t = c.getAttribute('t');
          const v = byLocal(c, 'v')[0];
          let val = '';
          if (t === 's') val = strings[+(v && v.textContent)] || '';
          else if (t === 'inlineStr') val = allText(c);
          else if (v) val = v.textContent; // numbers, booleans, formula results
          r[colIndex(c.getAttribute('r') || '')] = String(val).trim();
        });
        for (let k = 0; k < r.length; k++) if (r[k] == null) r[k] = '';
        if (r.some((x) => x)) rows.push(r);
      });
      if (rows.length) sheets.push({ name: sh.getAttribute('name') || 'Sheet ' + (i + 1), rows });
    }
    if (!sheets.length) throw new Error('This Excel file has no filled-in sheets.');
    return { kind: 'table', sheets, rows: sheets[0].rows };
  }

  async function read(file) {
    const name = (file.name || '').toLowerCase();
    if (/\.docx$/.test(name)) return readDocx(file);
    if (/\.doc$/.test(name)) throw new Error('Old Word files (.doc) cannot be read. Open it in Word and save it as .docx, then upload it again.');
    if (/\.(xlsx|xlsm)$/.test(name)) return readXlsx(file);
    if (/\.xls$/.test(name)) throw new Error('Old Excel files (.xls) cannot be read. Open it in Excel and save it as .xlsx (or CSV), then upload it again.');
    const text = (await file.text()).replace(/^\uFEFF/, '');
    if (/\.(csv|tsv)$/.test(name) || text.split(/\r?\n/, 1)[0].includes('\t')) {
      const rows = SAT.csv.parse(text);
      if (rows.length && rows.some((r) => r.length > 1)) return { kind: 'table', rows };
    }
    return { kind: 'lines', lines: text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
  }

  SAT.textFile = { read };
})();
