import {parseReceipt} from './parse.js';
import {cleanShop,validDate} from './rules.js';

const businessNumber=/(?<!\d)(\d{3})\s*[-‐]\s*(\d{2})\s*[-‐]\s*(\d{5})(?!\d)/;
const businessTag=/사업자\s*(?:등록\s*)?번호/;
const anchor=line=>businessNumber.test(line.text)||businessTag.test(line.text);
const middle=(a,b)=>(a+b)/2;
function partition(lines) {
  if (lines.filter(anchor).length<2) return [lines];
  const heights=lines.map(l=>l.y1-l.y0).sort((a,b)=>a-b);
  const height=Math.max(1,heights[Math.floor(heights.length/2)]);
  // Split through visible gutters only if each side has a business identifier.
  for (const [lo,hi,minGap] of [['x0','x1',height],['y0','y1',2*height]]) {
    const ordered=[...lines].sort((a,b)=>a[lo]-b[lo]);
    let end=ordered[0][hi],cut=0,best=minGap;
    for (let i=1;i<ordered.length;i++) {
      const gap=ordered[i][lo]-end;
      if(gap>best && ordered.slice(0,i).some(anchor) && ordered.slice(i).some(anchor)){cut=i;best=gap;}
      end=Math.max(end,ordered[i][hi]);
    }
    if(cut)return [...partition(ordered.slice(0,cut)),...partition(ordered.slice(cut))];
  }
  return [lines];
}
function printedLines(blocks) {
  const bands=[];
  for(const b of [...blocks].sort((a,b)=>middle(a.y0,a.y1)-middle(b.y0,b.y1))) {
    const band=bands.at(-1),center=middle(b.y0,b.y1),h=b.y1-b.y0;
    if(band && Math.abs(center-band.center)<=0.48*Math.min(band.height,h))band.bits.push(b);
    else bands.push({center,height:h,bits:[b]});
  }
  return bands.map(b=>b.bits.sort((l,r)=>l.x0-r.x0).map(l=>l.text.trim()).join(' '));
}
export function receiptFields(blocks) {
  const lines=printedLines(blocks);
  const result=parseReceipt(lines.join('\n'));
  const ids=new Set(lines.map(line=>line.match(businessNumber)).filter(Boolean).map(m=>m.slice(1).join('')));
  if(result.business)ids.add(result.business);
  result.business=ids.size===1?[...ids][0]:'';
  const i=lines.findIndex(line=>businessNumber.test(line)||businessTag.test(line));
  const name=i>0?lines[i-1].trim():'';
  if(!result.merchant && /^[\p{L}][\p{L}\p{N}\p{P}\p{S} ]{1,45}$/u.test(name) &&
    !/영\s*수\s*증|대표|가맹점번호|전\s*표|금액|사업자|판매|주문|거래|전화|번호|도로명/.test(name))result.merchant=name;
  result.merchant=cleanShop(result.merchant);
  const amounts=new Set(result.total!==null?[result.total]:[]);
  // In the card sales slip the final amount can share a line with VAT.
  const slip=lines.findIndex(line=>/카드\s*매출\s*전표/.test(line));
  if(slip>=0)for(const line of lines.slice(slip+1)){
    const match=line.match(/^\s*[\[【]?\s*금\s*액\s*[\]】:]\s*(\d+(?:\s*,\s*\d{3})*)\s*원?(?=\s|$|\[)/);
    if(match)amounts.add(Number(match[1].replace(/[,\s]/g,'')));
  }
  result.total=amounts.size===1?[...amounts][0]:null;
  return {merchant:result.merchant,business:result.business,date:result.date,total:result.total,cancelled:result.cancelled};
}
export function inspectPhoto(blocks) {
  const lines=blocks.filter(b=>b.text?.trim() && [b.x0,b.x1,b.y0,b.y1].every(Number.isFinite));
  const candidates=lines.length?partition(lines).map(receiptFields):[];
  const complete=r=>!r.cancelled && !!r.merchant && /^\d{10}$/.test(r.business) && validDate(r.date) && Number.isSafeInteger(r.total) && r.total>0;
  return {candidates,rows:candidates.filter(complete)};
}
