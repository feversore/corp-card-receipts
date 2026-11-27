import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {normalize} from '../dist/rules.js';
import {receiptRow, parseCallback, applyCallback, editPhotos, restoreReview, separator, shortcutURL} from '../dist/safari-bridge.js';

const run='dedea332-a921-4f95-8474-0f23b821aa78';
const row={business:'123-45-67890',date:'2026-11-27',merchant:'시험 식당',total:'50,600'};
const batch=()=>({photos:[{id:'p1'},{id:'p2'}],revision:0,pending:{run,photoIds:['p1','p2']}});
const fragment=(id,groups)=>'#done/'+id+'/'+Buffer.from(groups.map(g=>JSON.stringify(g)).join(separator)).toString('base64');
test('Safari callback validates individual receipts without requiring card digits',()=>{
  const s=batch();
  const cb=parseCallback(fragment(run,[{receipts:[row,row,row],unreadable:0},{receipts:[{...row,date:'2026-02-30'}],unreadable:0}]));
  assert.equal(applyCallback(s,cb),true);
  assert.deepEqual(s.review.rows,Array.from({length:3},()=>({...row,business:'1234567890',total:50600,photoId:'p1'})));
  assert.deepEqual(s.review.retry,[2]);
  assert.equal(applyCallback(s,cb),false);
  assert.equal(receiptRow({...row,total:'50,60'}),null);
  assert.equal(receiptRow({...row,business:'12345abc67890'}),null);
});
test('Safari cancel, failure, empty and obsolete callbacks preserve the selected originals',()=>{
  for(const hash of ['#cancel/'+run,'#error/'+run,'#done/'+run+'/invalid',fragment(run,[{receipts:[]},{receipts:[]}]),fragment(run,[{receipts:[row]}])]){
    const s=batch(); assert.ok(applyCallback(s,parseCallback(hash)));assert.equal(s.review,null);assert.equal(s.photos.length,2);assert.ok(s.notice);
  }
  const s=batch();editPhotos(s,s.photos.slice(1));assert.equal(applyCallback(s,parseCallback('#cancel/'+run)),false);assert.equal(s.photos[0].id,'p2');
  const url=new URL(shortcutURL('https://example.org/safari-test.html',run));
  assert.equal(url.searchParams.get('input'),'clipboard');assert.equal(new URL(url.searchParams.get('x-cancel')).hash,'#cancel/'+run);
});

test('Shortcuts receives percent-encoded spaces in the Korean shortcut name',()=>{
  const page = 'https://example.org/a+b/safari-test.html';
  const launch = new URL(shortcutURL(page, run));
  // Inspect the actual wire value. URLSearchParams.get also decodes '+' as a space.
  const rawName = /[?&]name=([^&]*)/.exec(launch.search)[1];
  assert.equal(rawName, encodeURIComponent('파이언넷 영수증 판독'));
  for (const kind of ['cancel', 'error']) {
    assert.equal(launch.searchParams.get('x-'+kind), page+'#'+kind+'/'+run);
  }
});

test('store punctuation becomes a single word break in Safari and intranet input', ()=>{
  for (const [input, expected] of [
    ['  #한식당(강남점)  ', '한식당 강남점'], ['A＆B ·· / 역삼２호점★', 'A B 역삼2호점'],
    ['카페™별관✨', '카페 별관'], ['한글 ABC 123', '한글 ABC 123']
  ]) {
    const raw = {...row,merchant:input};
    assert.equal(receiptRow(raw).merchant,expected);
    assert.equal(normalize(raw).merchant,expected);
  }
  assert.equal(receiptRow({...row,merchant:'(미확인)'}),null);
  assert.equal(receiptRow({...row,merchant:'★&/#'}),null);
  const saved = batch();
  saved.review = {rows:[{...row,photoId:'p1',merchant:'A/B'},{...row,photoId:'p2',merchant:'***'}],retry:[]};
  restoreReview(saved);
  assert.deepEqual(saved.review.rows.map(r=>r.merchant),['A B']);
  assert.deepEqual(saved.review.retry,[2]);
});

const executablePath=process.env.RECEIPT_TEST_CHROMIUM||chromium.executablePath();
test('mobile browser simulation: edit photo selection, cancel, retry and list three receipts after cross-tab return', {skip:!existsSync(executablePath),timeout:60000},async t=>{
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width:393,height:852}});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.testInput=JSON.parse(v)}}));
  const origin='https://safari.example', url=origin+'/safari-test.html', unexpected=[];
  await ctx.route('https://**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==origin||req.method()!=='GET'||u.search||!/^(\/safari-[\w.-]+|\/(icons\.js|rules\.js|local\.js|style\.css|brand\.png))$/.test(u.pathname)){
      unexpected.push(u.origin+u.pathname);return route.abort();
    }
    const types={js:'text/javascript',html:'text/html',png:'image/png',css:'text/css'};
    await route.fulfill({contentType:types[u.pathname.split('.').at(-1)],body:await readFile('dist'+u.pathname)});
  });
  const page=await ctx.newPage();
  await page.goto(url);await page.getByRole('button',{name:'중식대',exact:true}).click();
  await page.getByRole('button',{name:'중식대 영수증 추가'}).click();
  for(const name of ['카메라','사진','파일'])assert.equal(await page.getByRole('button',{name,exact:true}).count(),1);
  const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'사진',exact:true}).click();
  const png=await readFile('dist/brand.png');
  await (await chooser).setFiles([{name:'one.png',mimeType:'image/png',buffer:png},{name:'two.png',mimeType:'image/png',buffer:png}]);
  await page.waitForSelector('.thumbnail:nth-child(2)');
  await page.getByRole('button',{name:'1번째 사진 삭제'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.thumbnail').length===1);
  assert.equal(await page.locator('.gallery').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),3);
  await page.getByRole('button',{name:'영수증 업로드'}).click();
  await page.waitForSelector('a[href^="shortcuts:"]');
  const first=await page.evaluate(()=>window.testInput);
  assert.equal(first.photos.length,1);assert.ok(first.photos[0].startsWith('/9j/'));
  const second=await ctx.newPage();await second.goto(url+'#cancel/'+first.run);
  await second.getByText('판독을 취소했습니다.',{exact:false}).waitFor();
  assert.equal(await second.locator('.thumbnail').count(),1);
  await second.getByRole('button',{name:'영수증 업로드'}).click();
  await second.waitForSelector('a[href^="shortcuts:"]');
  const retry=await second.evaluate(()=>window.testInput);assert.notEqual(first.run,retry.run);
  const returned=await ctx.newPage();await returned.goto(url+fragment(retry.run,[{receipts:[row,{...row,merchant:'두 번째'},{...row,merchant:'세 번째'}],unreadable:0}]));
  await returned.getByRole('heading',{name:'영수증 이력'}).waitFor();
  const rows=returned.locator('.receipts li');assert.equal(await rows.count(),3);
  for(const field of ['중식대','2026-11-27','시험 식당','1234567890','50,600원'])assert.ok((await rows.first().innerText()).includes(field));
  assert.equal(returned.url(),url);assert.deepEqual(unexpected,[]);
});
