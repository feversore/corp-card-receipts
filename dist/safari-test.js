import {icon} from './icons.js';
import {Local} from './local.js';
import {shortcutURL, applyCallback, parseCallback, restoreReview, editPhotos} from './safari-bridge.js';

const local = new Local('pionnet-safari-receipt-test-v1');
const owner = 'local-test';
const root = document.getElementById('app');
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button = (id, label, cls, attrs='') => '<button type="button" data-action="'+id+'" class="'+cls+'" '+attrs+'>'+label+'</button>';
const guide = '<a class="settings-button" href="./safari-setup.html">단축어 설정</a>';
let state, page = 'home', busy = false, menu = false, message = '', previewURLs = [];
let handoff = '', activeRun = '', seenReview = '', visibleReview = false;
const path = location.pathname;
function render() {
  previewURLs.forEach(url => URL.revokeObjectURL(url)); previewURLs = [];
  const lock = busy ? 'disabled' : '';
  const plus = button('add','＋','plus photo-plus','aria-label="중식대 영수증 추가" '+lock);
  let title, body, footer = '';
  if (page === 'home') {
    title = '<span class="brand"><img src="./brand.png" width="28" height="28" alt="">파이언넷 비용청구</span>'+guide;
    body = '<h1 class="home-title">영수증 등록</h1><div class="categories"><div class="category">'+
      button('category','<span class="category-icon lunch">'+icon('lunch')+'</span><strong>중식대</strong>','category-label')+
      button('add','＋','plus','aria-label="중식대 영수증 추가"')+'</div></div>';
  } else {
    title = button('back',icon('back'),'icon-button','aria-label="이전 화면" '+lock)+'<h1>영수증 '+(page === 'review'?'이력':'사진')+'</h1>';
    if (page === 'review' && state.review) {
      const {rows,retry} = state.review;
      body = '<p>판독 결과 '+rows.length+'건</p><ul class="receipts">'+rows.map(r=>'<li><span class="category-icon lunch">'+icon('lunch')+'</span><div class="receipt-detail"><p class="receipt-meta">중식대 <time>'+escape(r.date)+'</time></p><strong>'+escape(r.merchant)+'</strong><p class="business">'+escape(r.business)+'</p></div><strong class="amount">'+r.total.toLocaleString('ko-KR')+'원</strong></li>').join('')+'</ul>';
      if (retry.length) footer = button('gallery','사진 '+retry.join(', ')+' 미인식 · 사진 확인','secondary');
    } else {
      body = '<div class="photo-toolbar">'+plus+'</div><div class="gallery">'+state.photos.map((p,i)=>{
        const url = URL.createObjectURL(p.blob); previewURLs.push(url);
        return '<div class="thumbnail"><img src="'+url+'" alt="중식대 사진 '+(i+1)+'">'+button('remove','<span>×</span>','remove','data-id="'+p.id+'" aria-label="'+(i+1)+'번째 사진 삭제" '+lock)+'</div>';
      }).join('')+'</div>';
      if (busy) body += '<p role="status">사진을 준비하고 있습니다.</p>';
      const info = message || state.notice;
      if (info) body += '<p role="status">'+escape(info)+'</p>';
      if (handoff && activeRun === state.pending?.run) body += '<p>단축어가 열리지 않으면 아래 버튼을 누르세요.</p><a class="secondary" href="'+escape(handoff)+'">단축어 열기</a>';
      footer = button('upload','영수증 업로드','primary',busy || !state.photos.length?'disabled':'');
    }
  }
  root.innerHTML='<div class="shell"><header>'+title+'</header><main class="'+(page==='photos'?'photos':'')+'">'+body+'</main>'+(footer?'<footer>'+footer+'</footer>':'')+'</div>';
  root.setAttribute('aria-busy',String(busy));
  if (menu) {
    root.querySelector('.shell').inert=true;
    const overlay=document.createElement('div'); overlay.className='overlay'; overlay.dataset.action='dismiss';
    overlay.innerHTML='<div class="attachment" role="dialog" aria-modal="true" aria-label="영수증 추가 방법">'+
      [['camera','카메라','camera'],['photos','사진','photos'],['file','파일','layers']].map(([id,label,symbol])=>button('pick','<span class="menu-icon">'+icon(symbol)+'</span>'+label,'menu-item','data-kind="'+id+'"')).join('')+'</div>';
    root.append(overlay); overlay.querySelector('button').focus();
  }
}
function gallery() { page='photos'; menu=false; message=''; render(); }
async function prepare(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const scale = Math.min(1, 2800/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(scale*img.naturalWidth)); canvas.height = Math.max(1,Math.round(scale*img.naturalHeight));
    const ctx = canvas.getContext('2d'); ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const data = canvas.toDataURL('image/jpeg',0.91).split(',')[1];
    if (!data) throw Error();
    return {id:crypto.randomUUID(), blob:file, data};
  } catch {throw Error('사진을 열 수 없습니다. 이미지 파일을 선택해 주세요.');}
  finally {URL.revokeObjectURL(url);}
}
async function changePhotos(transform) {
  state = await local.change(owner,s => {editPhotos(s,transform(s.photos));return s;});
  handoff=''; activeRun=''; seenReview=''; visibleReview=false;
}
for (const id of ['camera','photos','file']) {
  const input=document.getElementById(id);
  input.onchange=async()=>{
    const files=Array.from(input.files); input.value='';
    if (!files.length || busy) return;
    busy=true; gallery();
    try {
      const added=[];
      for(const file of files) added.push(await prepare(file));
      await changePhotos(previous => previous.concat(added));
    } catch(e){message=e.message;}
    finally {busy=false;render();}
  };
}
async function upload() {
  if(busy || !state.photos.length)return;
  const run=crypto.randomUUID(), revision=state.revision;
  const payload=JSON.stringify({run,photos:state.photos.map(p=>p.data)});
  busy=true; message=''; handoff='';
  try {
    // WebKit requires clipboard.writeText to begin during the actual tap.
    await navigator.clipboard.writeText(payload);
    state=await local.change(owner,s=>{
      if(s.revision!==revision)throw Error('사진 목록이 변경되었습니다. 현재 사진을 확인하고 다시 시도해 주세요.');
      s.pending={run,photoIds:s.photos.map(p=>p.id)}; s.review=null; s.notice=''; return s;
    });
    seenReview=''; visibleReview=false;
    activeRun=run; handoff=shortcutURL(location.href,run);
    location.assign(handoff);
  } catch(e){message=e.name==='NotAllowedError'?'단축어에 사진을 전달할 권한이 필요합니다. Safari에서 다시 시도해 주세요.':e.message||'사진을 전달하지 못했습니다.';}
  finally {busy=false;render();}
}

