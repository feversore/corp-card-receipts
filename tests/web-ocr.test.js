import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectPhoto} from '../dist/web-ocr-rows.js';
import {ocrRuntime} from '../server/ocr-runtime.js';

function boxes(text,x,y=0) {
  return text.map((line,i)=>({text:line,x0:x,y0:y+i*20,x1:x+160,y1:y+i*20+15}));
}
const a=['가게&마곡점','123-45-67890 TEL 02','2026-11-27 11:30','점심 메뉴 4,000','합계 11,000','신용카드 매출전표','[금액] 11,000 원 [부가세]:1,000'];
const b=['가게2','234-56-78901','2026-11-28 12:00','합계 9,000'];
test('separate horizontal and vertical receipts, keep menu and card slip attached',()=>{
  for(const other of [boxes(b,220),boxes(b,0,210)]){
    const {rows}=inspectPhoto([...boxes(a,0),...other]);
    assert.equal(rows.length,2);
    assert.deepEqual(rows.map(r=>[r.merchant,r.business,r.date,r.total]),[
      ['가게 마곡점','1234567890','2026-11-27',11000],['가게2','2345678901','2026-11-28',9000]]);
  }
});
test('withhold incomplete and conflicting final amounts',()=>{
  assert.equal(inspectPhoto(boxes(a.slice(0,3),0)).rows.length,0);
  assert.equal(inspectPhoto(boxes([...a,'[금액] 12,000 원 [부가세]:900'],0)).rows.length,0);
  assert.equal(inspectPhoto(boxes([...a,'취소 전표'],0)).rows.length,0);
});
test('only request exact public runtime files on GET, without forwarding browser data',async()=>{
  const load=async()=>{assert.fail('unexpected network access')};
  for(const [path,method] of [['det.tar','POST'],['foo','GET'],['korean.tar?employee=A','GET']]){
    assert.ok((await ocrRuntime(new Request('https://example.invalid/ocr-runtime/v1/'+path,{method}),load)).status>=400);
  }
  let requested;
  const r=await ocrRuntime(new Request('https://example.invalid/ocr-runtime/v1/det.tar',{headers:{cookie:'private'}}),async(...args)=>{
    requested=args;return new Response('modified model');
  });
  assert.equal(r.status,502);assert.equal(requested[1].headers,undefined);
});
