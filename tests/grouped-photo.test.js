import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeOpenAI} from '../server/openai.js';
import {rowsForPhoto} from '../dist/recognition.js';
import {classify} from '../dist/rules.js';
import {Local} from '../dist/local.js';

const photo={id:'photo-1',hash:'a'.repeat(64),category:'lunch',blob:new Blob([])};
const receipt={merchant:'가게',first:'1234',date:'2026-11-27',business:'1234567890',total:12000,approval:'0001',approvedAt:null,paidAt:null,net:null,vat:null,cancelled:false,manualReview:false};
const card={owner:'user',first:'1234',last:'5678'};
test('grouped response keeps separate transactions, applies classification per receipt and resumes remaining siblings',async()=>{
  const rows=await rowsForPhoto(photo,'openai',()=>[receipt,{...receipt,approval:'0002'},receipt,{...receipt,date:'2026-12-01'},{...receipt,manualReview:true}]);
  assert.equal(new Set(rows.map(r=>r.id)).size,5);
  assert.ok(rows.every(r=>r.category==='lunch'));
  const results=[];
  for(const row of rows)results.push({...row,...classify(row,card,results,'2026-11-27'),owner:card.owner,last:card.last});
  assert.deepEqual(results.map(r=>r.status),['eligible','eligible','excluded','waiting','unreadable']);
  const plan={results};
  const state={epoch:0,revision:1,batchId:'b',photos:[photo]};
  const local={change:(_owner,fn)=>fn(state)};
  Local.prototype.analysis.call(local,'user',structuredClone(state),new Map([[photo.id,rows]]),plan,'openai');
  assert.equal(state.photos.length,1);
  Local.prototype.complete.call(local,'user',{receiptIds:rows.slice(0,2).map(r=>r.id)});
  const remaining=await rowsForPhoto(state.photos[0],'openai',()=>assert.fail());
  assert.deepEqual(remaining.map(r=>r.id),[rows[2].id,rows[3].id]);
  assert.deepEqual((await rowsForPhoto(photo,'openai',()=>receipt))[0],{...receipt,id:photo.id,category:photo.category,hash:photo.hash});
});
test('receipt API supports list output and older single-receipt clients',async()=>{
  for(const list of [true,false]){
    const req=new Request('https://test/api/recognitions',{method:'POST',headers:{'content-type':'image/jpeg',...(list?{'x-receipt-format':'list'}:{})},body:Uint8Array.of(255,216,255)});
    const visible={...receipt,cardSource:'payment',prefixPosition:'visible_start'};
    const answer=list?{receipts:[visible,{...visible,first:'5678',prefixPosition:'masked_or_unclear'},{...visible,cardSource:'other_or_unclear'}]}:visible;
    const res=await recognizeOpenAI(req,'test',async (_url,options)=>{
      const schema=JSON.parse(options.body).response_format.json_schema.schema;
      assert.ok(list?schema.properties.receipts.items:schema.properties.total);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]});
    });
    assert.deepEqual(await res.json(),{status:'done',...(list?{receipts:[receipt,{...receipt,first:null},{...receipt,first:null}]}:{result:receipt})});
  }
});
