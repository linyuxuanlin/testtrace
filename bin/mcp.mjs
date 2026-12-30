#!/usr/bin/env node
import readline from 'node:readline';import path from 'node:path';
import {analyzeLocal,compareLocal,evidenceLocal,contextPack,comparisonContext} from './local.mjs';
const inputSchema={type:'object',properties:{input:{type:'string',description:'Absolute path to user-authorized local log'},format:{enum:['auto','stdf','csv','text']},output:{enum:['context','full']}},required:['input'],additionalProperties:false};
const tools=[{name:'analyze_test_log',description:'Analyze authorized local data. Default context has evidence groups, explicit omissions, no root cause assertion; full gives record/line index.',inputSchema},{name:'compare_test_runs',description:'Compare two authorized local runs. Inspect coverage and diagnostic locations. Null deltas are unavailable. Counts alone cannot establish improvement. Full output retains both runs.',inputSchema:{type:'object',properties:{baseline:{type:'string'},candidate:{type:'string'},output:{enum:['summary','full']}},required:['baseline','candidate'],additionalProperties:false}},{name:'read_original_evidence',description:'Read referenced original local bytes or line slice, never modifies source.',inputSchema:{type:'object',properties:{input:{type:'string'},source:{type:'object'}},required:['input','source'],additionalProperties:false}}];
const reply=(id,result,error)=>{if(id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...(error?{error}:{result})})+'\n')};
const absolute=p=>{if(typeof p!=='string'||!path.isAbsolute(p))throw Error('Absolute local path required.');return p};
for await(const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){
 let m;try{if(line.length>1024*1024)throw Error('Request too large');m=JSON.parse(line);if(m.method==='initialize')reply(m.id,{protocolVersion:m.params?.protocolVersion||'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'testtrace',version:'0.1.0'}});else if(m.method==='ping')reply(m.id,{});else if(m.method==='tools/list')reply(m.id,{tools});
 else if(m.method==='tools/call'){try{const a=m.params.arguments||{};let content;
 if(m.params.name==='analyze_test_log'){const r=await analyzeLocal(absolute(a.input),a.format||'auto');content=a.output==='full'?JSON.stringify(r):contextPack(r)}
 else if(m.params.name==='compare_test_runs'){const r=await compareLocal(absolute(a.baseline),absolute(a.candidate));content=a.output==='full'?JSON.stringify(r):comparisonContext(r.comparison)}
 else if(m.params.name==='read_original_evidence'){if(a.source?.length>65539||a.source?.charLength>65539)throw Error('Evidence slice exceeds limit');content=await evidenceLocal(absolute(a.input),a.source)}
 else throw Error('Unknown tool');reply(m.id,{content:[{type:'text',text:content}]})}catch(e){reply(m.id,{isError:true,content:[{type:'text',text:e.message}]})}}
 else if(m.id!==undefined)reply(m.id,null,{code:-32601,message:'Method not found'});
 }catch(e){reply(m?.id??null,null,{code:-32700,message:'Invalid request'})}
}
