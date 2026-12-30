// STDF V4 subset based on the published Teradyne record specification.
// Original implementation; no vendor parser code. Byte offsets are zero-based and include header.
export const MAX_BYTES=25*1024*1024,MAX_RECORDS=150_000;
const names={"0:10":"FAR","0:20":"ATR","1:10":"MIR","1:20":"MRR","1:30":"PCR","1:40":"HBR","1:50":"SBR","1:60":"PMR","1:62":"PGR","1:63":"PLR","1:70":"RDR","1:80":"SDR","2:10":"WIR","2:20":"WRR","2:30":"WCR","5:10":"PIR","5:20":"PRR","10:30":"TSR","15:10":"PTR","15:15":"MPR","15:20":"FTR","20:10":"BPS","20:20":"EPS","50:10":"GDR","50:30":"DTR"};
const bit=(v,n)=>(v&(1<<n))!==0;
const finite=v=>Number.isFinite(v)?v:null;
const strDecoder=new TextDecoder('windows-1252');
class Reader{
 constructor(bytes,start,end,little){this.bytes=bytes;this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);this.p=start;this.end=end;this.little=little}
 need(n){if(this.p+n>this.end)throw Error('Field exceeds record boundary at byte '+this.p)}
 u1(){this.need(1);return this.bytes[this.p++]}
 i1(){this.need(1);return this.view.getInt8(this.p++)}
 u2(){this.need(2);let v=this.view.getUint16(this.p,this.little);this.p+=2;return v}
 i2(){this.need(2);let v=this.view.getInt16(this.p,this.little);this.p+=2;return v}
 u4(){this.need(4);let v=this.view.getUint32(this.p,this.little);this.p+=4;return v}
 r4(){this.need(4);let v=this.view.getFloat32(this.p,this.little);this.p+=4;return finite(v)}
 cn(){const n=this.u1();this.need(n);const x=strDecoder.decode(this.bytes.subarray(this.p,this.p+n));this.p+=n;return x}
 bn(){const n=this.u1();this.need(n);this.p+=n;return n}
 optional(fn){return this.p===this.end?undefined:fn.call(this)}
}
const ref=r=>({kind:'byte',offset:r.offset,length:r.length,record:r.type,index:r.index});
function flags(flag,param=null){
 const reasons=[];for(const [n,key] of [[0,'alarm'],[2,'unreliable_result'],[3,'timeout'],[4,'not_executed'],[5,'abort'],[6,'unknown_outcome']])if(bit(flag,n))reasons.push(key);
 if(param!=null){if(bit(flag,1))reasons.push('invalid_result');for(const [n,key] of [[0,'scale_error'],[1,'drift'],[2,'oscillation'],[3,'above_limit_flag'],[4,'below_limit_flag'],[5,'alternate_limit_pass']])if(bit(param,n))reasons.push(key)}
 const outcome=bit(flag,4)?'not_executed':bit(flag,6)?'unknown':bit(flag,7)?'fail':'pass';
 if(outcome==='fail')reasons.unshift('test_fail');
 return {outcome,reasons,resultUsable:param!=null&&(flag&0x3f)===0&&(param&7)===0};
}
function readPTR(r){
 let f={testNum:r.u4(),head:r.u1(),site:r.u1(),testFlag:r.u1(),parmFlag:r.u1(),rawResult:r.r4()};
 for(const [key,fn] of [['name',r.cn],['alarmId',r.cn],['optFlag',r.u1],['resultScale',r.i1],['lowScale',r.i1],['highScale',r.i1],['rawLow',r.r4],['rawHigh',r.r4],['units',r.cn],['resultFormat',r.cn],['lowFormat',r.cn],['highFormat',r.cn],['lowSpec',r.r4],['highSpec',r.r4]])f[key]=r.optional(fn);
 return f;
}
function params(f,defaultValues){
 // STDF R*4 values are in base units; scale exponents are display metadata, NOT applied to arithmetic.
 const d=defaultValues||{},o=f.optFlag;
 const unit=f.units===undefined||f.units===''?d.unit:f.units==='\0'||!f.units.trim()?null:f.units;
 const resultScale=o===undefined||bit(o,0)?d.resultScale??null:f.resultScale??null;
 let low=null,high=null,lowReason='not logged',highReason='not logged';
 if(o===undefined){low=d.low??null;high=d.high??null;lowReason=d.lowReason||lowReason;highReason=d.highReason||highReason;}
 else {
  if(bit(o,6))lowReason='no low test limit';
  else if(bit(o,4)){low=d.low??null;lowReason=low==null?'default unavailable':'inherited first PTR'}
  else if(f.rawLow===null)lowReason='nonfinite';
  else if(f.rawLow!=null){low=f.rawLow;lowReason='record'}
  if(bit(o,7))highReason='no high test limit';
  else if(bit(o,5)){high=d.high??null;highReason=high==null?'default unavailable':'inherited first PTR'}
  else if(f.rawHigh===null)highReason='nonfinite';
  else if(f.rawHigh!=null){high=f.rawHigh;highReason='record'}
 }
 return {unit:unit??null,resultScale,low,high,lowReason,highReason};
}
export function parseSTDF(input,{name='input.stdf'}={}){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 if(bytes.length>MAX_BYTES)throw Error('Input exceeds 25 MB limit.');
 if(bytes.length<6)throw Error('Truncated FAR; cannot establish STDF byte order.');
 if(bytes[2]!==0||bytes[3]!==10)throw Error('First record is not FAR (0/10).');
 const cpu=bytes[4],version=bytes[5];if(version!==4)throw Error('Unsupported STDF version '+version);
 if(cpu!==1&&cpu!==2)throw Error('Unsupported FAR CPU_TYPE '+cpu+'; only IEEE Sun big-endian (1) and PC little-endian (2).');
 const little=cpu===2,view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint16(0,little)!==2)throw Error('FAR length does not match CPU byte order.');
 const index=[],tests=[],parts=[],diagnostics=[],anomalies=[],messages=[],metadata={cpu,version,byteOrder:little?'little':'big'},typeCounts={},undecoded={},active=new Map(),defaults=new Map(),testMap=new Map();let offset=0,partNo=0,complete=true;
 const issue=(code,message,r,extra={})=>{diagnostics.push({code,message,source:r?ref(r):{kind:'byte',offset,length:0},...extra})};
 const event=(code,message,r,extra={})=>{anomalies.push({id:'a'+(anomalies.length+1),code,message,source:ref(r),...extra})};
 const key=(h,s)=>h+':'+s;
 function newPart(r,head,site,orphan=false){const p={id:'attempt-'+(++partNo),head,site,partId:null,coordinates:null,start:orphan?null:ref(r),end:null,outcome:'unknown',complete:false,testIndices:[],orphan};parts.push(p);return p}
 for(;offset<bytes.length;){
  if(index.length>=MAX_RECORDS){issue('record_limit','Maximum '+MAX_RECORDS+' record headers reached; remainder not parsed.',null);complete=false;break}
  if(bytes.length-offset<4){
   issue('truncated_header','Trailing bytes shorter than an STDF header.',null,
    {source:{kind:'byte',offset,length:bytes.length-offset},affectsCompleteness:true});
   complete=false;
   break;
  }
  const len=view.getUint16(offset,little),typ=bytes[offset+2],sub=bytes[offset+3],end=offset+4+len,type=names[typ+':'+sub]||'UNKNOWN '+typ+'/'+sub;
  const rec={index:index.length,offset,length:len+4,payloadLength:len,type,typ,sub,decoded:false};
  if(end>bytes.length){issue('truncated_record','Declared payload extends beyond input; no resynchronization attempted.',rec,{available:bytes.length-offset});index.push({...rec,truncated:true});complete=false;break}
  index.push(rec);typeCounts[type]=(typeCounts[type]||0)+1;const r=new Reader(bytes,offset+4,end,little);
  try{
   if(type==='FAR'){
    // Only the first FAR establishes byte order. Keep any later FAR at
    // its declared boundary, including any bytes hidden in an excess tail.
    if(offset!==0){
     issue('duplicate_far','Unexpected FAR after file start.',rec,{affectsCompleteness:true});
     complete=false;
    }
    r.u1();r.u1();rec.decoded=offset===0?true:'partial';
   }
   else if(type==='MIR'){
    if(metadata.setupTimeRaw!==undefined){issue('duplicate_mir','Multiple MIR records detected; single-lot context is uncertain.',rec);complete=false;}
    metadata.setupTimeRaw=r.u4();metadata.startTimeRaw=r.u4();metadata.station=r.u1();metadata.mode=String.fromCharCode(r.u1());metadata.retestCode=String.fromCharCode(r.u1());metadata.protectionCode=String.fromCharCode(r.u1());metadata.burnTime=r.u2();metadata.commandMode=String.fromCharCode(r.u1());
    for(const k of ['lotId','partType','nodeName','testerType','jobName','jobRevision'])metadata[k]=r.optional(r.cn)??null;
    rec.decoded='prefix';
   }else if(type==='PIR'){
    const head=r.u1(),site=r.u1(),k=key(head,site);
    if(active.has(k)){complete=false;const prior=active.get(k);issue('overlapping_pir','New PIR while prior attempt on same head/site is still open.',rec,{partAttempt:prior.id});event('incomplete_part','Previous attempt has no matching PRR before new PIR.',rec,{partAttempt:prior.id,head,site});}
    const p=newPart(rec,head,site);active.set(k,p);rec.partAttempt=p.id;rec.decoded=true;
   }else if(type==='PRR'){
    const head=r.u1(),site=r.u1(),partFlag=r.u1(),numTests=r.u2(),hardBin=r.u2(),softBin=r.optional(r.u2),x=r.optional(r.i2),y=r.optional(r.i2),testTime=r.optional(r.u4),partId=r.optional(r.cn),partText=r.optional(r.cn),fixLen=r.optional(r.bn);
    const k=key(head,site),p=active.get(k)||newPart(rec,head,site,true);if(!active.has(k)){complete=false;issue('orphan_prr','PRR without matching open PIR.',rec);event('orphan_prr','Part result lacks opening marker.',rec,{head,site,partAttempt:p.id})}
    active.delete(k);Object.assign(p,{partFlag,numTests,hardBin,softBin:softBin===65535?null:softBin??null,coordinates:x!=null&&y!=null&&x!==-32768&&y!==-32768?{x,y}:null,testTimeMs:testTime||null,partId:partId||null,partText:partText||null,repairBytes:fixLen??null,retestBy:bit(partFlag,0)?'part_id':bit(partFlag,1)?'coordinates':null,outcome:bit(partFlag,4)?'unknown':bit(partFlag,3)?'fail':'pass',abnormal:bit(partFlag,2),end:ref(rec),complete:!p.orphan});
    const ext={head,site,partAttempt:p.id,partId:p.partId};if(p.outcome==='fail')event('part_fail','PRR reports part failure.',rec,ext);if(p.abnormal)event('part_abnormal','PRR reports abnormal end.',rec,ext);if(p.outcome==='unknown')event('part_unknown','PRR has no valid pass/fail indication.',rec,ext);if((partFlag&3)===3)issue('invalid_retest_flags','Both PRR retest identity modes set.',rec);if(partFlag&0xe0)issue('reserved_part_flags','Reserved PRR flag bits set.',rec);
    rec.partAttempt=p.id;rec.decoded=true;
   }else if(type==='PTR'||type==='FTR'){
    let f=type==='PTR'?readPTR(r):{testNum:r.u4(),head:r.u1(),site:r.u1(),testFlag:r.u1()};
    const a=flags(f.testFlag,type==='PTR'?f.parmFlag:null),tk=type+':'+f.testNum,p=active.get(key(f.head,f.site)),def=defaults.get(tk);
    let meta=type==='PTR'?params(f,def):{unit:null,low:null,high:null};
    if(type==='PTR'&&!def)defaults.set(tk,meta);
    if(!testMap.has(tk)&&f.name)testMap.set(tk,f.name);
    const label=f.name||testMap.get(tk)||null;
    const test={id:'t'+(tests.length+1),kind:type,key:tk,testNum:f.testNum,testName:label,loggedName:f.name||null,head:f.head,site:f.site,partAttempt:p?.id||null,partId:null,outcome:a.outcome,flags:f.testFlag,paramFlags:f.parmFlag??null,rawValue:f.rawResult??null,value:a.resultUsable?f.rawResult??null:null,resultUsable:a.resultUsable&&f.rawResult!=null,unit:meta.unit,low:meta.low,high:meta.high,limitSources:{low:meta.lowReason||'not applicable',high:meta.highReason||'not applicable'},displayScale:meta.resultScale??null,alarmId:f.alarmId||null,reasons:[...a.reasons],source:ref(rec)};
    if(type==='PTR'){
     const invalid=(code,message)=>{test.reasons.push(code);issue(code,message,rec,{testId:test.id})};
     if(f.rawResult===null)invalid('nonfinite_result','Nonfinite PTR result.');
     if(f.units&&!f.units.trim())invalid('blank_unit','The supplied unit is blank.');
     if(meta.lowReason==='nonfinite')invalid('invalid_low_limit','Nonfinite PTR low limit.');
     if(meta.highReason==='nonfinite')invalid('invalid_high_limit','Nonfinite PTR high limit.');
     const inverted=test.low!=null&&test.high!=null&&test.low>test.high;
     if(inverted)invalid('inverted_limits','Low limit exceeds high limit.');
     // Numeric discrepancies are observations only. Preserve reported flags and alternate limits.
     const boundsUsable=!inverted&&meta.lowReason!=='nonfinite'&&meta.highReason!=='nonfinite';
     if(test.resultUsable&&test.unit?.trim()&&boundsUsable&&!bit(f.parmFlag,5)){
      if(test.low!=null&&test.value<test.low)test.reasons.push('numeric_below_limit');
      if(test.high!=null&&test.value>test.high)test.reasons.push('numeric_above_limit');
     }
    }
    const unique=[...new Set(test.reasons)];test.reasons=unique;
    if(p)p.testIndices.push(tests.length);else if(a.outcome!=='not_executed'){complete=false;issue('unassociated_test','Test execution outside matching PIR/PRR.',rec);test.reasons.push('unassociated_test')}
    tests.push(test);rec.testId=test.id;rec.decoded=type==='FTR'?'prefix':true;rec.partAttempt=p?.id||null;
    for(const reason of test.reasons)event(reason,reason.replace(/_/g,' '),rec,{testId:test.id,testKey:tk,head:f.head,site:f.site,partAttempt:p?.id||null});
   }else if(type==='DTR'){messages.push({message:r.cn(),source:ref(rec)});rec.decoded=true}
   else {undecoded[type]=(undecoded[type]||0)+1;}
   // A full decoder must consume its record. An overstated length can hide
   // subsequent tests. Keep the declared span without trying to resynchronize.
   if((rec.decoded===true||rec.decoded==='partial')&&r.p!==end){
    issue('unparsed_record_tail','Supported record has additional unparsed bytes.',rec,{remaining:end-r.p,affectsCompleteness:true});
    rec.decoded='partial';
    complete=false;
   }
  }catch(e){issue('malformed_record',e.message,rec);rec.decoded=false;complete=false}
  offset=end;
 }
 for(const mandatory of ['MIR','PCR','MRR'])if(!typeCounts[mandatory]){issue('missing_required_record','No '+mandatory+' record observed in this STDF input.',null);complete=false;}
 for(const p of active.values()){complete=false;const rec=index[p.start?.index];if(rec){issue('missing_prr','Part opened by PIR has no matching PRR.',rec,{partAttempt:p.id});event('incomplete_part','Attempt missing final PRR.',rec,{partAttempt:p.id,head:p.head,site:p.site});}}
 const partBy=new Map(parts.map(p=>[p.id,p]));for(const x of tests){const p=partBy.get(x.partAttempt);if(p)x.partId=p.partId}
 for(const a of anomalies){const p=partBy.get(a.partAttempt);if(p)a.partId=p.partId}
 return {format:'stdf-v4-subset',name,bytes:bytes.length,parsedThrough:offset,complete,metadata,index,tests,parts,anomalies,diagnostics,messages,typeCounts,undecoded};
}
