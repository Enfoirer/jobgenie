import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCSV } from '../../tests/fixtures/csv.mjs';

export async function verifySavedExports(work, device) {
  const env = { ...process.env, DEVELOPER_DIR: process.env.DEVELOPER_DIR || '/Applications/Xcode.app/Contents/Developer' };
  const run = args => execFileSync('xcrun', args, { env, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  let groups;
  try { groups = run(['simctl', 'get_app_container', device, 'com.apple.DocumentsApp', 'groups']); }
  catch (error) {
    if (!String(error.stderr).includes('Shutdown')) throw error;
    run(['simctl', 'boot', device]); run(['simctl', 'bootstatus', device, '-b']);
    groups = run(['simctl', 'get_app_container', device, 'com.apple.DocumentsApp', 'groups']);
  }
  const line = groups.split('\n').find(line => line.startsWith('group.com.apple.FileProvider.LocalStorage\t'));
  assert(line, 'The isolated local Files provider must be available');
  const directory = join(line.slice(line.indexOf('\t') + 1), 'File Provider Storage');
  const names = (await readdir(directory)).filter(name => /^jobgenie-(applications|history|tasks)-[0-9TZ]+\.csv$/.test(name));
  const exact = {};
  for (const kind of ['applications', 'history', 'tasks']) {
    const web = await readFile(join(work, `web-native-${kind}.csv`));
    const matching = [];
    for (const name of names.filter(name => name.startsWith(`jobgenie-${kind}-`))) {
      const data = await readFile(join(directory, name)); if (data.equals(web)) matching.push(name);
    }
    assert(matching.length, `The actual saved native ${kind} file must match the web CSV byte for byte`); exact[kind] = true;
  }
  const [header, ...rows] = readCSV(await readFile(join(work, 'web-native-applications.csv')));
  const row = rows.find(row => row[header.indexOf('company')].includes('Native Export Fixture'));
  assert(row); const encode = values => values.map(value => '"' + value.replaceAll('"', '""') + '"').join(',') + '\r\n';
  const scoped = Buffer.from('\uFEFF' + encode(header) + encode(row));
  let scopedSaved = false;
  for (const name of names.filter(name => name.startsWith('jobgenie-applications-'))) if ((await readFile(join(directory, name))).equals(scoped)) scopedSaved = true;
  assert(scopedSaved, 'The native application-scoped export must also be saved with exact CSV bytes');
  const result = { environment: 'isolated iPhone local Files provider and Chrome', result: 'passed',
    actualSavedNativeFilesMatchWebCSV: exact, scopedApplicationSavedExactly: scopedSaved, originalCSVEncodingAndProtectionPreserved: true };
  await writeFile(join(work, 'native-saved-export-example.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2)); return result;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await verifySavedExports(process.argv[2], process.argv[3]);
