import {webGateway} from './web-gateway.js';
import {deviceAccess} from './device-access.js';
// The build prepends an immutable ASSETS map. Browser requests cannot choose the backend.
export default {async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname.startsWith('/api/web/'))return webGateway(request,env);
  if(url.pathname.startsWith('/api/')){

    const out=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
    if(url.pathname==='/api/config'&&request.method==='GET')
      return out({configured:false,ocr:env.OPENAI_API_KEY?'openai':'unavailable',deviceOnly:true,deviceApproval:true,androidDownload:Boolean(ASSETS['/downloads/receipts-android.apk'])},200);
    const denial=await deviceAccess(request,env);
    if(denial)return denial;
    if(url.pathname==='/api/device/lock'||url.pathname==='/api/device/unlock'){
      if(request.method!=='POST'||request.headers.get('origin')!==url.origin)return out({message:'요청 주소를 확인해 주세요.'},403);
      if(!env.DB)return out({message:'청구 작업 잠금 서비스를 확인해 주세요.'},503);
      const {month,job}=await request.json();
      if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||!/^[a-f0-9-]{36}$/.test(job))return out({message:'등록 작업을 확인해 주세요.'},400);
      if(url.pathname.endsWith('/unlock')){
        await env.DB.prepare('DELETE FROM claim_lock WHERE month=? AND job=?').bind(month,job).run();
      }else{
        const lock=await env.DB.prepare('INSERT INTO claim_lock (month,job) VALUES (?,?) ON CONFLICT(month) DO UPDATE SET job=excluded.job WHERE claim_lock.job=excluded.job RETURNING job').bind(month,job).first();
        if(!lock)return out({message:'다른 기기의 해당 월 청구가 진행 중입니다. 잠시 후 다시 시도해 주세요.'},409);
      }
      return out({ok:true},200);
    }
    if(env.OPENAI_API_KEY && url.pathname==='/api/recognitions' && request.method==='POST'){
      if(request.headers.get('origin')!==url.origin)return out({code:'ORIGIN',message:'요청 주소를 확인해 주세요.'},403);
      return recognizeOpenAI(request,env.OPENAI_API_KEY);
    }
    return out({message:'지원하지 않는 요청입니다.'},404);
  }
  const path=url.pathname==='/'?'/index.html':['/web','/web/'].includes(url.pathname)?'/web/index.html':url.pathname,asset=ASSETS[path];if(!asset)return new Response('Not found',{status:404});
  const budgetTestPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src https://world.pionnet.co.kr:8096/budget/budgetMgmt.do; base-uri 'none'; form-action 'none'";
  const bytes=Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0));return new Response(request.method==='HEAD'?null:bytes,{headers:{'content-type':asset.type,'cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin','content-security-policy':path==='/web/budget-test.html'?budgetTestPolicy:path==='/paddle-compare-worker.js'?paddleWorkerPolicy:"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; base-uri 'self'; form-action 'self'"}});
}};
