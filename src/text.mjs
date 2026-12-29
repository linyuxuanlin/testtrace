import {MAX_BYTES,MAX_RECORDS} from './stdf.mjs';
const norm=s=>String(s??'').trim();
const numeric=s=>norm(s)!==''&&Number.isFinite(Number(s))?Number(s):null;
function lines(text){const out=[];let start=0,line=1;for(let i=0;i<=text.length;i++){if(i===text.length||text[i]==='\n'){let end=i;if(text[end-1]==='\r')end--;out.push({line:line++,start,end,raw:text.slice(start,end)});start=i+1;if(out.length>MAX_RECORDS)throw Error('Text line limit exceeded.')}}return out}
function source(row,index,format){return {kind:'line',line:row.line,endLine:row.endLine??row.line,charOffset:row.start,charLength:row.end-row.start,index,record:format,raw:row.raw}}
function csvRows(text){
 const rows=[];let fields=[],field='',quoted=false,closed=false,line=1,rowLine=1,start=0,i=0;
 function emit(end){fields.push(field);rows.push({fields,line:rowLine,endLine:line,start,end,raw:text.slice(start,end)});fields=[];field='';closed=false;if(rows.length>MAX_RECORDS)throw Error('CSV row limit exceeded')}
 while(i<text.length){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i+=2;continue}quoted=false;closed=true;i++;continue}if(c==='\n')line++;field+=c;i++;continue}
 if(c===',' ){fields.push(field);field='';closed=false;i++;continue}
 if(c==='\r'||c==='\n'){emit(i);if(c==='\r'&&text[i+1]==='\n')i++;i++;line++;rowLine=line;start=i;continue}
 if(c==='"'&&field===''&&!closed){quoted=true;i++;continue}
 if(closed)throw Error('Malformed CSV after closing quote at line '+line);
 if(c==='"')throw Error('Unexpected quote in unquoted CSV field at line '+line);
 field+=c;i++;
 }
 if(quoted)throw Error('Unclosed quoted CSV field starting at line '+rowLine);
 if(fields.length||field.length||start<text.length)emit(text.length);return rows;
}
const statuses={PASS:'pass',PASSED:'pass',FAIL:'fail',FAILED:'fail',ABORT:'unknown',ABORTED:'unknown',TIMEOUT:'unknown',SKIP:'not_executed',SKIPPED:'not_executed',NOT_EXECUTED:'not_executed',UNKNOWN:'unknown',INVALID:'unknown'};
function rowTest(fields,ref,format,id){
 const status=norm(fields.status).toUpperCase(),test=norm(fields.test);
 if(!test||!status||!Object.hasOwn(statuses,status))return null;
 const outcome=statuses[status],reasons=[];
 if(outcome==='fail')reasons.push('test_fail');
 if(status==='ABORT'||status==='ABORTED')reasons.push('abort');if(status==='TIMEOUT')reasons.push('timeout');if(status==='INVALID')reasons.push('invalid_result');if(outcome==='unknown')reasons.push('unknown_outcome');if(outcome==='not_executed')reasons.push('not_executed');
 let value=numeric(fields.result),low=numeric(fields.low),high=numeric(fields.high),unit=norm(fields.unit)||null;
 if(norm(fields.result)&&value==null)reasons.push('invalid_numeric_text');
 const resultUsable=value!=null&&['pass','fail'].includes(outcome);
 if(resultUsable&&unit){if(low!=null&&value<low)reasons.push('numeric_below_limit');if(high!=null&&value>high)reasons.push('numeric_above_limit');if(low!=null&&high!=null&&low>high)reasons.push('inverted_limits')}
 return {id,kind:format,key:format+':'+test,testNum:null,testName:test,head:norm(fields.head)||null,site:norm(fields.site)||null,partAttempt:null,partId:norm(fields.device)||null,outcome,rawValue:value,value:resultUsable?value:null,resultUsable,unit,low,high,limitSources:{low:low==null?'not supplied':'row',high:high==null?'not supplied':'row'},timestamp:norm(fields.timestamp)||null,reasons,source:ref};
}
function parseStructuredLine(raw){
 // Explicit key=value tokens; unstructured words never become pass/fail.
 const fields={};const pattern=/(?:^|\s)(device|test|status|result|low|high|unit|head|site|timestamp|severity|message)=(?:"([^"]*)"|([^\s]+))/gi;
 for(const m of raw.matchAll(pattern))fields[m[1].toLowerCase()]=m[2]??m[3];
 if(!fields.severity){const m=raw.match(/^\s*(?:(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?)\s+)?(?:\[(FATAL|ERROR|WARN(?:ING)?|INFO|DEBUG)\]|(FATAL|ERROR|WARN(?:ING)?|INFO|DEBUG)(?=[:\s]))(?:[:\s]|$)/i);if(m){fields.severity=m[2]||m[3];if(!fields.timestamp&&m[1])fields.timestamp=m[1]}}
 return fields;
}
export function parseText(input,{name='input.log',format='text'}={}){
 const text=typeof input==='string'?input:new TextDecoder('utf-8',{fatal:true}).decode(input);
 if(new TextEncoder().encode(text).byteLength>MAX_BYTES)throw Error('Input exceeds 25 MB limit.');
 const index=[],tests=[],parts=[],anomalies=[],diagnostics=[],messages=[],typeCounts={},undecoded={};let rows,headers;
 if(format==='csv'){
  rows=csvRows(text);if(!rows.length)throw Error('Empty CSV.');
  headers=rows.shift().fields.map(x=>norm(x).replace(/^\uFEFF/,'').toLowerCase());if(new Set(headers).size!==headers.length)throw Error('Duplicate CSV headers.');
  if(!(headers.includes('test')&&headers.includes('status'))&&!headers.includes('severity'))throw Error('CSV needs test/status columns or explicit severity column; see supported schema.');
 }else if(format==='text')rows=lines(text);else throw Error('Unsupported text format.');
 const emit=(code,message,ref,ext={})=>anomalies.push({id:'a'+(anomalies.length+1),code,message,source:ref,...ext});
 for(const row of rows){const ref=source(row,index.length,format),idx={...ref,decoded:false};index.push(idx);
  if(!row.raw.trim()){idx.type='blank';continue}
  let fields;
  if(format==='csv'){if(row.fields.length!==headers.length){diagnostics.push({code:'malformed_csv_row',message:'Field count does not match CSV header.',source:ref});idx.type='unclassified';continue}fields=Object.fromEntries(headers.map((h,i)=>[h,row.fields[i]]))}
  else fields=parseStructuredLine(row.raw);
  const test=rowTest(fields,ref,format,'t'+(tests.length+1));
  if(test){tests.push(test);idx.decoded=true;idx.type='test';idx.testId=test.id;for(const x of test.reasons)emit(x,x.replace(/_/g,' '),ref,{testId:test.id,testKey:test.key,head:test.head,site:test.site,partId:test.partId})}
  else if(fields.test||fields.status){diagnostics.push({code:'unrecognized_test_row',message:'Explicit test/status tokens incomplete or unsupported; no outcome inferred.',source:ref});idx.type='unclassified'}
  const sev=norm(fields.severity).toUpperCase();
  if(['FATAL','ERROR','WARN','WARNING','INFO','DEBUG'].includes(sev)){
   idx.decoded=true;idx.type=idx.type==='test'?'test+message':'message';messages.push({severity:sev,message:fields.message||row.raw,timestamp:fields.timestamp||null,source:ref});
   if(['FATAL','ERROR','WARN','WARNING'].includes(sev))emit(sev==='FATAL'?'serial_fatal':sev==='ERROR'?'serial_error':'serial_warning','Explicit '+sev+' severity marker.',ref,{testId:test?.id||null,testKey:test?.key||null,partId:norm(fields.device)||null});
  }
  if(!idx.decoded){idx.type='unclassified';undecoded.unclassified=(undecoded.unclassified||0)+1;}
  typeCounts[idx.type]=(typeCounts[idx.type]||0)+1;
 }
 return {format,name,bytes:new TextEncoder().encode(text).byteLength,complete:true,metadata:{format,header:headers||null,coordinateSystem:'line numbers are one-based; charOffset is zero-based UTF-16 code units'},index,tests,parts,anomalies,diagnostics,messages,typeCounts,undecoded};
}
