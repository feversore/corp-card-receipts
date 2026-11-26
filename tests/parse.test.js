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

import {extractFields} from '../dist/ocr.js';
import {needsScanUpgrade} from '../dist/model.js';

test('카드 전표의 표기와 두 줄 금액 및 거래일·재출력일 구분',()=>{
 const text=['신용카드 매출전표','모두커피 강남점','사업자 번호 000-00-00102','2026/11/25 12:30','재출력일시 2026/11/26 16:00',
   '카 드 번 호 4518-****-****-9999','공 급 가 액 10,000','부 가 세 액 1,000','총 결 제 금 액','11,000원'].join('\n');
 const r=parseReceipt(text);
 assert.deepEqual([r.merchant,r.date,r.business,r.first,r.net,r.vat,r.total,r.manualReview],['모두커피 강남점','2026-11-25','0000000102','4518',10000,1000,11000,true]);
 assert.equal(parseReceipt('재출력일시 2026-11-25').date,'');
 assert.equal(parseReceipt('2026-11-25\n2026-12-01').date,'');
});

test('낮은 단어 점수 때문에 전체 페이지가 비어도 검토용 값을 살리고 가려진 카드 앞자리와 승인번호를 추측하지 않음',()=>{
 const text=sample.replace('4518-****-****-9999','****-****-****-9999');
 const lines=text.split('\n').map(text=>({text,confidence:72,words:[{text,confidence:64}]}));
 const r=extractFields({text,confidence:90,blocks:[{paragraphs:[{lines}]}]});
 assert.deepEqual([r.merchant,r.date,r.total,r.first,r.approval,r.manualReview],['느티나무 식당','2026-11-25',11000,'','',true]);
 assert.equal(extractFields({text:sample,confidence:90,blocks:[]}).total,11000);
});

test('이전 버전의 미확인 사진만 자동 재인식',()=>{
 const old={status:'review',hash:'photo',scan:'finished',date:'',merchant:'',total:null};
 assert.equal(needsScanUpgrade(old),true);
 for(const patch of [{scanVersion:2},{sample:true},{edited:true},{locked:true},{status:'done'},{scan:'reading'},{merchant:'기존 상호'}]) assert.equal(needsScanUpgrade({...old,...patch}),false);
});
