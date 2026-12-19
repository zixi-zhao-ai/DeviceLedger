// node --test tests/compare.test.cjs
// node tests/compare.test.cjs --api    (with the .NET service running)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const compare = require('../src/DeviceLedger.Web/wwwroot/compare.js');

const inventoryHeader = 'deviceId,ownerId\n';
const ticketsHeader = 'ticketId,deviceId,ownerId\n';
const root = path.join(__dirname, '..', 'src', 'DeviceLedger.Web', 'wwwroot');
const fixture = name => fs.readFileSync(path.join(root, 'samples', name + '.csv'), 'utf8');
const sample = { inventoryCsv: fixture('inventory'), ticketsCsv: fixture('tickets') };
const pair = (inventory = '', tickets = '') => ({
  inventoryCsv: inventoryHeader + inventory, ticketsCsv: ticketsHeader + tickets
});

test('HTML and .NET checks use the same sample CSVs', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const texts = Array.from(html.matchAll(/<textarea [^>]*>([^<]+)<\/textarea>/g), m => m[1].trim());
  assert.deepEqual(texts, [sample.inventoryCsv.trim(), sample.ticketsCsv.trim()]);
});

test('each sample status is accurate and ordered', () => {
  const result = compare(sample);
  assert.deepEqual([result.totalDevices, result.matched, result.flagged], [6, 2, 4]);
  assert.deepEqual(result.devices.map(row => row.status),
    ['matched', 'ownerMismatch', 'duplicate', 'missingTicket', 'matched', 'missingInventory']);
  assert.deepEqual(result.devices[2].inventory.map(row => row.line), [4, 5]);
});

test('editing one assignment clears one flag', () => {
  const fixed = compare({...sample, ticketsCsv: sample.ticketsCsv.replace('USR-09', 'USR-02')});
  assert.equal(fixed.flagged, 3);
  assert.equal(fixed.devices[1].status, 'matched');
});

const valid = [
  ['header-only inputs', pair(), []],
  ['one sided source', pair('', 'T,D,A'), ['missingInventory']],
  ['duplicate before mismatch', pair('D,A\nD,B', 'T,D,Z'), ['duplicate']],
  ['duplicate before missing', pair('D,A\nd,A'), ['duplicate']],
  ['repeated ticket', pair('D,A', 'T,D,A\nT,D,A'), ['duplicate']],
  ['distinct current tickets', pair('D,A', 'T,D,A\nU,D,A'), ['duplicate']],
  ['BOM, quoted IDs and blank lines', {inventoryCsv:'\uFEFF"DeviceID",ownerId\r\n \r\n "D", "x" ',
    ticketsCsv: ticketsHeader + ' T ,d,X'}, ['matched']],
  ['IDs preserve leading zeros', pair('01,A', 'T,1,A'), ['missingTicket', 'missingInventory']],
  ['punctuation and max-length IDs', pair('D-0,' + 'X'.repeat(40), 'T_1,D-0,' + 'X'.repeat(40)), ['matched']],
  ['2000 rows are allowed', pair('D,A\n'.repeat(2000)), ['duplicate']]
];
for (const [name, data, expected] of valid) test(name, () => {
  const r = compare(data);
  assert.deepEqual(r.devices.map(d => d.status), expected);
  assert.equal(r.totalDevices, r.matched + r.flagged);
  assert.deepEqual(compare(data), r);
});

const invalid = [
  ['ticket linked to two devices', pair('', 'T,D,A\nt,E,A'), /Tickets line 3/],
  ['null input', {...pair(), ticketsCsv:null}, /Tickets is empty/],
  ['wrong header order', {...pair(), inventoryCsv:'ownerId,deviceId'}, /Inventory line 1/],
  ['missing field', pair('D'), /expected 2/],
  ['extra field', pair('', 'T,D,X,Y'), /expected 3/],
  ['empty ID', pair('D, '), /invalid ownerId/],
  ['unbalanced quote', pair('"D,A'), /invalid deviceId/],
  ['formula prefix', pair('D,=A'), /invalid ownerId/],
  ['non-ASCII ID', pair('D,ß'), /invalid ownerId/],
  ['oversize ID', pair('D,' + 'X'.repeat(41)), /invalid ownerId/],
  ['over row cap', pair('D,A\n'.repeat(2001)), /maximum 2000/]
];
for (const [name, data, reason] of invalid)
  test(name, () => assert.throws(() => compare(data), reason));

test('100 seeded snapshots preserve every input row and emit one result per device', () => {
  let seed = 42;
  function rand(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  }
  for (let i = 0; i < 100; i++) {
    const left = Array.from({length:rand(40)}, () => 'D' + rand(14) + ',X');
    const right = Array.from({length:rand(40)}, (_, n) => 'T' + n + ',D' + rand(14) + ',Y');
    const report = compare(pair(left.join('\n'), right.join('\n')));
    assert.equal(report.devices.flatMap(d => d.inventory).length, left.length);
    assert.equal(report.devices.flatMap(d => d.tickets).length, right.length);
    assert.equal(new Set(report.devices.map(d => d.deviceId)).size, report.totalDevices);
    assert.equal(report.totalDevices, report.matched + report.flagged);
  }
});

if (process.argv.includes('--api')) {
  const post = data => fetch('http://127.0.0.1:5186/api/reconcile', {
    headers: {'Content-Type':'application/json'}, method:'POST', body: JSON.stringify(data),
    signal: AbortSignal.timeout(6000)
  });
  test('API and browser produce identical reports on accepted cases', async () => {
    for (const data of [sample, ...valid.map(c => c[1])]) {
      const response = await post(data);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), compare(data));
    }
  });
  test('API rejects malformed exports with actionable messages', async () => {
    for (const [, data, reason] of invalid) {
      const response = await post(data);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, reason);
    }
  });
}
