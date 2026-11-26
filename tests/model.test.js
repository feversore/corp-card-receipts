import test from 'node:test';
import assert from 'node:assert/strict';
import {createState,example,saveReceipt,pending,amount,sum,acceptBatch,writeBatch,verifyBatch,windowFor,koreaDay,duplicate,monthOf,fieldIssue} from '../dist/model.js';
const profile=(owner='demo-a',last='3769')=>createState(owner,'4518',last);
function add(s,c,variant){const r=example(s,c,variant);saveReceipt(s,r);return r;}
function finish(s,m='2026-11'){const key=acceptBatch(s,m);writeBatch(s,key);verifyBatch(s,key);return key;}
test('회의 2, 중식 3, 야근 1 · 분류 한 건 변경 · 여섯 행과 합계 재조회',()=>{
  const s=profile();
  for(const c of ['meet','meet','lunch','lunch','lunch','night']) add(s,c);
  saveReceipt(s,{...s.receipts[2], category:'night'});
  assert.deepEqual(s.receipts.map(r=>r.category),['meet','meet','night','lunch','lunch','night']);
  assert.equal(amount(sum(pending(s,'2026-11'))),'63,500원');
  const blurry=add(s,'night','blur');add(s,'meet','next');
  const key=acceptBatch(s,'2026-11');assert.equal(acceptBatch(s,'2026-11'),key);
  writeBatch(s,key);writeBatch(s,key);verifyBatch(s,key);verifyBatch(s,key);
  assert.equal(s.jobs.length,1);assert.equal(s.jobs[0].status,'done');
  assert.deepEqual(s.ledger['2026-11'].map(r=>r.category),s.receipts.slice(0,6).map(r=>r.category));
  assert.equal(s.ledger['2026-11'].length,6);assert.equal(sum(s.ledger['2026-11']),63500);
  assert.equal(blurry.status,'review');assert.equal(pending(s,'2026-12').length,1);
  assert.equal(acceptBatch(s,'2026-11'),null);
});
test('카드 앞자리·끝자리·소유자·수정과 누락 판정',()=>{
  const a=profile(),b=profile('demo-b','0456');
  for(const s of [a,b]){add(s,'meet');finish(s);assert.equal(s.jobs[0].rows[0].usage,'법인('+s.last+')');}
  const r=example(b,'lunch');r.first='4567';saveReceipt(b,r);assert.equal(r.status,'excluded');
  const missing=example(a,'night');missing.first='';saveReceipt(a,missing);assert.equal(missing.status,'review');
  assert.equal(fieldIssue({...sane(),vat:0,net:11000}),null);
  assert.equal(fieldIssue({...sane(),vat:null})[0],'vat');
  assert.equal(fieldIssue({...sane(),net:11000})[0],'total');
});
function sane(){return {...example(profile(),'lunch'),total:11000,net:10000,vat:1000};}
test('확인 필요와 다음 달을 제외 · 원본 대조 후 선택 월에 포함',()=>{
  const s=profile();const r=add(s,'night','blur');
  assert.equal(pending(s,'2026-11').length,0);
  saveReceipt(s,{...r,total:r.originalTotal});assert.equal(pending(s,'2026-11').length,1);
  assert.equal(monthOf({...r,date:''}),'unknown');
  assert.equal(monthOf({...r,date:'2026-02-31'}),'unknown');
});
test('중복 확정·의심·별도 거래·시각 정밀도·다른 항목/완료 건 보존',()=>{
  const s=profile(),r=add(s,'lunch');finish(s);
  const another=(patch={})=>({...r,id:crypto.randomUUID(),category:'meet',...patch});
  assert.equal(saveReceipt(s,another()).added,false);assert.equal(s.receipts.length,1);
  assert.equal(r.category,'lunch');assert.equal(r.status,'done');
  assert.equal(duplicate(r,another({approvedAt:'12:30:48'})),'same');
  assert.equal(duplicate(r,another({approvedAt:'12:31'})),'suspect');
  assert.equal(duplicate(r,another({approval:'87654321'})),'');
  assert.equal(duplicate(r,another({paidAt:'12:51',approvedAt:''})),'same');
  const blurry=another({approval:''});saveReceipt(s,blurry);assert.equal(blurry.match,r.id);
  saveReceipt(s,{...blurry,distinct:[r.id]});assert.equal(pending(s,'2026-11').length,1);
  assert.equal(duplicate({...r,hash:'X'},another({hash:'X',date:'2026-10-10'})),'same');
  assert.equal(duplicate(r,another({last:'0456'})),'');
});
test('한국 시간과 연도·접수일·저장일 경계',()=>{
  assert.equal(koreaDay(new Date('2026-11-25T15:00Z')),'2026-11-26');
  for(const [month,day,open] of [['2026-11','2026-11-25',false],['2026-11','2026-11-26',true],['2026-11','2026-12-15',true],['2026-11','2026-12-16',false],['2026-12','2026-12-25',false],['2026-12','2026-12-26',true],['2026-12','2027-01-15',true],['2026-12','2027-01-16',false]]) assert.equal(windowFor(month,day).open,open);
  const s=profile();add(s,'lunch');const j=acceptBatch(s,'2026-11','2026-12-15');writeBatch(s,j,'2026-12-16');verifyBatch(s,j);
  assert.equal(s.jobs[0].status,'expired');assert.equal(Object.keys(s.ledger).length,0);
});
test('기존 행 수동 변경 후 신규 합계 차이만 검사 · 저장 결과 미확정에서 재전송 차단',()=>{
  const s=profile();const first=add(s,'meet');
  saveReceipt(s,{...first,total:10000,net:9091,vat:909});finish(s);
  s.ledger['2026-11'][0].total=9000;
  const second=add(s,'night');saveReceipt(s,{...second,total:8000,net:7273,vat:727});
  finish(s);assert.equal(sum(s.ledger['2026-11']),17000);assert.equal(s.jobs[0].rows[0].total,10000);
  add(s,'lunch');const j=acceptBatch(s,'2026-11');writeBatch(s,j);s.ledger['2026-11'].at(-1).vat++;
  verifyBatch(s,j);assert.equal(s.jobs.at(-1).status,'review');assert.equal(acceptBatch(s,'2026-11'),null);
});

test('모의 인트라넷 자동 세액이 다르면 예산 전체 저장 보류 · 작업 당시 카드 유지',()=>{
  const s=profile();const a=add(s,'lunch'); const b=add(s,'night');
  saveReceipt(s,{...b,vat:0,net:b.total});
  const key=acceptBatch(s,'2026-11');writeBatch(s,key);
  assert.equal(s.jobs[0].status,'review');assert.equal(a.status,'pending');assert.equal(s.ledger['2026-11'],undefined);
  const t=profile();add(t,'meet');const job=acceptBatch(t,'2026-11');
  t.last='1111';writeBatch(t,job);verifyBatch(t,job);assert.equal(t.ledger['2026-11'][0].usage,'법인(3769)');
});
