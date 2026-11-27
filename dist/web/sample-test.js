const button=document.querySelector('button'),status=document.querySelector('[role=status]');
button.onclick=async()=>{
  button.disabled=true;
  try {
    const r=await fetch('/api/web/sample-ocr',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    const data=await r.json();
    if(!r.ok||!Array.isArray(data.receipts))throw Error(data.message||'판독 결과를 확인할 수 없습니다.');
    status.textContent=data.receipts.map(row=>row.merchant+' '+row.total.toLocaleString('ko-KR')+'원').join(' · ');
  }catch(e){status.textContent=e.message;}finally{button.disabled=false;}
};
