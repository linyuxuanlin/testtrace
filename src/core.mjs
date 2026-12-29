import {parseSTDF,MAX_BYTES} from './stdf.mjs';import {parseText} from './text.mjs';
const uniq=a=>[...new Set(a.filter(v=>v!=null&&v!==''))];
const med=a=>{if(!a.length)return null;const v=[...a].sort((a,b)=>a-b),n=v.length;return n%2?v[Math.floor(n/2)]:(v[n/2-1]+v[n/2])/2};
function accumulate(items,keyOf){
 const map=new Map();
 for(const t of items){const key=keyOf(t);if(!map.has(key))map.set(key,[]);map.get(key).push(t)}
 return [...map.entries()].map(([key,rows])=>{const counts={pass:0,fail:0,unknown:0,not_executed:0};for(const r of rows)counts[r.outcome]++;
 const usable=rows.filter(r=>r.resultUsable&&r.value!=null),units=uniq(usable.map(r=>r.unit)),unitMissing=usable.some(r=>!r.unit);
 const limitPairs=uniq(usable.map(r=>JSON.stringify([r.low,r.high]))).map(JSON.parse),values=usable.map(x=>x.value),explicit=counts.pass+counts.fail;
 return {key,testKey:rows[0].key,testNum:rows[0].testNum,testNames:uniq(rows.map(r=>r.testName)),heads:uniq(rows.map(r=>r.head)),sites:uniq(rows.map(r=>r.site)),counts,total:rows.length,reportedFailRatio:explicit?counts.fail/explicit:null,first:rows[0].source,last:rows.at(-1).source,firstFail:rows.find(r=>r.outcome==='fail')?.source||null,lastFail:rows.findLast(r=>r.outcome==='fail')?.source||null,testIds:rows.map(x=>x.id),failIds:rows.filter(r=>r.outcome==='fail').map(r=>r.id),numeric:{usableCount:usable.length,units,unitMissing,limitPairs,median:units.length===1&&!unitMissing?med(values):null,min:units.length===1&&!unitMissing&&values.length?values.reduce((a,b)=>Math.min(a,b),Infinity):null,max:units.length===1&&!unitMissing&&values.length?values.reduce((a,b)=>Math.max(a,b),-Infinity):null}}
 }).sort((a,b)=>b.counts.fail-a.counts.fail||b.total-a.total||a.key.localeCompare(b.key));
}
function summarizeEvents(anomalies){
 const map=new Map();for(const a of anomalies){const key=JSON.stringify([a.code,a.testKey??null,a.head??null,a.site??null]);if(!map.has(key))map.set(key,[]);map.get(key).push(a)}
 return [...map.entries()].map(([key,rows])=>({key,code:rows[0].code,testKey:rows[0].testKey??null,head:rows[0].head??null,site:rows[0].site??null,count:rows.length,first:rows[0].source,last:rows.at(-1).source,eventIds:rows.map(r=>r.id),devices:uniq(rows.map(r=>r.partId)),attempts:uniq(rows.map(r=>r.partAttempt))})).sort((a,b)=>b.count-a.count||a.code.localeCompare(b.code));
}
export function summarize(run){
 const groups=accumulate(run.tests,x=>x.key),sites=accumulate(run.tests,x=>JSON.stringify([x.key,x.head,x.site]));
 const byDevice=new Map();for(const t of run.tests){const id=t.partAttempt||t.partId;if(!id)continue;if(!byDevice.has(id))byDevice.set(id,[]);byDevice.get(id).push(t)}
 const deviceGroups=[...byDevice].map(([id,tests])=>({id,partId:tests[0].partId??null,count:tests.length,failed:tests.filter(t=>t.outcome==='fail').length,first:tests[0].source,last:tests.at(-1).source,testIds:tests.map(x=>x.id)})).sort((a,b)=>b.failed-a.failed||a.id.localeCompare(b.id));
 const counts={pass:0,fail:0,unknown:0,not_executed:0};for(const t of run.tests)counts[t.outcome]++;
 return {...run,summary:{records:run.index.length,tests:run.tests.length,counts,partAttempts:run.parts.length,completedAttempts:run.parts.filter(p=>p.complete).length,reportedPartFails:run.parts.filter(p=>p.outcome==='fail').length,anomalyEvents:run.anomalies.length,diagnostics:run.diagnostics.length,unassociatedTests:run.tests.filter(t=>!t.partAttempt&&!t.partId).length},testGroups:groups,siteGroups:sites,deviceGroups,anomalyGroups:summarizeEvents(run.anomalies),limitations:['Partial STDF V4 parser: FAR, PIR, PRR, PTR, DTR; MIR and FTR prefixes; all other records indexed but not interpreted.','Reported fail/unknown flags and numeric discrepancies are evidence, not root cause or device acceptance. Retest attempts remain separate; no yield or good-device conclusion.','Text/CSV require explicit supported tokens/columns; unclassified lines retained, not interpreted.','Base-unit PTR values compared only when usable and unit/limits match. No Cpk, statistical significance, or cross-unit conversion inferred.','Offsets reference original unchanged source; preserve it separately.']};
}
export function analyze(input,{name='input',format='auto'}={}){
 const bytes=typeof input==='string'?new TextEncoder().encode(input):input instanceof Uint8Array?input:new Uint8Array(input);
 if(bytes.length>MAX_BYTES)throw Error('Input exceeds 25 MB limit.');
 if(format==='auto'){const lower=name.toLowerCase();format=lower.endsWith('.csv')?'csv':lower.endsWith('.stdf')||lower.endsWith('.std')||bytes[2]===0&&bytes[3]===10?'stdf':'text'}
 return summarize(format==='stdf'?parseSTDF(bytes,{name}):parseText(input,{name,format}));
}
function compareGroups(a,b,scope){
 const am=new Map(a.map(x=>[x.key,x])),bm=new Map(b.map(x=>[x.key,x])),keys=[...new Set([...am.keys(),...bm.keys()])];
 return keys.map(key=>{
  const x=am.get(key),y=bm.get(key);
  if(!x||!y)return {key,scope,state:x?'missing_candidate':'new_candidate',baseline:x||null,candidate:y||null,reason:'Test group absent in one run; not a pass/fail change.'};
  const identityProblems=[];
  if(x.testNames.length>1||y.testNames.length>1||x.testNames.length&&y.testNames.length&&x.testNames[0]!==y.testNames[0])identityProblems.push('Test labels differ or collide.');
  if(!x.testNames.length||!y.testNames.length)identityProblems.push('At least one test label is missing; numeric ID alone may not identify same test.');
  const ratioDelta=x.reportedFailRatio!=null&&y.reportedFailRatio!=null&&!identityProblems.length?y.reportedFailRatio-x.reportedFailRatio:null;
  const reasons=[...identityProblems];
  const xn=x.numeric,yn=y.numeric;
  if(!xn.usableCount||!yn.usableCount)reasons.push('No usable numeric samples in one run.');
  if(xn.unitMissing||yn.unitMissing||xn.units.length!==1||yn.units.length!==1||xn.units[0]!==yn.units[0])reasons.push('Units absent, mixed or different.');
  if(xn.limitPairs.length!==1||yn.limitPairs.length!==1||JSON.stringify(xn.limitPairs)!==JSON.stringify(yn.limitPairs)||xn.limitPairs[0]?.every(v=>v==null)||yn.limitPairs[0]?.every(v=>v==null))reasons.push('Logged limits absent, mixed or different.');
  let medianDelta=!reasons.length&&xn.median!=null&&yn.median!=null?yn.median-xn.median:null;
  const notes=[];if(x.total!==y.total)notes.push('Different execution counts; compare denominators, not raw fail-count changes alone.');if(x.counts.unknown||y.counts.unknown||x.counts.not_executed||y.counts.not_executed)notes.push('Unknown/not-executed excluded from reported flag ratio.');if(ratioDelta===null)notes.push('Reported ratio delta unavailable or identity uncertain.');
  return {key,scope,state:identityProblems.length?'identity_uncertain':'matched',baseline:x,candidate:y,reportedFailDelta:y.counts.fail-x.counts.fail,reportedFailRatioDelta:ratioDelta,medianDelta,numericComparable:medianDelta!==null,numericReasons:reasons,notes}
 }).sort((x,y)=>Math.abs(y.reportedFailDelta??0)-Math.abs(x.reportedFailDelta??0)||x.key.localeCompare(y.key));
}
export function compareRuns(baseline,candidate){
 if(!baseline||!candidate)throw Error('Two runs required.');
 const notes=['Comparisons are descriptive, never acceptance decisions. Confirm same program revision, population, limits, test identity and setup before interpreting.'];
 if(baseline.format!==candidate.format)notes.push('Different source formats: no groups matched across format families.');
 for(const k of ['jobName','jobRevision','partType'])if(baseline.metadata[k]&&candidate.metadata[k]&&baseline.metadata[k]!==candidate.metadata[k])notes.push('Different '+k+' observed; comparison is exploratory.');
 if(!baseline.complete||!candidate.complete)notes.push('At least one parse was incomplete; missing groups may reflect truncation.');
 if(!baseline.metadata.jobName||!candidate.metadata.jobName)notes.push('Test-program identity is not fully available in both runs; match is based on supplied labels or record numbers only.');
 if(baseline.diagnostics.length||candidate.diagnostics.length)notes.push('Parse diagnostics present; inspect them before drawing conclusions.');
 let tests=compareGroups(baseline.testGroups,candidate.testGroups,'test'),sites=compareGroups(baseline.siteGroups,candidate.siteGroups,'test-site');
 // A program/revision mismatch or incomplete run prevents numeric or ratio comparisons; keep evidence and counts.
 const incompatible=!baseline.complete||!candidate.complete||['jobName','jobRevision','partType'].some(k=>baseline.metadata[k]&&candidate.metadata[k]&&baseline.metadata[k]!==candidate.metadata[k]);
 if(incompatible)for(const g of [...tests,...sites])if(g.state==='matched'){g.numericComparable=false;g.medianDelta=null;g.reportedFailRatioDelta=null;g.numericReasons.push('Run metadata differs or source incomplete.');g.state='run_context_uncertain'}
 return {baseline:{name:baseline.name,format:baseline.format,summary:baseline.summary},candidate:{name:candidate.name,format:candidate.format,summary:candidate.summary},notes,tests,sites,counts:{matched:tests.filter(x=>x.state==='matched').length,uncertain:tests.filter(x=>x.state.includes('uncertain')).length,new:tests.filter(x=>x.state==='new_candidate').length,missing:tests.filter(x=>x.state==='missing_candidate').length,numericComparable:tests.filter(x=>x.numericComparable).length}};
}
const loc=x=>x?x.kind==='byte'?'byte '+x.offset+' ('+x.record+')':'line '+x.line+(x.endLine>x.line?'-'+x.endLine:''):'—';
const sanitize=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r?\n/g,' ').replace(/\|/g,'\\|');
export function contextPack(run,{maxGroups=35,maxChars=22000}={}){
 if(!Number.isInteger(maxGroups)||maxGroups<1||maxGroups>150000||!Number.isInteger(maxChars)||maxChars<1000||maxChars>2_000_000)throw Error('Invalid context budget.');
 const header=['# TestTrace evidence context',sanitize(run.name),'Format: '+run.format+'; parsed complete: '+run.complete,'Counts: '+JSON.stringify(run.summary),'Source: offsets/line numbers refer to the original file. This is an evidence summary, not root cause or release/acceptance assessment.','','## Repeated anomaly groups','| Code | Test | Head/site | Count | First | Last | Representative observations |','|---|---|---|---:|---|---|---|'];let body=header.join('\n'),shown=0;
 const events=new Map(run.anomalies.map(e=>[e.id,e])),tests=new Map(run.tests.map(t=>[t.id,t])),parts=new Map(run.parts.map(p=>[p.id,p]));
 function representative(event){if(!event)return '—';const q=tests.get(event.testId),p=parts.get(event.partAttempt);let detail=(event.partId||event.partAttempt||'device unknown');
 if(q){detail+='; '+q.outcome+'; '+(q.testName||q.key);if(q.rawValue!=null)detail+='; '+(q.resultUsable?'value ':'raw (not usable) ')+q.rawValue+' '+(q.unit||'(unit unknown)');if(q.low!=null||q.high!=null)detail+='; limits ['+(q.low??'—')+', '+(q.high??'—')+']';if(q.flags!=null)detail+='; flag 0x'+q.flags.toString(16);if(q.paramFlags!=null)detail+='; parm 0x'+q.paramFlags.toString(16)}
 else if(p){detail+='; part '+p.outcome+'; hard bin '+String(p.hardBin??'—')}
 if(event.source.raw)detail+='; raw: '+event.source.raw.slice(0,180)+(event.source.raw.length>180?' [excerpt]':'');
 return detail
 }
 for(const a of run.anomalyGroups){if(shown>=maxGroups)break;const first=representative(events.get(a.eventIds[0])),last=representative(events.get(a.eventIds.at(-1)));const line='\n| '+[a.code,a.testKey,a.head+'/'+a.site,a.count,loc(a.first),loc(a.last),a.count===1?first:'first: '+first+'; last: '+last].map(sanitize).join(' | ')+' |';if(body.length+line.length>maxChars-650)break;body+=line;shown++}
 body+='\n\nDisplayed '+shown+' of '+run.anomalyGroups.length+' anomaly groups; omitted '+(run.anomalyGroups.length-shown)+'. Full JSON retains every parsed anomaly and record index.\n';
 const remaining=maxChars-body.length-400;let diagnosticText='';
 for(const d of run.diagnostics){const l='- '+sanitize(d.code)+' at '+loc(d.source)+': '+sanitize(d.message)+'\n';if(diagnosticText.length+l.length>remaining)break;diagnosticText+=l;}
 body+='\n## Parse diagnostics (budget-limited)\n'+diagnosticText+'\nInspect full JSON and original source for complete evidence. No missing record was inferred.\n';return body.slice(0,maxChars);
}
export function comparisonContext(c,{maxRows=20,maxChars=8000}={}){
 if(!c)return '';
 let out='\n## Comparative context (A → B)\nA: '+sanitize(c.baseline.name)+'; B: '+sanitize(c.candidate.name)+'\n'+c.notes.map(x=>'- '+sanitize(x)).join('\n')+'\n| Test | State | A/B fails (executions) | Ratio Δ | Median Δ | First fail A/B | Comparability |\n|---|---|---|---:|---:|---|---|';
 let shown=0;for(const g of c.tests){if(shown>=maxRows)break;const line='\n| '+[g.key,g.state,(g.baseline?.counts.fail??'—')+'/'+(g.candidate?.counts.fail??'—')+' ('+(g.baseline?.total??'—')+'/'+(g.candidate?.total??'—')+')',g.reportedFailRatioDelta??'—',g.medianDelta??'—',loc(g.baseline?.firstFail)+' / '+loc(g.candidate?.firstFail),g.reason||g.numericReasons?.join('; ')||'same recorded units and limits'].map(sanitize).join(' | ')+' |';if(out.length+line.length>maxChars-150)break;out+=line;shown++}
 return out+'\nDisplayed '+shown+' of '+c.tests.length+' test comparisons; omitted '+(c.tests.length-shown)+'. Full JSON retains detail.\n';
}
export function markdown(run,comparison=null){
 let out=contextPack(run,{maxGroups:150000,maxChars:2_000_000});
 out+='\n## Test groups\n| Test | Executions | Pass | Fail | Unknown | Not executed | First fail | Last fail |\n|---|---:|---:|---:|---:|---:|---|---|\n'+run.testGroups.map(g=>'| '+[g.key,g.total,g.counts.pass,g.counts.fail,g.counts.unknown,g.counts.not_executed,loc(g.firstFail),loc(g.lastFail)].map(sanitize).join(' | ')+' |').join('\n');
 if(comparison)out+='\n\n## Comparison (baseline → candidate)\n'+comparison.notes.map(s=>'- '+sanitize(s)).join('\n')+'\n\n| Test | State | Reported fail-count change | Ratio change | Median change | Reason |\n|---|---|---:|---:|---:|---|\n'+comparison.tests.map(g=>'| '+[g.key,g.state,g.reportedFailDelta??'—',g.reportedFailRatioDelta??'—',g.medianDelta??'—',g.reason||g.numericReasons?.join('; ')||''].map(sanitize).join(' | ')+' |').join('\n');
 return out;
}
export function originalEvidence(input,source){
 if(source?.kind==='byte'){const bytes=input instanceof Uint8Array?input:new Uint8Array(input);if(!Number.isInteger(source.offset)||!Number.isInteger(source.length)||source.offset<0||source.length<0||source.offset>bytes.length)throw Error('Invalid byte source');return Array.from(bytes.subarray(source.offset,Math.min(source.offset+source.length,bytes.length))).map(x=>x.toString(16).padStart(2,'0')).join(' ')}
 if(source?.kind==='line'){const text=typeof input==='string'?input:new TextDecoder('utf-8',{fatal:true}).decode(input);if(!Number.isInteger(source.charOffset)||!Number.isInteger(source.charLength)||source.charOffset<0||source.charLength<0||source.charOffset>text.length)throw Error('Invalid line source');return text.slice(source.charOffset,source.charOffset+source.charLength)}
 throw Error('Unknown source reference');
}
