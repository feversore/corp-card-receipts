import {webFiles,webWorker} from './web-assets.mjs';
import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
const files=['index.html','app.js','main.js','device.js','style.css','icons.js','rules.js','local.js','recognition.js','icon.svg','brand.png','admin.html','admin.js'];
files.push(...webFiles);
files.push('safari-test.html','safari-setup.html','safari-setup.css','safari-bridge.js','safari-test.js');
await import('./prepare-ocr.mjs');
files.push(...['kor.traineddata.gz','worker.min.js','tesseract-core-lstm.js','tesseract-core-lstm.wasm','tesseract.esm.min.js','LICENSE','LICENSE.md','worker.min.js.LICENSE.txt','tesseract.min.js.LICENSE.txt'].map(name=>'ocr-assets/'+name));
files.push('paddle-compare-worker.js','ocr-compare.html','ocr-compare.js','web-ocr-engines.js','web-ocr-rows.js','parse.js');
try{await readFile('dist/downloads/receipts-android.apk');files.push('downloads/receipts-android.apk');}catch(e){if(e.code!=='ENOENT')throw e;}
const types={png:'image/png',apk:'application/vnd.android.package-archive',html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',wasm:'application/wasm',gz:'application/gzip'};
const assets={};for(const path of files)assets['/'+path]={type:types[path.split('.').at(-1)]||'text/plain',body:(await readFile('dist/'+path)).toString('base64')};
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js','const ASSETS='+JSON.stringify(assets)+';\n'+(await readFile('server/ocr-runtime.js','utf8')).replace('export const paddleWorkerPolicy','const paddleWorkerPolicy')+'\n'+await readFile('server/openai.js','utf8')+'\n'+await readFile('server/device-access.js','utf8')+'\n'+webWorker+(await readFile('server/site-proxy.js','utf8')).replace("import {webGateway} from './web-gateway.js';",'').replace("import {deviceAccess} from './device-access.js';", ''));
await writeFile('dist/.openai/hosting.json',await readFile('.openai/hosting.json'));
await cp('drizzle','dist/.openai/drizzle',{recursive:true});
console.log(`Built ${files.length} assets and Sites API gateway`);
