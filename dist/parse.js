// Work with explicitly labelled transaction lines. A missing value stays missing.
const only = values => { const found=[...new Set(values.filter(v=>v!=null && v!==''))]; return found.length===1?found[0]:null; };
export function parseReceipt(text, confidence=100) {
  const lines=text.normalize('NFKC').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  function values(label, pattern, transform = m=>m[1]) {
    const found=[];
    for (const line of lines) {
      const match=line.match(label);
      if(!match) continue;
      const tail=line.slice(match[0].length).trim().replace(/^[:：]\s*/,'');
      const token=tail.match(pattern);
      if(token) found.push(transform(token));
    }
    return only(found);
  }
  const price=label=>values(label,/^(?:₩\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*$/,m=>Number(m[1].replaceAll(',','')));
  const transaction=/^(?:카드\s*)?(?:승인|결제|거래|사용)\s*(?:일시|일자|날짜|일)(?![가-힣])/;
  const date=values(transaction,/^(\d{4})[./-]\s*(\d{1,2})[./-]\s*(\d{1,2})(?!\d)/,m=>m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'));
  const time=/(?:^|\s)((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)(?![:\d])/;
  const row={
    date:date||'', merchant:values(/^(?:상\s*호(?:명)?|가맹점명)\s*/,/^(.{1,100})$/)||'',
    business:values(/^사업자\s*(?:등록\s*)?번호\s*/,/^(\d{3})[-\s]?(\d{2})[-\s]?(\d{5})$/,m=>m.slice(1).join(''))||'',
    first:values(/^카드\s*(?:번호|No\.?)\s*/i,/^(\d{4})(?=[\d*Xx•\s-]|$)/)||'',
    total:price(/^(?:결제\s*합계|결제\s*금액|총\s*금액|합\s*계)(?![가-힣])/),net:price(/^(?:공급\s*가액|과세\s*금액)(?![가-힣])/),
    vat:price(/^(?:부가\s*가치세|부가\s*세|세액)(?![가-힣])/),
    approval:values(/^승인\s*번호\s*/,/^(\d{4,20})$/)||'',
    approvedAt:values(/^(?:카드\s*)?승인\s*(?:일시|시각|시간)\s*/,time)||'',
    paidAt:values(/^(?:카드\s*)?결제\s*(?:일시|시각|시간)\s*/,time)||'',
    cancelled:lines.some(v=>/^(?:거래\s*구분\s*[:：]?\s*)?(?:승인\s*취소|매출\s*취소|취소\s*전표|환불\s*전표|취소\s*거래)/.test(v)),
    manualReview:!Number.isFinite(confidence)||confidence<85
  };
  if(row.manualReview) row.approval='';
  return row;
}
