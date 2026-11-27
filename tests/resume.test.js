import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../dist/app.js';

for(const status of ['failed','uncertain','reauth',null]){
  test('종료 후 홈에서 중식대 작업 복원 '+status,async t=>{
    const events={};
    const node=()=>({setAttribute(){},addEventListener(){},focus(){}});
    const root={append(){},querySelector:()=>null,addEventListener:(name,fn)=>events[name]=fn};
    t.mock.method(URL,'createObjectURL',()=>'blob:test');
    globalThis.document={getElementById:()=>null,createElement:node,addEventListener(){},removeEventListener(){}};
    globalThis.window={addEventListener(){},removeEventListener(){}};
    globalThis.history={replaceState(){},pushState(){}};
    const batch={batchId:'b',epoch:1,photos:[{category:'lunch'}],lastCategory:'lunch',plan:status?{id:'p',results:[{status:'eligible',category:'lunch',total:1000}]}:null};
    const jobs=status?[{id:'j',batchId:'b',epoch:1,status}]:[];
    const paths=[];
    const api=async path=>{
      paths.push(path);
      if(path==='/config')return {};
      if(path==='/session')return {user:{owner:'u',card:{}},jobs};
      throw Error('Unexpected '+path);
    };
    const app=await createApp({root,api,storage:{sync:async()=>batch,job:async(_,job)=>({...batch,job})}});
    assert.match(root.innerHTML,/home-title/);
    await events.click({target:{closest:()=>({dataset:{act:'category',category:'lunch'}})}});
    assert.match(root.innerHTML,status?/class="receipts"/:/class="gallery"/);
    assert.deepEqual(paths,['/config','/session']);
    app.dispose();
  });
}
