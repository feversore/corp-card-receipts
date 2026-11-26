import {prepareDemoRow} from './mock-intranet.js';
export const categories = { meet: '일반회의비', lunch: '중식대', night: '야근식대' };
export const statuses = { pending: '등록 대기', review: '확인 필요', excluded: '제외', processing: '처리 중', done: '등록 완료' };
export const scanVersion=2;
export const canRetryScan=row=>Boolean(row && row.hash && !row.sample && !row.edited && !row.locked && row.status==='review' && row.scan!=='reading');
export const hasReceiptValues=row=>Boolean(row.merchant || row.date || row.business || row.first || row.total!=null || row.net!=null || row.vat!=null);
export const needsScanUpgrade=row=>canRetryScan(row) && row.scanVersion!==scanVersion &&
  (row.scan==='failed' || (!row.merchant && !row.date && row.total==null));
export const demoDay = '2026-11-26';
export const sum = rows => rows.reduce((total, row) => total + row.total, 0);
export const amount = value => value == null ? '금액 미확인' : value.toLocaleString('ko-KR') + '원';
export const id = () => crypto.randomUUID();
export const monthOf = row => validDate(row.date) ? row.date.slice(0, 7) : 'unknown';
export function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const point = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(point) && new Date(point).toISOString().startsWith(date);
}
export function shiftMonth(month, shift) {
  const point = new Date(month + '-01T00:00:00Z');
  point.setUTCMonth(point.getUTCMonth() + shift);
  return point.toISOString().slice(0, 7);
}
export function windowFor(month, day) {
  const first = month + '-26', last = shiftMonth(month, 1) + '-15';
  return { first, last, open: first <= day && day <= last };
}
export function koreaDay(now = new Date()) {
  return new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);
}
export const currentDay = state => state.clock || koreaDay();
export const activeMonth = day => day.slice(-2) <= '15' ? shiftMonth(day.slice(0,7), -1) : day.slice(0,7);
export function createState(owner, first, last) {
  return { owner, first, last, clock: demoDay, sequence: 0, receipts: [], jobs: [], ledger: {} };
}
export const pending = (state, month) => state.receipts.filter(row => monthOf(row) === month && row.status === 'pending');
export function freshReceipt(state, category) {
  return { id: id(), owner: state.owner, category, created: new Date().toISOString(),
    first: '', last: state.last, date: '', merchant: '', business: '', net: null, vat: null, total: null,
    approval: '', approvedAt: '', paidAt: '', hash: '', distinct: [], status: 'review' };
}
const fixture = {
  meet: ['오후 커피', 8500, '0000000101'],
  lunch: ['느티나무 식당', 11000, '0000000102'],
  night: ['소담 키친', 13500, '0000000103']
};
export function example(state, category, variant = 'standard') {
  const [merchant, total, business] = fixture[category];
  const serial = ++state.sequence;
  const month = activeMonth(currentDay(state));
  const date = (variant === 'next' ? shiftMonth(month, 1) : month) + '-12';
  const vat = Math.round(total / 11);
  return { ...freshReceipt(state, category), merchant, total: variant === 'blur' ? null : total, net: total - vat, vat,
    first: state.first, date, business, approval: String(serial).padStart(8,'0'), approvedAt: '12:30',
    sample: true, originalTotal: total, originalMerchant: merchant, originalDate: date };
}
const integer = v => Number.isSafeInteger(v) && v >= 0;
export function fieldIssue(row) {
  if (!/^\d{4}$/.test(row.first)) return ['first','카드 앞 4자리 확인'];
  if (!validDate(row.date)) return ['date','사용일 확인'];
  if (!/^\d{10}$/.test(row.business)) return ['business','사업자번호 확인'];
  if (!row.merchant.trim()) return ['merchant','상호 확인'];
  if (!integer(row.total) || row.total === 0) return ['total','금액 확인'];
  if (!integer(row.net)) return ['net','공급가액 확인'];
  if (!integer(row.vat)) return ['vat','부가세 확인'];
  if (row.net + row.vat !== row.total) return ['total','공급가액과 부가세 합계 확인'];
  return null;
}
function sameTime(a, b) {
  for (const key of ['approvedAt','paidAt']) {
    if (!a[key] || !b[key]) continue;
    const length = Math.min(a[key].length, b[key].length);
    if (a[key].slice(0,length) !== b[key].slice(0,length)) return false;
  }
  return true;
}
export function duplicate(a,b) {
  if (a.id === b.id || a.owner !== b.owner || a.last !== b.last) return '';
  if (a.hash && a.hash === b.hash) return 'same';
  if (a.first !== b.first || !validDate(a.date) || a.date !== b.date || a.total == null || a.total !== b.total) return '';
  const sameShop = a.business && b.business ? a.business === b.business :
    a.merchant && a.merchant.replace(/\s/g,'') === b.merchant.replace(/\s/g,'');
  if (!sameShop) return '';
  if (!a.approval || !b.approval) return 'suspect';
  if (a.approval !== b.approval) return '';
  return a.business && a.business === b.business && sameTime(a,b) ? 'same' : 'suspect';
}
// Re-evaluate an edited candidate without changing the receipt it matched.
export function saveReceipt(state, row) {
  if (!(row.category in categories) || row.owner !== state.owner) throw Error('영수증 소유자 또는 항목을 확인해 주세요.');
  const old = state.receipts.find(r => r.id === row.id);
  if (old && (old.locked || !['review','pending'].includes(old.status))) throw Error('처리된 영수증은 변경할 수 없습니다.');
  row.last = state.last;
  row.match = null;
  const candidates = state.receipts.filter(r => !['excluded'].includes(r.status) && r.id !== row.id);
  const same = candidates.find(r => duplicate(row,r) === 'same');
  if (same) {
    if (old) state.receipts = state.receipts.filter(r => r.id !== old.id);
    return { added: false, id: same.id, status: same.status };
  }
  const suspect = candidates.find(r => !row.distinct.includes(r.id) && !r.distinct?.includes(row.id) && duplicate(row,r) === 'suspect');
  const problem = fieldIssue(row);
  if (row.cancelled || (/^\d{4}$/.test(row.first) && row.first !== state.first)) {
    row.status = 'excluded'; row.reason = row.cancelled ? '취소·환불 전표' : '등록 카드 앞자리 불일치';
  } else if (suspect) {
    row.status = 'review'; row.reason = '중복 확인'; row.match = suspect.id;
  } else {
    row.reason = problem?.[1] || (row.manualReview ? '인식값 확인' : '');
    row.status = row.reason ? 'review' : 'pending';
  }
  if (old) state.receipts[state.receipts.indexOf(old)] = row;
  else state.receipts.push(row);
  return { added: !old, id: row.id, status: row.status };
}
// A capture thumbnail only owns the receipt created by this capture session.
export function removeCaptureReceipt(state, captureId, receiptId) {
  const row=state.receipts.find(r=>r.id===receiptId && r.owner===state.owner && r.captureId===captureId);
  if (!captureId || !row || row.locked || ['processing','done'].includes(row.status)) return [];
  const removed=[receiptId];
  state.receipts=state.receipts.filter(r=>r.id!==receiptId);
  for (const candidate of state.receipts.filter(r=>r.match===receiptId && r.status==='review' && !r.locked)) {
    const result=saveReceipt(state,{...candidate});
    if(result.id!==candidate.id) removed.push(candidate.id);
  }
  return removed;
}
export function changeCard(state, first, last) {
  if (![first,last].every(v => /^\d{4}$/.test(v))) throw Error('앞·뒤 네 자리를 숫자로 입력해 주세요.');
  if (state.first === first && state.last === last) return;
  state.first = first; state.last = last;
  const editable = state.receipts.filter(r => ['pending','review'].includes(r.status));
  for (const r of editable) {
    if (!r.locked && state.receipts.some(row=>row.id===r.id)) saveReceipt(state, { ...r, distinct: [] });
  }
}
function snapshot(r) {
  const {id, owner, category, date, business, merchant, net, vat, total, last} = r;
  return {id, owner, category, date, business, merchant, net, vat, total, last, usage: '법인(' + last + ')'};
}
export function acceptBatch(state, month, day = currentDay(state)) {
  const active = state.jobs.find(j => j.month === month && j.status === 'processing');
  if (active) return active.id;
  if (!windowFor(month,day).open) throw Error('선택한 사용월의 등록 기간을 확인해 주세요.');
  const rows = pending(state,month);
  if (!rows.length) return null;
  const job = { id: id(), month, card: {owner:state.owner,first:state.first,last:state.last}, rows: rows.map(snapshot), status: 'processing', created: new Date().toISOString() };
  for (const row of rows) row.status = 'processing';
  state.jobs.push(job);
  return job.id;
}
const equalFields = (a,b) => Object.keys(a).every(key => a[key] === b?.[key]);
// The demo ledger is a separate durable representation. Save and verification use separate transactions.
export function writeBatch(state, jobId, day = currentDay(state)) {
  const job = state.jobs.find(j => j.id === jobId);
  if (!job || job.status !== 'processing' || job.before) return;
  if (!windowFor(job.month,day).open) {
    job.status = 'expired';
    for (const item of job.rows) state.receipts.find(r => r.id === item.id).status = 'pending';
    return;
  }
  const prepared = job.rows.map(row=>prepareDemoRow(row,job.card));
  if (prepared.some((row,index)=>!equalFields(job.rows[index],row))) {
    job.status='review';
    for (const [index,item] of job.rows.entries()) {
      const row=state.receipts.find(r=>r.id===item.id);
      const ok=equalFields(item,prepared[index]);
      row.status=ok?'pending':'review';
      row.reason=ok?'':'모의 인트라넷의 공급가액·부가세 확인';
    }
    return;
  }
  const ledger = state.ledger[job.month] ||= [];
  job.before = { count: ledger.length, total: sum(ledger) };
  ledger.push(...prepared);
}
export function verifyBatch(state,jobId) {
  const job = state.jobs.find(j => j.id === jobId);
  if (!job?.before || job.status !== 'processing') return;
  const ledger = state.ledger[job.month];
  const valid = ledger.length - job.before.count === job.rows.length &&
    sum(ledger) - job.before.total === sum(job.rows) &&
    job.rows.every(r => ledger.filter(l => l.id === r.id && equalFields(r,l)).length === 1);
  job.status = valid ? 'done' : 'review';
  if (valid) job.popupPending = true;
  job.finished = new Date().toISOString();
  for (const item of job.rows) {
    const row = state.receipts.find(r => r.id === item.id);
    row.status = valid ? 'done' : 'review';
    if (!valid) { row.reason = '저장 결과 대조 필요'; row.locked = true; }
  }
}
