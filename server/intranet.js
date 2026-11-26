import {readFile} from 'node:fs/promises';
import {fail} from './errors.js';
import {categories,rowMatches} from '../dist/rules.js';
const ORIGIN='https://world.pionnet.co.kr:8096';
const START=ORIGIN+'/main/Main.do';
const LOGIN=ORIGIN+'/';
const normalize=s=>String(s??'').replace(/\s+/g,' ').trim();
const number=s=>{const v=normalize(s).replace(/[,₩원\s]/g,'');if(!/^\d+$/.test(v))fail('SCREEN','인트라넷의 금액을 확인할 수 없습니다.');return Number(v);};
async function one(root,selector){if(!selector)fail('CONFIG','인트라넷 화면 연결 설정이 필요합니다.',503);const l=root.locator(selector);await l.waitFor({state:'visible',timeout:15000});if(await l.count()!==1)fail('SCREEN','인트라넷 화면 구성이 변경되었습니다.');return l;}
async function value(root,selector){const l=await one(root,selector);return normalize(await l.evaluate(e=>e.tagName==='SELECT'?e.selectedOptions[0]?.textContent:('value'in e?e.value:e.textContent)));}
async function select(root,selector,label){const l=await one(root,selector);const options=await l.locator('option').evaluateAll(es=>es.map(e=>({label:e.textContent.trim(),value:e.value,disabled:e.disabled})));const candidates=options.filter(o=>o.label===label&&!o.disabled);if(candidates.length!==1)fail('OPTION',`선택할 항목을 찾을 수 없습니다: ${label}`);await l.selectOption(candidates[0].value);if(await value(root,selector)!==label)fail('SCREEN','선택값을 확인할 수 없습니다.');}
export class Intranet {
  constructor(config){this.config=config;this.browser=null;}
  static async load(path){return new Intranet(JSON.parse(await readFile(path||new URL('./pionworld.json',import.meta.url),'utf8')));}
  ready(){const c=this.config;if(!c?.verified||!(c.identity?.selector||c.identity?.parameter)||!c.claimant?.selector)fail('CONFIG','인트라넷 화면 연결 설정이 필요합니다.',503);}
  async open(state){this.ready();if(!this.browser){const {chromium}=await import('playwright');this.browser=await chromium.launch({headless:true});}const context=await this.browser.newContext({storageState:state||undefined,locale:'ko-KR',timezoneId:'Asia/Seoul',acceptDownloads:false});
    // Credentials and session cookies can only travel to the fixed intranet origin.
    await context.route('**/*',route=>{const url=new URL(route.request().url());return url.origin===ORIGIN||['data:','blob:'].includes(url.protocol)?route.continue():route.abort();});
    const page=await context.newPage();page.setDefaultTimeout(15000);
    page.on('dialog',async d=>{if(d.type()==='confirm'&&d.message()===this.config.expense?.saveConfirmationText)await d.accept();else await d.dismiss();});
    return {context,page};
  }
  async identity(page){
    const {identity:spec,claimant:person}=this.config;
    const top=person.frame?page.frameLocator(person.frame):page;
    const claimant=await value(top,person.selector);
    let identity;
    if(spec.parameter){
      const menu=page.frameLocator(spec.frame);
      const body=await one(menu,'body');
      const address=new URL(await body.evaluate(node=>node.ownerDocument.URL));
      const ids=address.searchParams.getAll(spec.parameter);
      if(address.origin===ORIGIN&&address.pathname===spec.path&&ids.length===1)identity=normalize(ids[0]);
    }else{
      const field=await one(page,spec.selector);
      identity=normalize(spec.attribute?await field.getAttribute(spec.attribute):await field.innerText());
    }
    if(!identity||!claimant)fail('AUTH','로그인한 직원을 확인할 수 없습니다.',401);
    return {identity,claimant};
  }
  async signIn(page,credentials){
    await page.goto(LOGIN,{waitUntil:'domcontentloaded'});
    const loginField=await one(page,'#login_id');
    if(new URL(page.url()).origin!==ORIGIN){
      fail('ORIGIN','인트라넷 로그인 주소를 확인할 수 없습니다.',503);
    }
    await loginField.fill(credentials.login);
    await (await one(page,'#password')).fill(credentials.password);
    await page.getByRole('link',{name:'로그인',exact:true}).click();
    try{return await this.identity(page);}
    catch{fail('AUTH','로그인 후 직원 정보를 확인할 수 없습니다.',401);}
  }
  async login(credentials){const {context,page}=await this.open();try{const identity=await this.signIn(page,credentials);return {...identity,state:await context.storageState()};}finally{await context.close();}}
  async connect(user){const {context,page}=await this.open(user.browserState);try{
    await page.goto(START,{waitUntil:'domcontentloaded'});
    let identity;if(await page.locator('#login_id').isVisible()){identity=await this.signIn(page,user);}else{try{identity=await this.identity(page);}catch{identity=await this.signIn(page,user);}}
    if(identity.identity!==user.identity||identity.claimant!==user.claimant)fail('AUTH','작업을 시작한 본인 계정으로 다시 로그인해 주세요.',401);
    const state=await context.storageState();return {state,document:async month=>{const doc=new ClaimDocument(this,context,page,month);await doc.navigate();return doc;},close:()=>context.close()};
  }catch(e){await context.close();throw e;}}
  async close(){if(this.browser)await this.browser.close();}
}
class ClaimDocument {
  constructor(adapter,context,page,month){this.adapter=adapter;this.context=context;this.page=page;this.month=month;this.c=adapter.config.expense;this.root=page;}
  async navigate(){const c=this.c;if(!c?.verified)fail('CONFIG','비용청구 화면 연결 설정이 필요합니다.',503);
    await this.page.goto(START,{waitUntil:'domcontentloaded'});
    for(const step of c.navigation){
      const scope=step.frame?this.page.frameLocator(step.frame):this.page;
      const link=step.link?scope.getByRole('link',{name:step.link,exact:true}):await one(scope,step.selector);
      await link.click();
    }
    const form=c.frame?this.page.frameLocator(c.frame):this.page;
    await select(form,c.budget,`${this.month.replace('-','')}/팀별월정기예산/전략기획팀`);
    this.root=c.gridFrame?form.frameLocator(c.gridFrame):form;
    await one(this.root,c.scope);
    if(await value(form,c.month)!==this.month||await value(form,c.department)!=='전략기획팀')fail('BUDGET','해당 사용월의 예산을 확인할 수 없습니다.');
  }
  async readRow(row,persisted=true){const f=this.c.fields;const read=k=>value(row,f[k]);const date=await read('date'),business=(await read('business')).replace(/\D/g,''),merchant=await read('merchant'),totalText=await read('total');
    if(!date&&!business&&!merchant&&(!totalText||number(totalText)===0))return null;
    let key='draft';
    if(persisted){
      key=this.c.rowKeyField?normalize(await row.locator(this.c.rowKeyField).inputValue()):await row.getAttribute(this.c.rowKeyAttribute);
    }
    if(!key)fail('SCREEN','저장된 청구 행의 식별값을 확인할 수 없습니다.');
    const label=await read('category'),category=Object.keys(categories).find(k=>categories[k]===label)||label;
    return {key,date,business,merchant,category,total:number(totalText),net:number(await read('net')),vat:number(await read('vat')),claimant:await read('claimant'),usage:await read('usage'),last:(await read('card')).replace(/[^0-9]/g,'').slice(-4)};
  }
  async snapshot(){
    const scope=await one(this.root,this.c.scope);
    const inputs=await scope.locator(this.c.rows).all();
    if(this.c.rowTable){
      const table=await one(scope,this.c.rowTable);
      const count=await table.evaluate(t=>t.rows.length);
      if(count!==inputs.length+1)fail('SCREEN','전체 청구 행을 확인할 수 없습니다.');
    }
    const rows=[];
    for(const row of inputs){const r=await this.readRow(row);if(r)rows.push(r);}
    if(new Set(rows.map(r=>r.key)).size!==rows.length)fail('SCREEN','청구 행 식별값이 중복됩니다.');
    return {rows,total:number(await value(this.root,this.c.grandTotal))};}
  async prepare(rows,card,claimant){const c=this.c,f=c.fields,scope=await one(this.root,c.scope);
    // The two PIONWORLD add controls operate on the same table.
    const add=c.mirroredAdd?scope.locator(c.add).first():await one(scope,c.add);
    if(!await add.isEnabled())fail('PERMISSION','해당 예산에 등록할 권한이 없습니다.');
    for(const expected of rows){
      const count=await scope.locator(c.rows).count();
      await add.click();
      const row=scope.locator(c.rows).nth(count);
      await row.waitFor({state:'visible'});
      if(await scope.locator(c.rows).count()!==count+1)fail('SCREEN','새 청구 행을 확인할 수 없습니다.');
      await (await one(row,c.calendar.open)).click();
      await select(this.root,c.calendar.year,expected.date.slice(0,4));
      const month=expected.date.slice(5,7);
      await select(this.root,c.calendar.month,c.calendar.paddedMonth?month:String(Number(month)));
      const day=c.calendar.day.replaceAll('{date}',expected.date).replaceAll('{yyyymmdd}',expected.date.replaceAll('-','')).replaceAll('{day}',String(Number(expected.date.slice(8))));
      await (await one(this.root,day)).click();
      if(await value(row,f.date)!==expected.date)fail('DATE','사용일을 확인할 수 없습니다.');await select(row,f.category,categories[expected.category]);
      await (await one(row,f.business)).fill(expected.business);await (await one(row,f.merchant)).fill(expected.merchant);const total=await one(row,f.total);await total.fill(String(expected.total));await total.press('Tab');
      await select(row,f.usage,`법인(${card.last})`);await (await one(row,f.usage)).press('Tab');
      // Wait for the application's actual calculation and card update, without setting these fields.
      // Resolve the row in its own frame, including nested FRAME/IFRAME layouts.
      const handle=await row.elementHandle();
      try{
        const frame=await handle.ownerFrame();
        await frame.waitForFunction(({element,fields,last,total})=>{
          const val=k=>element.querySelector(fields[k])?.value??element.querySelector(fields[k])?.textContent??'';
          const n=k=>Number(val(k).replace(/[,원₩\s]/g,''));
          return val('card').replace(/\D/g,'').endsWith(last)&&val('net').trim()!==''&&val('vat').trim()!==''&&n('net')+n('vat')===total;
        },{element:handle,fields:f,last:card.last,total:expected.total},{timeout:15000});
      }finally{await handle.dispose();}
      const actual=await this.readRow(row,false);if(!actual||!rowMatches(expected,actual,card,claimant))fail('CALCULATION','인트라넷의 금액·부가세·법인카드가 영수증과 다릅니다.');
    }
  }
  async persistedSnapshot(){const page=await this.context.newPage();try{const doc=new ClaimDocument(this.adapter,this.context,page,this.month);await doc.navigate();return await doc.snapshot();}finally{await page.close();}}
  async save(){const button=await one(this.root,this.c.save);if(!await button.isEnabled())fail('PERMISSION','해당 예산에 등록할 권한이 없습니다.');const previous=this.c.saveSettled?await value(this.root,this.c.saveSettled):'';await button.click();
    // Only a verified server-save completion marker can settle an attempt.
    if(!this.c.saveSettled)return {settled:false};const marker=await value(this.root,this.c.saveSettled);if(!marker||marker===previous)return {settled:false};return {settled:true,marker};
  }
  async isSettled(attempt){return Boolean(this.c.saveSettled&&attempt.marker&&await value(this.root,this.c.saveSettled)===attempt.marker);}
  async reload(){await this.navigate();return this.snapshot();}
}
