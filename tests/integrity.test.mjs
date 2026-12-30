import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, compareRuns, comparisonContext, contextPack, markdown, originalEvidence } from '../src/core.mjs';
import { rowsFor } from '../src/rows.mjs';
import { fixture } from './fixture.mjs';

const header = 'test,status,result,unit,low,high\r\n';
const pass = 'V,PASS,2,V,0,5';
const fail = 'V,FAIL,4,V,0,5';
const csv = (...rows) => analyze(header + rows.join('\r\n'), { format: 'csv' });
const baseline = csv(pass, fail);
function withheld(g) {
  assert.equal(g.numericComparable, false);
  assert.equal(g.ratioComparable, false);
  assert.equal(g.reportedFailRatioDelta, null);
  assert.equal(g.medianDelta, null);
  assert.ok(g.numericReasons.length);
}

test('a lost execution blocks deltas in both directions and both scopes, even with equal remaining counts', () => {
  for (const [row, code] of [
    ['V,FAIL,4,V,0', 'malformed_csv_row'],
    ['V,FAIL,4,V,0,5,extra', 'malformed_csv_row'],
    ['V,,4,V,0,5', 'unrecognized_test_row'],
    ['V,"  ",4,V,0,5', 'unrecognized_test_row'],
    ['V,MAYBE,4,V,0,5', 'unrecognized_test_row'],
    [',FAIL,4,V,0,5', 'unrecognized_test_row'],
    [',,,,,', 'unclassified_row'],
  ]) {
    const b = csv(pass, row);
    assert.equal(b.complete, false, row);
    assert.equal(b.tests.length, 1);
    assert.equal(b.testGroups[0].numeric.median, null);
    assert.equal(b.diagnostics[0].code, code);
    assert.equal(originalEvidence(header + pass + '\r\n' + row, b.diagnostics[0].source), row);
    assert.equal(b.typeCounts.unclassified, 1);
    assert.equal(b.undecoded.unclassified, 1);
    for (const c of [compareRuns(baseline, b), compareRuns(b, baseline), compareRuns(baseline, csv(pass, row, pass))]) {
      assert.equal(c.counts.uncertain, 1);
      for (const g of [...c.tests, ...c.sites]) {
        withheld(g);
        assert.equal(g.state, 'run_context_uncertain');
        assert.equal(g.reportedFailDelta, null);
      }
      assert.equal(rowsFor('compare', b, c, false)[0].cells[2].text, '∅');
      for (const report of [comparisonContext(c), markdown(baseline, c)]) {
        assert.match(report, /parsed complete: false/);
        assert.ok(report.includes(code + ' at line 3'));
        assert.match(report, /All deltas withheld/);
        assert.match(report, /\| ∅ \| ∅ \| ∅ \|/);
        assert.doesNotMatch(report, /-0\.5|\| -1 \|/);
      }
    }
  }
});

test('CSV keeps exact multiline evidence and valid records after a bad row, including mixed severity', () => {
  const bad = '"电流🧪\r\nphase 2",FAIL';
  const bytes = Buffer.from('test,status,severity\r\nT,PASS,\r\n' + bad + '\r\nT,,WARN\r\nT,FAIL,ERROR');
  const r = analyze(bytes, { format: 'csv' });
  assert.equal(r.complete, false);
  assert.deepEqual(r.tests.map(q => q.outcome), ['pass', 'fail']);
  assert.deepEqual(r.messages.map(x => x.severity), ['WARN', 'ERROR']);
  assert.deepEqual(r.diagnostics.map(d => d.source.line), [3, 5]);
  assert.equal(r.index[1].endLine, 4);
  assert.equal(r.index[2].decoded, 'partial');
  assert.equal(r.tests[1].source.line, 6);
  for (const entry of r.index) assert.equal(originalEvidence(bytes, entry), entry.raw);
  assert.equal(originalEvidence(bytes, r.diagnostics[0].source), bad);
  assert.match(contextPack(r), /malformed_csv_row at line 3-4/);
});

