// The build prepends an immutable ASSETS map. Browser requests cannot choose the backend.
export default {async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname.startsWith('/ocr-runtime/v1/'))return ocrRuntime(request);
  if(url.pathname.startsWith('/api/')){
    const subject=request.headers.get('oai-authenticated-user-id');
    const out=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
    if(!subject)return out({code:'AUTH',message:'사이트에 로그인해 주세요.'},401);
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
    if(env.OPENAI_API_KEY && url.pathname==='/api/config' && request.method==='GET')
      return out({configured:Boolean(env.RECEIPT_SERVER_URL&&env.RECEIPT_GATEWAY_KEY),ocr:'openai',deviceOnly:!(env.RECEIPT_SERVER_URL&&env.RECEIPT_GATEWAY_KEY),androidDownload:Boolean(ASSETS['/downloads/receipts-android.apk'])},200);
    if(env.OPENAI_API_KEY && url.pathname==='/api/recognitions' && request.method==='POST'){
      if(request.headers.get('origin')!==url.origin)return out({code:'ORIGIN',message:'요청 주소를 확인해 주세요.'},403);
      return recognizeOpenAI(request,env.OPENAI_API_KEY);
    }
    if(!env.RECEIPT_SERVER_URL||!env.RECEIPT_GATEWAY_KEY)return url.pathname==='/api/config'?out({configured:false,ocr:'unavailable'},200):out({code:'CONFIG',message:'인트라넷 연결 서버가 아직 설정되지 않았습니다.'},503);
    const backend=new URL(env.RECEIPT_SERVER_URL);if(backend.protocol!=='https:'||backend.username||backend.password)return out({code:'CONFIG',message:'서버 연결 설정을 확인해 주세요.'},503);
    const headers=new Headers();for(const name of ['content-type','cookie','origin'])if(request.headers.has(name))headers.set(name,request.headers.get(name));headers.set('authorization',`Bearer ${env.RECEIPT_GATEWAY_KEY}`);headers.set('x-site-subject',subject);
    try{const response=await fetch(new URL(url.pathname+url.search,backend.origin),{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'error'});const safe=new Headers({'cache-control':'no-store','content-type':'application/json','x-content-type-options':'nosniff'});if(response.headers.has('set-cookie'))safe.set('set-cookie',response.headers.get('set-cookie'));return new Response(response.body,{status:response.status,headers:safe});}catch{return out({code:'UNAVAILABLE',message:'인트라넷 연결 서버에 접속할 수 없습니다.'},503);}
  }
  const path=url.pathname==='/'?'/index.html':url.pathname,asset=ASSETS[path];if(!asset)return new Response('Not found',{status:404});
  const bytes=Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0));return new Response(request.method==='HEAD'?null:bytes,{headers:{'content-type':asset.type,'cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin','content-security-policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; base-uri 'self'; form-action 'self'"}});
}};
