import {createApp} from '/app.js';
import {Local,photo} from '/local.js';
import {classify} from '/rules.js';
const params=new URLSearchParams(location.search);if(params.get('width')==='320')document.documentElement.style.setProperty('--qa-width','320px');if(params.get('text')==='200')document.documentElement.style.fontSize='32px';
const out=document.getElementById('result'),logs=[];
const assert=(ok,text)=>{if(!ok)throw Error(text);logs.push('PASS '+text);out.textContent=logs.join('\n');};
const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error('UI timeout');};
const click=s=>{const e=document.querySelector(s);if(!e)throw Error('missing '+s);e.click();};
const storage=new Local('receipt-qa-'+crypto.randomUUID()),owner='fixture-user';
let user={owner,card:{owner,first:'4518',last:'3769'},epoch:0,connected:true},batch,writes=0,notified=false,job=null,unreadable=false;
async function makePhoto(i){const c=document.createElement('canvas');c.width=480;c.height=760;const x=c.getContext('2d');x.fillStyle='#f6f4ed';x.fillRect(0,0,480,760);x.fillStyle='#222';x.textAlign='center';x.font='bold 29px sans-serif';x.fillText(['느티나무 식당','오후 커피','한빛식당'][i%3],240,85);x.textAlign='left';x.font='20px sans-serif';['2026-11-25 12:30','사업자번호 123-45-67890','카드번호 4518-****-****-****','합계        '+(8000+i*1000)+'원','승인번호 0000000'+i].forEach((s,n)=>x.fillText(s,25,160+n*72));return photo(await new Promise(r=>c.toBlob(r,'image/png')));}
await storage.sync(owner,0);const photos=[];for(let i=0;i<7;i++)photos.push(await makePhoto(i));batch=await storage.add(owner,0,photos,'lunch');
async function api(path,body){
  if(path==='/config')return {configured:true,ocr:'azure'};
  if(path==='/session')return {user,jobs:job?[job]:[]};
  if(path==='/connection'||path==='/card')return {user};
  if(path==='/reset'){user={...user,epoch:user.epoch+1};return {user};}
  if(path==='/plans'){const results=body.rows.map(r=>({...r,...classify(r,user.card,[],'2026-11-26')}));return {id:'plan',results};}
  if(path==='/jobs'){writes++;job={id:'job',batchId:batch.batchId,epoch:user.epoch,status:'done',receiptIds:(await storage.read(owner)).photos.map(p=>p.id)};return job;}
  if(path==='/jobs/job')return job;
  if(path==='/jobs/job/notice'){const show=!notified;notified=true;return {show};}
  throw Error('Unhandled fixture path '+path);
}
let serial=0;const app=await createApp({storage,api,recognize:async()=>unreadable?{manualReview:true}:{date:'2026-11-25',business:'1234567890',merchant:'느티나무 식당',first:'4518',total:11000,approval:String(++serial).padStart(8,'0'),net:null,vat:null}});
try{
  assert(document.querySelector('h1').textContent==='영수증 등록','홈 표시');
  click('[data-act=add]');await wait(()=>document.querySelector('.attachment'));
  const rect=document.querySelector('.attachment').getBoundingClientRect();assert(Math.abs(rect.x+rect.width/2-document.documentElement.clientWidth/2)<2&&Math.abs(rect.y+rect.height/2-innerHeight/2)<2,'첫 화면 메뉴 중앙');
  document.getElementById('attachment-overlay').click();assert(!document.querySelector('.attachment'),'배경 탭 한 번에 메뉴 닫기');
  click('[data-act=category]');await wait(()=>document.querySelector('.gallery'));
  const before=document.querySelector('.thumbnail').getBoundingClientRect(),plusBefore=document.querySelector('.photo-plus').getBoundingClientRect();
  assert(document.querySelectorAll('.thumbnail').length===7,'사진 7장 보존');
  const tiles=[...document.querySelectorAll('.thumbnail')].map(x=>x.getBoundingClientRect());assert(Math.abs(tiles[0].width-tiles[0].height)<1&&tiles[0].x===tiles[3].x&&tiles[0].x===tiles[6].x,'1:1 세 칸 격자 및 4·7번째 정렬');
  click('.photo-plus');await wait(()=>document.querySelector('.attachment'));assert(document.querySelector('.thumbnail').getBoundingClientRect().y===before.y&&document.querySelector('.photo-plus').getBoundingClientRect().y===plusBefore.y,'메뉴 개폐 시 사진·플러스 위치 고정');
  document.querySelector('.attachment').click();assert(!document.querySelector('.attachment'),'메뉴 안쪽 여백 탭 닫기');
  click('.photo-plus');document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert(document.activeElement.classList.contains('photo-plus'),'Escape 후 호출 버튼 초점 복귀');
  click('[data-act=upload]');await wait(()=>document.querySelector('.popup'));assert(writes===0,'업로드 후 인트라넷 쓰기 0회');
  click('[data-act=confirm]');await wait(()=>document.querySelector('.receipts'));assert(document.querySelectorAll('.receipts li').length===7,'등록 예정 7행 표시');
  assert(!document.querySelector('main input'),'영수증 수기 입력 없음');
  click('[data-act=submit]');await wait(()=>document.querySelector('.popup'));assert(writes===1,'등록 버튼 후 한 번 접수');
  click('[data-act=confirm]');await wait(()=>document.querySelector('.categories'));assert((await storage.read(owner)).photos.length===0,'완료 확인 후 처리 사진 정리');
  const fresh=await makePhoto(8),transfer=new DataTransfer();transfer.items.add(new File([fresh.blob],'receipt.png',{type:'image/png'}));const picker=document.querySelector('#picker-photos');picker.files=transfer.files;picker.dispatchEvent(new Event('change'));await wait(()=>document.querySelector('.gallery'));unreadable=true;
  click('[data-act=upload]');await wait(()=>document.querySelector('.error-dialog[open]'));assert(!document.querySelector('.shell .inline-error, [data-act=details]'),'본문 오류 안내 없음');click('[data-act=error-back]');assert(!document.querySelector('.error-dialog'),'닫으면 사진 목록 복귀');assert((await storage.read(owner)).photos.length===0,'전부 미인식이면 썸네일 삭제');
  assert(document.querySelector('[data-act=upload]').disabled,'빈 묶음 업로드 차단');
  click('[data-act=home]');click('[data-act=settings]');await wait(()=>document.querySelector('.settings'));
  click('[data-act=reset]');click('[data-act=confirm]');await wait(()=>document.querySelector('.categories'));assert((await storage.read(owner)).epoch===1,'초기화 세대 갱신');
  const stale={id:'stale',batchId:batch.batchId,epoch:0,status:'done'};await storage.job(owner,stale);assert((await storage.read(owner)).job===null,'초기화 후 늦은 작업 응답 복원 차단');
  logs.push('ALL UI CHECKS PASSED (fixture integration)');
  // Leave the visual review on the 7-photo gallery.
  batch=await storage.add(owner,user.epoch,photos,'lunch');await app.dispose();
  const root=document.createElement('div');root.id='app';document.getElementById('app').replaceWith(root);
  await createApp({storage:new Local(storage.name),api,recognize:async()=>({})});click('[data-act=category]');
}catch(e){logs.push('FAIL '+e.message);console.error(e);}
out.textContent=logs.join('\n');
