import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {deviceAccess} from '../server/device-access.js';

test('only the owner can approve, approval binds the cookie and revocation is immediate',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec('CREATE TABLE approved_device(code TEXT PRIMARY KEY,label TEXT NOT NULL)');
  const env={RECEIPT_ADMIN_EMAIL:'owner@example.test',DB:{prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {run:()=>stmt.run(...args),first:()=>stmt.get(...args)};}};}}};
  const origin='https://receipt.example';
  const req=(path,headers={},data={})=>deviceAccess(new Request(origin+'/api/'+path,{method:'POST',headers:{origin,...headers},body:JSON.stringify(data)}),env);
  const cookieResponse=await req('device/approval');
  const cookie=cookieResponse.headers.get('set-cookie').split(';')[0];
  const {code,approved}=await cookieResponse.json();assert.equal(approved,false);
  const payload={code,label:'직원',action:'approve'};
  const owner={'oai-authenticated-user-id':'owner','oai-authenticated-user-email':env.RECEIPT_ADMIN_EMAIL};
  assert.equal((await req('admin/devices',{},payload)).status,403);
  assert.equal((await req('admin/devices',{...owner,origin:'https://foreign.example'},payload)).status,403);
  assert.equal((await req('recognitions',{cookie})).status,403);
  assert.equal((await req('admin/devices',owner,payload)).status,200);
  assert.equal(await req('recognitions',{cookie}),null);
  assert.equal((await req('recognitions',{cookie:'__Host-receipt-device='+code})).status,403);
  await req('admin/devices',owner,{code,action:'revoke'});
  assert.equal((await req('device/lock',{cookie})).status,403);
});
