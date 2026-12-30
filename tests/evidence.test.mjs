import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { evidenceLocal } from '../bin/local.mjs';
import { analyze, compareRuns, comparisonContext, contextPack, originalEvidence } from '../src/core.mjs';

const candidate = path.resolve('public/demo-candidate.stdf');
const baseline = path.resolve('public/demo-baseline.stdf');
const serial = path.resolve('public/demo-serial.log');
const cli = path.resolve('bin/testtrace.mjs');
const server = path.resolve('bin/mcp.mjs');
const byte = (offset, length) => ({ kind: 'byte', offset, length });
const line = (charOffset, charLength) => ({ kind: 'line', charOffset, charLength });
const refs = text => Array.from(text.matchAll(/source=(\{[^{}]+\})/g), m => JSON.parse(m[1]));
const hex = bytes => bytes.toString('hex').match(/../g).join(' ');
function temporary(t) {
  const dir = mkdtempSync(path.resolve('.test-evidence-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(args, input, status = 0) {
  const result = spawnSync(process.execPath, args, { cwd: 'tests', input, encoding: 'utf8' });
  assert.equal(result.status, status, result.stderr);
  return result.stdout;
}
function rpc(calls, error = false) {
  const requests = calls.map(([name, args], id) => JSON.stringify({
    jsonrpc: '2.0', id, method: name ? 'tools/call' : 'tools/list',
    params: name ? { name, arguments: args } : {},
  }));
  const results = run([server], requests.join('\n') + '\n').trim().split('\n').map(JSON.parse);
  assert.equal(results.length, calls.length);
  return results.map(({ id, result }, i) => {
    assert.equal(id, i);
    if (!calls[i][0]) return result.tools;
    const text = result.content[0].text;
    // JSON.parse accepts escaped lone surrogates that strict JSON readers reject.
    assert.ok(text.isWellFormed(), 'MCP returned an unpaired surrogate');
    assert.equal(!!result.isError, error, JSON.stringify(calls[i]) + ' ' + text.slice(0, 80));
    return text;
  });
}
const read = (input, source) => ['read_original_evidence', { input, source }];
function context(input) {
  const [text] = rpc([['analyze_test_log', { input }]]);
  assert.equal(run([cli, 'analyze', input, '--format', 'context']), text + '\n');
  assert.ok(text.length <= 22000);
  assert.ok(!text.includes(input));
  return text;
}
function roundTrip(input, sources, expected) {
  assert.deepEqual(rpc(sources.map(s => read(input, s))), expected);
  assert.equal(run([cli, 'evidence', input, '--source', JSON.stringify(sources[0])]), expected[0] + '\n');
}

test('public samples: default stdio and CLI context alone provide exact readable references', () => {
  for (const [input, first] of [[candidate, byte(239, 53)], [serial, line(44, 99)]]) {
    const text = context(input);
    const sources = refs(text);
    assert.deepEqual(sources[0], first);
    const bytes = readFileSync(input);
    const rows = bytes.toString().split('\n');
    const expected = [];
    for (const row of text.split('\n')) {
      if (!row.startsWith('| ') && !row.startsWith('- ')) continue;
      if (row.startsWith('| Code')) continue;
      const locations = [...row.matchAll(/(?:byte|line) (\d+)/g)];
      const examples = refs(row);
      assert.equal(examples.length, row.includes('| first: ') ? 2 : 1);
      for (const [i, source] of examples.entries()) {
        const at = Number(locations[i][1]);
        if (input === candidate) {
          const size = bytes.readUInt16LE(at) + 4;
          assert.deepEqual(source, byte(at, size));
          expected.push(hex(bytes.subarray(at, at + size)));
        } else {
          const raw = rows[at - 1];
          assert.deepEqual(source, line(rows.slice(0, at - 1).join('\n').length + 1, raw.length));
          expected.push(raw);
        }
      }
    }
    roundTrip(input, sources, expected);
    if (input === candidate) assert.match(text, /Displayed 35 of 46 anomaly groups; omitted 11/);
    else assert.match(text, /unclassified_row at line 26: .*source=/);
  }
  assert.deepEqual(refs(context(baseline)), []);
});

test('multibyte text and multiline CSV use decoded UTF-16 boundaries including internal CRLF only', t => {
  const dir = temporary(t);
  for (const [name, prefix, fail, bad] of [
    ['demo.log', '# μ🧪\r\n', 'test=电流🧪 status=FAIL', '未识别🧪'],
    ['demo.csv', 'test,status,message\r\n', '电流,FAIL,"μ🧪\r\n终"', '"坏🧪\r\n行",FAIL'],
  ]) {
    const input = path.join(dir, name);
    writeFileSync(input, '\uFEFF' + prefix + fail + '\r\n' + bad + '\r\n');
    const text = context(input);
    assert.ok(!text.includes(bad.split('\r')[0]));
    if (name.endsWith('.csv')) assert.match(text, /malformed_csv_row at line 4-5/);
    const sources = refs(text);
    assert.deepEqual(sources, [line(prefix.length, fail.length), line(prefix.length + fail.length + 2, bad.length)]);
    roundTrip(input, sources, [fail, bad]);
  }
});

test('context excerpts keep whole characters within 180 UTF-16 units and cite the entire row', t => {
  const input = path.join(temporary(t), 'synthetic🧪.log');
  const start = n => 'ERROR ' + 'x'.repeat(n);
  for (const [raw, expected] of [
    [start(173) + '🧪', start(173) + ' [excerpt]'],
    [start(172) + '🧪', start(172) + '🧪'],
    [start(172) + '🧪x', start(172) + '🧪 [excerpt]'],
    [start(174) + '🧪', start(174) + ' [excerpt]'],
    [(start(173) + '🧪').padEnd(65537, 'x') + '🧪', start(173) + ' [excerpt]'],
  ]) {
    writeFileSync(input, raw);
    const text = context(input);
    assert.ok(text.includes('File: synthetic🧪.log'));
    assert.ok(text.includes('; raw: ' + expected + ' |'));
    assert.deepEqual(refs(text), [line(0, raw.length)]);
    roundTrip(input, refs(text), [raw]);
  }
  assert.deepEqual(rpc([read(input, line(0, 65538)), read(input, line(65538, 1))], true),
    ['Invalid UTF-16 range', 'Invalid UTF-16 range']);
});

test('STDF diagnostics cite only actual bytes, including partial payloads and trailing headers', t => {
  const input = path.join(temporary(t), 'broken.stdf');
  const far = readFileSync(candidate).subarray(0, 6);
  for (const [suffix, reason] of [
    [[0xaa, 0xbb, 0xcc], /truncated_header at byte 6/],
    [[8, 0, 15, 10, 1, 2], /truncated_record at byte 6 .*partial: 6 of 12 bytes/],
    [[1, 0, 15, 10, 1], /malformed_record at byte 6/],
    [[3, 0, 5, 10, 1, 2, 3], /unparsed_record_tail at byte 6/],
  ]) {
    const tail = Buffer.from(suffix);
    writeFileSync(input, Buffer.concat([far, tail]));
    const text = context(input);
    assert.match(text, reason);
    assert.match(text, /missing_required_record .*not directly readable: no indexed span/);
    const sources = refs(text);
    assert.ok(sources.length > 0);
    for (const source of sources) assert.deepEqual(source, byte(6, tail.length));
    roundTrip(input, sources, sources.map(() => hex(tail)));
  }
  const [comparison] = rpc([['compare_test_runs', { baseline, candidate: input }]]);
  assert.match(comparison, /B candidate .*unparsed_record_tail at byte 6 .*source=/);
  assert.deepEqual(refs(comparison), [byte(6, 7)]);
});

test('comparisons bind diagnostics and first failures to the right run even with identical filenames', t => {
  const dir = temporary(t);
  const files = ['a', 'b'].map(side => {
    const folder = path.join(dir, side);
    mkdirSync(folder);
    const input = path.join(folder, 'same.log');
    writeFileSync(input, 'test=V status=FAIL device=' + side + '\r\nbad ' + side);
    return input;
  });
  const [summary] = rpc([['compare_test_runs', { baseline: files[0], candidate: files[1] }]]);
  assert.ok(summary.length <= 8000);
  assert.match(summary, /A baseline · same.log .*unclassified_row at line 2 source=/);
  assert.match(summary, /B candidate · same.log .*unclassified_row at line 2 source=/);
  assert.match(summary, /A line 1 source=.* \/ B line 1 source=/);
  assert.match(summary, /All deltas withheld/);
  const sources = refs(summary);
  assert.equal(sources.length, 4);
  assert.deepEqual(rpc(sources.map((s, i) => read(files[i % 2], s))),
    ['bad a', 'bad b', 'test=V status=FAIL device=a', 'test=V status=FAIL device=b']);
  const combined = run([cli, 'compare', ...files, '--format', 'context']);
  assert.match(combined, /^# TestTrace evidence context \(B candidate\)/);
  assert.ok(combined.endsWith(summary + '\n'));
  const md = run([cli, 'compare', ...files, '--format', 'md']);
  assert.deepEqual(refs(md.split('## Comparison (')[1]), sources);
  const [publicSummary] = rpc([['compare_test_runs', { baseline, candidate }]]);
  assert.match(publicSummary, /A ∅ \/ B byte 98 \(PTR\) source=/);
  assert.equal(refs(publicSummary).length, 6);
  const bytes = readFileSync(candidate);
  roundTrip(candidate, refs(publicSummary), refs(publicSummary).map(s => hex(bytes.subarray(s.offset, s.offset + s.length))));
});

test('tools/list describes both closed ranges and the server rejects invalid or ambiguous requests', t => {
  const [tools] = rpc([[null]]);
  const schema = tools.find(x => x.name === 'read_original_evidence').inputSchema;
  assert.deepEqual(schema.required, ['input', 'source']);
  assert.equal(schema.additionalProperties, false);
  for (const sample of [byte(0, 1), line(0, 1)]) {
    const variant = schema.properties.source.oneOf.find(v => v.properties.kind.const === sample.kind);
    assert.deepEqual(variant.required, Object.keys(sample));
    assert.equal(variant.additionalProperties, false);
    const [, start, size] = variant.required;
    assert.equal(variant.properties[start].type, 'integer');
    assert.equal(variant.properties[start].minimum, 0);
    assert.deepEqual(variant.properties[size], { type: 'integer', minimum: 1, maximum: 65539 });
    assert.ok(!('input' in variant.properties || 'path' in variant.properties));
  }
  const input = path.join(temporary(t), 'limits.log');
  const payload = '🧪' + 'x'.repeat(65540);
  writeFileSync(input, payload);
  const maximum = [byte(0, 65539), line(0, 65539)];
  roundTrip(input, maximum, [hex(Buffer.from(payload).subarray(0, 65539)), payload.slice(0, 65539)]);
  const invalid = [
    null, [], {}, { kind: 'line', line: 1 }, { kind: 'byte', offset: 0 },
    { ...byte(0, 1), charOffset: 0 }, { ...line(0, 2), length: 1 },
    { ...byte(0, 6), path: candidate }, { ...line(0, 2), input: serial },
    { ...line(0, 2), file: baseline }, { ...line(0, 2), run: 'A' },
    byte(Buffer.byteLength(payload) - 1, 2), line(payload.length - 1, 2),
    line(0, 1), line(1, 2), byte(0, 65540), line(0, 65540),
  ];
  for (const make of [line, byte]) {
    invalid.push(make(0, 0));
    for (const n of [-1, 1.5, '2', null, true, 2 ** 53]) invalid.push(make(n, 2), make(0, n));
  }
  rpc([...invalid.map(s => read(input, s)), read('relative.log', line(0, 2)),
    read(undefined, { ...byte(0, 6), input }), ['read_original_evidence', { input, source: byte(0, 6), offset: 1 }]], true);
  for (const s of invalid) assert.throws(() => originalEvidence(Buffer.from(payload), s));
  const flag = ['--source', JSON.stringify(byte(0, 1))];
  for (const args of [[...flag, ...flag], [...flag, '--length', '1'], ['--offset', '', '--length', '1'],
    ['--offset', '0', '--offset', '1', '--length', '1'], ['--source', JSON.stringify({ ...byte(0, 6), path: candidate })],
    ['--source', JSON.stringify(line(payload.length, 1))]]) {
    assert.equal(run([cli, 'evidence', input, ...args], undefined, 1), '');
  }
});

test('malformed source requests fail before stat or read, even on a missing path', async t => {
  const input = path.join(temporary(t), 'PATH_CANARY.log');
  const stat = t.mock.method(fs, 'stat');
  const readFile = t.mock.method(fs, 'readFile');
  const cases = [
    [byte(-1, 1), 'Invalid byte source'],
    [byte(0, { toString: 'ARG_CANARY' }), 'Invalid byte source'],
    [line(0, 0), 'Invalid line source'],
    [line(0, 65540), 'Evidence slice exceeds limit of 65539'],
    [{ ...line(0, 1), path: input }, 'Invalid line source'],
    [{ kind: 'ARG_CANARY' }, 'Unknown source reference'],
  ];
  for (const [source, message] of cases) {
    await assert.rejects(evidenceLocal(input, source), { message });
  }
  assert.equal(stat.mock.callCount(), 0);
  assert.equal(readFile.mock.callCount(), 0);
  assert.deepEqual(rpc(cases.map(([s]) => read(input, s)), true), cases.map(([, message]) => message));
});

test('CLI and MCP failures preserve categories without exposing paths or source arguments', t => {
  const input = path.join(temporary(t), 'PATH_CANARY.log');
  const errors = rpc([
    read(input, byte(0, 1)), read(input + '\0', line(0, 1)),
    ['analyze_test_log', { input }], ['compare_test_runs', { baseline, candidate: input }],
  ], true);
  for (const [i, error] of errors.entries()) {
    assert.match(error, i === 1 ? /invalid.*path/i : /ENOENT/);
    assert.ok(!error.includes(path.dirname(input)));
    assert.doesNotMatch(error, /CANARY/);
  }
  for (const [args, category] of [
    [['evidence', input, '--source', '{"kind":"ARG_CANARY",}'], /Invalid.*JSON/],
    [['evidence', input, '--source', 'ARG_CANARY'], /Invalid.*JSON/],
    [['evidence', input, '--source', '--help'], /testtrace evidence/],
    [['evidence', input, '--source', 'bad', '--ARG_CANARY'], /testtrace evidence/],
    [['evidence', input, '--offset', '0', '--length', '0'], /Invalid byte source/],
    [['evidence', input, '--source', JSON.stringify(line(0, 1))], /ENOENT/],
    [['analyze', input], /ENOENT/],
    [['analyze', serial, '--output', path.join(input, 'output')], /ENOENT/],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, category);
    assert.ok(!result.stderr.includes(path.dirname(input)));
    assert.doesNotMatch(result.stderr, /CANARY/);
  }
});

test('over-limit rows never become excerpts presented as readable sources', t => {
  const input = path.join(temporary(t), 'large.log');
  const fail = 'ERROR ' + 'x'.repeat(65534);
  const bad = 'x'.repeat(65539) + 'private-tail';
  writeFileSync(input, fail + '\r\n' + bad);
  const text = context(input);
  assert.match(text, /line 1 \[not directly readable: 65540 exceeds limit 65539\]/);
  assert.match(text, /\[excerpt\]/);
  assert.match(text, /unclassified_row at line 2: .*not directly readable/);
  assert.doesNotMatch(text, /private-tail/);
  assert.deepEqual(refs(text), []);
  const [summary] = rpc([['compare_test_runs', { baseline: input, candidate: input }]]);
  assert.deepEqual(refs(summary), []);
  assert.equal(summary.match(/not directly readable/g).length, 2);
  const exact = fail.slice(0, 65539);
  writeFileSync(input, exact);
  roundTrip(input, refs(context(input)), [exact]);
});

test('compact budgets keep complete references, coverage and exact omission counts', () => {
  const fake = 'source=' + JSON.stringify(byte(0, 6));
  const input = 'ERROR ' + fake + '\r\n' + 'bad row\r\n'.repeat(50);
  const run = analyze(input, { name: fake });
  for (const maxChars of [1000, 1100, 1499, 2100, 5000, 22000]) {
    const text = contextPack(run, { maxChars });
    assert.ok(text.length <= maxChars);
    assert.doesNotMatch(text, /source=\{"kind":"byte"/);
    const count = Number(text.match(/Displayed (\d+)/)[1]) + 50 - Number(text.match(/Diagnostics omitted (\d+)/)[1]);
    assert.equal(refs(text).length, count);
    assert.equal(text.match(/source=/g)?.length ?? 0, count);
  }
  const c = compareRuns(run, run);
  for (const maxChars of [256, 270, 300, 320, 500]) {
    const text = comparisonContext(c, { maxChars });
    assert.ok(text.length <= maxChars);
    assert.match(text, /Incomplete coverage\. All deltas withheld\./);
    assert.match(text, /Displayed 0 of 0 test comparisons; omitted 0/);
    assert.equal(refs(text).length + Number(text.match(/Diagnostic examples omitted (\d+)/)?.[1] ?? 0), 2);
  }
});
