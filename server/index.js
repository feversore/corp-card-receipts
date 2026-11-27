import http from 'node:http';
import {readFile,open,unlink,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {paddleWorkerPolicy} from './ocr-runtime.js';
import {Store} from './store.js';
import {Service} from './service.js';
import {Intranet} from './intranet.js';
import {Azure} from './azure.js';
import {apiHandler} from './http.js';
process.umask(0o077);
const env=process.env,root=fileURLToPath(new URL('../dist/',import.meta.url));
const args=process.argv.slice(2),arg=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};
let store,service,azure,intranet,lockFile,lockHandle;
const configured=Boolean(env.DATA_KEY&&env.APP_ORIGIN);
if(configured){
  if(!env.APP_ORIGIN.startsWith('https://')&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.APP_ORIGIN))throw Error('APP_ORIGIN must use HTTPS');
  const directory=resolve(env.DATA_DIR||'./var');await mkdir(directory,{recursive:true,mode:0o700});lockFile=directory+'/worker.lock';
  try{lockHandle=await open(lockFile,'wx',0o600);}catch(e){if(e.code!=='EEXIST')throw e;const pid=Number(await readFile(lockFile,'utf8'));let alive=true;try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')alive=false;}
    if(alive)throw Error('A receipt worker is already running; one process per local data volume is required');await unlink(lockFile);lockHandle=await open(lockFile,'wx',0o600);}
  await lockHandle.writeFile(String(process.pid));store=new Store(directory+'/receipts.sqlite',env.DATA_KEY);intranet=await Intranet.load(env.INTRANET_SELECTORS_FILE);service=new Service(store,intranet);azure=new Azure(store);
}
const api=apiHandler({service,azure,env});
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',wasm:'application/wasm',gz:'application/gzip',png:'image/png',webp:'image/webp',json:'application/json'};
const assets=new Set(['paddle-compare-worker.js','ocr-assets/worker.min.js','ocr-assets/tesseract-core-lstm.js','ocr-assets/tesseract-core-lstm.wasm','ocr-assets/tesseract.esm.min.js','ocr-assets/kor.traineddata.gz','ocr-compare.html','ocr-compare.js','web-ocr-engines.js','web-ocr-rows.js','parse.js','safari-test.html','safari-setup.html','safari-setup.css','safari-bridge.js','safari-test.js','brand.png','index.html','app.js','main.js','style.css','icons.js','rules.js','local.js','recognition.js','icon.svg','sw.js']);
const server=http.createServer(async(req,res)=>{try{
  const origin=env.APP_ORIGIN||'http://localhost',url=new URL(req.url,origin);
  if(url.pathname.startsWith('/api/')){let size=0;const chunks=[];for await(const c of req){size+=c.length;if(size>5*1024*1024){res.writeHead(413);res.end();return;}chunks.push(c);}
    const r=await api(new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)}));res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;}
  const path=decodeURIComponent(url.pathname).replace(/^\//,'')||'index.html';
  if(args.includes('--qa')&&['qa-ui.html','qa-ui.js'].includes(path)){const bytes=await readFile(new URL('../tests/'+path,import.meta.url));res.writeHead(200,{'content-type':types[path.split('.').at(-1)],'cache-control':'no-store'});res.end(bytes);return;}
  if(!assets.has(path)){res.writeHead(404);res.end();return;}
  const bytes=await readFile(resolve(root,path));res.writeHead(200,{'content-type':types[path.split('.').at(-1)]||'application/octet-stream','x-content-type-options':'nosniff','referrer-policy':'same-origin','cache-control':'no-cache','content-security-policy':path==='paddle-compare-worker.js'?paddleWorkerPolicy:"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"});res.end(bytes);
}catch{res.writeHead(503,{'content-type':'text/plain; charset=utf-8'});res.end('서비스 연결을 확인해 주세요.');}});
let ticking=false;const timer=setInterval(async()=>{if(!service||ticking)return;ticking=true;try{await service.tick();}catch{console.error('worker_tick_failed');}finally{ticking=false;}},1000);
server.listen(Number(arg('--port')||env.PORT||3000),arg('--host')||'0.0.0.0',()=>console.log(`Receipt server listening; integrations ${configured?'configured':'not configured'}`));
async function stop(){clearInterval(timer);server.close();await service?.tail;await intranet?.close();store?.close();if(lockHandle){await lockHandle.close();await unlink(lockFile);}process.exit(0);}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
