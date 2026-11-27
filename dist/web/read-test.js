import {createApp} from '/app.js';
import {Local} from '/local.js';
import {receiptImage} from '/recognition.js';
import {normalize,classify} from '/rules.js';
const root=document.querySelector('#app');
async function request(path,data={}){
  const image=data instanceof Blob;
  const response=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':image?data.type:'application/json'},body:image?data:JSON.stringify(data)});
  const result=await response.json();if(!response.ok)throw Error(result.message);return result;
}
async function start(){
  await request('/api/web/bootstrap');
  const approval=await request('/api/device/approval');
  if(!approval.approved){
    root.innerHTML='<div class="shell"><header><h1>기기 승인</h1></header><main class="account"><p>이 코드를 관리자에게 보내 주세요.</p><strong></strong><button class="primary">승인 확인</button></main></div>';
    root.querySelector('strong').textContent=approval.code.match(/.{1,4}/g).join('-');
    root.querySelector('button').onclick=()=>location.reload();return;
  }
  const {owner}=await request('/api/web/test-owner');
  const storage=new Local('pionnet-ocr-device-test',{keepUnreadable:true});
  const profileKey='pionnet-read-test:'+owner;
  let user=JSON.parse(localStorage.getItem(profileKey)||'null')||{owner,card:null,epoch:0,connected:false};
  const persist=()=>localStorage.setItem(profileKey,JSON.stringify(user));
  async function api(path,body){
    if(path==='/config')return {ocr:'openai'};
    if(path==='/session'||path==='/connection')return {user,jobs:[]};
    if(path==='/card'){user.card={owner,...body};persist();return {user};}
    if(path==='/reset'){user.epoch++;persist();return {user};}
    if(path==='/plans'){
      const results=[];
      for(const item of body.rows){
        const row={...normalize(item),owner,last:user.card.last};
        results.push({...row,...classify(row,user.card,results)});
      }
      return {id:crypto.randomUUID(),results};
    }
    throw Error('판독 전용 테스트입니다.');
  }
  await createApp({root,api,storage,hosted:true,readOnly:true,recognize:async original=>{
    const data=await request('/api/web/test-recognitions',await receiptImage(original));return data.receipts;
  }});
}
start().catch(e=>{root.textContent=e.message||'연결을 다시 확인해 주세요.';});
