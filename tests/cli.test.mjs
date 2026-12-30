import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
test('actual CLI analyze/compare/context/evidence and local MCP',async()=>{
 const input=path.resolve('public/demo-candidate.stdf'),base=path.resolve('public/demo-baseline.stdf'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'testtrace-'));try{const out=path.join(dir,'report.json');let r=spawnSync(process.execPath,['bin/testtrace.mjs','analyze',input,'--output',out],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);const parsed=JSON.parse(await fs.readFile(out));assert.equal(parsed.tests.length,28);
 r=spawnSync(process.execPath,['bin/testtrace.mjs','analyze',input,'--output',out],{encoding:'utf8'});assert.equal(r.status,1);
 r=spawnSync(process.execPath,['bin/testtrace.mjs','compare',base,input,'--format','md'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/Comparison/);
 r=spawnSync(process.execPath,['bin/testtrace.mjs','evidence',input,'--offset','0','--length','6'],{encoding:'utf8'});assert.match(r.stdout,/02 00 00 0a 02 04/);
 const req=[{jsonrpc:'2.0',id:1,method:'tools/list'},{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'analyze_test_log',arguments:{input}}},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_original_evidence',arguments:{input,source:{kind:'byte',offset:0,length:6}}}}];
 r=spawnSync(process.execPath,['bin/mcp.mjs'],{input:req.map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8'});assert.equal(r.status,0,r.stderr);let messages=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(messages[0].result.tools.length,3);assert.match(messages[1].result.content[0].text,/evidence context/);assert.match(messages[2].result.content[0].text,/02 00 00 0a 02 04/);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});

function invoke(command, args, input) {
  const r = spawnSync(process.execPath, ['bin/' + command + '.mjs', ...args], { encoding: 'utf8', input });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test('CLI and stdio MCP preserve both CSV runs and explain missing deltas in either direction', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testtrace-integrity-'));
  try {
    const baseline = path.join(dir, 'baseline.csv');
    const candidate = path.join(dir, 'candidate.csv');
    const prefix = 'test,status,result,unit,low,high\nV,PASS,2,V,0,5\n';
    const bad = 'V,FAIL,4,V,0';
    await fs.writeFile(baseline, prefix + 'V,FAIL,4,V,0,5');
    await fs.writeFile(candidate, prefix + bad);
    const compare = format => invoke('testtrace', ['compare', baseline, candidate, '--format', format]);
    const report = JSON.parse(compare('json'));
    assert.equal(report.baseline.tests.length, 2);
    assert.equal(report.candidate.tests.length, 1);
    assert.equal(report.candidate.complete, false);
    assert.equal(report.comparison.tests[0].medianDelta, null);
    assert.equal(report.comparison.sites[0].reportedFailRatioDelta, null);
    const source = report.candidate.diagnostics[0].source;
    const requests = [
      ['compare_test_runs', { baseline: candidate, candidate: baseline }],
      ['compare_test_runs', { baseline, candidate, output: 'full' }],
      ['read_original_evidence', { input: candidate, source }],
      ['analyze_test_log', { input: candidate }],
    ].map(([name, args], id) => JSON.stringify({
      jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args },
    }));
    const [summary, full, raw, context] = invoke('mcp', [], requests.join('\n') + '\n')
      .trim().split('\n').map(line => JSON.parse(line).result.content[0].text);
    assert.deepEqual(JSON.parse(full), report);
    assert.equal(raw, bad);
    assert.match(context, /parsed complete: false/);
    for (const text of [compare('md'), compare('context'), summary]) {
      assert.match(text, /malformed_csv_row at line 3/);
      assert.match(text, /All deltas withheld/);
      assert.match(text, /\| ∅ \| ∅ \| ∅ \|/);
      assert.doesNotMatch(text, /-0\.5|\| -1 \|/);
    }
    assert.equal(await fs.readFile(candidate, 'utf8'), prefix + bad);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('CLI Markdown and MCP summaries withhold serial improvements and retain diagnostic lines', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testtrace-serial-'));
  try {
    const baseline = path.join(dir, 'baseline.log');
    const candidate = path.join(dir, 'candidate.log');
    const pass = 'test=V status=PASS result=2 unit=V low=0 high=5';
    const fail = 'test=V status=FAIL result=4 unit=V low=0 high=5';
    await fs.writeFile(baseline, pass + '\n' + fail);
    const call = JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'compare_test_runs', arguments: { baseline, candidate } },
    });
    for (const [row, observed] of [
      [fail.replace('result=4', 'result =NaN'), '1/2/2'],
      ['test=V status=FAIL result=N/A', '1/2/2'],
      ['test=V status=FAIL result=1 unit=V/s', '1/2/2'],
      ['test=V status=FAIL result= "FAIL"', '1/2/2'],
      ['test=V result= "INVALID" status=FAIL', '1/2/2'],
      [pass.replace('status=', 'FAIL / status='), '0/1/1'],
      [pass + ' |high=1', '0/2/2'],
      [pass + ' |result=4', '0/2/2'],
      [pass.replace('PASS', 'PASS / FAIL'), '0/1/1'],
      [pass.replace('PASS', 'PASS |status=FAIL'), '0/1/1'],
      [pass, '0/2/2'],
    ]) {
      await fs.writeFile(candidate, pass + '\n' + row);
      const md = invoke('testtrace', ['compare', baseline, candidate, '--format', 'md']);
      const summary = JSON.parse(invoke('mcp', [], call + '\n')).result.content[0].text;
      for (const text of [md, summary]) {
        assert.ok(text.includes('| 1/2/2 | ' + observed + ' |'));
        if (row === pass) {
          assert.match(text, /\| -1 \| -0\.5 \| -1 V \|/);
        } else {
          assert.match(text, /malformed_text_row at line 2/);
          assert.match(text, /All deltas withheld/);
          assert.match(text, /\| ∅ \| ∅ \| ∅ \|/);
          assert.doesNotMatch(text, /-0\.5|\| -1 \|/);
        }
      }
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
