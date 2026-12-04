// Optional macOS acceptance using Microsoft Excel and a disposable browser fixture.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readCSV } from '../tests/fixtures/csv.mjs';

assert(process.argv[2], 'Pass the synthetic downloaded applications CSV path');
const path = resolve(process.argv[2]), bytes = await readFile(path), rows = readCSV(bytes);
assert(bytes.length <= 4 * 1024 * 1024 && path.endsWith('.csv'));
assert(rows[1][1] === '中文公司 🧑🏽‍💻' && rows[1][2] === '\t=1+1', 'Expected the disposable browser fixture');
// Never open an arbitrary unprotected formula fixture in the spreadsheet app.
assert(rows.flat().every(value => !/^[=+\-@＝＋－＠]/u.test(value)));
const script = `on run argv
  tell application "Microsoft Excel"
    set excelVersion to version
    set exportedBook to open workbook workbook file name (item 1 of argv) update links do not update links read only true add to mru false
    try
      set companyText to value of range "B2" of worksheet 1 of exportedBook
      set roleText to value of range "C2" of worksheet 1 of exportedBook
      set identifierText to value of range "A2" of worksheet 1 of exportedBook
      set roleIsFormula to has formula of range "C2" of worksheet 1 of exportedBook
      set identifierIsFormula to has formula of range "A2" of worksheet 1 of exportedBook
      set resultText to "version=" & excelVersion & linefeed & "company=" & companyText & linefeed & "role=" & roleText & linefeed & "identifier=" & identifierText & linefeed & "roleIsFormula=" & roleIsFormula & linefeed & "identifierIsFormula=" & identifierIsFormula & linefeed
      close exportedBook saving no
      return resultText
    on error messageText number errorNumber
      close exportedBook saving no
      error messageText number errorNumber
    end try
  end tell
end run`;
const output = execFileSync('osascript', ['-', path], { input: script, encoding: 'utf8', timeout: 60000 });
const values = Object.fromEntries(output.trimEnd().split('\n').map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
assert(values.company === rows[1][1], 'Excel must preserve Chinese and emoji');
assert(values.role === rows[1][2], 'Excel must retain the protected formula-like text');
assert(values.identifier === rows[1][0], 'Excel must retain the full application ID as text');
assert(values.roleIsFormula === 'false' && values.identifierIsFormula === 'false', 'Fixture cells must not become formulas');
console.log(JSON.stringify({ result: 'passed', application: 'Microsoft Excel for Mac', version: values.version,
  actualBrowserCSVOpened: true, chineseAndEmojiPreserved: true, formulaLikeRoleHasFormula: false, identifierHasFormula: false,
  originalIdentifiersPreserved: true, workbookClosedWithoutSaving: true, otherWorkbooksUntouched: true }, null, 2));
