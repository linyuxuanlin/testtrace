import {MAX_BYTES,MAX_RECORDS} from './stdf.mjs';
const norm=s=>String(s??'').trim();
// Normalize equivalent decimal spellings without rounding the supplied digits.
// Called only after validating syntax and excluding zero and nonfinite values.
function decimalParts(text){
 const [mantissa,scale='0']=text.replace(/^[+-]/,'').split(/e/i);
 const exponent=Number(scale);
 const [whole,fraction='']=mantissa.split('.');
 const digits=(whole+fraction).replace(/^0+/,'');
 let end=digits.length;
 while(digits[end-1]==='0')end--;
 return {digits:digits.slice(0,end),exponent,power:exponent-fraction.length+(digits.length-end)};
}
function numeric(raw) {
 const text=norm(raw);
 if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
 const value=Number(text);
 if (!Number.isFinite(value)) return null;
 if (value===0) return /[1-9]/.test(text.split(/e/i)[0])?null:value;
 // A rounded bound could turn an inverted interval into two equal limits.
 const supplied=decimalParts(text),rendered=decimalParts(String(value));
 if(supplied.digits!==rendered.digits||supplied.power!==rendered.power)return null;
 if(Number.isSafeInteger(value))return value;
 // A shortest decimal can round-trip while concealing a different integer.
 // Require an explicit scale for large values and stay within binary64's
 // 15 reliable decimal digits. Retain the round-tripped finite endpoint.
 if(Number.isInteger(value)&&(supplied.exponent<=0||supplied.power<=0))return null;
 if(supplied.digits.length>15&&Math.abs(value)!==Number.MAX_VALUE)return null;
 return value;
}
function lines(text){
 const out=[];
 let start=0;
 for(let i=0;i<=text.length;i++){
  if(i!==text.length&&text[i]!=='\n'&&text[i]!=='\r')continue;
  out.push({line:out.length+1,start,end:i,raw:text.slice(start,i)});
  if(out.length>MAX_RECORDS)throw Error('Text line limit exceeded.');
  if(text[i]==='\r'&&text[i+1]==='\n')i++;
  start=i+1;
 }
 return out;
}
function source(row,index,format){return {kind:'line',line:row.line,endLine:row.endLine??row.line,charOffset:row.start,charLength:row.end-row.start,index,record:format,raw:row.raw}}
function csvRows(text){
 const rows=[];let fields=[],field='',quoted=false,closed=false,line=1,rowLine=1,start=0,i=0;
 function emit(end){fields.push(field);rows.push({fields,line:rowLine,endLine:line,start,end,raw:text.slice(start,end)});fields=[];field='';closed=false;if(rows.length>MAX_RECORDS)throw Error('CSV row limit exceeded')}
 while(i<text.length){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i+=2;continue}quoted=false;closed=true;i++;continue}if(c==='\n'||(c==='\r'&&text[i+1]!=='\n'))line++;field+=c;i++;continue}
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
const measurementKeys=['result','low','high','unit'];
function rowTest(fields,ref,format,id,diagnostics,badMeasurements){
 const status=norm(fields.status).toUpperCase(),test=norm(fields.test);
 if(!test||!status||!Object.hasOwn(statuses,status))return null;
 const outcome=statuses[status],reasons=[];
 if(outcome==='fail')reasons.push('test_fail');
 if(status==='ABORT'||status==='ABORTED')reasons.push('abort');if(status==='TIMEOUT')reasons.push('timeout');if(status==='INVALID')reasons.push('invalid_result');if(outcome==='unknown')reasons.push('unknown_outcome');if(outcome==='not_executed')reasons.push('not_executed');
 const reading=key=>badMeasurements?.has(key)?null:numeric(fields[key]);
 const value=reading('result'),low=reading('low'),high=reading('high'),unit=badMeasurements?.has('unit')?null:norm(fields.unit)||null;
 const measurementExpected=measurementKeys.some(k=>Object.hasOwn(fields,k));
 const explicit=outcome==='pass'||outcome==='fail';
 function issue(code,message) {
  reasons.push(code);
  diagnostics.push({code,message,source:ref,testId:id});
 }
 const hasResult=!!norm(fields.result);
 if(hasResult&&value==null)issue('invalid_numeric_text','Invalid result or unsupported decimal precision.');
 else if(explicit&&measurementExpected&&value==null)issue('missing_result','Measurement missing or blank.');
 if(hasResult&&Object.hasOwn(fields,'unit')&&!norm(fields.unit))issue('blank_unit','The supplied unit is blank.');
 function limitSource(key,bound) {
  if(bound!=null)return 'row';
  if(!Object.hasOwn(fields,key))return 'not supplied';
  const state=norm(fields[key])?'invalid':'blank';
  issue('invalid_'+key+'_limit','The '+key+' limit is '+state+'.');
  return state;
 }
 const limitSources={low:limitSource('low',low),high:limitSource('high',high)};
 const inverted=low!=null&&high!=null&&low>high;
 if(inverted)issue('inverted_limits','Low limit exceeds high limit.');
 const resultUsable=value!=null&&explicit;
 // Preserve a genuine one-sided observation. An invalid field is not an omitted bound.
 const boundsUsable=!inverted&&Object.values(limitSources).every(x=>x==='row'||x==='not supplied');
 if(resultUsable&&unit&&boundsUsable){
  if(low!=null&&value<low)reasons.push('numeric_below_limit');
  if(high!=null&&value>high)reasons.push('numeric_above_limit');
 }
 return {id,kind:format,key:format+':'+test,testNum:null,testName:test,head:norm(fields.head)||null,site:norm(fields.site)||null,partAttempt:null,partId:norm(fields.device)||null,outcome,rawValue:value,value:resultUsable?value:null,resultUsable,measurementExpected,unit,low,high,limitSources,timestamp:norm(fields.timestamp)||null,reasons,source:ref};
}
const testKeys=['test','status',...measurementKeys];
const serialKeys=new Set([...testKeys,'device','head','site','timestamp','severity','message']);
const severityPrefix=/^\s*(?:(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?)\s+)?(?:\[(FATAL|ERROR|WARN(?:ING)?|INFO|DEBUG)\]|(FATAL|ERROR|WARN(?:ING)?|INFO|DEBUG))(?=[:\s]|$):?/i;
function parseStructuredLine(raw){
 const fields={};
 const prefix=severityPrefix.exec(raw);
 if(prefix){
  fields.severity=prefix[2]||prefix[3];
  if(prefix[1])fields.timestamp=prefix[1];
 }
 // Sticky tokens never search ahead through a field value. Punctuation is
 // recognized for recovery only, so a joined assignment cannot disappear.
 let pos=prefix?.[0].length??0,malformed=false,prose=false,badMeasurements;
 const spaces=/\s+/y, separators=/[|,;/]+/y, assignment=/([a-z]+)(\s*)=/iy;
 const atom=/"[^"]*"?[^\s|,;/]*|[^\s|,;/]+/y;
 // Recover only a missing-value marker or a rate symbol. An unquoted
 // slash still invalidates the field. Leave trailing separators for the
 // normal scanner so a second outcome or assignment stays visible.
 const missingMarker=/N\s*\/\s*A(?=$|[\s|,;/])/iy;
 const rateUnit=/[pnumkMµμ]?[A-Za-zΩ%]\s*\/\s*[pnumµμ]?s(?=$|[\s|,;/])/y;
 function take(pattern){
  pattern.lastIndex=pos;
  const match=pattern.exec(raw);
  if(match)pos=pattern.lastIndex;
  return match;
 }
 while(pos<raw.length){
  take(spaces);
  if(pos===raw.length)break;
  const separator=take(separators);
  if(separator)take(spaces);
  const field=take(assignment);
  const key=field?.[1].toLowerCase();
  if(!serialKeys.has(key)){
   // Free text is allowed for severity messages without test fields.
   prose=true;
   if(!field)take(atom);
   continue;
  }
  let invalid=separator||field[2]||Object.hasOwn(fields,key);
  const gap=take(spaces);
  // An empty assignment before another field stays empty. A detached
  // value still belongs to this field, even when it spells an outcome.
  assignment.lastIndex=pos;
  const recovered=key==='result'?take(missingMarker):key==='unit'?take(rateUnit):null;
  const token=recovered??(gap&&assignment.test(raw)?null:take(atom));
  let value=token?.[0]??'';
  if(recovered||(gap&&token))invalid=true;
  if(value.startsWith('"')){
   const end=value.indexOf('"',1);
   if(end===value.length-1)value=value.slice(1,-1);
   else {
    invalid=true;
    if(end<0||value.slice(end+1).includes('='))malformed=true;
   }
  }else{
   if(value.includes('"'))invalid=true;
   if(value.includes('='))malformed=true;
  }
  if(invalid){
   if(measurementKeys.includes(key))(badMeasurements??=new Set()).add(key);
   else malformed=true;
  }
  if(!Object.hasOwn(fields,key))fields[key]=value;
 }
 if(prose&&testKeys.some(k=>Object.hasOwn(fields,k)))malformed=true;
 return {fields,malformed,badMeasurements};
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
 let complete=true;
 for(const row of rows){
  const ref=source(row,index.length,format),idx={...ref,decoded:false};
  index.push(idx);
  function unresolved(code,message){
   diagnostics.push({code,message,source:ref,affectsCompleteness:true});
   complete=false;
   idx.type='unclassified';
   undecoded.unclassified=(undecoded.unclassified||0)+1;
  }
  if(!row.raw.trim()){
   idx.type='blank';
   idx.decoded=true;
  }else if(/^\s*(?:#|\/\/)/.test(row.raw)&&(!headers||row.fields.length===1)){
   // CSV comments must occupy a single unquoted field. A test name may start with #.
   idx.type='comment';
   idx.decoded=true;
  }else if(headers&&row.fields.length!==headers.length){
   unresolved('malformed_csv_row','Field count does not match CSV header.');
  }else{
   const {fields,malformed,badMeasurements}=headers
    ? {fields:Object.fromEntries(headers.map((h,i)=>[h,row.fields[i]]))}
    : parseStructuredLine(row.raw);
   const test=malformed?null:rowTest(fields,ref,format,'t'+(tests.length+1),diagnostics,badMeasurements);
   if(test){
    tests.push(test);
    idx.testId=test.id;
    for(const x of test.reasons)emit(x,x.replace(/_/g,' '),ref,{testId:test.id,testKey:test.key,head:test.head,site:test.site,partId:test.partId});
   }
   const sev=norm(fields.severity).toUpperCase();
   const message=['FATAL','ERROR','WARN','WARNING','INFO','DEBUG'].includes(sev);
   if(message){
    messages.push({severity:sev,message:fields.message||row.raw,timestamp:fields.timestamp||null,source:ref});
    if(['FATAL','ERROR','WARN','WARNING'].includes(sev))emit(sev==='FATAL'?'serial_fatal':sev==='ERROR'?'serial_error':'serial_warning','Explicit '+sev+' severity marker.',ref,{testId:test?.id||null,testKey:test?.key||null,partId:norm(fields.device)||null});
   }
   // Severity is independent evidence. It cannot excuse an incomplete test.
   const testFields=testKeys.some(k=>headers?norm(fields[k]):Object.hasOwn(fields,k));
   if(malformed){
    unresolved('malformed_text_row','Ambiguous or repeated structured field. No outcome inferred.');
   }else if(badMeasurements){
    unresolved('malformed_text_row','Malformed or repeated measurement field. Check the original line.');
   }else if(!test&&testFields){
    unresolved('unrecognized_test_row','Explicit test/status tokens incomplete or unsupported. No outcome inferred.');
   }else if(!test&&!message){
    unresolved('unclassified_row','Cannot classify row as a test, message or comment.');
   }else{
    idx.type=test?(message?'test+message':'test'):'message';
    idx.decoded=true;
   }
   if(!idx.decoded&&(test||message))idx.decoded='partial';
  }
  typeCounts[idx.type]=(typeCounts[idx.type]||0)+1;
 }
 return {format,name,bytes:new TextEncoder().encode(text).byteLength,complete,metadata:{format,header:headers||null,coordinateSystem:'line numbers are one-based; charOffset is zero-based UTF-16 code units'},index,tests,parts,anomalies,diagnostics,messages,typeCounts,undecoded};
}