test('finite decimal parsing, blank values and invalid bounds never yield subset medians', () => {
  for (const raw of ['NaN', '-Infinity', 'Infinity', '', '  ', '0x10', '3 volts', '1e999', '1e-999']) {
    const b = csv(pass, 'V,FAIL,' + raw + ',V,0,5');
    assert.equal(b.complete, true);
    assert.equal(b.tests[1].outcome, 'fail');
    assert.equal(b.tests[1].value, null);
    assert.equal(b.diagnostics[0].code, raw.trim() ? 'invalid_numeric_text' : 'missing_result');
    assert.equal(b.diagnostics[0].source.raw, b.tests[1].source.raw);
    assert.equal(b.testGroups[0].numeric.usableCount, 1);
    assert.equal(b.testGroups[0].numeric.median, null);
    const c = compareRuns(baseline, b);
    withheld(c.tests[0]);
    withheld(c.sites[0]);
    assert.match(comparisonContext(c), /Measurement coverage incomplete/);
  }
  for (const [limits, code] of [
    ['bad,5', 'invalid_low_limit'], ['0,Infinity', 'invalid_high_limit'],
    [',5', 'invalid_low_limit'], ['0,', 'invalid_high_limit'], ['6,5', 'inverted_limits'],
  ]) {
    const b = csv('V,FAIL,4,V,' + limits);
    assert.equal(b.tests[0].value, 4);
    assert.equal(b.tests[0].outcome, 'fail');
    assert.equal(b.diagnostics[0].code, code);
    assert.ok(!b.tests[0].reasons.some(x => /^numeric_/.test(x)));
    assert.equal(b.testGroups[0].numeric.limitsValid, false);
    withheld(compareRuns(b, b).tests[0]);
    assert.match(markdown(b, compareRuns(b, b)), /limits missing, invalid/);
  }
  const inverted = csv('V,FAIL,,,9,2');
  assert.deepEqual(inverted.diagnostics.map(d => d.code), ['missing_result', 'inverted_limits']);
});

test('measurement quality is local, with strict denominators and honest status-only ratios', () => {
  for (const b of [
    csv(pass), csv(pass, 'V,UNKNOWN,4,V,0,5'), csv(pass, 'V,SKIP,4,V,0,5'),
    csv(pass, 'V,PASS,4,A,0,5'), csv(pass, 'V,PASS,4,,0,5'), csv(pass, 'V,PASS,4,V,0,6'),
    csv('V,PASS,2,V,1,5', 'V,FAIL,4,V,1,5'),
  ]) withheld(compareRuns(baseline, b).tests[0]);
  const bySite = v => analyze(header.trim() + ',site\n' + pass + ',1\nV,FAIL,' + v + ',V,0,5,2\nX,PASS,1,V,0,5,1', { format: 'csv' });
  const c = compareRuns(bySite('4'), bySite('NaN'));
  withheld(c.tests.find(g => g.key === 'csv:V'));
  assert.equal(c.tests.find(g => g.key === 'csv:X').medianDelta, 0);
  assert.equal(c.sites.filter(g => g.numericComparable).length, 2);
  const flags = status => analyze('test,status\nV,' + status, { format: 'csv' });
  const only = compareRuns(flags('FAIL'), flags('PASS')).tests[0];
  assert.equal(only.reportedFailRatioDelta, -1);
  assert.equal(only.medianDelta, null);
  assert.equal(only.ratioComparable, true);
  assert.equal(only.numericComparable, false);
  const good = compareRuns(baseline, csv(pass, 'V,PASS,+2.0e0,V,0,5'));
  assert.equal(good.tests[0].medianDelta, -1);
  assert.equal(good.tests[0].reportedFailRatioDelta, -0.5);
  assert.match(comparisonContext(good), /-0\.5 \| -1 V/);
});

test('comments, empty lines and explicit messages preserve valid comparisons, ambiguous lines block them', () => {
  const valid = 'test=V status=FAIL result=4 low=0 high=5 unit=V';
  const a = analyze(valid);
  const b = analyze('# comment\r\n\r\n// comment\n[INFO] start\n' + valid);
  assert.equal(b.complete, true);
  assert.equal(b.tests.length, 1);
  assert.equal(compareRuns(a, b).tests[0].medianDelta, 0);
  const clean = csv('# notes', '', '// comment', pass, fail);
  assert.equal(clean.complete, true);
  assert.equal(compareRuns(baseline, clean).tests[0].medianDelta, 0);
  assert.equal(csv('#T,FAIL,4,V,0,5').tests[0].outcome, 'fail');
  const messages = analyze('test,status,severity,message\n,,INFO,start\nV,FAIL,,', { format: 'csv' });
  assert.equal(messages.complete, true);
  assert.equal(messages.tests.length, 1);
  for (const row of ['[ERROR] test=V status=', 'test=V', 'status=FAIL', 'test= status=', 'V FAIL 4', 'test=V status=FAIL status=PASS', 'test=V status="FAIL"extra']) {
    const r = analyze(valid + '\r' + row + '\r' + valid);
    assert.equal(r.complete, false, row);
    assert.equal(r.tests.length, 2);
    assert.equal(r.diagnostics[0].source.raw, row);
    assert.equal(r.tests[1].source.line, 3);
  }
  for (const row of [valid.replace('4', ''), valid.replace('4', 'NaN'), valid.replace('0', 'bad'), valid.replace('5', '""')]) {
    const r = analyze(row);
    assert.equal(r.tests[0].outcome, 'fail');
    assert.equal(r.diagnostics.length, 1);
    withheld(compareRuns(a, r).tests[0]);
  }
});

