import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPhoto,receiptImage} from '../dist/recognition.js';
import {Local} from '../dist/local.js';

test('AI outage preserves a legacy receipt and does not invoke a device recognizer',async()=>{
  const photo={blob:new Blob(['example']),result:{merchant:'old'}};
  const analyze=()=>assert.fail('unexpected recognition');
  for(const state of ['unavailable','local',undefined]){
    await assert.rejects(readPhoto(photo,state,analyze),/사진은 보관/);
  }
  assert.equal(photo.result.merchant,'old');
  assert.equal(await readPhoto(photo,'azure',async input=>input),photo.blob);
  assert.equal(await readPhoto({...photo,recognitionProvider:'azure'},'unavailable',analyze),photo.result);
});

test('a previous unsubmitted plan is invalidated without dropping photos or accepted jobs',async()=>{
  const old={photos:[{result:{merchant:'old'}}],plan:{id:'plan'},job:null,revision:3,epoch:1};
  const sync=state=>Local.prototype.sync.call({change:(_owner,fn)=>fn(state)},'owner',1);
  const updated=await sync(structuredClone(old));
  assert.equal(updated.plan,null);assert.deepEqual(updated.photos,old.photos);assert.equal(updated.revision,4);
  const accepted={...old,job:{status:'uncertain'}};
  assert.deepEqual(await sync(structuredClone(accepted)),accepted);
});

test('small JPEG and PNG originals are returned without recompression',async()=>{
  for(const type of ['image/jpeg','image/png']){
    const image=new Blob(['image'],{type});
    assert.equal(await receiptImage(image),image);
  }
});
