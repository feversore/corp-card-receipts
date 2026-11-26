import {canRetryScan,hasReceiptValues,categories,statuses,activeMonth,currentDay,monthOf,pending,sum,amount,windowFor,shiftMonth} from './model.js';
import {icon} from './icons.js';
export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const btn = (action,label,css='secondary',attrs='') => '<button type="button" class="'+css+'" data-act="'+action+'" '+attrs+'>'+label+'</button>';
const glyph = c => '<span class="glyph '+c+'">'+icon(c)+'</span>';
const heading = (title,sub='') => '<h1 tabindex="-1">'+title+'</h1>'+(sub?'<p class="sub">'+sub+'</p>':'');
const brand = '<span class="brand">'+icon('receipt')+'법인카드</span>';
export function navbar(screen,linked) {
  if (screen === 'home') return brand+btn('settings',icon('gear')+'설정','nav');
  if (!linked) return brand;
  return btn(screen === 'detail'?'history':'home',icon('back')+(screen==='detail'?'내 영수증':'촬영 홈'),'nav');
}
const pick = (value,text,selected) => '<option value="'+esc(value)+'" '+(value === selected?'selected':'')+'>'+esc(text)+'</option>';
function field(name,title,value='',extra='') {
  return '<label>'+title+'<input name="'+name+'" value="'+esc(value)+'" aria-describedby="err-'+name+'" '+extra+'><span id="err-'+name+'" class="field-error" hidden></span></label>';
}
export function setup(state) {
  return heading(state?'계정·카드 설정':'초기 설정',state?'이 기기에 연결한 예시 계정과 카드입니다.':'예시 계정과 법인카드를 한 번 연결해 주세요.')+
  '<form id="setup" novalidate class="stack spaced"><section class="card panel stack"><h2>인트라넷 연결</h2>'+
  (state?'<div class="row">'+icon('check')+esc(state.owner)+' · 예시 계정</div>':
  '<p class="meta">이 화면에서는 예시 계정 demo-a와 demo-b를 사용합니다. 두 계정의 예시 비밀번호는 receipt입니다.</p>'+
  field('owner','예시 아이디','demo-a','required autocomplete="off" autocapitalize="none" spellcheck="false"')+
  field('password','예시 비밀번호','receipt','type="password" autocomplete="off" required'))+
  '</section><section class="card panel stack"><h2>법인카드</h2><div class="pair">'+
  field('first','앞 4자리',state?.first||'4518','required inputmode="numeric" maxlength="4" pattern="[0-9]{4}"')+
  field('last','뒤 4자리',state?.last||'3769','required inputmode="numeric" maxlength="4" pattern="[0-9]{4}"')+
  '</div></section>'+(state?'<label>항목 선택 시 촬영 방식<select name="captureMode">'+pick('example','예시 영수증',state.captureMode||'example')+pick('camera','후면 카메라',state.captureMode)+'</select></label><details><summary>예시 등록 기준일</summary>'+field('clock','등록 기간을 시험할 날짜',state.clock,'type="date"')+'<p class="meta">비워 두면 한국의 오늘 날짜를 사용합니다.</p></details>':'')+
  '<button class="primary">'+(state?'설정 저장':'예시 계정으로 시작')+'</button></form>'+
  (state?btn('reset-history','사용내역 초기화','quiet')+btn('switch','다른 예시 계정으로 전환','quiet'):'')+'<p class="meta tip">모의 등록 결과는 이 브라우저에 보관합니다.</p>';
}
export function resetHistory(s) {
  if(!s) return heading('사용내역 초기화','이 브라우저에 연결된 예시 계정이 없습니다. 영수증을 촬영한 브라우저에서 열어 주세요.');
  return heading('사용내역 초기화')+'<div class="card panel spaced stack"><strong>'+esc(s.owner)+' · 영수증 '+s.receipts.length+'건</strong>'+
    '<p>이 브라우저에 저장된 이 계정의 모든 달 영수증, 앱에 보관한 원본 사진, 모의 등록 이력을 삭제합니다. 삭제 후 복구할 수 없습니다.</p>'+
    '<p>계정과 카드, 촬영 설정은 유지됩니다.</p></div><div class="stack spaced">'+
    btn('confirm-reset','전체 사용내역 삭제','primary')+btn('home','취소','quiet')+'</div>';
}
export function monthLabel(m) { return m==='unknown'?'사용일 미확인':m.slice(0,4)+'년 '+Number(m.slice(5))+'월'; }
const short = d => d.slice(5).replace('-','.');
export function home(s) {
  const month = activeMonth(currentDay(s)), rows = pending(s,month);
  return '<div class="title-row"><div>'+heading('영수증 등록','촬영할 항목을 선택하세요.')+'</div><span class="motif">'+icon('receipt')+'</span></div>'+
  '<div class="category-list">'+Object.entries(categories).map(([k,n])=>btn('open-'+k,glyph(k)+'<span>'+n+' 촬영</span>'+icon('camera'),'category')).join('')+'</div>'+
  btn('history','<span class="spread"><span class="left">'+icon('receipt')+'내 영수증</span>'+icon('chevron')+'</span><span class="rule"></span><span class="spread"><small>'+Number(month.slice(5))+'월 등록 대기 '+rows.length+'건</small><strong>'+amount(sum(rows))+'</strong></span>','card ticket');
}
export function slip(shop,total,date) {
  return '<div class="paper" aria-label="예시 영수증"><b>'+esc(shop)+'</b><small>'+esc(date)+'</small><div class="lines"></div><span class="slip-total"><span>합계</span><strong>'+amount(total)+'</strong></span></div>';
}
export function capture(c,s) {
  const [shop,total]=({meet:['오후 커피',8500],lunch:['느티나무 식당',11000],night:['소담 키친',13500]})[c.category];
  const camera=c.mode==='camera';
  const preview=camera?'<span class="camera-message" role="status">카메라 연결 중…</span>':slip(shop,total,activeMonth(currentDay(s))+'-12');
  return '<div class="section-title">'+glyph(c.category)+heading(categories[c.category]+' 촬영')+'</div><p class="sub">영수증 한 장을 틀 안에 맞춰 주세요.</p>'+
    '<div class="camera"><div class="frame" id="frame">'+preview+'</div><div class="camera-controls">'+
    btn('album',icon('photos')+'<span>사진에서 선택</span>','album-control')+
    btn('shoot','<span class="sr">'+(camera?'영수증 촬영':'예시 영수증 촬영')+'</span>','shutter')+
    '</div></div><ul id="gallery" aria-label="이번 촬영 영수증"></ul>'+
    btn('finish-capture','영수증 업로드 완료','primary','disabled')+
    '<input type="file" id="album" accept="image/*" multiple hidden><input type="file" id="native-camera" accept="image/*" capture="environment" hidden>';
}
export function thumbnail(row,url,position) {
  const label=position+'번째 영수증';
  const preview=row.sample?'<div class="mini-slip"><b>'+esc(row.originalMerchant)+'</b><i></i><i></i><strong>'+amount(row.originalTotal)+'</strong></div>':
    '<img src="'+esc(url)+'" alt="'+label+'" decoding="async">';
  const locked=row.locked || ['processing','done'].includes(row.status);
  const remove=locked?'':btn('delete-photo','<span aria-hidden="true">×</span>','delete-photo','data-id="'+esc(row.id)+'" aria-label="'+label+' 삭제"');
  return '<li class="receipt-thumb">'+preview+remove+'</li>';
}
function record(r) {
  if (r.status==='processing') {
    return '<li class="record processing-receipt" aria-busy="true">'+glyph(r.category)+
      '<div class="record-body"><span class="sr">'+esc(r.merchant)+' · '+amount(r.total)+'</span>'+
      '<div class="skeleton-lines" aria-hidden="true"><i></i><i></i></div>'+
      '<span class="meta state">'+icon('clock')+'등록 중</span></div></li>';
  }
  if(r.scan==='reading' && r.status==='review') {
    return '<li class="record" aria-busy="true">'+glyph(r.category)+'<div class="record-body"><strong>영수증 읽는 중</strong><p class="meta state">'+esc(categories[r.category])+' · 인식 중</p></div></li>';
  }
  const retry=canRetryScan(r);
  const errorMessages={engine:'글자 인식기를 시작하지 못했습니다.',photo:'사진을 처리하지 못했습니다.',timeout:'사진을 읽는 시간이 초과되었습니다.',missing:'저장된 원본 사진을 찾지 못했습니다.'};
  const scanMessage=r.scan==='failed'?(errorMessages[r.scanError] || '사진 인식에 실패했습니다.'):
    retry && !hasReceiptValues(r)?'사진에서 거래 정보를 읽지 못했습니다.':'';
  const retryBtn=retry && r.scanError!=='missing'?btn('retry-scan','다시 인식','link','data-id="'+esc(r.id)+'"'):'';
  const warn = r.status==='review';
  const pendingRow=r.status==='pending';
  const bodyOpen=pendingRow?'<button class="record-body record-open" data-act="detail" data-id="'+esc(r.id)+'" aria-label="'+esc((r.merchant||'영수증')+' 내역 수정')+'" aria-describedby="meta-'+esc(r.id)+'">':'<div class="record-body">';
  return '<li class="record">'+glyph(r.category)+bodyOpen+'<span class="spread"><strong>'+esc(r.merchant||'상호 미확인')+'</strong><strong>'+amount(r.total)+'</strong></span><span class="spread meta" id="meta-'+esc(r.id)+'"><span>'+(r.date?esc(short(r.date)):'사용일 미확인')+' · '+categories[r.category]+'</span><span class="state '+(warn?'warn':'')+'">'+icon(warn?'alert':r.status==='done'?'check':'clock')+((r.scan==='reading' && !r.edited)?'인식 중':statuses[r.status])+'</span></span>'+(pendingRow?'</button>':'</div>')+
  (r.status==='review' && !r.locked?'<div class="record-action">'+(scanMessage?'<p class="meta scan-message">'+scanMessage+'</p>':'')+retryBtn+btn('detail',scanMessage?'원본 확인·수정':esc(r.reason||'내역 수정'),'link','data-id="'+esc(r.id)+'" aria-label="'+esc((r.merchant||'영수증')+' '+(scanMessage?'원본 확인·수정':r.reason||'내역 수정'))+'"')+'</div>':
  r.reason && r.scan!=='reading'?'<small>'+esc(r.reason)+'</small>':'')+'</li>';
}
export function history(s,m) {
  const day=currentDay(s), base=activeMonth(day);
  const months=[...new Set([m,base,shiftMonth(base,-1),shiftMonth(base,1),...s.receipts.map(monthOf)])].filter(v=> v!=='unknown').sort().reverse();
  const unknown=s.receipts.filter(r=>monthOf(r)==='unknown');
  const readingDates=unknown.length>0 && unknown.every(r=>r.scan==='reading');
  if(unknown.length || m==='unknown') months.push('unknown');
  const rows=s.receipts.filter(r=>monthOf(r)===m).sort((a,b)=>b.date.localeCompare(a.date)||b.created.localeCompare(a.created));
  const wait=pending(s,m), range=m==='unknown'?null:windowFor(m,day);
  const latest=s.jobs.filter(j=>j.month===m).at(-1);
  const busy=latest?.status==='processing';
  const label=busy?latest.rows.length+'건 등록 중':!wait.length?'새로 등록할 영수증이 없습니다':range?.open?'인트라넷에 '+wait.length+'건 등록':day<range?.first?'등록 시작 '+short(range.first):'등록 마감 '+short(range.last);
  const result=latest?.status==='done'?'영수증 '+latest.rows.length+'건 · '+amount(sum(latest.rows))+' 등록 완료':
    latest?.status==='expired'?'저장 전에 등록 기간이 종료되었습니다.':latest?.status==='review'?'저장된 행과 금액을 다시 확인해 주세요.':'';
  return '<div class="spread">'+heading('내 영수증')+'<select class="period" id="month" aria-label="사용월">'+months.map(v=>pick(v,v==='unknown' && readingDates?'사용일 인식 중':monthLabel(v),m)).join('')+'</select></div>'+
  (range?'<section class="card panel summary"><h2>'+(busy?'등록 중 '+latest.rows.length:'등록 대기 '+wait.length)+'건</h2><div class="sum">'+amount(sum(busy?latest.rows:wait))+'</div><p class="meta">등록 기간 '+short(range.first)+' – '+short(range.last)+'</p></section>'+
  '<div class="spaced">'+btn('send',label,'primary',busy||!range.open||!wait.length?'disabled':'')+'</div><p class="meta tip">모의 인트라넷 · 등록 기준일 '+esc(day)+'</p>':
  '<p class="sub">'+(readingDates?'사진에서 사용일을 읽고 있습니다.':'사용일을 읽지 못한 영수증은 원본과 대조해 수정할 수 있습니다.')+'</p>')+
  (result?'<div class="result spaced"><strong>'+result+'</strong>'+(latest.status==='done'?'<p class="meta">모의 청구 내역의 건수와 합계를 확인했습니다.</p>':'')+'</div>':'')+
  (unknown.length && m!=='unknown'?btn('unknown','사용일 미확인 '+unknown.length+'건 확인','link'):'')+
  '<h2 class="listhead">사용 내역</h2>'+(rows.length?'<ul>'+rows.map(record).join('')+'</ul>':'<p class="card empty">이 달에 보관한 영수증이 없습니다.</p>');
}
const num='inputmode="numeric" pattern="[0-9]+"';
export function detail(s,r) {
  const match=s.receipts.find(x=>x.id===r.match);
  const compare=x=>'<div class="panel card"><strong>'+esc(x.merchant||'상호 미확인')+' · '+amount(x.total)+'</strong><p class="meta">승인번호 '+esc(x.approval||'미확인')+'<br>승인 시각 '+esc(x.approvedAt||'미확인')+' · 결제 시각 '+esc(x.paidAt||'미확인')+'</p></div>';
  return heading('영수증 확인',esc(r.reason||'분류와 거래 내역을 확인해 주세요.'))+
  (r.sample?'<div class="frame">'+slip(r.originalMerchant,r.originalTotal,r.originalDate)+'</div>':'<div class="card panel spaced"><img class="photo" id="original" alt="촬영한 영수증 원본"></div>')+
  (match?'<section class="stack spaced"><h2>기존 영수증</h2>'+compare(match)+'<h2>새 촬영본</h2>'+compare(r)+btn('same','같은 결제 · 새 촬영본 제외')+btn('distinct','별도 결제로 확인','primary')+'</section>':'')+
  '<form id="edit" class="stack spaced" novalidate><div class="card panel fields"><label>계정항목<select name="category">'+Object.entries(categories).map(([k,n])=>pick(k,n,r.category)).join('')+'</select></label>'+
  field('merchant','상호',r.merchant,'required maxlength="100"')+field('date','사용일',r.date,'type="date" required')+field('business','사업자번호',r.business,num+' maxlength="10"')+
  field('total','결제 합계(원)',r.total,num)+ '<div class="pair">'+field('net','공급가액(원)',r.net,num)+field('vat','부가세(원)',r.vat,num)+'</div>'+
  field('first','카드 앞 4자리',r.first,num+' maxlength="4"')+field('approval','승인번호',r.approval,'maxlength="32"')+
  '<div class="pair">'+field('approvedAt','승인 시각',r.approvedAt,'placeholder="12:30 또는 12:30:42"')+field('paidAt','결제 시각',r.paidAt,'placeholder="12:30 또는 12:30:42"')+'</div></div>'+
  '<button class="primary">확인한 내역 저장</button></form><div class="stack tight spaced">'+btn('retake','이 영수증 다시 촬영')+btn('replace','다른 사진으로 교체')+btn('exclude','이 영수증 제외','quiet')+'</div>'+
  '<input type="file" id="replacement" accept="image/*" hidden><input type="file" id="retake" accept="image/*" capture="environment" hidden>';
}
