import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browserPath = process.env.RECEIPT_TEST_CHROMIUM || chromium.executablePath();
const options = { skip: existsSync(browserPath) ? false : 'Set RECEIPT_TEST_CHROMIUM to run this browser test' };
const html = await readFile(new URL('../mobile/playgrounds/Receipts-iPad-v3.swiftpm/Client/index.html', import.meta.url), 'utf8');
const origin = 'https://corp-card-receipts-demo.feversore.chatgpt.site';
const uri = origin + '/iphone-installed';
const credentials = { login: 'test-employee', password: 'test-password-only' };
const code = 'ABCD'.repeat(6);
const receipt = { merchant:'테스트*식당', first:'4518', business:'1234567890', date:'2026-11-26', total:11000 };

async function start(t) {
  const browser = await chromium.launch({
    executablePath: browserPath,
    args: ['--no-sandbox','--disable-dev-shm-usage']
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const state = { approved:false, requests:[], commands:[], forms:[], signedIn:false, recognized:0, saved:0 };
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === uri) return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    assert.equal(url.origin, origin);
    state.requests.push({path:url.pathname, body:request.postData() || ''});
    if (url.pathname === '/api/config') return route.fulfill({json:{ocr:'openai',deviceApproval:true}});
    if (url.pathname === '/api/device/approval')
      return route.fulfill({json:{approved:state.approved,code}});
    if (url.pathname === '/api/recognitions') {
      state.recognized++;
      assert.equal(state.approved, true);
      assert.equal(request.headers()['x-receipt-format'], 'list');
      return route.fulfill({json:{status:'done', receipts:[1,2,3].map(n=>({...receipt,approval:'1234567'+n,total:11000*n}))}});
    }
    await route.abort();
  });
  await page.exposeFunction('nativeForm', form => state.forms.push(form));
  await page.exposeFunction('nativeCall', async payload => {
    const {id,command,args} = JSON.parse(payload);
    state.commands.push(command);
    let value = true;
    if (command === 'signIn') {
      assert.equal(args.login, credentials.login);
      assert.equal(args.password, credentials.password);
      state.signedIn = true;
    }
    if (command === 'action' && args.op === 'probe')
      value = state.signedIn ? {identity:'employee1',claimant:'테스트'} : {login:true};
    if (command === 'action' && args.op === 'save') state.saved++;
    await page.evaluate(([id,value]) => window.receiptNativeReply(id,value,null), [id,value]);
  });
  await page.addInitScript(() => {
    window.webkit = {messageHandlers:{
      receiptInterface:{postMessage: payload => window.nativeForm(payload)},
      receiptDevice:{postMessage: payload => window.nativeCall(payload)}
    }};
  });
  await page.clock.setFixedTime(new Date('2026-11-30T01:00:00Z'));
  await page.goto(uri);
  return {page,state};
}

async function setup(page,state) {
  await page.locator('#login-form').waitFor();
  await page.evaluate(v => window.receiptAccountSubmit('login',v), credentials);
  await page.locator('#card-form').waitFor();
  assert.equal(state.recognized,0);
  await page.evaluate(() => window.receiptAccountSubmit('card',{first:'4518',last:'0456'}));
  await page.getByRole('heading',{name:'영수증 등록'}).waitFor();
  assert.ok(state.forms.some(form => form.kind === 'login'));
  assert.ok(state.forms.some(form => form.kind === 'card'));
  const card = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.endsWith('/card'));
    return JSON.parse(localStorage.getItem(key));
  });
  assert.equal(card.last,'0456');
  assert.ok(state.requests.every(request => !request.body.includes(credentials.password)));
}

async function addPhoto(page,name) {
  const home = await page.locator('[data-act="category"]').count();
  await page.locator(home ? '[data-act="add"][data-category="lunch"]' : '.photo-plus').click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('[data-kind="photos"]').click();
  // Distinct local PNG fixtures. Recognition responses are supplied by the route above.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVkQAAAAASUVORK5CYII=','base64');
  await (await chooser).setFiles({name:name+'.png', mimeType:'image/png', buffer:Buffer.concat([png,Buffer.from(name)])});
  await page.getByRole('heading',{name:'영수증 사진'}).waitFor();
}

test('native form submission, leading zero, approval, credit guard and thumbnail recovery', options, async t => {
  const {page,state} = await start(t);
  await setup(page,state);
  await addPhoto(page,'photo-one');
  await page.locator('[data-act="upload"]').click();
  await page.getByRole('heading',{name:'기기 승인'}).waitFor();
  state.approved = true;
  await page.locator('[data-act="check-approval"]').click();
  await page.locator('[data-act="upload"]').click();
  await page.getByRole('alertdialog').getByText(/API 크레딧 잔액 확인 전/).waitFor();
  assert.equal(state.recognized,0);
  await page.locator('[data-act="error-back"]').click();
  assert.equal(await page.locator('.thumbnail').count(),1);
  await page.reload();
  await page.getByRole('heading',{name:'영수증 등록'}).waitFor();
  await page.locator('[data-act="category"][data-category="lunch"]').click();
  await page.getByRole('heading',{name:'영수증 사진'}).waitFor();
  assert.equal(await page.locator('.thumbnail').count(),1);
  assert.equal(state.saved,0);
});

test('removed image is omitted and one remaining image yields three rows before any save', options, async t => {
  const {page,state} = await start(t);
  await setup(page,state);
  state.approved = true;
  await addPhoto(page,'photo-one');
  await addPhoto(page,'photo-two');
  await page.waitForFunction(() => document.querySelectorAll('.thumbnail').length === 2);
  await page.locator('.remove').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.thumbnail').length === 1);
  await page.evaluate(() => { window.receiptCreditExpiry = Date.now()+60000; });
  await page.locator('[data-act="upload"]').click();
  await page.getByRole('heading',{name:'업로드 완료'}).waitFor();
  await page.locator('[data-act="confirm"]').click();
  await page.getByRole('heading',{name:'영수증 이력'}).waitFor();
  assert.equal(await page.locator('.receipts li').count(),3);
  assert.equal(await page.locator('.receipts li').first().getByText('테스트 식당').count(),1);
  assert.equal(state.recognized,1);
  assert.equal(state.saved,0);
  assert.ok(!state.requests.some(request => request.path.includes('lock') || request.body.includes(credentials.password)));
});

test('camera requests the rear lens and crops its centered preview to a 4:5 photo', options, async t => {
  const {page,state} = await start(t);
  await setup(page,state);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async constraints => {
      window.captureConstraints = constraints;
      const canvas = document.createElement('canvas');
      canvas.width = 800; canvas.height = 600;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(5);
      window.fakeStream = stream;
      function frame() {
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,800,600);
        if (stream.getTracks()[0].readyState === 'live') setTimeout(frame,100);
      }
      frame();
      return stream;
    };
  });
  await page.locator('[data-act="add"][data-category="lunch"]').click();
  await page.locator('[data-kind="camera"]').click();
  await page.getByRole('button',{name:'영수증 촬영',exact:true}).click();
  await page.getByRole('heading',{name:'영수증 사진'}).waitFor();
  const result = await page.locator('.thumbnail img').evaluate(async image => {
    await image.decode();
    return [image.naturalWidth, image.naturalHeight, window.captureConstraints.video.facingMode.exact,
      window.fakeStream.getTracks()[0].readyState];
  });
  assert.deepEqual(result,[480,600,'environment','ended']);
  assert.equal(state.recognized,0);
});
