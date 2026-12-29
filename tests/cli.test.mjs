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