test('PTR nonfinite measurements and invalid defaults block only affected groups in both byte orders', () => {
  for (const little of [true, false]) {
    const { bytes } = fixture({ little });
    const a = analyze(bytes);
    const q = a.tests[0];
    const lowOffset = q.source.offset + 16 + 1 + q.testName.length + 1 + 4;
    for (const [offset, value, code] of [
      [q.source.offset + 12, NaN, 'nonfinite_result'],
      [lowOffset, Infinity, 'invalid_low_limit'],
      [lowOffset + 4, -Infinity, 'invalid_high_limit'],
      [lowOffset, 2, 'inverted_limits'],
    ]) {
      const copy = Buffer.from(bytes);
      copy[little ? 'writeFloatLE' : 'writeFloatBE'](value, offset);
      const b = analyze(copy);
      assert.equal(b.diagnostics[0].code, code);
      assert.equal(b.diagnostics[0].source.offset, q.source.offset);
      assert.equal(b.tests.length, a.tests.length);
      const c = compareRuns(a, b);
      assert.equal(c.counts.numericComparable, 5);
      withheld(c.tests.find(g => g.key === q.key));
      withheld(compareRuns(b, b).tests.find(g => g.key === q.key));
    }
  }
});

test('one-sided observations and extreme finite measurements cannot imply a valid median delta', () => {
  const oneSide = analyze('test=V status=PASS result=3 high=2 unit=V');
  assert.deepEqual(oneSide.tests[0].reasons, ['numeric_above_limit']);
  withheld(compareRuns(oneSide, oneSide).tests[0]);
  const extreme = sign => {
    const row = 'V,PASS,' + sign + '1e308,V,-1e308,1e308';
    return csv(row, row);
  };
  const c = compareRuns(extreme('-'), extreme('+'));
  assert.equal(c.tests[0].candidate.numeric.median, 1e308);
  assert.equal(c.tests[0].medianDelta, null);
  assert.equal(c.tests[0].numericComparable, false);
  assert.match(comparisonContext(c), /outside finite range/);
  const max = 'V,PASS,' + Number.MAX_VALUE + ',V,0,' + Number.MAX_VALUE;
  const atMax = csv(max, max);
  assert.equal(atMax.testGroups[0].numeric.median, Number.MAX_VALUE);
  assert.equal(compareRuns(atMax, atMax).tests[0].medianDelta, 0);
});

test('bounded context reports omissions, preserving incomplete coverage before comparison rows', () => {
  const b = csv(pass, ...Array(40).fill('V,FAIL,4,V,0'));
  const c = compareRuns(baseline, b);
  const summary = comparisonContext(c, { maxRows: 0 });
  assert.match(summary, /All deltas withheld/);
  assert.match(summary, /Displayed 0 of 1 test comparisons/);
  const pack = contextPack(b, { maxChars: 1400 });
  assert.ok(pack.length <= 1400);
  assert.match(pack, /Incomplete coverage/);
  assert.match(pack, /Diagnostics omitted [1-9]/);
  const small = comparisonContext(c, { maxChars: 500 });
  assert.ok(small.length <= 500);
  assert.match(small, /All deltas withheld/);
});

const serialPass = 'test=V status=PASS result=2 unit=V low=0 high=5';
const serialFail = 'test=V status=FAIL result=4 unit=V low=0 high=5';
function noRunDeltas(a, b) {
  for (const c of [compareRuns(a, b), compareRuns(b, a)]) {
    assert.equal(c.counts.numericComparable, 0);
    assert.equal(c.counts.ratioComparable, 0);
    assert.match(comparisonContext(c), /All deltas withheld/);
    for (const g of [...c.tests, ...c.sites]) {
      assert.equal(g.reportedFailDelta, null);
      if (g.baseline && g.candidate) withheld(g);
    }
  }
}

