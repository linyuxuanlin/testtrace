import fs from 'node:fs/promises';import path from 'node:path';
import {MAX_BYTES} from '../src/stdf.mjs';
import {analyze,compareRuns,contextPack,comparisonContext,markdown,originalEvidence} from '../src/core.mjs';
export async function readLocal(file){if(typeof file!=='string'||!file)throw Error('Input file required');const s=await fs.stat(file);if(!s.isFile()||s.size>MAX_BYTES)throw Error('Input must be a regular file up to 25 MB');return new Uint8Array(await fs.readFile(file))}
export async function analyzeLocal(file,format='auto'){return analyze(await readLocal(file),{name:path.basename(file),format})}
export async function compareLocal(baseline,candidate,{baselineFormat='auto',candidateFormat='auto'}={}){const a=await analyzeLocal(baseline,baselineFormat),b=await analyzeLocal(candidate,candidateFormat);return {baseline:a,candidate:b,comparison:compareRuns(a,b)}}
export async function evidenceLocal(file,source){return originalEvidence(await readLocal(file),source)}
export {contextPack,comparisonContext,markdown};
