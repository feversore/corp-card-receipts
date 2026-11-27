import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../server/store.js';
import {Service} from '../server/service.js';
import {AppError} from '../server/errors.js';
import {apiHandler} from '../server/http.js';
import {classify,period,reconcile,rowMatches,readable} from '../dist/rules.js';
import {Azure,azureFields} from '../server/azure.js';
const key=randomBytes(32).toString('base64');
function receipt(n=1,patch={}){return {id:'r'+n,hash:n.toString(16).padStart(64,'0'),date:'2026-11-25',category:'lunch',business:'1234567890',merchant:'느티나무 식당',first:'4518',total:11000,net:null,vat:null,approval:String(n).padStart(8,'0'),approvedAt:'12:30',manualReview:false,...patch};}
class FixtureIntranet {
  rows=[];saves=0;failAfterSave=false;partial=false;settled=true;auth=false;duringPrepare=null;
  async login({login,password}){if(password!=='fixture-only')throw new AppError('AUTH','아이디 또는 비밀번호를 확인해 주세요.',401);return {identity:login,claimant:login,state:{cookies:[]}};}
  async connect(user){if(this.auth)throw new AppError('AUTH','인트라넷에 다시 로그인해 주세요.',401);const self=this;let pending=[];
    const snapshot=()=>({rows:structuredClone(self.rows),total:self.rows.reduce((n,r)=>n+r.total,0)});
    return {state:{cookies:[]},close:async()=>{},document:async()=>({
      snapshot:async()=>snapshot(),persistedSnapshot:async()=>snapshot(),isSettled:async()=>self.settled,
      prepare:async(rows,card,claimant)=>{pending=rows.map((r,i)=>({...r,key:'saved-'+self.saves+'-'+i,claimant,usage:'법인('+card.last+')',last:card.last,net:r.total-Math.round(r.total/11),vat:Math.round(r.total/11)}));if(self.duringPrepare)self.duringPrepare();},
      save:async()=>{self.saves++;self.rows.push(...(self.partial?pending.slice(0,1):pending));if(self.failAfterSave)throw Error('lost response');return {settled:self.settled,marker:'revision-'+self.saves};},
      reload:async()=>snapshot()
    })};
  }
}
async function setup({store=new Store(':memory:',key),intranet=new FixtureIntranet(),clock=()=>new Date('2026-11-26T03:00Z')}={}){
  const service=new Service(store,intranet,{clock}),{user}=await service.login('employee-a','fixture-only');
  service.card(user.owner,'4518','3769');return {store,intranet,service,owner:user.owner};
}
const plan=(s,rows=[receipt()],batchId=randomUUID())=>s.service.plan(s.owner,{epoch:s.service.user(s.owner).epoch,batchId,rows});
test('real service: upload never writes; accept once, save once, reread then complete',async()=>{
  const s=await setup();const p=plan(s,[receipt(1),receipt(2,{category:'meet',total:8500})]);assert.equal(s.intranet.saves,0);
  const job=s.service.accept(s.owner,p.id);assert.equal(s.service.accept(s.owner,p.id).id,job.id);await s.service.run(job.id);
  assert.equal(s.service.job(s.owner,job.id).status,'done');assert.equal(s.intranet.saves,1);assert.equal(s.intranet.rows.length,2);
  await s.service.run(job.id);assert.equal(s.intranet.saves,1);assert.equal(s.service.notice(s.owner,job.id).show,true);assert.equal(s.service.notice(s.owner,job.id).show,false);s.store.close();
});
test('duplicate in one upload preserves original classification and permits original to register',async()=>{
  const s=await setup(),p=plan(s,[receipt(1),receipt(2,{approval:'00000001',category:'meet'})]);
  assert.deepEqual(p.results.map(r=>r.status),['eligible','excluded']);const job=s.service.accept(s.owner,p.id);await s.service.run(job.id);assert.equal(s.intranet.rows.length,1);assert.equal(s.intranet.rows[0].category,'lunch');s.store.close();
});
test('lost save response: retry rereads and never clicks save twice',async()=>{
  const s=await setup();s.intranet.failAfterSave=true;const j=s.service.accept(s.owner,plan(s).id);await s.service.run(j.id);
  assert.equal(s.service.job(s.owner,j.id).status,'uncertain');s.service.retry(s.owner,j.id);await s.service.run(j.id);
  assert.equal(s.service.job(s.owner,j.id).status,'done');assert.equal(s.intranet.saves,1);s.store.close();
});
test('unknown response with zero reflected rows is not proof of non-save',async()=>{
  const s=await setup();s.intranet.connect=async()=>({state:{},close:async()=>{},document:async()=>({snapshot:async()=>({rows:[],total:0}),prepare:async()=>{},persistedSnapshot:async()=>({rows:[],total:0}),save:async()=>{s.intranet.saves++;throw Error('timeout');}})});
  const j=s.service.accept(s.owner,plan(s).id);await s.service.run(j.id);s.service.retry(s.owner,j.id);await s.service.run(j.id);
  assert.equal(s.intranet.saves,1);assert.equal(s.service.job(s.owner,j.id).status,'uncertain');s.store.close();
});
test('confirmed partial save resumes only missing rows, verifies whole-job total delta',async()=>{
  const s=await setup();s.intranet.partial=true;const j=s.service.accept(s.owner,plan(s,[receipt(1),receipt(2,{total:8000})]).id);await s.service.run(j.id);
  assert.equal(s.intranet.rows.length,1);s.intranet.partial=false;s.service.retry(s.owner,j.id);await s.service.run(j.id);
  assert.equal(s.service.job(s.owner,j.id).status,'done');assert.equal(s.intranet.rows.length,2);assert.equal(s.intranet.saves,2);s.store.close();
});
test('reset clears only drafts; accepted jobs and duplicate records survive, old epoch cannot restore',async()=>{
  const s=await setup();const p=plan(s),j=s.service.accept(s.owner,p.id);const user=s.service.reset(s.owner);
  assert.equal(user.epoch,1);assert.throws(()=>s.service.plan(s.owner,{batchId:p.batchId,epoch:0,rows:[receipt()]}),{code:'STALE'});
  await s.service.run(j.id);assert.equal(s.service.job(s.owner,j.id).status,'done');
  const again=plan(s,[receipt(2,{approval:'00000001'})]);assert.equal(again.results[0].status,'excluded');s.store.close();
});
test('employee isolation and leading zero last-four; credentials ciphertext persists across restart',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'receipt-tests-')),file=join(dir,'data.sqlite');let db=new Store(file,key);
  const s=await setup({store:db});const b=await s.service.login('employee-b','fixture-only');s.service.card(b.user.owner,'4518','0456');
  const p=s.service.plan(b.user.owner,{epoch:0,batchId:'b',rows:[receipt()]});const j=s.service.accept(b.user.owner,p.id);
  assert.throws(()=>s.service.job(s.owner,j.id),{code:'NOT_FOUND'});assert.throws(()=>s.service.accept(s.owner,p.id),{code:'STALE'});db.close();
  assert.equal(readFileSync(file).includes(Buffer.from('fixture-only')),false);
  db=new Store(file,key);const next=new Service(db,s.intranet,{clock:()=>new Date('2026-11-26T03:00Z')});await next.tick();assert.equal(next.job(b.user.owner,j.id).status,'done');assert.equal(s.intranet.rows[0].usage,'법인(0456)');
  db.close();rmSync(dir,{recursive:true,force:true});
});
test('closing date is rechecked immediately before save; no write on December 16',async()=>{
  let now=new Date('2026-12-15T14:59:59Z');const s=await setup({clock:()=>now});s.intranet.duringPrepare=()=>{now=new Date('2026-12-15T15:00:01Z');};
  const j=s.service.accept(s.owner,plan(s).id);await s.service.run(j.id);assert.equal(s.intranet.saves,0);assert.equal(s.service.job(s.owner,j.id).error.code,'PERIOD');s.store.close();
});
test('a manual change after an unknown save makes retry uncertain instead of overwriting',async()=>{
  const s=await setup();s.intranet.failAfterSave=true;const j=s.service.accept(s.owner,plan(s).id);await s.service.run(j.id);s.intranet.rows[0].total=9000;
  s.service.retry(s.owner,j.id);await s.service.run(j.id);assert.equal(s.service.job(s.owner,j.id).status,'uncertain');assert.equal(s.intranet.saves,1);s.store.close();
});
test('completed receipt remains duplicate after intranet edits; next job uses current baseline',async()=>{
  const s=await setup();const j=s.service.accept(s.owner,plan(s).id);await s.service.run(j.id);s.intranet.rows[0].total=9000;s.intranet.rows[0].net=8182;s.intranet.rows[0].vat=818;
  assert.equal(plan(s,[receipt(3,{approval:'00000001'})]).results[0].status,'excluded');
  const next=s.service.accept(s.owner,plan(s,[receipt(2,{total:8000})]).id);await s.service.run(next.id);assert.equal(s.service.job(s.owner,next.id).status,'done');assert.equal(s.intranet.rows.reduce((n,r)=>n+r.total,0),17000);s.store.close();
});
test('authentication failure preserves job, then employee reauthentication resumes same job',async()=>{
  const s=await setup(),j=s.service.accept(s.owner,plan(s).id);s.intranet.auth=true;await s.service.run(j.id);assert.equal(s.service.job(s.owner,j.id).status,'reauth');
  await assert.rejects(()=>s.service.login('employee-b','fixture-only','',s.owner),{code:'OWNER'});
  s.intranet.auth=false;await s.service.login('employee-a','fixture-only','',s.owner);s.service.retry(s.owner,j.id);await s.service.run(j.id);assert.equal(s.service.job(s.owner,j.id).status,'done');s.store.close();
});
test('new plan cannot bypass unresolved job; cancelled unsent reservations are released',async()=>{
  const s=await setup(),j=s.service.accept(s.owner,plan(s).id),p=plan(s,[receipt(2)]);
  assert.throws(()=>s.service.accept(s.owner,p.id),{code:'UNRESOLVED'});assert.deepEqual(await s.service.cancelUnsent(s.owner,j.id),{cancelled:true});const fresh=s.service.accept(s.owner,p.id);await s.service.run(fresh.id);assert.equal(s.intranet.saves,1);s.store.close();
});
test('optional VAT is not zero; unreadable and uncertain recognition cannot become eligible',()=>{
  assert.equal(readable(receipt()),true);assert.equal(readable(receipt(1,{manualReview:true})),false);
  assert.equal(readable(receipt(1,{net:11000,vat:0})),true);assert.equal(readable(receipt(1,{net:11000,vat:10})),false);
  const card={owner:'a',first:'4518',last:'0456'};
  assert.equal(classify(receipt(1,{first:''}),card,[],'2026-11-26').status,'unreadable');
  assert.equal(classify(receipt(1,{first:'5555'}),card,[],'2026-11-26').status,'excluded');
  assert.equal(period('2026-12-10','2026-12-15'),'waiting');assert.equal(period('2026-12-10','2027-01-15'),'eligible');assert.equal(period('2026-12-10','2027-01-16'),'expired');
});
test('HTTP authentication, subject binding, CSRF and unavailable configuration fail closed',async()=>{
  const s=await setup();const handler=apiHandler({service:s.service,env:{APP_ORIGIN:'https://app.test',GATEWAY_KEY:'test-key'}});
  assert.equal((await handler(new Request('https://app.test/api/session'))).status,403);
  const headers={'authorization':'Bearer test-key','x-site-subject':'person','content-type':'application/json','origin':'https://evil.test'};
  assert.equal((await handler(new Request('https://app.test/api/login',{method:'POST',headers,body:'{}'}))).status,403);
  headers.origin='https://app.test';let response=await handler(new Request('https://app.test/api/login',{method:'POST',headers,body:JSON.stringify({login:'employee-a',password:'fixture-only'})}));
  assert.equal(response.status,200);const cookie=response.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);headers.cookie=cookie;
  headers['x-site-subject']='other';assert.equal((await handler(new Request('https://app.test/api/session',{headers}))).status,401);
  const empty=apiHandler({env:{APP_ORIGIN:'https://app.test'}});assert.equal((await empty(new Request('https://app.test/api/session'))).status,503);s.store.close();
});
test('Azure free-only gate and durable quota are checked before an external request',async()=>{
  const store=new Store(':memory:',key);let calls=0;const env={EXTERNAL_RECEIPTS_ALLOWED:'true',AZURE_F0_CONFIRMED:'false',AZURE_DOCUMENT_ENDPOINT:'https://fixture.cognitiveservices.azure.com',AZURE_DOCUMENT_KEY:'fixture',AZURE_MONTHLY_PAGE_LIMIT:'1'};
  const azure=new Azure(store,env,async()=>{calls++;return new Response('',{status:202,headers:{'operation-location':'https://fixture.cognitiveservices.azure.com/documentintelligence/documentModels/prebuilt-receipt/analyzeResults/abc?api-version=2024-11-30'}});});
  const bytes=Buffer.from([255,216,255,0]);await assert.rejects(()=>azure.start('a',bytes,'image/jpeg'),{code:'OCR_CONFIG'});assert.equal(calls,0);
  env.AZURE_F0_CONFIRMED='true';await azure.start('a',bytes,'image/jpeg');await azure.start('a',bytes,'image/jpeg');assert.equal(calls,1);await assert.rejects(()=>azure.start('b',bytes,'image/jpeg'),{code:'QUOTA'});assert.equal(calls,1);store.close();
});
test('comparison checks claimant, card, category, taxes, total delta and stable previous rows',()=>{
  const card={first:'4518',last:'3769'},r=receipt(),actual={...r,key:'1',claimant:'a',net:10000,vat:1000,last:'3769',usage:'법인(3769)'};
  const printed={...r,net:11000,vat:0};
  assert.equal(rowMatches(printed,actual,card,'a'),true);
  assert.equal(reconcile({rows:[],total:0},{rows:[actual],total:11000},[printed],card,'a').state,'done');
  assert.equal(rowMatches(printed,{...actual,vat:1},card,'a'),false);
  assert.equal(rowMatches(r,actual,card,'a'),true);assert.equal(rowMatches(r,{...actual,last:'0456'},card,'a'),false);
  assert.equal(reconcile({rows:[],total:0},{rows:[actual],total:11000},[r],card,'a').state,'done');
  assert.equal(reconcile({rows:[],total:0},{rows:[actual],total:11001},[r],card,'a').state,'uncertain');
  assert.equal(reconcile({rows:[actual],total:11000},{rows:[{...actual,merchant:'changed'}],total:11000},[],card,'a').state,'uncertain');
});
test('restart before a save attempt may safely start again from current baseline',async()=>{
  const s=await setup(),j=s.service.accept(s.owner,plan(s).id),stored=s.service.job(s.owner,j.id);
  stored.status='running';stored.before={rows:[],total:0};s.service.saveJob(stored);
  const restarted=new Service(s.store,s.intranet,{clock:()=>new Date('2026-11-26T03:00Z')});await restarted.tick();
  assert.equal(restarted.job(s.owner,j.id).status,'done');assert.equal(s.intranet.saves,1);s.store.close();
});
test('Azure uncertain identifiers are not inferred from lines without word confidence',()=>{
  const result={documents:[{fields:{MerchantName:{confidence:.99,valueString:'식당'},TransactionDate:{confidence:.99,valueDate:'2026-11-25'},Total:{confidence:.99,valueCurrency:{amount:11000}}}}],pages:[{lines:[{content:'사업자번호 123-45-67890',spans:[{offset:0,length:21}]},{content:'카드번호 4518-****',spans:[{offset:22,length:14}]}],words:[]}]};
  assert.equal(azureFields(result).first,'');assert.equal(azureFields(result).business,'');
  const store=new Store(':memory:',key),azure=new Azure(store,{AZURE_MONTHLY_PAGE_LIMIT:'invalid'});assert.equal(azure.limit,0);store.close();
});