test('malformed measurement assignments preserve explicit serial flags and evidence', () => {
  for (const field of ['result =NaN', 'result= NaN', 'result = 4', 'result=2 result=4', 'result="4"x']) {
    const raw = serialFail.replace('result=4', field);
    const r = analyze(raw);
    assert.equal(r.complete, false);
    assert.equal(r.summary.counts.fail, 1, raw);
    assert.equal(r.tests[0].resultUsable, false);
    assert.equal(r.index[0].decoded, 'partial');
    const flag = r.anomalies.find(x => x.code === 'test_fail');
    assert.equal(flag.testId, r.tests[0].id);
    for (const x of [flag, r.tests[0], r.diagnostics.find(d => d.affectsCompleteness)]) {
      assert.equal(originalEvidence(raw, x.source), raw);
    }
    noRunDeltas(analyze(serialPass), r);
  }
  for (const field of ['low =3', 'high=5 high=1', 'unit =V']) {
    const r = analyze(serialPass.replace(/low=0 high=5/, field));
    assert.equal(r.complete, false);
    assert.equal(r.summary.counts.pass, 1);
    assert.ok(!r.anomalies.some(x => x.code.startsWith('numeric_')));
  }
});

test('unquoted N/A and compound units preserve the independent failure as partial evidence', () => {
  const clean = analyze(serialPass);
  for (const [raw, expectedValue] of [
    ['test=V status=FAIL result=N/A', null],
    ['test=V status=FAIL result= N/A', null],
    ['result = N / A test=V status=FAIL', null],
    ['test=V status=FAIL result=1 unit=V/s', 1],
    ['test=V unit=V/s result=1 high=0 status=FAIL', 1],
    ['test=V status=FAIL result=1 unit= mV/ms', 1],
  ]) {
    const input = '# synthetic\r\n' + raw;
    const run = analyze(input);
    assert.equal(run.complete, false, raw);
    assert.equal(run.index[1].decoded, 'partial', raw);
    assert.equal(run.tests.length, 1);
    const q = run.tests[0];
    assert.equal(q.outcome, 'fail');
    assert.equal(q.value, expectedValue);
    assert.equal(q.unit, null);
    assert.deepEqual(run.anomalies.map(e => e.code),
      expectedValue === null ? ['test_fail', 'invalid_numeric_text'] : ['test_fail']);
    const diagnostic = run.diagnostics.find(d => d.affectsCompleteness);
    assert.equal(diagnostic.code, 'malformed_text_row');
    for (const item of [q, run.anomalies[0], diagnostic]) {
      assert.equal(item.source.line, 2);
      assert.equal(originalEvidence(input, item.source), raw);
    }
    noRunDeltas(clean, run);
  }
  const quoted = analyze('test=V status=FAIL result="N/A" unit="V/s"');
  assert.equal(quoted.complete, true);
  assert.equal(quoted.tests[0].unit, 'V/s');
});

test('slash recovery never absorbs a stray outcome or a repeated assignment', () => {
  for (const tail of [
    'result=N/PASS', 'result=N/A/FAIL', 'result=N/A / status=PASS',
    'result=1 unit=V/failed', 'unit=V/s/PASS', 'unit=V/s/status=FAIL',
    'unit=V/s|STATUS=PASS', 'unit=V/s test=V', 'result=N/A trailing',
  ]) {
    const raw = 'test=V status=FAIL ' + tail;
    const run = analyze(raw);
    assert.equal(run.complete, false, raw);
    assert.equal(run.tests.length, 0, raw);
    assert.equal(run.anomalies.length, 0, raw);
    assert.equal(originalEvidence(raw, run.diagnostics[0].source), raw);
  }
});

