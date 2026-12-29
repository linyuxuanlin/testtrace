import test from 'node:test';import assert from 'node:assert/strict';import {analyze,compareRuns,contextPack,originalEvidence,markdown} from '../src/core.mjs';import {fixture,textFixture} from './fixture.mjs';
function key(x){return JSON.stringify([x.code,x.partId??null,x.testKey??null])}
test('actual STDF little and big endian; all injected evidence found exactly',()=>{
 for(const little of [true,false]){
 const f=fixture({little,candidate:true}),r=analyze(f.bytes,{format:'stdf',name:'synthetic.stdf'});assert.equal(r.metadata.byteOrder,little?'little':'big');assert.equal(r.tests.length,28);assert.equal(r.parts.length,28);assert.equal(r.summary.completedAttempts,28);assert.equal(r.diagnostics.length,0);
 assert.deepEqual(r.anomalies.map(key).sort(),f.expected.map(key).sort());assert.ok(r.anomalies.length>=20);assert.ok(r.tests.every(t=>t.partId));assert.equal(r.tests[0].unit,'V');assert.equal(r.tests[7].unit,'V');assert.equal(r.tests[7].high,1);assert.match(originalEvidence(f.bytes,r.tests[0].source),/^/);
 assert.equal(r.summary.counts.fail,25);assert.equal(r.summary.counts.unknown,2);assert.equal(r.summary.counts.not_executed,1);assert.equal(r.parts[0].partId,'DEMO-01');assert.equal(r.parts[1].partId,'DEMO-02');
 }
});
test('baseline clean, candidate compare evidence and numeric scope',()=>{
 const a=analyze(fixture().bytes,{format:'stdf',name:'baseline'}),b=analyze(fixture({candidate:true}).bytes,{format:'stdf',name:'candidate'}),c=compareRuns(a,b);
 assert.equal(a.anomalies.length,0);assert.equal(c.counts.matched,6);assert.equal(c.sites.length,12);assert.ok(c.tests.every(x=>x.reportedFailDelta>0));assert.ok(c.tests.some(x=>x.numericComparable));assert.ok(c.tests.every(x=>x.baseline.first&&x.candidate.last));assert.match(markdown(b,c),/Comparison/);
});
test('truncation, CPU mismatch, invalid length and unsupported version do not fabricate',()=>{
 const bytes=fixture().bytes;assert.throws(()=>analyze(bytes.slice(0,5),{format:'stdf'}),/Truncated FAR/);
 const tmp=Buffer.from(bytes);tmp[4]=0;assert.throws(()=>analyze(tmp,{format:'stdf'}),/CPU_TYPE/);
 tmp[4]=1;assert.throws(()=>analyze(tmp,{format:'stdf'}),/length/);
 tmp[4]=2;tmp[5]=3;assert.throws(()=>analyze(tmp,{format:'stdf'}),/version/);
 const trunc=analyze(bytes.slice(0,-2),{format:'stdf'});assert.equal(trunc.complete,false);assert.ok(trunc.diagnostics.some(x=>x.code==='truncated_record'));
 const malicious=Buffer.from(bytes);malicious.writeUInt16LE(65535,6);const r=analyze(malicious,{format:'stdf'});assert.equal(r.complete,false);assert.equal(r.tests.length,0);assert.equal(r.diagnostics[0].code,'truncated_record');
});
test('serial explicit anomalies exact; unstructured words do not fabricate failures',()=>{
 const f=textFixture(),r=analyze(f.text,{format:'text',name:'synthetic.log'});
 assert.equal(r.tests.length,24);assert.ok(r.undecoded.unclassified>=1);assert.deepEqual(r.anomalies.map(a=>[a.code,a.partId].join('|')).sort(),f.expected.map(a=>[a.code,a.partId].join('|')).sort());
 assert.equal(originalEvidence(f.text,r.tests[0].source),r.tests[0].source.raw);
 const pack=contextPack(r,{maxGroups:2,maxChars:4000});assert.ok(pack.includes('Displayed 2 of'));assert.ok(pack.includes('omitted'));assert.ok(pack.length<=4000);assert.match(pack,/Representative observations/);assert.match(pack,/value 1.2 V/);const tiny=contextPack(r,{maxGroups:2,maxChars:1000});assert.match(tiny,/omitted/);assert.ok(tiny.length<=1000);
});
test('CSV quoting, multiline, exact field status, malformed/unknown preserved',()=>{
 const csv='device,test,status,result,low,high,unit,message\r\nD1,"Test, A",FAIL,1.5,0,1,V,"line one\nline two"\r\nD2,"Test, A",PASS,0.5,0,1,V,ok\r\nD3,T,maybe,0,0,1,V,unknown';
 const r=analyze(csv,{format:'csv'});assert.equal(r.tests.length,2);assert.equal(r.tests[0].testName,'Test, A');assert.equal(r.tests[0].source.line,2);assert.equal(r.tests[0].source.endLine,3);assert.equal(r.diagnostics.length,1);assert.ok(originalEvidence(csv,r.tests[0].source).includes('line two'));
 assert.throws(()=>analyze('a,b\n"broken,b',{format:'csv'}),/Unclosed/);assert.throws(()=>analyze('foo,bar\na,b',{format:'csv'}),/needs test\/status/);
});
test('two runs with changed units or limits, missing groups and differing labels handled',()=>{
 const a=analyze('test,status,result,low,high,unit\nT,PASS,1,0,2,V\nGone,FAIL,3,0,2,V',{format:'csv'}),b=analyze('test,status,result,low,high,unit\nT,FAIL,3,0,3,A\nNew,PASS,1,0,2,V',{format:'csv'}),r=compareRuns(a,b);
 const t=r.tests.find(x=>x.key==='csv:T');assert.equal(t.numericComparable,false);assert.equal(t.medianDelta,null);assert.ok(t.numericReasons.some(x=>/Units/.test(x)));assert.equal(r.counts.missing,1);assert.equal(r.counts.new,1);
});
test('FTR prefix uses reported flags, vendor record remains indexed, no fabricated vector detail',()=>{
 const base=fixture().bytes,r0=analyze(base,{format:'stdf'}),pir=r0.index.find(r=>r.type==='PIR'),at=pir.offset+pir.length;
 const ftr=Buffer.alloc(11);ftr.writeUInt16LE(7,0);ftr[2]=15;ftr[3]=20;ftr.writeUInt32LE(9001,4);ftr[8]=1;ftr[9]=1;ftr[10]=128;
 const unknown=Buffer.from([2,0,200,1,0xaa,0xbb]);
 const r=analyze(Buffer.concat([base.subarray(0,at),ftr,unknown,base.subarray(at)]),{format:'stdf'});
 const t=r.tests.find(x=>x.key==='FTR:9001');assert.equal(t.outcome,'fail');assert.equal(t.value,null);assert.equal(t.partId,'DEMO-01');assert.equal(r.index.find(x=>x.type==='FTR').decoded,'prefix');assert.equal(r.undecoded['UNKNOWN 200/1'],1);
});
