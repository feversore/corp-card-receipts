export const categories = {lunch:'중식대', meet:'일반회의비', night:'야근식대'};
export const koreaDay = (now=new Date()) => new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
export function validDate(s) {return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;}
export function shiftMonth(m,n) {const d=new Date(m+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7);}
export function period(date,day=koreaDay()) {if(!validDate(date))return 'unreadable';const m=date.slice(0,7);return day<m+'-26'?'waiting':day>shiftMonth(m,1)+'-15'?'expired':'eligible';}
export function cleanShop(value) {
  // Replace printed symbols before compatibility folding can turn e.g. ™ into letters.
  return String(value ?? '').replace(/[\p{P}\p{S}]+/gu, ' ').normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
const money = v => Number.isSafeInteger(v)&&v>=0&&v<=1000000000;
export function readable(r) {
  return Boolean(validDate(r.date)&&/^\d{10}$/.test(r.business)&&cleanShop(r.merchant)&&/^\d{4}$/.test(r.first)&&money(r.total)&&r.total>0&&!r.manualReview &&
    (r.net==null||money(r.net))&&(r.vat==null||money(r.vat))&&(r.net==null||r.vat==null||r.net+r.vat===r.total));
}
export function normalize(r) {
  const out={};for(const k of ['id','hash','category','date','business','merchant','first','approval','approvedAt','paidAt'])out[k]=typeof r[k]==='string'?r[k].slice(0,200):'';
  out.business=out.business.replace(/\D/g,'');out.merchant=cleanShop(out.merchant);
  for(const k of ['total','net','vat'])out[k]=r[k]??null;
  out.cancelled=Boolean(r.cancelled);out.manualReview=Boolean(r.manualReview);
  if(!/^\d{4,20}$/.test(out.approval))out.approval='';
  for(const k of ['approvedAt','paidAt'])if(!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(out[k]))out[k]='';
  return out;
}
export function duplicate(a,b) {
  if(a.owner!==b.owner||a.last!==b.last||a.first!==b.first)return '';
  if(a.hash&&a.hash===b.hash)return 'same';
  if(a.date!==b.date||a.total!==b.total||!a.business||a.business!==b.business)return '';
  if(!a.approval||!b.approval)return 'suspect';
  if(a.approval!==b.approval)return '';
  for(const k of ['approvedAt','paidAt'])if(a[k]&&b[k]&&a[k].slice(0,Math.min(a[k].length,b[k].length))!==b[k].slice(0,Math.min(a[k].length,b[k].length)))return 'suspect';
  return 'same';
}
export function classify(r,card,records,day=koreaDay()) {
  if(!readable(r))return {status:'unreadable',reason:'영수증을 읽지 못했습니다. 사진을 다시 선택해 주세요.'};
  if(r.cancelled)return {status:'excluded',reason:'취소·환불 전표입니다.'};
  if(r.first!==card.first)return {status:'excluded',reason:'등록한 카드의 앞자리와 다릅니다.'};
  const candidate={...r,owner:card.owner,last:card.last};
  const same=records.find(x=>x.id!==r.id&&!x.match&&duplicate(candidate,x)==='same');
  if(same)return {status:'excluded',reason:'이미 담거나 등록한 영수증입니다.',match:same.id};
  const suspect=records.find(x=>x.id!==r.id&&!x.match&&duplicate(candidate,x)==='suspect');
  if(suspect)return {status:'excluded',reason:'다른 영수증과 중복이 의심됩니다.',match:suspect.id};
  const status=period(r.date,day);
  return {status:status==='expired'?'excluded':status,reason:status==='expired'?'청구 기간이 마감되었습니다.':status==='waiting'?'해당 사용월의 26일부터 등록할 수 있습니다.':''};
}
export function countsMatch(total,results) {return total===results.length&&new Set(results.map(x=>x.id)).size===total&&results.every(r=>['unreadable','eligible','waiting','excluded'].includes(r.status));}
export const sum = rows => rows.reduce((n,r)=>n+r.total,0);
export function rowMatches(expected,actual,card,claimant) {
  return actual.claimant===claimant && actual.date===expected.date&&actual.business===expected.business&&cleanShop(actual.merchant)===cleanShop(expected.merchant)&&
    actual.category===expected.category&&actual.total===expected.total&&actual.usage===`법인(${card.last})`&&actual.last===card.last&&
    money(actual.net)&&money(actual.vat)&&actual.net+actual.vat===actual.total&&
    (expected.net==null||actual.net===expected.net)&&(expected.vat==null||actual.vat===expected.vat);
}
export function reconcile(before,after,expected,card,claimant) {
  const ids=new Set(before.rows.map(r=>r.key));
  if(ids.size!==before.rows.length||new Set(after.rows.map(r=>r.key)).size!==after.rows.length)return {state:'uncertain'};
  for(const old of before.rows){const live=after.rows.find(r=>r.key===old.key);if(!live||JSON.stringify(live)!==JSON.stringify(old))return {state:'uncertain'};}
  const added=after.rows.filter(r=>!ids.has(r.key));const remaining=[...expected],matched=[];
  for(const row of added){const candidates=remaining.filter(r=>rowMatches(r,row,card,claimant));if(!candidates.length||(candidates.length>1&&added.length!==expected.length))return {state:'uncertain'};const r=candidates[0];matched.push({id:r.id,key:row.key});remaining.splice(remaining.indexOf(r),1);}
  if(after.total-before.total!==sum(added))return {state:'uncertain'};
  return {state:remaining.length?'partial':'done',matched,missing:remaining};
}