test('serial status conflicts never become PASS or FAIL, quoted fields remain independent', () => {
  const a = analyze(serialPass + '\n' + serialFail);
  for (const status of [
    'PASS / FAIL', 'PASS |status=FAIL', 'FAIL | STATUS=PASS', '"PASS" /failed', 'PASS FAIL',
    'PASS device=d|status=FAIL', 'PASS site=1|status =FAIL', 'PASS result=2|status=FAIL',
  ]) {
    const row = '[ERROR] ' + serialPass.replace('PASS', status);
    const input = serialPass + '\n' + row + '\n' + serialPass;
    const r = analyze(input);
    assert.equal(r.complete, false, status);
    assert.deepEqual(r.tests.map(x => x.source.line), [1, 3]);
    assert.deepEqual(r.anomalies.map(x => x.code), ['serial_error']);
    assert.equal(r.diagnostics[0].affectsCompleteness, true);
    assert.equal(originalEvidence(input, r.diagnostics[0].source), row);
    noRunDeltas(a, r);
  }
  const good = analyze(serialPass + '\n' + serialPass + ' device="d|status=FAIL" message="PASS / FAIL |status=FAIL"');
  assert.equal(good.complete, true);
  const g = compareRuns(a, good).tests[0];
  assert.equal(g.reportedFailRatioDelta, -0.5);
  assert.equal(g.medianDelta, -1);
});

test('unexpected PIR tails can hide a failing PTR in either byte order', () => {
  for (const little of [true, false]) {
    const { bytes } = fixture({ little });
    const clean = analyze(bytes);
    const ptr = clean.tests[0].source;
    const pir = clean.index[ptr.index - 1];
    const fail = Buffer.from(bytes.subarray(ptr.offset, ptr.offset + ptr.length));
    fail[10] = 128;
    const baselineBytes = Buffer.from(bytes);
    fail.copy(baselineBytes, ptr.offset);
    const baselineRun = analyze(baselineBytes);
    assert.equal(baselineRun.summary.counts.fail, 1);
    // Keep a valid PTR after the hidden one so even execution counts and defaults agree.
    const changed = Buffer.concat([bytes.subarray(0, ptr.offset), fail, bytes.subarray(ptr.offset)]);
    changed[little ? 'writeUInt16LE' : 'writeUInt16BE'](pir.payloadLength + fail.length, pir.offset);
    const r = analyze(changed);
    assert.equal(r.complete, false);
    assert.equal(r.tests.length, baselineRun.tests.length);
    assert.equal(r.summary.counts.fail, 0);
    const d = r.diagnostics.find(x => x.code === 'unparsed_record_tail');
    assert.equal(d.affectsCompleteness, true);
    assert.equal(d.remaining, fail.length);
    assert.equal(d.source.offset, pir.offset);
    assert.equal(r.index[d.source.index].decoded, 'partial');
    assert.equal(originalEvidence(changed, d.source), changed.subarray(pir.offset, ptr.offset + fail.length).toString('hex').match(/../g).join(' '));
    noRunDeltas(baselineRun, r);
  }
});

test('excess bytes after complete PTR, PRR and DTR fields invalidate both comparison scopes', () => {
  for (const little of [true, false]) {
    const { bytes } = fixture({ little });
    const a = analyze(bytes);
    // Finish every remaining optional field before appending the unexpected byte.
    for (const [type, padding] of [['PTR', 11], ['PRR', 1], ['DTR', 0]]) {
      const rec = a.index.find(x => x.type === type);
      const end = rec.offset + rec.length;
      const changed = Buffer.concat([bytes.subarray(0, end), Buffer.alloc(padding), Buffer.of(0xab), bytes.subarray(end)]);
      changed[little ? 'writeUInt16LE' : 'writeUInt16BE'](rec.payloadLength + padding + 1, rec.offset);
      const b = analyze(changed);
      assert.equal(b.complete, false, type);
      assert.deepEqual(b.summary.counts, a.summary.counts);
      const [d] = b.diagnostics;
      assert.equal(d.code, 'unparsed_record_tail');
      assert.equal(d.remaining, 1);
      assert.equal(d.source.record, type);
      assert.equal(d.source.length, rec.length + padding + 1);
      assert.match(originalEvidence(changed, d.source), / ab$/);
      noRunDeltas(a, b);
    }
  }
});

test('truncated STDF header evidence includes every remaining byte', () => {
  for (const little of [true, false]) {
    const { bytes } = fixture({ little });
    for (const n of [1, 2, 3]) {
      const input = Buffer.concat([bytes, Buffer.from([0xaa, 0xbb, 0xcc]).subarray(0, n)]);
      const r = analyze(input);
      const d = r.diagnostics.find(x => x.code === 'truncated_header');
      assert.equal(r.complete, false);
      assert.equal(d.source.offset, bytes.length);
      assert.equal(d.source.length, n);
      assert.equal(originalEvidence(input, d.source), 'aa bb cc'.slice(0, 3 * n - 1));
    }
  }
});

