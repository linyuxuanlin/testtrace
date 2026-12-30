import fs from 'node:fs/promises';import path from 'node:path';
import {MAX_BYTES} from '../src/stdf.mjs';
import {sourceRange} from '../src/evidence.mjs';
import {analyze,compareRuns,contextPack,comparisonContext,markdown,originalEvidence} from '../src/core.mjs';

// Native filesystem messages can include the entire user-supplied path.
function fileFailure(error){
 switch(error.code){
  case 'ENOENT': throw Error('File or directory not found (ENOENT)');
  case 'EEXIST': throw Error('Output already exists (EEXIST)');
  case 'EACCES': case 'EPERM': throw Error('File access denied ('+error.code+')');
  case 'ERR_INVALID_ARG_VALUE': case 'ENAMETOOLONG': case 'ENOTDIR': throw Error('Invalid file path ('+error.code+')');
  default: throw Error('File operation failed');
 }
}
export async function readLocal(file){
 if(typeof file!=='string'||!file)throw Error('Input file required');
 const s=await fs.stat(file).catch(fileFailure);
 if(!s.isFile()||s.size>MAX_BYTES)throw Error('Input must be a regular file up to 25 MB');
 return new Uint8Array(await fs.readFile(file).catch(fileFailure));
}
export function writeLocal(file,output){
 return fs.writeFile(file,output,{flag:'wx'}).catch(fileFailure);
}
export async function analyzeLocal(file,format='auto'){return analyze(await readLocal(file),{name:path.basename(file),format})}
export async function compareLocal(baseline,candidate,{baselineFormat='auto',candidateFormat='auto'}={}){const a=await analyzeLocal(baseline,baselineFormat),b=await analyzeLocal(candidate,candidateFormat);return {baseline:a,candidate:b,comparison:compareRuns(a,b)}}
export async function evidenceLocal(file,source){
 const range=sourceRange(source);
 return originalEvidence(await readLocal(file),range);
}
export {contextPack,comparisonContext,markdown};
