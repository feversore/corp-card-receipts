import {readFile,writeFile,mkdir} from 'node:fs/promises';
const files=['index.html','app.js','main.js','style.css','icons.js','rules.js','local.js','recognition.js','icon.svg'];
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',wasm:'application/wasm',gz:'application/gzip'};
const assets={};for(const path of files)assets['/'+path]={type:types[path.split('.').at(-1)]||'text/plain',body:(await readFile('dist/'+path)).toString('base64')};
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js','const ASSETS='+JSON.stringify(assets)+';\n'+await readFile('server/openai.js','utf8')+'\n'+await readFile('server/site-proxy.js','utf8'));
await writeFile('dist/.openai/hosting.json',await readFile('.openai/hosting.json'));
console.log(`Built ${files.length} assets and Sites API gateway`);