test('lossy decimal values and bounds cannot silently become comparable', () => {
  for (const [low, high] of [
    ['1.0000000000000001', '1'], ['9007199254740993', '9007199254740992'],
    ['-1', '-1.0000000000000001'], ['10000000000000001e-16', '1'],
  ]) {
    for (const run of [csv('V,FAIL,1,V,' + low + ',' + high), analyze('test=V status=FAIL result=1 unit=V low=' + low + ' high=' + high)]) {
      assert.equal(run.summary.counts.fail, 1);
      assert.ok(run.diagnostics.length);
      assert.equal(run.testGroups[0].numeric.limitsValid, false);
      assert.equal(run.testGroups[0].numeric.median, null);
      withheld(compareRuns(run, run).tests[0]);
      withheld(compareRuns(run, run).sites[0]);
    }
  }
  const bad = csv('V,FAIL,2.0000000000000001,V,0,5');
  assert.equal(bad.tests[0].resultUsable, false);
  withheld(compareRuns(bad, bad).tests[0]);
  for (const high of ['9007199254740992', '9007199254741000', '1000000000000000100', '9007199254741000e0']) {
    const unsafe = csv('V,PASS,1,V,0,' + high);
    assert.equal(unsafe.tests[0].high, null);
    withheld(compareRuns(unsafe, unsafe).tests[0]);
  }
  const safe = csv('V,PASS,1,V,0,9007199254740991');
  assert.equal(compareRuns(safe, safe).tests[0].medianDelta, 0);
  const good = csv('V,FAIL,+000.0200000000000000000e+2,V,-.0,50.e-1');
  assert.equal(compareRuns(good, csv(fail)).tests[0].medianDelta, 2);
});

test('minimum context budget reserves coverage and accurate omissions before escaped names', () => {
  for (const name of ['a'.repeat(250), '&'.repeat(210), '<|>🧪'.repeat(2000)]) {
    const r = analyze(serialFail + '\n' + 'bad row\n'.repeat(40), { name });
    const pack = contextPack(r, { maxChars: 1000 });
    assert.ok(pack.length <= 1000);
    assert.match(pack, /parsed complete: false/);
    assert.match(pack, /Incomplete coverage/);
    assert.match(pack, /Displayed 0 of 1 anomaly groups; omitted 1\./);
    const shown = pack.match(/^- unclassified_row /gm)?.length ?? 0;
    assert.ok(pack.includes('Diagnostics omitted ' + (40 - shown) + '.'));
    const summary = comparisonContext(compareRuns(r, r), { maxChars: 1000 });
    assert.ok(summary.length <= 1000);
    assert.match(summary, /Incomplete coverage\. All deltas withheld/);
    assert.match(summary, /Displayed 0 of 1 test comparisons; omitted 1\./);
  }
});

test('serial measurements own their values even when a misplaced space precedes a quoted outcome', () => {
  for (const word of ['FAIL', 'INVALID', 'PASS', 'UNKNOWN', 'NOT_EXECUTED']) {
    for (const line of [
      'test=V status=FAIL result= "' + word + '"',
      'test=V result= "' + word + '" status=FAIL',
      'result= "' + word + '" status=FAIL test=V',
    ]) {
      const run = analyze(line);
      assert.equal(run.complete, false, line);
      assert.equal(run.tests.length, 1);
      assert.equal(run.tests[0].outcome, 'fail');
      assert.equal(run.tests[0].resultUsable, false);
      assert.deepEqual(run.anomalies.map(e => e.code), ['test_fail', 'invalid_numeric_text']);
      assert.equal(originalEvidence(line, run.anomalies[0].source), line);
      assert.equal(run.index[0].decoded, 'partial');
      noRunDeltas(analyze(serialPass), run);
    }
  }
  const scoped = analyze('test="FAIL" message="status=FAIL |result=4" status=PASS result="INVALID"');
  assert.equal(scoped.complete, true);
  assert.equal(scoped.tests[0].outcome, 'pass');
  assert.equal(scoped.tests[0].value, null);
});

test('stray outcomes before and after status cannot override or confirm it', () => {
  const a = analyze(serialPass);
  for (const word of ['FAIL', 'PASS', 'failed', 'INVALID', 'TIMEOUT', 'NOT_EXECUTED']) {
    for (const row of [
      serialPass.replace('status=', word + ' / status='),
      word + ' | ' + serialPass,
      serialPass + ' / ' + word,
      serialPass.replace('unit=V', 'unit=V|' + word),
      serialPass.replace('test=V', 'test=V/' + word),
    ]) {
      const input = serialPass + '\n' + row;
      const run = analyze(input);
      assert.equal(run.complete, false, row);
      assert.deepEqual(run.tests.map(q => q.source.line), [1]);
      assert.equal(originalEvidence(input, run.diagnostics[0].source), row);
      noRunDeltas(a, run);
    }
  }
});

