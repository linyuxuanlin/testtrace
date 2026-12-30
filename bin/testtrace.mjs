#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {analyzeLocal,compareLocal,evidenceLocal,writeLocal,contextPack,comparisonContext,markdown} from './local.mjs';
const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i<0?undefined:args[i+1]};
const usage='testtrace analyze file [--input-format auto|stdf|csv|text] [--format json|md|context] [--output NEW]\ntesttrace compare baseline candidate [--format json|md|context] [--output NEW]\ntesttrace evidence file (--source JSON | --offset BYTE --length BYTE_COUNT) [--output NEW]';

function evidenceArgs(args){
 const options=Object.fromEntries(['source','offset','length','output'].map(k=>[k,{type:'string',multiple:true}]));
 let parsed;
 try{parsed=parseArgs({args,options,allowPositionals:true})}
 catch{throw Error(usage)}
 const {values,positionals}=parsed;
 if(positionals.length!==1||Object.values(values).some(v=>v.length!==1))throw Error(usage);
 const {source,offset,length}=values;
 const input=positionals[0],output=values.output?.[0];
 if(source){
  if(offset||length)throw Error('Use --source alone or --offset with --length');
  try{return {input,output,source:JSON.parse(source[0])}}
  catch{throw Error('Invalid JSON for --source')}
 }
 if(!/^\d+$/.test(offset?.[0])||!/^\d+$/.test(length?.[0]))throw Error(usage);
 return {input,output,source:{kind:'byte',offset:Number(offset[0]),length:Number(length[0])}};
}
try{
 const help=args.some((arg,i)=>arg==='--help'&&!(args[0]==='evidence'&&args[i-1]==='--source'));
 if(!args.length||help){console.log(usage);process.exit(0)}
 let out,output=opt('--output'),format=opt('--format')||'json';
 if(args[0]==='analyze'){const r=await analyzeLocal(args[1],opt('--input-format')||'auto');out=format==='md'?markdown(r):format==='context'?contextPack(r):format==='json'?JSON.stringify(r,null,2):null}
 else if(args[0]==='compare'){const r=await compareLocal(args[1],args[2]);out=format==='md'?markdown(r.candidate,r.comparison):format==='context'?contextPack(r.candidate,{side:'b'})+comparisonContext(r.comparison):format==='json'?JSON.stringify(r,null,2):null}
 else if(args[0]==='evidence'){const request=evidenceArgs(args.slice(1));output=request.output;out=await evidenceLocal(request.input,request.source)}
 else throw Error('Unknown command');if(out==null)throw Error('Unknown output format');if(output)await writeLocal(output,out+'\n');else console.log(out);
}catch(e){console.error('TestTrace:',e.message);process.exitCode=1}
