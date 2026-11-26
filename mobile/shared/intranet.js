// Evaluated only inside a company WebView. This function returns JSON-compatible values.
function companyAction(op, arg, c) {
  const origin = 'https://world.pionnet.co.kr:8096';
  if (location.origin !== origin) throw Error('회사 사이트 주소를 확인해 주세요.');
  const text = s => String(s ?? '').replace(/\s+/g,' ').trim();
  const all = (el,sel) => Array.from(el.querySelectorAll(sel));
  const one = (el,sel) => {
    const nodes = all(el,sel);
    if (nodes.length !== 1) throw Error('인트라넷 화면 구성을 확인해 주세요.');
    return nodes[0];
  };
  const child = (doc,sel) => {
    const frame = one(doc,sel).contentDocument;
    if (!frame || new URL(frame.URL).origin !== origin) throw Error('메뉴를 불러오는 중입니다.');
    return frame;
  };
  const click = el => { if(el.disabled) throw Error('해당 작업을 실행할 권한이 없습니다.'); el.click(); };
  const read = el => text(el.tagName==='SELECT' ? el.selectedOptions[0]?.textContent : el.value ?? el.textContent);
  const emit = (el,event) => el.dispatchEvent(new el.ownerDocument.defaultView.Event(event,{bubbles:true}));
  const fill = (el,value) => { if(el.disabled||el.readOnly)throw Error('입력할 수 없는 항목입니다.');el.focus();el.value=value;emit(el,'input');emit(el,'change');el.blur(); };
  const select = (el,label) => {
    const options = Array.from(el.options).filter(o=>!o.disabled && text(o.textContent)===label);
    if(options.length!==1||el.disabled)throw Error('선택 항목을 확인해 주세요. '+label);
    el.value=options[0].value; emit(el,'change');
  };
  const link = (doc,label) => {
    const matches=all(doc,'a').filter(a=>text(a.textContent)===label);
    if(matches.length!==1)throw Error('메뉴를 확인해 주세요. '+label);
    return matches[0];
  };
  const who = () => {
    const menu=new URL(child(document,c.identity.frame).URL);
    const ids=menu.searchParams.getAll(c.identity.parameter);
    const header=child(document,c.claimant.frame);
    const logout=one(header,"a[href*='fn_logout']");
    const claimant=text(one(logout.closest('td'),'span.name').textContent);
    if(menu.pathname!==c.identity.path||ids.length!==1||!ids[0]||!claimant)throw Error('로그인한 직원을 확인할 수 없습니다.');
    return {identity:ids[0],claimant};
  };
  if(op==='probe') {
    if(document.querySelector('#login_id')&&document.querySelector('#password'))return {login:true};
    return who();
  }
  if(op==='logout'){
    click(one(child(document,c.claimant.frame),"a[href*='fn_logout']"));return true;
  }
  if(op==='signIn'){
    const submit=link(document,'로그인');
    fill(one(document,'#login_id'),arg.login);fill(one(document,'#password'),arg.password);
    click(submit);return true;
  }
  const user=who();
  if(user.identity!==arg.identity||user.claimant!==arg.claimant)throw Error('작업을 시작한 직원으로 다시 로그인해 주세요.');
  const e=c.expense;
  if(op==='menu'||op==='menuReady'){
    const step=e.navigation[arg.index], anchor=link(child(document,step.frame),step.link);
    if(op==='menu')click(anchor);return true;
  }
  const form=child(document,e.frame);
  const budget=one(form,e.budget);
  const label=arg.month.replace('-','')+'/팀별월정기예산/전략기획팀';
  if(op==='budgetReady')return Array.from(budget.options).some(o=>!o.disabled&&text(o.textContent)===label);
  if(op==='budget'){select(budget,label);return true;}
  if(read(budget)!==label||read(one(form,e.month))!==arg.month||read(one(form,e.department))!=='전략기획팀')throw Error('선택한 사용월 예산을 확인해 주세요.');
  const grid=child(form,e.gridFrame),scope=one(grid,e.scope), table=one(scope,e.rowTable);
  const rows=all(table,'tr').filter(r=>r.querySelector(e.fields.date));
  if(table.rows.length!==rows.length+1)throw Error('전체 청구 행을 확인할 수 없습니다.');
  const money = s => {const n=text(s).replace(/[,₩원\s]/g,'');if(!/^\d+$/.test(n)||!Number.isSafeInteger(Number(n)))throw Error('청구 금액을 확인해 주세요.');return Number(n);};
  const labels={lunch:'중식대',meet:'일반회의비',night:'야근식대'};
  const record=(row,persisted)=>{
    const get=k=>read(one(row,e.fields[k]));
    if(!get('date')&&!get('business')&&!get('merchant')&&!money(get('total')||'0'))return null;
    const key=persisted?read(one(row,e.rowKeyField)):'draft';
    if(!key)throw Error('저장된 행 번호를 확인할 수 없습니다.');
    return {key,date:get('date'),business:get('business').replace(/\D/g,''),merchant:get('merchant'),category:Object.keys(labels).find(k=>labels[k]===get('category'))||get('category'),total:money(get('total')),net:money(get('net')),vat:money(get('vat')),claimant:get('claimant'),usage:get('usage'),last:get('card').replace(/\D/g,'').slice(-4)};
  };
  if(op==='snapshot'){
    const saved=rows.map(r=>record(r,true)).filter(Boolean);
    const totals=all(grid,'#tbl_sum tr').filter(r=>text(r.textContent).includes('청구 합계'));
    if(totals.length!==1||new Set(saved.map(r=>r.key)).size!==saved.length)throw Error('청구 내역을 확인할 수 없습니다.');
    return {rows:saved,total:money(read(one(totals[0],'td.red_n')))};
  }
  if(op==='add'){const btn=all(scope,e.add)[0];if(!btn)throw Error('추가할 권한이 없습니다.');click(btn);return rows.length;}
  if(op==='save'){click(one(scope,e.save));return true;}
  const r=rows[arg.index];
  if(!r||rows.length!==arg.index+1)throw Error('추가한 행을 확인할 수 없습니다.');
  const f=e.fields,calendar=e.calendar;
  switch(op){
    case 'rowReady':return true;
    case 'calendar':click(one(r,calendar.open));return true;
    case 'year':select(one(grid,calendar.year),arg.date.slice(0,4));return true;
    case 'month':select(one(grid,calendar.month),arg.date.slice(5,7));return true;
    case 'day':click(one(grid,calendar.day.replace('{yyyymmdd}',arg.date.replaceAll('-',''))));return true;
    case 'fill':{
      const v=arg.row;
      if(read(one(r,f.date))!==v.date)throw Error('사용일을 확인해 주세요.');
      select(one(r,f.category),labels[v.category]);fill(one(r,f.business),v.business);
      fill(one(r,f.merchant),v.merchant);fill(one(r,f.total),String(v.total));
      select(one(r,f.usage),'법인('+arg.last+')');return true;
    }
    case 'readDraft':return record(r,false);
    default:throw Error('지원하지 않는 작업입니다.');
  }
}
