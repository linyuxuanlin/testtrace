import fs from 'node:fs/promises';
// All names, values and events are original synthetic examples. No tester/vendor/company data.
function writer(little){let chunks=[];const put=(n,fn,v)=>{const x=Buffer.alloc(n);if(n===1)x[fn](v);else x[fn+(little?'LE':'BE')](v);chunks.push(x)};
 const w={u1:v=>put(1,'writeUInt8',v),i1:v=>put(1,'writeInt8',v),u2:v=>put(2,'writeUInt16',v),i2:v=>put(2,'writeInt16',v),u4:v=>put(4,'writeUInt32',v),r4:v=>put(4,'writeFloat',v),cn:v=>{const b=Buffer.from(v,'ascii');if(b.length>255)throw Error('fixture string too long');put(1,'writeUInt8',b.length);chunks.push(b)},buf:()=>Buffer.concat(chunks)};return w}
function record(little,typ,sub,fields){const w=writer(little);fields(w);const body=w.buf(),head=writer(little);head.u2(body.length);head.u1(typ);head.u1(sub);return Buffer.concat([head.buf(),body])}
export function fixture({little=true,candidate=false}={}){
 let records=[],expected=[];
 const r=(a,b,fn)=>records.push(record(little,a,b,fn));
 r(0,10,w=>{w.u1(little?2:1);w.u1(4)});
 r(1,10,w=>{w.u4(1760000000);w.u4(1760000100);w.u1(1);w.u1(80);w.u1(32);w.u1(32);w.u2(65535);w.u1(32);for(const v of ['SYNTHETIC-LOT','DEMO-DEVICE','DEMO-NODE','DEMO-ATE','DEMO-PROGRAM','R1'])w.cn(v)});
 const seen=new Set();
 const expect=(code,partId,testKey=null)=>expected.push({code,partId,testKey});
 for(let i=0;i<28;i+=2){
   // Interleaved devices on head 1 site 1 and site 2, each test result attributed by head/site.
   for(let s=1;s<=2;s++)r(5,10,w=>{w.u1(1);w.u1(s)});
   for(let s=1;s<=2;s++){
    const n=i+s-1,partId='DEMO-'+String(n+1).padStart(2,'0'),testNum=1000+(Math.floor(n/2)%6),testKey='PTR:'+testNum;
    const injected=candidate&&n<24,special=candidate&&n>=24;let flag=injected?128:0,param=injected?8:0,value=injected?1.25:0.45+n/100,partFlag=injected?8:0;
    if(injected){for(const code of ['test_fail','above_limit_flag','numeric_above_limit'])expect(code,partId,testKey);expect('part_fail',partId)}
    if(special){if(n===24){flag=72;partFlag=16;expect('timeout',partId,testKey);expect('unknown_outcome',partId,testKey);expect('part_unknown',partId)}
    if(n===25){flag=130;partFlag=8;expect('test_fail',partId,testKey);expect('invalid_result',partId,testKey);expect('part_fail',partId)}
    if(n===26){flag=64;param=2;partFlag=16;expect('unknown_outcome',partId,testKey);expect('drift',partId,testKey);expect('part_unknown',partId)}
    if(n===27){flag=16;partFlag=16;expect('not_executed',partId,testKey);expect('part_unknown',partId)}}
    const metadata=!seen.has(testNum);seen.add(testNum);
    r(15,10,w=>{w.u4(testNum);w.u1(1);w.u1(s);w.u1(flag);w.u1(param);w.r4(value);w.cn('Demo parameter '+testNum);w.cn('');if(metadata){w.u1(14);w.i1(0);w.i1(0);w.i1(0);w.r4(0);w.r4(1);w.cn('V')}});
    r(5,20,w=>{w.u1(1);w.u1(s);w.u1(partFlag);w.u2(1);w.u2(partFlag===8?2:1);w.u2(partFlag===8?2:1);w.i2(-32768);w.i2(-32768);w.u4(15);w.cn(partId);w.cn('Synthetic demonstration');});
   }
 }
 r(50,30,w=>w.cn('Original synthetic demo, not actual tester data'));
 r(1,30,w=>{w.u1(255);w.u1(0);w.u4(28)});
 r(1,20,w=>{w.u4(1760000400);w.u1(32)});
 return {bytes:Buffer.concat(records),expected};
}
export function textFixture(){
 const lines=['2026-12-29T12:00:00Z [INFO] Demo run starts'];const expected=[];
 for(let i=1;i<=24;i++){lines.push('2026-12-29T12:00:'+String(i).padStart(2,'0')+'Z [ERROR] device=DEMO-'+i+' test="VREF '+(i%4)+'" status=FAIL result=1.2 low=0 high=1 unit=V');for(const code of ['test_fail','numeric_above_limit','serial_error'])expected.push({code,partId:'DEMO-'+i})}
 lines.push('Message reports failover completed successfully (unclassified, no inferred outcome).','[WARN] device=DEMO-1 message="explicit serial warning"');expected.push({code:'serial_warning',partId:'DEMO-1'});
 return {text:lines.join('\n')+'\n',expected};
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){const a=fixture(),b=fixture({candidate:true}),t=textFixture();await fs.writeFile('public/demo-baseline.stdf',a.bytes);await fs.writeFile('public/demo-candidate.stdf',b.bytes);await fs.writeFile('public/demo-serial.log',t.text);await fs.writeFile('public/demo-expected.json',JSON.stringify({label:'Original synthetic injection ground truth, not production data',stdf:b.expected,serial:t.expected},null,2))}
