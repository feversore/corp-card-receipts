import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {Intranet} from '../server/intranet.js';

const bin=process.env.RECEIPT_TEST_CHROMIUM || chromium.executablePath();
import {pages} from './pionworld-fixture.js';
test('employee identity requires one staff number from the authenticated menu and a visible claimant',async()=>{
  const adapter=await Intranet.load();
  let address='https://world.pionnet.co.kr:8096/system/menu.do?emp_no=sample';
  const page={frameLocator(frame){return {locator(selector){
    assert.ok(frame==='frame#frame_main_leftmenu'&&selector==='body' ||
      frame==='frame#frame_main_top'&&selector===adapter.config.claimant.selector);
    return {waitFor:async()=>{},count:async()=>1,evaluate:async fn=>fn(
      selector==='body'?{ownerDocument:{URL:address}}:{textContent:'테스트직원'})};
  }};}};
  assert.deepEqual(await adapter.identity(page),{identity:'sample',claimant:'테스트직원'});
  for(const bad of ['https://example.invalid/system/menu.do?emp_no=sample',
    'https://world.pionnet.co.kr:8096/other?emp_no=sample',
    'https://world.pionnet.co.kr:8096/system/menu.do?emp_no=one&emp_no=two',
    'https://world.pionnet.co.kr:8096/system/menu.do']){
    address=bad;await assert.rejects(adapter.identity(page),{code:'AUTH'});
  }
});

test('PIONWORLD adapter reads identity and prepares, saves and rereads a synthetic legacy frame form',
  {skip:existsSync(bin)?false:'Install Chromium or set RECEIPT_TEST_CHROMIUM to run the browser fixture'},async t=>{
    const adapter=await Intranet.load();
    adapter.browser=await chromium.launch({executablePath:bin});
    t.after(()=>adapter.close());
    const original=adapter.open.bind(adapter);
    adapter.open=async state=>{
      const session=await original(state);
      // Intercept every browser request. The fixture never contacts the company.
      await session.context.route('**/*',async route=>{
        const path=new URL(route.request().url()).pathname;
        if(pages[path])return route.fulfill({contentType:'text/html; charset=utf-8',body:pages[path]});
        return route.fulfill({status:204});
      });
      return session;
    };
    const user=await adapter.login({login:'fixture',password:'fixture-only'});
    assert.equal(user.identity,'test-user');assert.equal(user.claimant,'테스트직원');
    const connection=await adapter.connect({...user,browserState:user.state});t.after(()=>connection.close());
    const doc=await connection.document('2026-11');assert.deepEqual(await doc.snapshot(),{rows:[],total:0});
    const card={last:'3769'},receipt={category:'lunch',date:'2026-11-26',total:11000,business:'0123456789',merchant:'가상식당'};
    await doc.prepare([receipt],card,user.claimant);
    assert.deepEqual(await doc.persistedSnapshot(),{rows:[],total:0});
    await doc.save();const saved=await doc.reload();assert.equal(saved.total,11000);
    assert.equal(saved.rows[0].key,'fixture-key');assert.equal(saved.rows[0].date,receipt.date);
    assert.equal(saved.rows[0].business,receipt.business);assert.equal(saved.rows[0].last,card.last);
  });
