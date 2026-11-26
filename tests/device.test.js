import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {pages} from './pionworld-fixture.js';
const executablePath=process.env.RECEIPT_TEST_CHROMIUM||chromium.executablePath();
const origin='https://world.pionnet.co.kr:8096',app='https://receipt.example';
test('installed workflow authenticates, prepares in frames and reconciles a lost Save reply without resubmission',{skip:!existsSync(executablePath),timeout:100000},async t=>{
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});t.after(()=>browser.close());
  const context=await browser.newContext();
  const driver=await readFile('mobile/shared/intranet.js','utf8'),config=JSON.parse(await readFile('server/pionworld.json'));
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===app){
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<p>Device test</p>'});
      if(['/device.js','/rules.js'].includes(url.pathname))return route.fulfill({contentType:'application/javascript',body:await readFile('dist'+url.pathname)});
    }
    if(url.origin===origin&&pages[url.pathname])return route.fulfill({contentType:'text/html; charset=utf-8',body:pages[url.pathname]});
    return route.fulfill({status:204});
  });
  const ui=await context.newPage(),views={primary:await context.newPage(),verify:await context.newPage()};
  let saves=0;
  await ui.exposeBinding('host',async(_,raw)=>{
    const {id,command,args}=JSON.parse(raw),w=views[args.view||'primary'];
    try{
      let value=true;
      if(command==='navigate')await w.goto(origin+(args.path==='login'?'/':'/main/Main.do'));
      if(command==='action'||command==='signIn'){
        const op=command==='signIn'?'signIn':args.op;
        value=await w.evaluate('(()=>{'+driver+';return companyAction('+JSON.stringify(op)+','+JSON.stringify(args)+','+JSON.stringify(config)+');})()');
        if(op==='save'){saves++;throw Error('test lost reply');}
      }
      await ui.evaluate(([id,v])=>window.receiptNativeReply(id,v,null),[id,value]);
    }catch(e){await ui.evaluate(([id,m])=>window.receiptNativeReply(id,null,m),[id,e.message]);}
  });
  await ui.goto(app);
  await ui.clock.install({time:new Date('2026-11-26T04:00:00Z')});
  await ui.evaluate(async()=>{
    window.prompt=(_,data)=>{void window.host(data);return '';};
    const {deviceAPI}=await import('/device.js');window.api=deviceAPI(async()=>({ok:true}));
  });
  const result=await ui.evaluate(async()=>{
    const login=await api('/login',{login:'fixture',password:'fixture-only'});
    const firstCard=login.user.card;const card=await api('/card',{first:'4321',last:'3769'});
    const p=await api('/plans',{batchId:'batch-1',epoch:0,rows:[{id:'receipt-1',hash:'1'.repeat(64),first:'4321',category:'lunch',date:'2026-11-26',total:11000,business:'0123456789',merchant:'가상식당'}]});
    const job=await api('/jobs',{planId:p.id});
    return {firstCard,card,p,job};
  });
  assert.equal(result.firstCard,null);assert.equal(result.card.user.card.last,'3769');assert.equal(result.p.results[0].status,'eligible');
  async function terminal(){
    for(let i=0;i<200;i++){
      const job=await ui.evaluate(id=>api('/jobs/'+id),result.job.id);
      if(['done','uncertain','reauth','failed'].includes(job.status))return job;
      await new Promise(r=>setTimeout(r,200));
    }
    throw Error('job did not finish');
  }
  const first=await terminal();assert.equal(first.status,'uncertain',first.error?.message);
  await ui.evaluate(id=>api('/jobs/'+id+'/retry',{}),result.job.id);
  const second=await terminal();assert.equal(second.status,'done',second.error?.message);assert.equal(saves,1);
});
