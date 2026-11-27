// The displayed code identifies a device. Only the HttpOnly cookie authorizes it.
const deviceCookie='__Host-receipt-device';
async function approvalCode(secret){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(bytes).slice(0,12),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
}
export async function deviceAccess(request,env){
  const path=new URL(request.url).pathname;
  const reply=(body,status=200,headers={})=>Response.json(body,{status,headers:{'cache-control':'no-store',...headers}});
  const subject=request.headers.get('oai-authenticated-user-id');
  const admin=Boolean(subject&&env.RECEIPT_ADMIN_EMAIL&&request.headers.get('oai-authenticated-user-email')?.toLowerCase()===env.RECEIPT_ADMIN_EMAIL.toLowerCase());
  if(path.startsWith('/api/admin/')){
    if(!admin)return reply({message:'관리자 계정으로 로그인해 주세요.'},403);
    if(path!=='/api/admin/devices')return reply({},404);
    if(request.method==='GET'){
      const list=await env.DB.prepare('SELECT code,label FROM approved_device ORDER BY label,code').all();
      return reply({devices:list.results});
    }
    if(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin)return reply({},403);
    let data;
    try{data=await request.json();}catch{return reply({},400);}
    if(!/^[0-9A-F]{24}$/.test(data?.code))return reply({message:'승인 코드를 확인해 주세요.'},400);
    if(data.action==='revoke')await env.DB.prepare('DELETE FROM approved_device WHERE code=?').bind(data.code).run();
    else if(data.action==='approve'&&typeof data.label==='string'&&data.label.trim()&&data.label.length<=60)
      await env.DB.prepare('INSERT INTO approved_device(code,label) VALUES(?,?) ON CONFLICT(code) DO UPDATE SET label=excluded.label').bind(data.code,data.label.trim()).run();
    else return reply({},400);
    return reply({ok:true});
  }
  const status=path==='/api/device/approval';
  if(status&&(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin))return reply({},403);
  if(admin)return status?reply({approved:true,admin:true}):null;
  let secret=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-receipt-device=([0-9a-f]{64})(?:;|$)/)?.[1];
  if(!secret&&!status)return reply({code:'DEVICE',message:'이 기기는 관리자 승인이 필요합니다.'},403);
  if(!secret)secret=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const code=await approvalCode(secret);
  const approved=Boolean(await env.DB.prepare('SELECT 1 FROM approved_device WHERE code=?').bind(code).first());
  if(status)return reply({approved,code},200,{'set-cookie':deviceCookie+'='+secret+'; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Strict'});
  return approved?null:reply({code:'DEVICE',message:'관리자 기기 승인을 확인해 주세요.'},403);
}
