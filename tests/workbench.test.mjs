import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, compareRuns, originalEvidence } from '../src/core.mjs';
import { workbench } from '../src/workbench.mjs';
import { rowsFor, indexSource } from '../src/rows.mjs';
import { failFraction, locationOf } from '../src/display.mjs';

const input = (file) => readFileSync(new URL('../public/' + file, import.meta.url));
const baseline = analyze(input('demo-baseline.stdf'));
const candidate = analyze(input('demo-candidate.stdf'));
const comparison = compareRuns(baseline, candidate);

test('both entry panels use the shipped test outcomes in file order and unique controls', () => {
  for (const zh of [false, true]) {
    const html = workbench(zh);
    assert.ok(html.includes(zh ? '<h1>失效分析</h1>' : '<h1>Failure analysis</h1>'));
    const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    for (const id of [
      'sample',
      'report',
      'metrics',
      'report-context',
      'scope',
      'evidence',
      'filter',
      'outcome',
      'json',
      'md',
      'preview',
      'copy',
      'analyze',
      'status',
      'file-a',
      'file-b',
      'reset',
      'serial',
      'next',
      'pages',
    ])
      assert.ok(ids.includes(id), id);
    const outcomes = Array.from(html.matchAll(/<i class="([^"]+)" title="#/g), (m) => m[1]);
    assert.deepEqual(
      outcomes,
      [...baseline.tests, ...candidate.tests].map((q) => q.outcome),
    );
    assert.match(html, /107/);
    assert.ok(html.includes(zh ? '25 失效 / 25 已知' : '25 fail / 25 known'));
  }
});

test('shipped STDF and serial assets match the published event sets exactly', () => {
  const expected = JSON.parse(input('demo-expected.json'));
  const serial = analyze(input('demo-serial.log'), { format: 'text' });
  const ordered = (entries) => entries.map((x) => JSON.stringify(x)).sort();
  assert.equal(expected.stdf.length, 107);
  assert.equal(expected.serial.length, 73);
  assert.deepEqual(
    ordered(
      candidate.anomalies.map(({ code, partId, testKey }) => ({ code, partId, testKey: testKey ?? null })),
    ),
    ordered(expected.stdf),
  );
  assert.deepEqual(
    ordered(serial.anomalies.map(({ code, partId }) => ({ code, partId }))),
    ordered(expected.serial),
  );
});

test('comparison rows expose only explicit denominators, counts and recorded labels', () => {
  const rows = rowsFor('compare', candidate, comparison, false);
  assert.equal(rows.length, 6);
  assert.equal(rows.filter((r) => r.fail).length, 6);
  assert.deepEqual(
    rows.filter((r) => r.unknown).map((r) => r.title),
    ['PTR:1000', 'PTR:1001'],
  );
  assert.deepEqual(
    rows[0].cells.map((c) => c.text),
    ['0 / 6', '5 / 5', '+5'],
  );
  assert.equal(rows[0].sub, 'Demo parameter 1000');
  const sites = rowsFor('compare', candidate, comparison, true);
  assert.equal(sites.length, 12);
  assert.match(sites[0].sub, /Head 1 · Site [12]/);
  const tests = rowsFor('tests', baseline, null, false);
  assert.equal(tests.filter((r) => r.fail || r.unknown).length, 0);
  const flags = rowsFor('anomalies', candidate, null, false);
  assert.equal(
    flags.filter((r) => r.fail).reduce((n, r) => n + r.raw.count, 0),
    50,
  );
  assert.ok(flags.filter((r) => r.unknown).every((r) => r.cells[0].tone === 'neutral'));
  assert.equal(flags.find((r) => r.title === 'invalid_result').cells[0].tone, 'amber');
});

test('missing groups, unknown-only groups, unit and program mismatches stay explicit', () => {
  const csv = (rows) => analyze('test,status,result,unit,low,high\n' + rows, { format: 'csv' });
  const a = csv('T,FAIL,1,V,0,2\nA,PASS,1,V,0,2');
  const b = csv('T,FAIL,1,A,0,2\nB,UNKNOWN,1,V,0,2');
  const rows = rowsFor('compare', b, compareRuns(a, b), false);
  const find = (key) => rows.find((r) => r.title === 'csv:' + key);
  assert.ok(find('T').review);
  assert.equal(find('T').raw.medianDelta, null);
  assert.equal(find('A').cells[1].text, 'Absent');
  assert.equal(find('B').cells[2].text, '∅');
  assert.equal(failFraction(find('B').raw.candidate), 'No known');
  const mismatch = { ...candidate, metadata: { ...candidate.metadata, jobRevision: 'other' } };
  const uncertain = rowsFor('compare', mismatch, compareRuns(baseline, mismatch), false);
  assert.ok(
    uncertain.every((r) => r.review && r.cells[2].text === '∅' && r.raw.reportedFailRatioDelta === null),
  );
});

test('index retains offsets, original bytes, multiline positions and partial records', () => {
  const rows = rowsFor('index', candidate);
  assert.equal(locationOf(indexSource(rows[0].raw)), '0x0');
  assert.equal(originalEvidence(input('demo-candidate.stdf'), indexSource(rows[0].raw)), '02 00 00 0a 02 04');
  assert.deepEqual(
    rows.filter((r) => r.partial).map((r) => r.title),
    ['MIR', 'PCR', 'MRR'],
  );
  const csv = 'test,status,message\nT,FAIL,"first\nsecond"';
  const row = rowsFor('index', analyze(csv, { format: 'csv' }))[0];
  assert.equal(locationOf(indexSource(row.raw)), 'L2…3');
  assert.equal(originalEvidence(csv, indexSource(row.raw)), 'T,FAIL,"first\nsecond"');
});

test('verified PTR RESULT highlight preserves exact record-relative bytes in both endians',async()=>{
 const {ptrResultRange}=await import('../src/display.mjs');const {fixture}=await import('./fixture.mjs');
 for(const little of [true,false]){
  const {bytes}=fixture({little,candidate:true});const q=analyze(bytes).tests[0],range=ptrResultRange(bytes,q);
  assert.deepEqual(range,[12,16]);
  assert.deepEqual([...bytes.subarray(q.source.offset+12,q.source.offset+16)],little?[0,0,160,63]:[63,160,0,0]);
  assert.equal(ptrResultRange(bytes,{...q,rawValue:9}),null);
  assert.equal(ptrResultRange(bytes,{...q,kind:'FTR'}),null);
  assert.equal(ptrResultRange(bytes.subarray(0,q.source.offset+15),q),null);
 }
});

test('display keeps distinct readings, limits and the largest finite number visible', async () => {
  const { number, signed, limits } = await import('../src/display.mjs');
  assert.equal(number(1.00000001), '1.00000001');
  assert.equal(signed(1.00000002), '+1.00000002');
  assert.equal(limits(1.00000001, 1.00000002, 'V'), '1.00000001 … 1.00000002 V');
  assert.equal(number(Number.MAX_VALUE), String(Number.MAX_VALUE));
  assert.equal(number(null), '∅');
});
