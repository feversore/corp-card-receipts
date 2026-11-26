import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReceipt} from '../dist/parse.js';
const sample='상호: 느티나무 식당\n사업자등록번호: 000-00-00102\n카드번호 4518-****-****-9999\n승인일시 2026.11.25 12:30:42\n결제 시각 12:30\n재출력일시 2026-11-26 14:00\n승인번호 00000011\n공급가액 10,000\n부가세 1,000\n합계 11,000원';
test('한글 필드·마스킹·승인/결제 시각과 선행 0',()=>{
 const r=parseReceipt(sample);
 assert.deepEqual([r.date,r.business,r.merchant,r.total,r.net,r.vat,r.first,r.approval,r.approvedAt,r.paidAt],['2026-11-25','0000000102','느티나무 식당',11000,10000,1000,'4518','00000011','12:30:42','12:30']);
});
test('가려진 앞자리·합계 충돌·누락 VAT·명시적 0·취소·낮은 인식 신뢰도',()=>{
 assert.equal(parseReceipt(sample.replace('4518-****-****-9999','****-4518-****-4518')).first,'');
 assert.equal(parseReceipt(sample+'\n합계 55,000원').total,null);
 assert.equal(parseReceipt(sample.replace('부가세 1,000','')).vat,null);
 assert.equal(parseReceipt(sample.replace('부가세 1,000','부가세 0')).vat,0);
 assert.equal(parseReceipt(sample+'\n승인취소').cancelled,true);
 assert.equal(parseReceipt(sample,60).approval,'');
});
