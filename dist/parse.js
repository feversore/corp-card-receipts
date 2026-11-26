// Allow spacing added by OCR inside printed labels. Keep the receipt's values intact.
const label = (...names) => new RegExp('^(?:'+names.map(name=>Array.from(name).join('\\s*')).join('|')+')(?![가-힣])','i');
const merchantLabel=label('가맹점상호','가맹점명','상호명','상호','점포명','매장명','업체명');
const businessLabel=label('사업자등록번호','사업자번호','사업자등록No','사업자No');
const dateLabel=label(...['승인','결제','거래','사용','매출','판매'].flatMap(name=>['일시','일자','날짜','일'].map(suffix=>name+suffix)),'일시','일자');
const totalLabel=label('총결제금액','총승인금액','총합계금액','총합계','결제합계','합계금액','총금액','결제금액','승인금액','거래금액','받을금액','합계');
const netLabel=label('공급가액','공급가','공급금액','과세금액','과세물품가액');
const vatLabel=label('부가가치세','부가세액','부가세','세액','VAT');
const unique = values => { const distinct=[...new Set(values)]; return distinct.length===1?distinct[0]:null; };

export function parseReceipt(text,confidence=100) {
  const lines=text.normalize('NFKC').split(/\r?\n/).map(v=>v.trim().replace(/^[\[【(]\s*|^[-*|]+\s*/g,'')).filter(Boolean);
  function matches(labelPattern,valuePattern,convert=m=>m[1]) {
    const result=[];
    for(let i=0;i<lines.length;i++) {
      const match=lines[i].match(labelPattern);
      if(!match) continue;
      const tail=lines[i].slice(match[0].length).replace(/^[\s:：|\].)】]+/,'');
      const next=lines[i+1]||'';
      // A separate numeric line may follow a label in narrow receipts.
      const found=(tail || (/^[₩\d]/.test(next)?next:'')).match(valuePattern);
      if(found) result.push(convert(found));
    }
    return result;
  }
  const value=(...args)=>unique(matches(...args));
  const price=pattern=>value(pattern,/^(?:₩\s*)?(\d{1,3}(?:\s*,\s*\d{3})+|\d+)\s*원?\s*$/,m=>Number(m[1].replace(/[,\s]/g,'')));
  const stamp=/^(\d{4}|\d{2})\s*[.\/-]\s*(\d{1,2})\s*[.\/-]\s*(\d{1,2})(?!\d)/;
  const toDate=m=>(m[1].length===2?'20':'')+m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  const labelledDates=matches(new RegExp('^(?:카드\\s*)?'+dateLabel.source.slice(1),'i'),stamp,toDate);
  const plainDates=lines.filter(line=>/^\d{2,4}[.\/-]/.test(line) && !/출력|발행|유효|재인쇄/.test(line)).map(line=>line.match(stamp)).filter(Boolean).map(toDate);
  const date=unique(labelledDates.length?labelledDates:plainDates);
  const labelledShops=matches(merchantLabel,/^(.{1,100}?)(?:\s+(?:대표자?|사업자|전화|TEL)\s*[:：]|$)/i);
  const headerShops=lines.slice(0,5).filter(line=>/^[가-힣A-Za-z][가-힣A-Za-z0-9 ()&·.-]{1,35}$/.test(line) && !/전\s*표|영\s*수\s*증|카드|승인|거래|결제|발행|매출|고객|재출력|가맹점|명세|보관|RECEIPT|판매|주문|사업자|금액|대표/i.test(line));

  const business=value(businessLabel,/^(\d{3})[-\s]?(\d{2})[-\s]?(\d{5})(?=\s|$)/,m=>m.slice(1).join(''));
  const bareBusiness=unique(lines.map(line=>line.match(/^(\d{3})-(\d{2})-(\d{5})$/)).filter(Boolean).map(m=>m.slice(1).join('')));
  const total=price(totalLabel);
  const looksLikeReceipt=Boolean(date || business || bareBusiness || total!=null);
  const merchant=labelledShops.length?unique(labelledShops):(looksLikeReceipt?unique(headerShops):'');
  const time=/(?:^|\s)((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)(?![:\d])/;
  const row={
    date:date||'',merchant:merchant||'',business:business||bareBusiness||'',
    first:value(/^카\s*드\s*(?:번\s*호|No\.?)(?![가-힣])/i,/^(\d{4})(?=[\d*Xx•\s-]|$)/)||'',
    total,net:price(netLabel),vat:price(vatLabel),
    approval:value(label('승인번호'),/^(\d{4,20})$/)||'',
    approvedAt:value(/^(?:카드\s*)?승\s*인\s*(?:일\s*시|시\s*각|시\s*간)/,time)||'',
    paidAt:value(/^(?:카드\s*)?결\s*제\s*(?:일\s*시|시\s*각|시\s*간)/,time)||'',
    cancelled:lines.some(v=>/^(?:거래\s*구분\s*[:：]?\s*)?(?:승인\s*취소|매출\s*취소|취소\s*전표|환불\s*전표|취소\s*거래)/.test(v)),
    manualReview:!Number.isFinite(confidence)||confidence<85||Boolean((date && !labelledDates.length)||(merchant && !labelledShops.length)||(!business && bareBusiness))
  };
  if(row.manualReview) row.approval='';
  return row;
}