test('all recognized serial assignments are unique across whitespace and malformed separators', () => {
  const full = serialPass + ' device=d head=1 site=1 timestamp=t severity=INFO message="ok"';
  const clean = analyze(full);
  assert.equal(clean.complete, true);
  for (const key of ['test','status','device','head','site','timestamp','severity','message','result','unit','low','high']) {
    const measurement = ['result', 'unit', 'low', 'high'].includes(key);
    for (const delimiter of [' ', ' |', '|', ' ; ', ',']) {
      const raw = full + delimiter + key.toUpperCase() + '=1';
      const run = analyze(raw);
      assert.equal(run.complete, false, raw);
      assert.equal(run.tests.length, measurement ? 1 : 0);
      if (measurement) {
        assert.equal(run.tests[0][key === 'result' ? 'value' : key], null);
        assert.ok(!run.anomalies.some(e => e.code.startsWith('numeric_')));
      }
      noRunDeltas(clean, run);
    }
  }
  for (const suffix of [' |high=1', ' |result=4', '|high=1', '|result=4']) {
    const b = analyze(serialPass + suffix);
    const a = analyze(serialFail);
    assert.equal(b.complete, false);
    noRunDeltas(a, b);
    for (const c of [compareRuns(a,b), compareRuns(b,a)]) {
      assert.equal(rowsFor('compare', b, c, false)[0].cells[2].text, '∅');
      for (const report of [comparisonContext(c), markdown(b,c)]) {
        assert.match(report, /malformed_text_row at line 1/);
        assert.match(report, /\| ∅ \| ∅ \| ∅ \|/);
      }
    }
  }
  for (const raw of ['[ERROR] ' + full, '2026-12-29T12:00:00Z [INFO] ' + serialPass + ' timestamp=t',
                     serialPass + ' unsupported=FAIL', serialPass + ' trailing']) {
    assert.equal(analyze(raw).complete, false, raw);
  }
});

test('a second FAR retains the declared span and cannot hide a failure behind comparable counts', () => {
  for (const little of [true, false]) {
    const { bytes } = fixture({ little });
    const ptr = analyze(bytes).tests[0].source;
    assert.deepEqual([ptr.offset, ptr.length], [98, 51]);
    const failing = Buffer.from(bytes.subarray(98, 149));
    failing[10] = 128;
    const a = analyze(Buffer.concat([bytes.subarray(0,98), failing, bytes.subarray(149)]));
    assert.equal(a.summary.counts.fail, 1);
    for (const payload of [Buffer.alloc(0), failing]) {
      const far = Buffer.from(bytes.subarray(0,6));
      far[little ? 'writeUInt16LE' : 'writeUInt16BE'](2 + payload.length);
      const span = Buffer.concat([far, payload]);
      const input = Buffer.concat([bytes.subarray(0,98), span, bytes.subarray(98)]);
      const b = analyze(input);
      assert.equal(b.complete, false);
      assert.equal(b.summary.counts.fail, 0);
      assert.equal(b.tests.length, a.tests.length);
      assert.equal(b.tests[0].source.offset, 98 + span.length);
      const d = b.diagnostics.find(d => d.code === 'duplicate_far');
      assert.equal(d.affectsCompleteness, true);
      assert.equal(d.source.offset, 98);
      assert.equal(d.source.length, span.length);
      assert.notEqual(b.index[d.source.index].decoded, true);
      assert.equal(originalEvidence(input, d.source), span.toString('hex').match(/../g).join(' '));
      noRunDeltas(a, b);
      for (const c of [compareRuns(a,b), compareRuns(b,a)]) {
        for (const report of [comparisonContext(c), markdown(a,c)]) {
          assert.match(report, /duplicate_far at byte 98 \(FAR\)/);
          assert.match(report, /All deltas withheld/);
          assert.match(report, /\| ∅ \| ∅ \| ∅ \|/);
        }
      }
    }
  }
});

