import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webGateway} from '../server/web-gateway.js';
import {safeAction} from '../server/web-agent.js';
import {deviceAccess} from '../server/device-access.js';
import {snapshotFrom} from '../server/web-claim.js';
const origin='https://receipts.example',company='https://world.pionnet.co.kr:8096';
function database(){
  const conn=new DatabaseSync(':memory:');
  for(const filename of ['0000_lush_captain_flint','0001_approved_device','0002_web_receipts'])conn.exec(readFileSync(new URL('../drizzle/'+filename+'.sql',import.meta.url),'utf8'));
  return {conn,prepare(sql){
    const stmt=conn.prepare(sql);let args=[];
    return {bind(...v){args=v;return this;},async first(){return stmt.get(...args)||null;},
      async all(){return {results:stmt.all(...args)};},async run(){return {meta:stmt.run(...args)};}};
  },async batch(stmts){conn.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();conn.exec('COMMIT');}catch(e){conn.exec('ROLLBACK');throw e;}}};
}
test('origin approvals and credential forms are restricted to the exact company port',()=>{
  for(const origin of ['https://world.pionnet.co.kr','https://other.example',null]){
    assert.throws(()=>safeAction({type:'computer_use_approval_request',request:{type:'browser_authentication',credential_origin:origin}}));
  }
  assert.throws(()=>snapshotFrom({snapshot:{rows:[],total:100,count:0}}));
});
test('hosted flow requires actual browser sign-in and separate approval, reuses OCR and reconciles a lost save response with one save',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-27T06:00:00Z')});
  const db=database(),env={DB:db,OPENAI_API_KEY:'fixture'};
  t.after(()=>db.conn.close());
  let cookies='',state='idle',task='',turn=0,saves=0,reads=0,ocrCalls=0;
  const loginReport={origin:company,employee:'A01',claimant:'테스트직원',screen:'비용청구'};
  const receipt={merchant:'테스트 식당',business:'1234567890',date:'2026-11-25',total:11000,first:'0456',net:null,vat:null,approval:'00000001',approvedAt:'12:05',paidAt:'12:05',manualReview:false,cancelled:false};
  const actual={key:'42',claimant:'테스트직원',category:'lunch',date:receipt.date,business:receipt.business,merchant:receipt.merchant,total:11000,net:10000,vat:1000,usage:'법인(0007)',last:'0007'};
  const pending=(type)=>({type:'computer_use_approval_request',request_id:type,request:type==='access'?{type:'browser_origin_access',origin:company}:{type:'browser_authentication',credential_origin:company,options:[],fields:[{id:'pw',label:'비밀번호',type:'password',required:true}]}});
  t.mock.method(globalThis,'fetch',async(url,opt)=>{
    const path=new URL(url).pathname,body=opt.body&&JSON.parse(opt.body);
    if(path.endsWith('completions')){
      ocrCalls++;return Response.json({usage:{prompt_tokens:10,completion_tokens:5},choices:[{finish_reason:'stop',message:{content:JSON.stringify({receipts:[{...receipt,prefixPosition:'visible_start',cardSource:'payment'}]})}}]});
    }
    if(path==='/v1/agents/sessions'){turn=1;state='access';return Response.json({id:'S'});}
    if(path.endsWith('/events')){
      const event=body.events[0];if(event.response){state=state==='access'?'login':'ready';}
      else{
        task=event.input[0].content[0].text;turn++;
        if(task.includes('single authorized Save')){saves++;throw Error('lost reply');}
        if(task.includes('Read only. Open a fresh'))reads++;
      }
      return Response.json({});
    }
    if(path.endsWith('/S'))return Response.json({status:'idle',required_actions:['access','login'].includes(state)?[pending(state)]:[]});
    if(path.endsWith('/turns'))return Response.json({data:[{id:'T'+turn,status:'completed',usage:{input_tokens:30,output_tokens:10}}]});
    if(path.endsWith('/items')){
      const r=task?{origin:company,employee:'A01',budget:'202611/팀별월정기예산/전략기획팀',nonce:task.match(/nonce ([0-9a-f-]{36})/)[1]}:loginReport;
      if(task.includes('No Save.'))r.drafts=[actual];
      else if(task)r.snapshot={rows:saves?[actual]:[],count:saves,total:saves*11000};
      return Response.json({data:[{type:'computer_use_call',status:'completed',turn_id:'T'+turn},{role:'assistant',type:'message',status:'completed',phase:'final_answer',content:[{type:'output_text',text:JSON.stringify(r)}]}]});
    }
    throw Error('Unexpected fixture path '+path);
  });
  async function post(path,body={},otherCookie=null){
    const image=body instanceof Uint8Array;
    const req=new Request(origin+'/api/web/'+path,{method:'POST',headers:{origin,cookie:otherCookie??cookies,'content-type':image?'image/png':'application/json'},body:image?body:JSON.stringify(body)});
    const r=await webGateway(req,env);
    const cookie=r.headers.get('set-cookie');if(cookie)cookies=cookie.split(';')[0];
    return {status:r.status,...await r.json()};
  }
  await post('bootstrap');await post('connect');
  assert.equal((await post('session')).status,401);
  assert.equal((await post('status')).action.type,'browser_origin_access');
  await post('respond',{requestId:'access',decision:'approve'});
  assert.equal((await post('status')).action.type,'browser_authentication');
  await post('respond',{requestId:'login',values:{pw:'synthetic-fixture'}});
  assert.equal((await post('status')).phase,'ready');
  assert.equal((await post('session')).status,403);
  const ap=await deviceAccess(new Request(origin+'/api/device/approval',{method:'POST',headers:{origin}}),env);
  const {code}=await ap.json();cookies+='; '+ap.headers.get('set-cookie').split(';')[0];
  db.conn.prepare('INSERT INTO approved_device VALUES(?,?)').run(code,'fixture');
  assert.equal((await post('session',{},'')).status,401);
  const card=await post('card',{first:'0456',last:'0007'});assert.equal(card.user.card.last,'0007');
  const photo=Uint8Array.from([137,80,78,71,13,10,26,10,12]);
  const first=await post('recognitions',photo);
  assert.equal(first.receipts.length,1);
  assert.equal((await post('recognitions',photo)).cached,true);assert.equal(ocrCalls,1);
  const batchId=crypto.randomUUID();
  const rows=[{...first.receipts[0],id:crypto.randomUUID(),category:'lunch',total:999}];
  const plan=await post('plans',{batchId,epoch:0,rows});
  assert.equal(plan.results[0].total,11000);assert.equal(plan.results[0].status,'eligible');assert.equal(saves,0);
  assert.equal((await post('jobs',{planId:plan.id})).status,'running');
  const job='jobs/'+plan.id;
  await post(job);await post(job);assert.equal((await post(job)).status,'uncertain');assert.equal(saves,1);
  await post(job+'/retry');await post(job);assert.equal((await post(job)).status,'done');
  assert.equal(saves,1);assert.equal(reads,2);
  assert.equal((await post(job+'/retry')).status,'done');
  assert.equal((await post('reset')).user.epoch,1);
  const stored=db.conn.prepare('SELECT * FROM web_receipt_state').all();
  assert.ok(stored.some(r=>r.kind==='registered'));assert.ok(!JSON.stringify(stored).includes('synthetic-fixture'));
  assert.equal(db.conn.prepare('SELECT COUNT(*) AS n FROM claim_lock').get().n,0);
});
