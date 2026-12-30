import {citation} from './evidence.mjs';
export {originalEvidence} from './evidence.mjs';
import {parseSTDF,MAX_BYTES} from './stdf.mjs';import {parseText} from './text.mjs';
const uniq=a=>[...new Set(a.filter(v=>v!=null&&v!==''))];
const exceedsPrecision=n=>Math.abs(n)>Number.MAX_SAFE_INTEGER;
function median(values,decimal) {
 const v=[...values].sort((a,b)=>a-b), mid=Math.floor(v.length/2);
 if(v.length%2)return v[mid];
 const a=v[mid-1], b=v[mid];
 if(a===b)return a;
 const midpoint=(a+b)/2;
 // Distinct large decimal readings can lose their difference during
 // arithmetic even when each spelling round-trips independently.
 if(decimal&&(exceedsPrecision(a)||exceedsPrecision(b)||midpoint===a||midpoint===b))return null;
 return midpoint;
}
function accumulate(items,keyOf,complete){
 const map=new Map();
 for(const t of items){const key=keyOf(t);if(!map.has(key))map.set(key,[]);map.get(key).push(t)}
 return [...map.entries()].map(([key,rows])=>{
  const counts={pass:0,fail:0,unknown:0,not_executed:0};
  for(const r of rows)counts[r.outcome]++;
  const explicit=counts.pass+counts.fail;
  // Check every row, including rows excluded from arithmetic. Missing metadata
  // must not disappear along with a bad result.
  const values=rows.filter(r=>r.resultUsable&&Number.isFinite(r.value)).map(r=>r.value);
  const units=uniq(rows.map(r=>r.unit)),unitMissing=rows.some(r=>!r.unit?.trim());
  const limitPairs=uniq(rows.map(r=>JSON.stringify([r.low,r.high]))).map(JSON.parse);
  const limitsValid=limitPairs.length===1&&limitPairs[0].every(Number.isFinite)&&limitPairs[0][0]<=limitPairs[0][1];
  const expected=rows.some(r=>r.kind==='PTR'||r.measurementExpected);
  const allResultsUsable=values.length===rows.length&&explicit===rows.length;
  const showStats=complete&&allResultsUsable&&units.length===1&&!unitMissing&&limitsValid;
  const numeric={
   expected,usableCount:values.length,allResultsUsable,units,unitMissing,limitPairs,limitsValid,
   median:showStats?median(values,rows[0].kind!=='PTR'):null,
   min:showStats?values.reduce((a,b)=>Math.min(a,b)):null,
   max:showStats?values.reduce((a,b)=>Math.max(a,b)):null,
  };
  return {
   key,testKey:rows[0].key,testNum:rows[0].testNum,testNames:uniq(rows.map(r=>r.testName)),
   labelMissing:rows.some(r=>!r.testName?.trim()),heads:uniq(rows.map(r=>r.head)),sites:uniq(rows.map(r=>r.site)),
   counts,total:rows.length,knownCount:explicit,reportedFailRatio:explicit?counts.fail/explicit:null,
   first:rows[0].source,last:rows.at(-1).source,firstFail:rows.find(r=>r.outcome==='fail')?.source||null,
   lastFail:rows.findLast(r=>r.outcome==='fail')?.source||null,testIds:rows.map(x=>x.id),
   failIds:rows.filter(r=>r.outcome==='fail').map(r=>r.id),numeric,
  };
 }).sort((a,b)=>b.counts.fail-a.counts.fail||b.total-a.total||a.key.localeCompare(b.key));
}
function summarizeEvents(anomalies){
 const map=new Map();for(const a of anomalies){const key=JSON.stringify([a.code,a.testKey??null,a.head??null,a.site??null]);if(!map.has(key))map.set(key,[]);map.get(key).push(a)}
 return [...map.entries()].map(([key,rows])=>({key,code:rows[0].code,testKey:rows[0].testKey??null,head:rows[0].head??null,site:rows[0].site??null,count:rows.length,first:rows[0].source,last:rows.at(-1).source,eventIds:rows.map(r=>r.id),devices:uniq(rows.map(r=>r.partId)),attempts:uniq(rows.map(r=>r.partAttempt))})).sort((a,b)=>b.count-a.count||a.code.localeCompare(b.code));
}
export function summarize(run){
 const groups=accumulate(run.tests,x=>x.key,run.complete),sites=accumulate(run.tests,x=>JSON.stringify([x.key,x.head,x.site]),run.complete);
 const byDevice=new Map();for(const t of run.tests){const id=t.partAttempt||t.partId;if(!id)continue;if(!byDevice.has(id))byDevice.set(id,[]);byDevice.get(id).push(t)}
 const deviceGroups=[...byDevice].map(([id,tests])=>({id,partId:tests[0].partId??null,count:tests.length,failed:tests.filter(t=>t.outcome==='fail').length,first:tests[0].source,last:tests.at(-1).source,testIds:tests.map(x=>x.id)})).sort((a,b)=>b.failed-a.failed||a.id.localeCompare(b.id));
 const counts={pass:0,fail:0,unknown:0,not_executed:0};for(const t of run.tests)counts[t.outcome]++;
 return {...run,summary:{records:run.index.length,tests:run.tests.length,counts,partAttempts:run.parts.length,completedAttempts:run.parts.filter(p=>p.complete).length,reportedPartFails:run.parts.filter(p=>p.outcome==='fail').length,anomalyEvents:run.anomalies.length,diagnostics:run.diagnostics.length,unassociatedTests:run.tests.filter(t=>!t.partAttempt&&!t.partId).length},testGroups:groups,siteGroups:sites,deviceGroups,anomalyGroups:summarizeEvents(run.anomalies),limitations:['Partial STDF V4 parser: FAR, PIR, PRR, PTR, DTR; MIR and FTR prefixes; all other records indexed but not interpreted.','Reported fail/unknown flags and numeric discrepancies are evidence, not root cause or device acceptance. Retest attempts remain separate; no yield or good-device conclusion.','Unclassified text/CSV rows make coverage incomplete. Counts describe recognized records only.','Medians require usable measurements throughout, one unit and consistent finite low and high limits. No unit conversion or statistical inference.','Offsets reference original unchanged source; preserve it separately.']};
}
export function analyze(input,{name='input',format='auto'}={}){
 const bytes=typeof input==='string'?new TextEncoder().encode(input):input instanceof Uint8Array?input:new Uint8Array(input);
 if(bytes.length>MAX_BYTES)throw Error('Input exceeds 25 MB limit.');
 if(format==='auto'){const lower=name.toLowerCase();format=lower.endsWith('.csv')?'csv':lower.endsWith('.stdf')||lower.endsWith('.std')||bytes[2]===0&&bytes[3]===10?'stdf':'text'}
 return summarize(format==='stdf'?parseSTDF(bytes,{name}):parseText(input,{name,format}));
}
function compareGroups(a,b,scope,incompatible,decimal){
 const am=new Map(a.map(x=>[x.key,x])),bm=new Map(b.map(x=>[x.key,x])),keys=[...new Set([...am.keys(),...bm.keys()])];
 return keys.map(key=>{
  const x=am.get(key),y=bm.get(key);
  const group={key,scope,baseline:x||null,candidate:y||null,reportedFailDelta:null,reportedFailRatioDelta:null,medianDelta:null,numericComparable:false,ratioComparable:false};
  if(!x||!y)return {...group,state:x?'missing_candidate':'new_candidate',reason:'Test group absent in one run; not a pass/fail change.'};
  const reasons=[];
  if(x.testNames.length>1||y.testNames.length>1||x.testNames.length&&y.testNames.length&&x.testNames[0]!==y.testNames[0])reasons.push('Test labels differ or collide.');
  if(x.labelMissing||y.labelMissing)reasons.push('At least one test label is missing; numeric ID alone may not identify same test.');
  group.state=reasons.length?'identity_uncertain':incompatible?'run_context_uncertain':'matched';
  if(incompatible)reasons.push('Run metadata differs or source incomplete.');
  if(x.total!==y.total)reasons.push('Execution counts differ.');
  // This is a literal count of observed flags, including when some other
  // outcomes are unknown. It is never a rate or an improvement indicator.
  if(!reasons.length)group.reportedFailDelta=y.counts.fail-x.counts.fail;
  if(x.knownCount!==x.total||y.knownCount!==y.total)reasons.push('Unknown or unexecuted outcomes prevent comparison.');
  const xn=x.numeric,yn=y.numeric;
  const flagsOnly=xn.expected===false&&yn.expected===false;
  if(!flagsOnly){
   if(!xn.allResultsUsable||!yn.allResultsUsable)reasons.push('Measurement coverage incomplete or values unusable.');
   if(xn.unitMissing||yn.unitMissing||xn.units.length!==1||yn.units.length!==1||xn.units[0]!==yn.units[0])reasons.push('Units absent, mixed or different.');
   if(!xn.limitsValid||!yn.limitsValid||JSON.stringify(xn.limitPairs)!==JSON.stringify(yn.limitPairs))reasons.push('Low and high limits missing, invalid, inverted or inconsistent.');
  }
  if(!reasons.length)group.reportedFailRatioDelta=y.reportedFailRatio-x.reportedFailRatio;
  if(flagsOnly)reasons.push('Status only. No measurements reported.');
  if(!reasons.length){
   const a=xn.median,b=yn.median;
   if(a==null||b==null)reasons.push('Median arithmetic exceeds supported precision.');
   else if(!Number.isFinite(b-a))reasons.push('Median difference outside finite range.');
   else if(decimal&&a!==b&&[a,b,b-a].some(exceedsPrecision))
    reasons.push('Median arithmetic exceeds supported precision.');
   else group.medianDelta=b-a;
  }
  group.numericComparable=group.medianDelta!==null;
  group.ratioComparable=group.reportedFailRatioDelta!==null;
  group.numericReasons=reasons;
  group.notes=group.ratioComparable?[]:['Ratio delta withheld. Compare observed counts with caution.'];
  return group;
 }).sort((x,y)=>Math.abs(y.reportedFailDelta??0)-Math.abs(x.reportedFailDelta??0)||x.key.localeCompare(y.key));
}
export function compareRuns(baseline,candidate){
 if(!baseline||!candidate)throw Error('Two runs required.');
 const notes=['Comparisons are descriptive, never acceptance decisions. Confirm same program revision, population, limits, test identity and setup before interpreting.'];
 let incompatible=!baseline.complete||!candidate.complete;
 if(baseline.format!==candidate.format)notes.push('Different source formats: no groups matched across format families.');
 for(const k of ['jobName','jobRevision','partType'])if(baseline.metadata[k]&&candidate.metadata[k]&&baseline.metadata[k]!==candidate.metadata[k]){
  notes.push('Different '+k+' observed. Deltas withheld.');
  incompatible=true;
 }
 if(!baseline.complete||!candidate.complete)notes.push('Incomplete coverage. Rows or records may be missing. All deltas withheld.');
 if(!baseline.metadata.jobName||!candidate.metadata.jobName)notes.push('Test-program identity is not fully available in both runs; match is based on supplied labels or record numbers only.');
 if(baseline.diagnostics.length||candidate.diagnostics.length)notes.push('Parse diagnostics present; inspect them before drawing conclusions.');
 const decimal=baseline.format==='text'||baseline.format==='csv';
 const tests=compareGroups(baseline.testGroups,candidate.testGroups,'test',incompatible,decimal);
 const sites=compareGroups(baseline.siteGroups,candidate.siteGroups,'test-site',incompatible,decimal);
 const describe=r=>({
  name:r.name,format:r.format,complete:r.complete,summary:r.summary,
  diagnostic:r.diagnostics.find(d=>d.affectsCompleteness)||r.diagnostics[0]||null,
 });
 return {baseline:describe(baseline),candidate:describe(candidate),notes,tests,sites,counts:{
  matched:tests.filter(x=>x.state==='matched').length,uncertain:tests.filter(x=>x.state.includes('uncertain')).length,
  new:tests.filter(x=>x.state==='new_candidate').length,missing:tests.filter(x=>x.state==='missing_candidate').length,
  numericComparable:tests.filter(x=>x.numericComparable).length,ratioComparable:tests.filter(x=>x.ratioComparable).length,
 }};
}
const loc=x=>x?x.kind==='byte'?'byte '+x.offset+(x.record?' ('+x.record+')':''):'line '+x.line+(x.endLine>x.line?'-'+x.endLine:''):'∅';
const located=source=>source?loc(source)+citation(source):'∅';
const diagnosticExample=d=>d.code+' at '+loc(d.source)+citation(d.source,d);
const sanitize=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\r\n]+/g,' ').replace(/\|/g,'\\|');
// Keep evidence markers in untrusted names and excerpts distinct from report references.
const field=value=>sanitize(value).replace(/source=(?=\s*\{)/g,'source&#61;');
function rawExcerpt(raw){
 const limit=180;
 if(raw.length<=limit)return raw;
 // Keep the UTF-16 budget even when a surrogate pair straddles the cut.
 const end=raw.codePointAt(limit-1)>0xffff?limit-1:limit;
 return raw.slice(0,end)+' [excerpt]';
}
export function contextPack(run,{maxGroups=35,maxChars=22000,side}={}){
 if(!Number.isInteger(maxGroups)||maxGroups<1||maxGroups>150000||!Number.isInteger(maxChars)||maxChars<1000||maxChars>2_000_000)throw Error('Invalid context budget.');
 const total=run.anomalyGroups.length;
 const groupFooter=n=>'\n\nDisplayed '+n+' of '+total+' anomaly groups; omitted '+(total-n)+'. Full JSON retains every parsed anomaly and record index.\n';
 const diagnosticHeader='\n## Parse diagnostics (budget-limited)\n';
 const diagnosticFooter=n=>'Diagnostics omitted '+(run.diagnostics.length-n)+'. Inspect full JSON and original source.\n';
 let body=[
  '# TestTrace evidence context'+(side==='a'?' (A baseline)':side==='b'?' (B candidate)':''),
  'Format: '+run.format+'; parsed complete: '+run.complete,
  run.complete?'Coverage concerns the supported schema only. Check measurement diagnostics.':'Incomplete coverage. Counts include recognized records only. Deltas withheld.',
  'Counts: '+JSON.stringify(run.summary),
  'Offsets and line numbers refer to the original file. This summary cannot establish cause or acceptance.',
  'Pass each source JSON to read_original_evidence with the same authorized absolute input.',
 ].join('\n');
 // Reserve both omission counts before adding any user-controlled text.
 const required=groupFooter(0).length+diagnosticHeader.length+diagnosticFooter(0).length;
 const space=maxChars-body.length-required;
 const name=run.name.length<=space?'\nFile: '+field(run.name):'';
 body+=name&&name.length<=space?name:'\n[File name omitted]';
 const table='\n\n## Repeated anomaly groups\n| Code | Test | Head/site | Count | First | Last | Representative observations |\n|---|---|---|---:|---|---|---|';
 let shown=0;
 const events=new Map(run.anomalies.map(e=>[e.id,e])),tests=new Map(run.tests.map(t=>[t.id,t])),parts=new Map(run.parts.map(p=>[p.id,p]));
 function representative(event){if(!event)return '∅';const q=tests.get(event.testId),p=parts.get(event.partAttempt);let detail=(event.partId||event.partAttempt||'device unknown');
 if(q){detail+='; '+q.outcome+'; '+(q.testName||q.key);if(q.rawValue!=null)detail+='; '+(q.resultUsable?'value ':'raw (not usable) ')+q.rawValue+' '+(q.unit||'(unit unknown)');if(q.low!=null||q.high!=null)detail+='; limits ['+(q.low??'∅')+', '+(q.high??'∅')+']';if(q.flags!=null)detail+='; flag 0x'+q.flags.toString(16);if(q.paramFlags!=null)detail+='; parm 0x'+q.paramFlags.toString(16)}
 else if(p){detail+='; part '+p.outcome+'; hard bin '+String(p.hardBin??'∅')}
 if(event.source?.raw)detail+='; raw: '+rawExcerpt(event.source.raw);
 return detail
 }
 for(const a of run.anomalyGroups){
  if(shown>=maxGroups)break;
  const first=representative(events.get(a.eventIds[0])),last=representative(events.get(a.eventIds.at(-1)));
  const line=(shown?'':table)+'\n| '+[a.code,field(a.testKey),field(a.head+'/'+a.site),a.count,
   located(a.first),a.count===1?loc(a.last):located(a.last),
   field(a.count===1?first:'first: '+first+'; last: '+last)].join(' | ')+' |';
  // Leave room for diagnostics when the anomaly table fills the budget.
  if(body.length+line.length>maxChars-650)break;
  body+=line;
  shown++;
 }
 body+=groupFooter(shown)+diagnosticHeader;
 let shownDiagnostics=0;
 for(const d of run.diagnostics){
  const line='- '+sanitize(d.code)+' at '+loc(d.source)+': '+field(d.message)+citation(d.source,d)+'\n';
  if(body.length+line.length+diagnosticFooter(shownDiagnostics+1).length>maxChars)break;
  body+=line;
  shownDiagnostics++;
 }
 return body+diagnosticFooter(shownDiagnostics);
}
function comparisonTable(c,title,maxRows,maxChars){
 const side=(label,r)=>{
  const d=r.diagnostic;
  return label+' · '+field(r.name)+' · parsed complete: '+r.complete+' · diagnostics '+r.summary.diagnostics+
   (d?' (example '+diagnosticExample(d)+')':'');
 };
 const observed=g=>g?g.counts.fail+'/'+g.knownCount+'/'+g.total:'absent';
 let out=['',title,side('A baseline',c.baseline),side('B candidate',c.candidate),
  ...c.notes.map(x=>'- '+sanitize(x)),
  'Observed fails / known outcomes / records. Count changes describe flags only. ∅ means unavailable.','',
  '| Test | State | A | B | Observed fail Δ | Ratio Δ | Median Δ | First fail A/B | Comparability |',
  '|---|---|---|---|---:|---:|---:|---|---|'].join('\n');
 let shown=0;
 for(const g of c.tests){
  if(shown>=maxRows)break;
  const reason=g.reason||[...g.numericReasons,...g.notes].join(' ')||'Matching units and limits.';
  const line='\n| '+[field(g.key),g.state,observed(g.baseline),observed(g.candidate),g.reportedFailDelta??'∅',
   g.reportedFailRatioDelta??'∅',g.medianDelta==null?'∅':g.medianDelta+' '+field(g.candidate.numeric.units[0]),
   'A '+located(g.baseline?.firstFail)+' / B '+located(g.candidate?.firstFail),field(reason)].join(' | ')+' |';
  if(out.length+line.length>maxChars-150)break;
  out+=line;
  shown++;
 }
 const footer='\nDisplayed '+shown+' of '+c.tests.length+' test comparisons; omitted '+(c.tests.length-shown)+'. Full JSON retains detail.\n';
 if(out.length+footer.length>maxChars){
  const warning=!c.baseline.complete||!c.candidate.complete?'Incomplete coverage. All deltas withheld.':'Comparison exceeds budget.';
  let compact=warning;
  const sides=[['A',c.baseline],['B',c.candidate]].filter(([,run])=>run.diagnostic);
  const omitted=n=>n?'\nDiagnostic examples omitted '+n+'.':'';
  let remaining=sides.length;
  for(const [label,run] of sides){
   const line='\n'+label+' '+diagnosticExample(run.diagnostic);
   if(compact.length+line.length+omitted(remaining-1).length+footer.length<=maxChars){
    compact+=line;
    remaining--;
   }
  }
  return compact+omitted(remaining)+footer;
 }
 return out+footer;
}
export function comparisonContext(c,{maxRows=20,maxChars=8000}={}){
 if(!Number.isInteger(maxRows)||maxRows<0||maxRows>150000||!Number.isInteger(maxChars)||maxChars<256||maxChars>2_000_000)throw Error('Invalid comparison context budget.');
 return c?comparisonTable(c,'## Comparative context (A → B)',maxRows,maxChars):'';
}
export function markdown(run,comparison=null,side){
 if(comparison&&!side){
  if(run.summary===comparison.baseline.summary)side='a';
  else if(run.summary===comparison.candidate.summary)side='b';
 }
 let out=contextPack(run,{maxGroups:150000,maxChars:2_000_000,side});
 out+='\n## Test groups\n| Test | Executions | Pass | Fail | Unknown | Not executed | First fail | Last fail |\n|---|---:|---:|---:|---:|---:|---|---|\n'+run.testGroups.map(g=>'| '+[field(g.key),g.total,g.counts.pass,g.counts.fail,g.counts.unknown,g.counts.not_executed,located(g.firstFail),located(g.lastFail)].join(' | ')+' |').join('\n');
 if(comparison)out+=comparisonTable(comparison,'## Comparison (baseline → candidate)',Infinity,Infinity);
 return out;
}