root.onclick=async event=>{
  const target=event.target.closest('[data-action]');
  if(!target || busy)return;
  const action=target.dataset.action;
  if(action==='pick'){menu=false;render();document.getElementById(target.dataset.kind).click();return;}
  if(action==='add'){page='photos';menu=true;render();return;}
  if(action==='dismiss'){menu=false;render();return;}
  if(action==='back'){
    page=page==='review'?'photos':'home';visibleReview=false;message='';render();return;
  }
  if(action==='category'){
    page=state.review?'review':'photos'; visibleReview=page==='review';render();return;
  }
  if(action==='gallery'){visibleReview=false;gallery();return;}
  if(action==='remove'){
    busy=true;
    try{await changePhotos(previous=>previous.filter(p=>p.id!==target.dataset.id));}catch(e){message=e.message;}
    finally{busy=false;render();}return;
  }
  if(action==='upload')await upload();
};
document.addEventListener('keydown',e=>{if(menu && e.key==='Escape'){menu=false;render();}});
let updates=Promise.resolve();
function refresh() {
  updates=updates.then(async()=>{
    const cb=parseCallback(location.hash);
    if(location.hash || location.search) history.replaceState(null,'',path);
    let applied=false;
    if(cb) {
      state=await local.change(owner,s=>{
        applied=applyCallback(s,cb);
        if(applied)s.lastRun=cb.run;
        return s;
      });
    } else state=await local.read(owner);
    if(!applied) restoreReview(state);
    if(applied || (state.lastRun && seenReview!==state.lastRun && page!=='home')){
      page=state.review?'review':'photos'; visibleReview=!!state.review;
      handoff='';activeRun='';message='';
    } else if(cb && state.review) {page='review';visibleReview=true;}
    else if(cb){page='photos';message='이전 판독 요청입니다. 현재 사진을 확인해 주세요.';}
    if(page==='review' && !state.review)page='photos';
    if(visibleReview && state.review)page='review';
    seenReview=state.lastRun||'';
    if(!busy)render();
  }).catch(()=>{root.textContent='Safari에서 사진 저장 공간을 열 수 없습니다. 사이트 데이터 사용 설정과 저장 공간을 확인해 주세요.';});
  return updates;
}
local.channel?.addEventListener('message',refresh);
window.addEventListener('hashchange',refresh);
window.addEventListener('pageshow',refresh);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
refresh();
