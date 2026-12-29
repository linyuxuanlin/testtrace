import {analyze,compareRuns} from './core.mjs';
self.onmessage=e=>{try{const {a,b}=e.data;const baseline=analyze(a.bytes,{name:a.name,format:a.format}),candidate=b?analyze(b.bytes,{name:b.name,format:b.format}):null;self.postMessage({baseline,candidate,comparison:candidate?compareRuns(baseline,candidate):null})}catch(err){self.postMessage({error:err.message})}};