test('scientific digits beyond comparison precision invalidate results and bounds in text and CSV', () => {
  for (const parse of [
    (v,low,high) => analyze('test=V status=FAIL result=' + v + ' unit=V low=' + low + ' high=' + high),
    (v,low,high) => csv(['V','FAIL',v,'V',low,high].join(',')),
  ]) {
    const a = parse('1e18','0','2e18');
    assert.equal(a.testGroups[0].numeric.median, 1e18);
    for (const v of ['1.0000000000000001e18','10000000000000001e2','-1.0000000000000001E+18']) {
      for (const b of [parse(v,'0','2e18'), parse('1e18',v,'2e18'), parse('1e18','0',v)]) {
        assert.equal(b.summary.counts.fail, 1);
        assert.equal(b.testGroups[0].numeric.median, null);
        assert.ok(b.diagnostics.length);
        for (const c of [compareRuns(a,b), compareRuns(b,a), compareRuns(b,b)]) {
          for (const g of [...c.tests, ...c.sites]) withheld(g);
          assert.doesNotMatch(comparisonContext(c), /128 V/);
        }
      }
    }
  }
});

test('large rounded decimal arithmetic cannot turn different measurements into exact deltas', () => {
  const row = v => 'V,PASS,' + v + ',V,0,2e18';
  const a = csv(row('1e18'));
  const b = csv(row('1.00000000000001e18'));
  const mixed = csv(row('1e18'),row('1.00000000000001e18'));
  assert.equal(mixed.testGroups[0].numeric.median, null);
  for (const c of [compareRuns(a,b), compareRuns(b,a), compareRuns(mixed,mixed)]) {
    for (const g of [...c.tests, ...c.sites]) {
      assert.equal(g.medianDelta, null);
      assert.equal(g.numericComparable, false);
      assert.match(g.numericReasons.join(' '), /precision/);
    }
    assert.doesNotMatch(comparisonContext(c), /9984 V/);
  }
});

test('small comparison budgets preserve the entire warning and omission count or reject invalid options', () => {
  const c = compareRuns(analyze(serialPass), analyze(serialPass + ' |result=4'));
  for (const maxChars of [256, 257, 300, 500]) {
    const out = comparisonContext(c, { maxChars });
    assert.ok(out.length <= maxChars);
    assert.match(out, /Incomplete coverage\. All deltas withheld\./);
    assert.match(out, /B malformed_text_row at line 1/);
    assert.match(out, /Displayed 0 of 1 test comparisons; omitted 1\./);
  }
  for (const maxChars of [-1, 0, 1, 255, 256.5, NaN, Infinity, 2_000_001]) {
    assert.throws(() => comparisonContext(c, { maxChars }), /budget/);
  }
  for (const maxRows of [-1, 1.5, NaN, Infinity, 150001]) {
    assert.throws(() => comparisonContext(c, { maxRows }), /budget/);
  }
});

test('an invalid numeric result and a supplied blank unit each have a diagnostic', () => {
  for (const run of [csv('V,FAIL,NaN,,0,5'), analyze('test=V status=FAIL result=NaN unit=""')]) {
    assert.equal(run.complete, true);
    assert.deepEqual(run.diagnostics.map(d => d.code), ['invalid_numeric_text', 'blank_unit']);
    assert.deepEqual(run.diagnostics[1].source, run.tests[0].source);
    withheld(compareRuns(run, run).tests[0]);
  }
});

test('blank units have local diagnostics and never supply measurement comparisons', () => {
  for (const run of [
    csv('V,FAIL,7,,0,5'), csv('V,FAIL,7,   ,0,5'),
    analyze('test=V status=FAIL result=7 unit="" low=0 high=5'),
    analyze('test=V status=FAIL result=7 unit= low=0 high=5'),
    ...[true,false].map(little => {
      const { bytes } = fixture({ little });
      const first = analyze(bytes).tests[0].source;
      bytes[first.offset + first.length - 1] = 32;
      return analyze(bytes);
    }),
  ]) {
    assert.equal(run.complete, true);
    const q = run.tests[0];
    assert.equal(q.unit, null);
    assert.equal(run.diagnostics[0].code, 'blank_unit');
    assert.equal(run.diagnostics[0].testId, q.id);
    assert.deepEqual(run.diagnostics[0].source, q.source);
    assert.ok(!q.reasons.some(code => code.startsWith('numeric_')));
    const group = compareRuns(run,run).tests.find(g => g.key === q.key);
    assert.equal(group.baseline.numeric.unitMissing, true);
    assert.deepEqual(group.baseline.numeric.units, []);
    withheld(group);
  }
});
