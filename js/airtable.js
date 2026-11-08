/* Airtable: find rows by Sentence_ID and upload WAV files into an attachment column.
 *
 * Uses Airtable's public Web API with a personal access token that the user creates.
 * The token is sent only to api.airtable.com and content.airtable.com.
 *
 *   List rows:          GET  https://api.airtable.com/v0/{baseId}/{table}?fields[]=…&view=viw…&pageSize=100&offset=…
 *   Empty a cell:       PATCH https://api.airtable.com/v0/{baseId}/{table}/{recordId}   { fields: { Audio: [] } }
 *   Upload a file:      POST https://content.airtable.com/v0/{baseId}/{recordId}/{field}/uploadAttachment
 *                            { contentType, filename, file: <base64> }   (max 5 MB per file; adds to the cell)
 *
 * Airtable allows 5 requests per second per base. We space requests out and wait when told to slow down (HTTP 429).
 */
(function () {
  const SAT = (window.SAT = window.SAT || {});
  const API = 'https://api.airtable.com/v0';
  const CONTENT = 'https://content.airtable.com/v0';
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
  const MIN_GAP_MS = 250; // ≤ 4 requests per second, under Airtable's limit of 5

  /**
   * Pull the base (app…), table (tbl…) and view (viw…) IDs out of an Airtable link,
   * e.g. https://airtable.com/appXXX/tblYYY/viwZZZ?blocks=hide
   */
  function parseLink(text) {
    const s = String(text || '');
    const base = s.match(/\b(app[A-Za-z0-9]{14})\b/);
    const table = s.match(/\b(tbl[A-Za-z0-9]{14})\b/);
    const view = s.match(/\b(viw[A-Za-z0-9]{14})\b/);
    return { baseId: base ? base[1] : '', tableId: table ? table[1] : '', viewId: view ? view[1] : '' };
  }

  let lastCall = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** fetch() with the token, spacing between calls, retries on 429/5xx, and readable error messages. */
  async function request(token, url, options) {
    for (let attempt = 0; ; attempt++) {
      const wait = lastCall + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();

      let res;
      try {
        res = await fetch(url, Object.assign({}, options, {
          headers: Object.assign({ Authorization: 'Bearer ' + token }, options && options.body ? { 'Content-Type': 'application/json' } : {}),
        }));
      } catch (err) {
        if (attempt < 2) { await sleep(2000); continue; }
        throw new Error('Could not reach Airtable. Check your internet connection and try again.');
      }
      if (res.ok) return res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await sleep(res.status === 429 ? 30000 : 3000); // Airtable asks for a 30 s pause after a 429
        continue;
      }
      let detail = '';
      try {
        const body = await res.json();
        detail = (body.error && (body.error.message || body.error.type)) || body.error || '';
      } catch (e) { /* no JSON body */ }
      const e = new Error(explain(res.status, String(detail)));
      e.status = res.status;
      throw e;
    }
  }

  function explain(status, detail) {
    if (status === 401) return 'Airtable did not accept the access token. Check that it was copied completely.';
    if (status === 403) return 'The token is not allowed to do this. Give it the scopes data.records:read and data.records:write, and add this base to it.';
    if (status === 404) return 'Airtable could not find that base or table. Check the table link, and that the token has access to this base.';
    if (status === 422) return 'Airtable rejected the request: ' + (detail || 'check the column names.') ;
    if (status === 413) return 'The file is too large for Airtable (limit 5 MB).';
    return `Airtable error ${status}${detail ? ': ' + detail : ''}`;
  }

  /**
   * All rows of a table, with only the requested columns. Returns [{ id, fields }].
   * With `view`, only the rows that are visible in that view (its filters apply).
   */
  async function listRecords({ token, baseId, table, view, fields, onPage }) {
    const out = [];
    let offset = '';
    do {
      const qs = new URLSearchParams({ pageSize: '100' });
      (fields || []).forEach((f) => qs.append('fields[]', f));
      if (view) qs.set('view', view);
      if (offset) qs.set('offset', offset);
      const data = await request(token, `${API}/${baseId}/${encodeURIComponent(table)}?${qs}`, { method: 'GET' });
      out.push(...(data.records || []));
      offset = data.offset || '';
      if (onPage) onPage(out.length);
    } while (offset);
    return out;
  }

  /** Remove every attachment from one cell (used for "Replace"). */
  function clearField({ token, baseId, table, recordId, field }) {
    return request(token, `${API}/${baseId}/${encodeURIComponent(table)}/${recordId}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: { [field]: [] } }),
    });
  }

  function toBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
  }

  /** Add one file to an attachment cell. */
  function uploadAttachment({ token, baseId, recordId, field, filename, contentType, bytes }) {
    if (bytes.length > MAX_UPLOAD_BYTES) {
      return Promise.reject(new Error(`${filename} is ${(bytes.length / 1048576).toFixed(1)} MB; Airtable accepts up to 5 MB per upload. Use a lower sample rate.`));
    }
    return request(token, `${CONTENT}/${baseId}/${recordId}/${encodeURIComponent(field)}/uploadAttachment`, {
      method: 'POST',
      body: JSON.stringify({ contentType: contentType || 'audio/wav', filename, file: toBase64(bytes) }),
    });
  }

  SAT.airtable = { parseLink, listRecords, clearField, uploadAttachment, MAX_UPLOAD_BYTES };
})();
