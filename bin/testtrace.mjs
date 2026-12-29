#!/usr/bin/env node
import fs from 'node:fs/promises';
import {analyzeLocal,compareLocal,evidenceLocal,contextPack,comparisonContext,markdown} from './local.mjs';
const args=process.argv.slice(2),opt=k=>{const i=args.indexOf(k);return i<0?undefined:args[i+1]};
const usage='testtrace analyze file [--input-format auto|stdf|csv|text] [--format json|md|context] [--output NEW]\ntesttrace compare baseline candidate [--format json|md|context] [--output NEW]\ntesttrace evidence file --offset BYTE --length BYTE_COUNT';
try{if(!args.length||args.includes('--help')){console.log(usage);process.exit(0)}
 let out,format=opt('--format')||'json';
 if(args[0]==='analyze'){const r=await analyzeLocal(args[1],opt('--input-format')||'auto');out=format==='md'?markdown(r):format==='context'?contextPack(r):format==='json'?JSON.stringify(r,null,2):null}
 else if(args[0]==='compare'){const r=await compareLocal(args[1],args[2]);out=format==='md'?markdown(r.candidate,r.comparison):format==='context'?contextPack(r.candidate)+comparisonContext(r.comparison):format==='json'?JSON.stringify(r,null,2):null}
 else if(args[0]==='evidence'){const offset=Number(opt('--offset')),length=Number(opt('--length'));if(!Number.isInteger(length)||length<1||length>65539)throw Error('Evidence length must be 1..65539 bytes');out=await evidenceLocal(args[1],{kind:'byte',offset,length})}
 else throw Error('Unknown command');if(out==null)throw Error('Unknown output format');if(opt('--output'))await fs.writeFile(opt('--output'),out+'\n',{flag:'wx'});else console.log(out);
}catch(e){console.error('TestTrace:',e.message);process.exitCode=1}
