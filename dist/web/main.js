import {createApp} from '/app.js';
import {Local} from '/local.js';
import {receiptImage} from '/recognition.js';
const root=document.querySelector('#app');
const storage=new Local('pionnet-web-receipts-v1',{keepUnreadable:true});
let owner='', mounted=false, pendingTimer;
const el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
async function call(path,data={},url='/api/web'+path){
  const photo=data instanceof Blob;
  const response=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':photo?data.type:'application/json',...(owner?{'x-web-owner':owner}:{})},
    body:photo?data:JSON.stringify(data)});
  const result=await response.json().catch(()=>({message:'웹 서버의 응답을 확인할 수 없습니다.'}));
  if(!response.ok)throw Object.assign(Error(result.message||'요청을 처리하지 못했습니다.'),{code:result.code});
  return result;
}
function screen(title,description){
  clearTimeout(pendingTimer);root.replaceChildren();
  const shell=el('div');shell.className='shell';root.append(shell);
  const header=el('header');header.className='centered';header.append(el('h1',title));shell.append(header);
  const main=el('main');shell.append(main);const form=el('form');form.className='account';main.append(form);
  form.onsubmit=e=>e.preventDefault();
  if(description){const p=el('p',description);p.setAttribute('role','status');form.append(p);}
  return form;
}
function button(parent,label,action,secondary=false){
  const b=el('button',label);b.type='button';b.className=secondary?'secondary':'primary';parent.append(b);
  b.onclick=async()=>{for(const item of parent.querySelectorAll('button'))item.disabled=true;
    try{await action();}catch(e){errorScreen(e);}
    finally{for(const item of parent.querySelectorAll('button'))item.disabled=false;}};
  return b;
}
function errorScreen(error){
  const f=screen('인트라넷 로그인',error.message||'연결을 확인해 주세요.');
  button(f,'연결 상태 확인',refresh);button(f,'다시 연결',connect,true);
}
async function connect(){await call('/connect');await refresh();}
async function showApproval(a){
  const f=screen(a.type==='browser_origin_access'?'회사 사이트 접속 승인':'인트라넷 로그인',a.origin);
  if(a.type==='browser_origin_access'){
    for(const [text,decision] of [['접속 승인','approve'],['취소','deny']])button(f,text,async()=>{await call('/respond',{requestId:a.id,decision});await refresh();},decision==='deny');return;
  }
  const draw=(option)=>{
    const fields=a.fields.filter(field=>!option||option.field_ids.includes(field.id));
    for(const field of fields){
      const label=el('label',field.label);const input=el('input');input.name=field.id;
      input.type=['password','email'].includes(field.type)?field.type:'text';
      input.autocomplete=field.type==='password'?'current-password':field.type==='email'?'username':'off';
      input.required=field.required;label.append(input);f.append(label);
    }
    const submit=async()=>{
      if(!f.reportValidity())return;
      const values=Object.fromEntries(new FormData(f));
      const payload={requestId:a.id,values,...(option?{option:option.id}:{})};
      for(const input of f.querySelectorAll('input'))input.value='';
      try{await call('/respond',payload);}finally{for(const key of Object.keys(values))delete values[key];}
      await refresh();
    };
    const send=button(f,'확인',submit);f.onsubmit=e=>{e.preventDefault();send.click();};
  };
  if(a.options.length){for(const option of a.options)button(f,option.label,()=>{f.querySelectorAll('button').forEach(b=>b.remove());draw(option);},true);}
  else draw();
}
async function refresh(){
  const s=await call('/status');
  if(s.phase==='action')return showApproval(s.action);
  if(s.phase==='ready'){
    const approved=await call('',{},'/api/device/approval');
    if(!approved.approved){
      const f=screen('기기 승인','아래 코드를 관리자에게 보내 주세요.');
      f.append(el('strong',approved.code.match(/.{1,4}/g).join('-')));
      button(f,'코드 복사',()=>navigator.clipboard.writeText(approved.code),true);
      button(f,'승인 확인',refresh);return;
    }
    return mount();
  }
  if(['opening','working','job-auth'].includes(s.phase)){
    screen('인트라넷 연결 중','직원 계정과 비용청구 화면을 확인하고 있습니다.');
    pendingTimer=setTimeout(()=>refresh().catch(errorScreen),3000);return;
  }
  const f=screen('인트라넷 로그인',s.message||'직원 본인의 회사 계정으로 연결해 주세요.');
  button(f,'인트라넷 연결',connect);
}
async function mount(){
  if(mounted){location.reload();return;}
  const session=await call('/session');owner=session.user.owner;mounted=true;
  async function api(path,body){
    if(path==='/config')return {ocr:'openai'};
    if(path==='/connection'){
      await call(path);
      for(let i=0;i<60;i++){
        await new Promise(r=>setTimeout(r,2000));const state=await call('/status');
        if(state.phase==='ready')return call('/session');
        if(state.phase==='failed'||state.phase==='action')throw Object.assign(Error(state.message||'다시 로그인해 주세요.'),{code:'AUTH'});
      }
      throw Error('연결 확인에 시간이 걸리고 있습니다.');
    }
    return call(path,body);
  }
  await createApp({root,storage,api,hosted:true,onReauthenticate:()=>location.reload(),
    recognize:async image=>(await call('/recognitions',await receiptImage(image))).receipts});
}
call('/bootstrap').then(refresh).catch(errorScreen);
