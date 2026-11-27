import {createApp} from '/app.js';
import {Local,photo} from '/local.js';
import {classify,normalize} from '/rules.js';
const store=new Local('pionnet-web-fixture-v1');
const owner='synthetic-preview';
const holder='pionnet:fixture';
let state=JSON.parse(localStorage.getItem(holder)||'null')||{epoch:0,card:{owner,first:'0456',last:'0007'},history:[],plan:null,job:null};
const persist=()=>localStorage.setItem(holder,JSON.stringify(state));
const user=()=>({owner,epoch:state.epoch,card:state.card,connected:true});
const sample=await photo(await (await fetch('/web/sample.png')).blob());
if(!state.seeded){
  await store.sync(owner,state.epoch);await store.add(owner,state.epoch,[sample],'lunch');
  state.seeded=true;persist();
}
const sampleRows=[
  {merchant:'샘플식당 종로점',total:12000,approval:'00000001'},
  {merchant:'샘플카페 종로점',total:8000,approval:'00000002'}
].map(r=>({...r,business:'1234567890',first:'0456',date:'2026-11-25'}));
async function api(path,body){
  if(path==='/config')return {ocr:'openai'};
  if(path==='/session')return {user:user(),jobs:state.job?[state.job]:[]};
  if(path==='/connection')return {user:user()};
  if(path==='/card'){state.card={owner,...body};persist();return {user:user()};}
  if(path==='/reset'){state.epoch++;state.plan=null;state.job=null;persist();return {user:user()};}
  if(path==='/plans'){
    const results=[];
    for(const item of body.rows){
      const r={...normalize(item),owner,last:state.card.last};
      results.push({...r,...classify(r,state.card,[...state.history,...results],'2026-11-27')});
    }
    state.plan={id:crypto.randomUUID(),results,batchId:body.batchId};persist();return state.plan;
  }
  if(path==='/jobs'){
    const rows=state.plan.results.filter(r=>r.status==='eligible');
    state.job={id:state.plan.id,status:'done',receiptIds:rows.map(r=>r.id),batchId:state.plan.batchId,epoch:state.epoch};
    state.history.push(...rows);persist();return state.job;
  }
  if(path.endsWith('/notice'))return {show:true};
  if(path.startsWith('/jobs/'))return state.job;
  throw Error('모의 요청을 확인해 주세요.');
}
await createApp({hosted:true,storage:store,api,recognize:async blob=>{
  if((await photo(blob)).hash!==sample.hash)throw Error('이 화면에서는 중식대에 담긴 예시 사진으로 판독과 등록을 시험할 수 있습니다.');
  return sampleRows;
}});
