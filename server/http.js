import {recognizeOpenAI} from './openai.js';
import {timingSafeEqual} from 'node:crypto';
import {AppError,fail,publicError} from './errors.js';
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
const equal=(a,b)=>a&&b&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function apiHandler({service,azure,env=process.env}){
  const rates=new Map();
  return async request=>{try{
    const url=new URL(request.url),path=url.pathname;
    if(env.GATEWAY_KEY&&!equal(request.headers.get('authorization'),`Bearer ${env.GATEWAY_KEY}`))fail('FORBIDDEN','접근할 수 없습니다.',403);
    const subject=env.GATEWAY_KEY?request.headers.get('x-site-subject')||'':'';
    if(env.GATEWAY_KEY&&!subject)fail('FORBIDDEN','로그인이 필요합니다.',401);
    if(!['GET','HEAD'].includes(request.method)){
      const origin=request.headers.get('origin');if(!env.APP_ORIGIN||origin!==env.APP_ORIGIN)fail('ORIGIN','요청한 화면의 주소를 확인해 주세요.',403);
      if(!['application/json','image/jpeg','image/png'].some(t=>request.headers.get('content-type')?.startsWith(t)))fail('TYPE','요청 형식을 확인해 주세요.',415);
    }
    if(path==='/api/config')return json({configured:Boolean(service),ocr:env.OPENAI_API_KEY?'openai':azure?.enabled?'azure':'unavailable'});
    if(!service)fail('CONFIG','인트라넷 연결 서버가 아직 설정되지 않았습니다.',503);
    const cookie=request.headers.get('cookie')||'',token=cookie.match(/(?:^|;\s*)receipt_session=([\w-]+)/)?.[1];
    const data=async()=>{const text=await request.text();if(text.length>1500000)fail('SIZE','한 번에 사진 100장까지 처리할 수 있습니다.',413);return JSON.parse(text);};
    if(path==='/api/login'&&request.method==='POST'){
      const body=await data(),rateKey=subject+':'+String(body.login).slice(0,100),now=Date.now();
      for(const [key,v]of rates)if(v.until<now)rates.delete(key);
      const rate=rates.get(rateKey)||{n:0,until:now+600000};if(rate.n>=5)fail('RATE','잠시 후 다시 로그인해 주세요.',429);rate.n++;rates.set(rateKey,rate);
      let old;try{old=service.session(token,subject);}catch{}
      const result=await service.login(body.login,body.password,subject,old?.id||'');rates.delete(rateKey);
      return json({user:result.user},200,{'set-cookie':`receipt_session=${result.token}; HttpOnly; Path=/api; SameSite=Strict; Max-Age=2592000${env.APP_ORIGIN?.startsWith('https:')?'; Secure':''}`});
    }
    const u=service.session(token,subject),owner=u.id;
    if(path==='/api/session'&&request.method==='GET')return json({user:service.safeUser(u),jobs:service.jobs(owner)});
    if(path==='/api/connection'&&request.method==='POST')return json({user:await service.connection(owner)});
    if(path==='/api/card'&&request.method==='PUT'){const b=await data();return json({user:service.card(owner,b.first,b.last)});}
    if(path==='/api/reset'&&request.method==='POST')return json({user:service.reset(owner)});
    if(path==='/api/plans'&&request.method==='POST')return json(service.plan(owner,await data()));
    if(path==='/api/jobs'&&request.method==='POST'){const b=await data();return json(service.accept(owner,b.planId),202);}
    const action=path.match(/^\/api\/jobs\/([a-f0-9-]+)\/(notice|cancel-unsent)$/);
    if(action&&request.method==='POST')return json(action[2]==='notice'?service.notice(owner,action[1]):await service.cancelUnsent(owner,action[1]));
    const job=path.match(/^\/api\/jobs\/([a-f0-9-]+)(\/retry)?$/);
    if(job&&request.method===(job[2]?'POST':'GET'))return json(job[2]?service.retry(owner,job[1]):service.publicJob(service.job(owner,job[1])));
    if(path==='/api/recognitions'&&request.method==='POST'){if(env.OPENAI_API_KEY)return recognizeOpenAI(request,env.OPENAI_API_KEY);const bytes=Buffer.from(await request.arrayBuffer());return json(await azure.start(owner,bytes,request.headers.get('content-type')),202);}
    const recognition=path.match(/^\/api\/recognitions\/([a-f0-9]{64})$/);if(recognition&&request.method==='GET')return json(await azure.result(owner,recognition[1]));
    fail('NOT_FOUND','요청한 화면을 찾을 수 없습니다.',404);
  }catch(e){return json(publicError(e),e instanceof AppError?e.status:e instanceof SyntaxError?400:503);}};
}
