import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import handler from '../server/site-proxy.js';

test('the monthly document lock is atomic, survives retries, and can only be released by its job',async t=>{
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec(readFileSync(new URL('../drizzle/0000_lush_captain_flint.sql',import.meta.url),'utf8'));
  const env={RECEIPT_ADMIN_EMAIL:'owner@example.test',DB:{prepare(stmt){return {bind(...args){return {first:()=>sql.prepare(stmt).get(...args),run:()=>sql.prepare(stmt).run(...args)};}};}}};
  const origin='https://receipt.example',a=crypto.randomUUID(),b=crypto.randomUUID();
  function post(op,job,headers={}){
    return handler.fetch(new Request(origin+'/api/device/'+op,{method:'POST',headers:{origin,'content-type':'application/json','oai-authenticated-user-id':'test','oai-authenticated-user-email':'owner@example.test',...headers},body:JSON.stringify({month:'2026-11',job})}),env);
  }
  assert.equal((await post('lock',a,{origin:'https://other.example'})).status,403);
  assert.equal((await post('lock',a,{'oai-authenticated-user-id':''})).status,403);
  assert.equal((await post('lock',a)).status,200);
  assert.equal((await post('lock',a)).status,200);
  assert.equal((await post('lock',b)).status,409);
  await post('unlock',b);
  assert.equal((await post('lock',b)).status,409);
  await post('unlock',a);
  assert.equal((await post('lock',b)).status,200);
});
