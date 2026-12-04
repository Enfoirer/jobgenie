// Independent reader for the fully quoted RFC 4180 files produced by exports.
export function readCSV(bytes) {
  if (!Buffer.from(bytes).subarray(0, 3).equals(Buffer.from([239, 187, 191]))) throw new Error('Missing UTF-8 BOM');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const field = /"((?:[^"]|"")*)"(,|\r\n)/gy;
  let offset = 0, current = []; const rows = [];
  while (offset < text.length) {
    field.lastIndex = offset; const match = field.exec(text);
    if (!match || match.index !== offset) throw new Error('Invalid CSV field structure');
    current.push(match[1].replaceAll('""', '"')); offset = field.lastIndex;
    if (match[2] === '\r\n') { rows.push(current); current = []; }
  }
  if (current.length || rows.some(row => row.length !== rows[0].length)) throw new Error('Inconsistent CSV columns');
  return rows;
}
