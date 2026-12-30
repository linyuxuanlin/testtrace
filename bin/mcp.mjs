#!/usr/bin/env node
import readline from 'node:readline';import path from 'node:path';
import {createRequire} from 'node:module';
import {analyzeLocal,compareLocal,evidenceLocal,contextPack,comparisonContext} from './local.mjs';
import {sourceSchema} from '../src/evidence.mjs';

const {name,version}=createRequire(import.meta.url)('../package.json');
const file={type:'string',description:'Absolute path to a user-authorized local file'};
const schema=(properties,required)=>({type:'object',properties,required,additionalProperties:false});
const tools=[
 {
  name:'analyze_test_log',
  description:'Analyze authorized local data. Default context has representative source JSON for read_original_evidence, explicit omissions and no root cause assertion. Full gives the record/line index.',
  inputSchema:schema({input:file,format:{enum:['auto','stdf','csv','text']},output:{enum:['context','full']}},['input']),
 },
 {
  name:'compare_test_runs',
  description:'Compare two authorized local runs. Read A sources with baseline input and B with candidate. Inspect coverage and diagnostics. Null deltas are unavailable. Counts alone cannot establish improvement. Full retains both runs.',
  inputSchema:schema({baseline:file,candidate:file,output:{enum:['summary','full']}},['baseline','candidate']),
 },
 {
  name:'read_original_evidence',
  description:'Read exact original bytes as hex or decoded text. Pass the source object from context and the same unchanged authorized absolute input.',
  inputSchema:schema({input:file,source:sourceSchema},['input','source']),
 },
];
const reply=(id,result,error)=>{if(id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(error?{error}:{result})})+'\n')};
const absolute=p=>{if(typeof p!=='string'||!path.isAbsolute(p))throw Error('Absolute local path required.');return p};
for await(const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){
 let m;try{if(line.length>1024*1024)throw Error('Request too large');m=JSON.parse(line);if(m.method==='initialize')reply(m.id,{protocolVersion:m.params?.protocolVersion||'2025-06-18',capabilities:{tools:{}},serverInfo:{name,version}});else if(m.method==='ping')reply(m.id,{});else if(m.method==='tools/list')reply(m.id,{tools});
 else if(m.method==='tools/call'){try{const a=m.params.arguments||{};let content;
 if(m.params.name==='analyze_test_log'){const r=await analyzeLocal(absolute(a.input),a.format||'auto');content=a.output==='full'?JSON.stringify(r):contextPack(r)}
 else if(m.params.name==='compare_test_runs'){const r=await compareLocal(absolute(a.baseline),absolute(a.candidate));content=a.output==='full'?JSON.stringify(r):comparisonContext(r.comparison)}
 else if(m.params.name==='read_original_evidence'){if(Object.keys(a).some(k=>k!=='input'&&k!=='source'))throw Error('Expected only input and source');content=await evidenceLocal(absolute(a.input),a.source)}
 else throw Error('Unknown tool');reply(m.id,{content:[{type:'text',text:content}]})}catch(e){reply(m.id,{isError:true,content:[{type:'text',text:e.message}]})}}
 else if(m.id!==undefined)reply(m.id,null,{code:-32601,message:'Method not found'});
 }catch(e){reply(m?.id??null,null,{code:-32700,message:'Invalid request'})}
}
