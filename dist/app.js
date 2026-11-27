import {categories,countsMatch} from './rules.js';
import {Local,photo} from './local.js';
import {rowsForPhoto,receiptImage} from './recognition.js';
import {icon} from './icons.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(action,label,cls='',extra='')=>'<button type="button" data-act="'+action+'" class="'+cls+'" '+extra+'>'+label+'</button>';
const errorText=e=>e.message||'처리하지 못했습니다. 다시 시도해 주세요.';
export async function request(path,body,method=body?'POST':'GET'){
  const res=await fetch('/api'+path,{method,credentials:'same-origin',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  let data;try{data=await res.json();}catch{throw Error('서버 연결을 확인해 주세요.');}
  if(!res.ok)throw Object.assign(Error(data.message),{code:data.code});return data;
}
export async function createApp({root=document.querySelector('#app'),api=request,storage=new Local(),recognize,installed=false,hosted=false,readOnly=false,onReauthenticate}={}){
  let user=null,batch=null,page='login',menu=null,category='lunch',busy=false,error='',popup=null,editing=false,config={ocr:'unavailable'},pollTimer,disposed=false,urls=[];
  const localHint=()=>{try{return localStorage.getItem('receiptOwnerV2');}catch{return null;}};
  const setHint=id=>{if(!hosted)try{localStorage.setItem('receiptOwnerV2',id);}catch{}};
  const live=document.getElementById('announcement');
  const announce=s=>{if(live)live.textContent=s;};
  const eligible=()=>batch?.plan?.results.filter(r=>r.status==='eligible')||[];
  const unresolved=()=>batch?.job&&batch.job.status!=='done';
  const resumeKey=key=>'receipt-screen:'+user.owner+':'+key;
  function resumePage(key){
    if(!eligible().some(row=>row.category===key))return 'photos';
    if(batch.job)return 'review';
    try{
      const saved=JSON.parse(localStorage.getItem(resumeKey(key)));
      if(saved?.plan===batch.plan.id&&saved.page==='photos')return 'photos';
    }catch{}
    return 'review';
  }
  function rememberPage(){
    if(!batch?.plan||!['photos','review'].includes(page))return;
    try{localStorage.setItem(resumeKey(batch.lastCategory),JSON.stringify({plan:batch.plan.id,page}));}catch{}
  }
  function route(next,replace=false){page=next;rememberPage();history[replace?'replaceState':'pushState']({page:next},'','#'+next);error='';render();root.querySelector('h1')?.focus();}
  function release(){for(const url of urls)URL.revokeObjectURL(url);urls=[];}
  function fields(card){return '<label>앞 4자리<input name="first" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off" value="'+esc(card?.first)+'"></label><label>뒤 4자리<input name="last" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off" value="'+esc(card?.last)+'"></label>';}
  function dismissError(){
    error='';
    const dialog=root.querySelector('.error-dialog');
    dialog?.close();
    dialog?.remove();
    (root.querySelector('footer button:enabled, form input, .photo-plus')||root.querySelector('header button'))?.focus();
  }
  function showErrorDialog(){
    const dialog=document.createElement('dialog');
    dialog.className='error-dialog';
    dialog.setAttribute('role','alertdialog');
    dialog.setAttribute('aria-labelledby','error-title');
    dialog.setAttribute('aria-describedby','error-message');
    const label=({photos:'영수증 사진으로 돌아가기',review:hosted?'등록 예정 목록으로 돌아가기':'영수증 이력 목록으로 돌아가기'})[page]||'돌아가기';
    const reconnect=user?.connected===false&&['photos','review'].includes(page);
    dialog.innerHTML='<header class="centered"><h1 id="error-title">오류</h1></header>'+
      '<div class="error-screen"><span class="error-symbol" aria-hidden="true">!</span><p id="error-message">'+esc(error)+'</p>'+
      (reconnect?button('reauth','다시 로그인','primary'):'')+button('error-back',label,reconnect?'secondary':'primary')+'</div>';
    dialog.addEventListener('cancel',event=>{event.preventDefault();dismissError();});
    root.append(dialog);
    dialog.showModal();
  }
  let approval=null;
  async function checkApproval(){
    if(installed&&config.deviceApproval)approval=await api('/device/approval',{});
  }
  function render(){
    release();if(!user&&page!=='login')page='login';if(user&&!user.card&&!['login','card'].includes(page))page='card';
    if(page==='review'&&!eligible().length)page=batch?.photos.length?'photos':'home';
    if(user&&approval&&!approval.approved)page='approval';
    let header='',body='',footer='';
    if(page==='login'){
      header='<h1 tabindex="-1">인트라넷 로그인</h1>';
      body='<form id="login-form" class="account"><label>아이디<input name="login" autocomplete="username" maxlength="100" required value="'+esc(user?.login||'')+'"></label><label>비밀번호<input name="password" type="password" autocomplete="current-password" maxlength="256" required></label>'+'<button class="primary" '+(busy?'disabled':'')+'>'+(busy?'로그인 중':'로그인')+'</button></form>';
      if(hosted){body=button('reauth','인트라넷 로그인','primary');}
      else if(!installed&&config.deviceOnly){
        body='<p>회사 인트라넷 로그인은 휴대폰 설치 앱에서 진행합니다.</p>'+(config.androidDownload?'<a class="primary" href="/downloads/receipts-android.apk" download>안드로이드 앱 다운로드</a>':'')+'<p><a href="/admin.html">관리자 기기 승인</a></p>';
      }
    }else if(page==='approval'){
      header='<h1>기기 승인</h1>';
      const code=approval.code.match(/.{1,4}/g).join('-');
      body='<p>이 코드를 사내 메신저로 관리자에게 보내주세요.</p><p><strong>'+esc(code)+'</strong></p>'+
        button('copy-code','코드 복사','secondary')+button('check-approval','승인 확인','primary',busy?'disabled':'');
    }else if(page==='card'){
      header='<h1 tabindex="-1">법인카드 등록</h1>';body='<form id="card-form" class="account">'+fields(user.card)+'<button class="primary" '+(busy?'disabled':'')+'>등록</button></form>';
    }else if(page==='home'){
      header='<span class="brand"><img src="/brand.png" width="28" height="28" alt="">파이언넷 비용청구</span>'+button('settings',icon('gear')+'<span>설정</span>','settings-button','aria-label="설정"');
      body='<h1 class="home-title" tabindex="-1">영수증 등록</h1><div class="categories">'+Object.entries(categories).map(([key,name])=>'<div class="category"><button data-act="category" data-category="'+key+'" class="category-label"><span class="category-icon '+key+'">'+icon(key)+'</span><strong>'+name+'</strong></button>'+button('add','＋','plus','data-category="'+key+'" aria-label="'+name+' 영수증 추가"')+'</div>').join('')+'</div>';
    }else if(page==='settings'){
      header=button('home',icon('back'),'icon-button','aria-label="영수증 등록으로 돌아가기"')+'<h1 tabindex="-1">설정</h1><span class="header-spacer"></span>';
      body='<form id="settings-form" class="account settings"><div class="setting-row"><span>인트라넷 연결</span><span class="connection" aria-label="'+(user.connected?'인트라넷 연결됨':'재인증 필요')+'">'+(readOnly?'판독 시험':user.connected?'<i aria-hidden="true"></i><span aria-hidden="true">ON</span>':button('reauth','다시 로그인','text-button'))+'</span></div>'+
        (editing?'<div class="card-fields">'+fields(user.card)+'</div>':'<div class="setting-row card-row"><span>법인카드</span><span class="card-number">'+esc(user.card.first)+' •••• •••• '+esc(user.card.last)+'</span>'+button('edit-card','수정','text-button')+'</div>')+
        '<div class="settings-actions"><button class="primary" '+(busy?'disabled':'')+'>설정 저장</button>'+button('reset','사용내역 초기화','secondary',busy?'disabled':'')+'</div></form>';
    }else if(page==='photos'){
      header=button('home',icon('back'),'icon-button','aria-label="계정항목 선택으로 돌아가기"')+'<h1 tabindex="-1">영수증 사진</h1>';
      body='<div class="photo-toolbar">'+button('add','＋','plus photo-plus','aria-label="'+categories[batch.lastCategory]+' 영수증 추가" '+(busy?'disabled':''))+'</div><div class="gallery">'+batch.photos.map((p,i)=>{const url=URL.createObjectURL(p.blob);urls.push(url);return '<div class="thumbnail"><img src="'+url+'" alt="'+categories[p.category]+' 영수증 사진 '+(i+1)+'">'+button('remove','<span aria-hidden="true">×</span>','remove','data-id="'+p.id+'" aria-label="'+(i+1)+'번째 영수증 사진 삭제" '+(busy?'disabled':''))+'</div>';}).join('')+'</div>';
      if(installed)body+='<p>같은 계정항목의 영수증을 한 사진에 담을 수 있습니다. 영수증이 겹치지 않고 글자가 선명하게 보이도록 촬영해 주세요.</p>';
      footer=button(unresolved()?'review':'upload',busy?'처리 중':unresolved()?'영수증 이력 목록':'영수증 업로드','primary',busy||(!batch.photos.length&&!unresolved())?'disabled':'');
    }else if(page==='review'){
      header=button('photos',icon('back'),'icon-button','aria-label="영수증 사진으로 돌아가기"')+'<h1 tabindex="-1">'+(hosted?'등록 예정 목록':'영수증 등록')+'</h1>';
      body='<p>등록 예정 '+eligible().length+'건</p><ul class="receipts">'+eligible().map(r=>'<li><span class="category-icon '+r.category+'">'+icon(r.category)+'</span><div class="receipt-detail"><p class="receipt-meta">'+categories[r.category]+' <time>'+esc(r.date)+'</time></p><strong>'+esc(r.merchant)+'</strong><p class="business">'+esc(r.business)+'</p></div><strong class="amount">'+r.total.toLocaleString('ko-KR')+'원</strong></li>').join('')+'</ul>';
      footer=readOnly?button('photos','사진으로 돌아가기','secondary'):batch.job?.status==='reauth'&&!user.connected?button('reauth','다시 로그인','primary'):button('submit',busy?'인트라넷 등록 중':'인트라넷 등록','primary',busy?'disabled':'');
    }
    root.innerHTML='<div class="shell"><header class="'+(page==='login'||page==='card'?'centered':'')+'">'+header+'</header><main class="'+(page==='photos'?'photos':'')+'">'+body+'</main>'+(footer?'<footer>'+footer+'</footer>':'')+'</div>';
    for(const kind of ['camera','photos','file']){const input=document.createElement('input');input.type='file';input.hidden=true;input.id='picker-'+kind;input.accept=kind==='file'?'.jpg,.jpeg,.png,.webp,.heic,.heif,.bmp,image/*':'image/*';input.multiple=kind!=='camera';if(kind==='camera')input.setAttribute('capture','environment');input.onchange=()=>receive(input.files);input.addEventListener('cancel',()=>root.querySelector('[data-act="add"]')?.focus());root.append(input);}
    if(error)showErrorDialog();
    else if(popup)drawPopup();
  }
  function closeMenu(){if(!menu)return;const caller=menu.caller;document.getElementById('attachment-overlay')?.remove();root.querySelector('.shell')?.removeAttribute('inert');menu=null;caller?.focus();}
  function openMenu(caller,key){
    if(busy)return;category=key||batch.lastCategory;menu={caller};
    const overlay=document.createElement('div');overlay.id='attachment-overlay';overlay.className='overlay';
    overlay.innerHTML='<div class="attachment" role="dialog" aria-modal="true" aria-label="영수증 추가 방법">'+['camera','photos','file'].map((kind,i)=>button('pick', '<span class="menu-icon">'+(kind==='file'?'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8v9a4 4 0 0 0 8 0V6a3 3 0 0 0-6 0v11a1 1 0 0 0 2 0V7"/></svg>':icon(kind))+'</span><span>'+['카메라','사진','파일'][i]+'</span>','menu-item','data-kind="'+kind+'"')).join('')+'</div>';
    document.body.append(overlay);const panel=overlay.firstElementChild;
    if(page==='photos'){const r=caller.getBoundingClientRect(),h=panel.getBoundingClientRect().height;panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,r.right-panel.offsetWidth))+'px';panel.style.top=Math.max(8,r.top-h-8)+'px';panel.classList.add('anchored');}
    root.querySelector('.shell').setAttribute('inert','');overlay.addEventListener('click',e=>{e.stopPropagation();const item=e.target.closest('[data-kind]');const kind=item?.dataset.kind;closeMenu();if(kind)root.querySelector('#picker-'+kind).click();});panel.querySelector('button').focus();
  }
  function drawPopup(){const overlay=document.createElement('div');overlay.className='overlay popup-overlay';overlay.innerHTML='<div class="popup" role="alertdialog" aria-modal="true" aria-labelledby="popup-title"><h2 id="popup-title">'+esc(popup.title)+'</h2>'+(popup.detail?'<p>'+esc(popup.detail)+'</p>':'')+button('confirm','확인','primary')+(popup.kind==='reset'?button('cancel-popup','취소','text-button'):'')+'</div>';root.append(overlay);root.querySelector('.shell').setAttribute('inert','');overlay.querySelector('button').focus();}
  async function receive(files){
    if(!files?.length)return;const snapshot={owner:user.owner,epoch:batch.epoch};busy=true;render();
    try{await cancelUnsent();const added=[];for(const f of files)added.push(await photo(f));if(added.length+batch.photos.length>100)throw Error('한 번에 사진 100장까지 담을 수 있습니다.');batch=await storage.add(snapshot.owner,snapshot.epoch,added,category);page='photos';history.pushState({page},'','#photos');error='';}catch(e){error=errorText(e);}finally{busy=false;render();root.querySelector('h1')?.focus();}
  }
  async function cancelUnsent(){if(unresolved()){const r=await api('/jobs/'+batch.job.id+'/cancel-unsent',{});if(r.cancelled)batch=await storage.job(user.owner,null);else if(hosted)throw Error('진행 중인 등록 결과를 먼저 확인해 주세요.');}}
  async function analyzePhoto(original){
    const blob=await receiptImage(original);
    const res=await fetch('/api/recognitions',{method:'POST',credentials:'same-origin',headers:{'content-type':blob.type,'x-receipt-format':'list'},body:blob});const task=await res.json();if(!res.ok)throw Object.assign(Error(task.message),{code:task.code});
    if(task.status==='done'&&Array.isArray(task.receipts))return task.receipts;
    if(task.status==='done' && task.result)return task.result;
    for(let i=0;i<90;i++){const status=await api('/recognitions/'+task.id);if(status.status==='done')return status.result;await new Promise(r=>setTimeout(r,2000));}throw Error('사진 인식이 진행 중입니다. 잠시 후 다시 시도해 주세요.');
  }
  async function upload(){
    if(busy||!batch.photos.length)return;busy=true;error='';render();const snapshot=structuredClone(batch);
    try{
      const byPhoto=new Map();
      for(const [i,p] of snapshot.photos.entries()){
        announce('사진 '+(i+1)+' / '+snapshot.photos.length+' 인식 중');
        byPhoto.set(p.id,await rowsForPhoto(p,config.ocr,recognize||analyzePhoto));
      }
      const rows=Array.from(byPhoto.values()).flat();
      const plan=await api('/plans',{batchId:snapshot.batchId,epoch:snapshot.epoch,rows});
      const ids=new Set(rows.map(r=>r.id));
      if(!countsMatch(rows.length,plan.results)||!plan.results.every(r=>ids.has(r.id)))throw Error('인식 결과를 확인할 수 없습니다. 다시 업로드해 주세요.');
      batch=await storage.analysis(user.owner,snapshot,byPhoto,plan,config.ocr);
      const unread=plan.results.filter(r=>r.status==='unreadable').length;
      const excluded=plan.results.length-eligible().length;
      const detail=hosted?'등록 대상 '+eligible().length+'건 · 제외 '+excluded+'건':'사진 '+snapshot.photos.length+'장 · 등록 대상 '+eligible().length+'건'+(unread?' · 미인식 '+unread+'건':'');
      announce(detail);
      if(eligible().length)popup={title:'업로드 완료',kind:'upload',detail};
      else error=plan.results.find(r=>r.status==='waiting')?.reason||plan.results[0]?.reason||'등록할 영수증이 없습니다.';
    }catch(e){handleError(e,'photos');}finally{busy=false;render();}
  }
  function handleError(e,origin){
    if(origin){
      page=origin;
      history.replaceState({page},'','#'+page);
    }
    error=errorText(e);if(e.code==='AUTH'){if(!origin&&!hosted)page='login';if(user)user.connected=false;}if(['photo','engine','timeout'].includes(error))error='사진 인식 서비스를 실행하지 못했습니다. 사진은 보관됩니다. 다시 시도해 주세요.';}
  async function submit(){
    if(busy)return;busy=true;error='';render();
    try{
      const old=batch.job;const job=old&&old.status!=='done'?await api('/jobs/'+old.id+'/retry',{}):await api('/jobs',{planId:batch.plan?.id});
      batch=await storage.job(user.owner,job);await poll();
    }catch(e){busy=false;handleError(e,'review');render();}
  }
  async function poll(){
    clearTimeout(pollTimer);if(disposed||!batch?.job)return;
    try{const job=await api('/jobs/'+batch.job.id);batch=await storage.job(user.owner,job);if(batch.job?.id!==job.id){busy=false;render();return;}
      if(job.status==='done'){busy=false;const notice=await api('/jobs/'+job.id+'/notice',{});if(notice.show){popup={title:'영수증 등록 완료',kind:'done'};render();}else{batch=await storage.complete(user.owner,job);route('home');}return;}
      if(['failed','uncertain','reauth'].includes(job.status)){busy=false;handleError(Error(job.error?.message||'인트라넷 저장 결과를 확인하고 있습니다.'),'review');if(job.status==='reauth')user.connected=false;render();return;}
      busy=true;announce('인트라넷 등록 결과를 확인하고 있습니다.');pollTimer=setTimeout(poll,1500);
    }catch(e){busy=false;handleError(e,'review');render();pollTimer=setTimeout(poll,5000);}
  }
  async function confirm(){
    const kind=popup.kind;popup=null;
    if(kind==='reset'){
      busy=true;render();try{const result=await api('/reset',{});user=result.user;batch=await storage.reset(user.owner,user.epoch);clearTimeout(pollTimer);page='home';}catch(e){handleError(e);}finally{busy=false;render();}return;
    }
    if(kind==='done'){batch=await storage.complete(user.owner,batch.job);route('home');}
    else route('review');
  }
  root.addEventListener('click',async e=>{
    const target=e.target.closest('[data-act]');if(!target)return;const action=target.dataset.act;
    try{
      if(action==='copy-code'){await navigator.clipboard.writeText(approval.code);announce('승인 코드를 복사했습니다.');}
      else if(action==='check-approval'){
        busy=true;render();
        try{await checkApproval();if(approval.approved)route(user.card?'home':'card',true);else error='아직 승인 전입니다. 관리자 승인 후 다시 확인해 주세요.';}
        finally{busy=false;render();}
      }
      else if(action==='add')openMenu(target,target.dataset.category);
      else if(action==='category'){const key=target.dataset.category;if(batch.photos.some(p=>p.category===key)){
        category=key;batch.lastCategory=key;
        const next=resumePage(key);
        route(next);
        if(next==='review'&&batch.job&&!['failed','uncertain','reauth','cancelled'].includes(batch.job.status))await poll();
      }else openMenu(target,key);}
      else if(action==='home'||action==='photos'||action==='review')route(action);
      else if(action==='settings'){editing=false;if(hosted)user.connected=false;route('settings');try{user=(await api('/connection',{})).user;render();}catch(e){user.connected=false;error=errorText(e);render();}}
      else if(action==='remove'&&!busy){await cancelUnsent();batch=await storage.remove(user.owner,target.dataset.id);error='';render();}
      else if(action==='upload')await upload();
      else if(action==='submit'&&!readOnly)await submit();
      else if(action==='confirm')await confirm();
      else if(action==='cancel-popup'){popup=null;render();}
      else if(action==='edit-card'){editing=true;render();}
      else if(action==='reset'&&!busy){popup={kind:'reset',title:installed?'이 기기의 영수증 사진, 판독 목록, 등록 완료 이력을 초기화할까요?':'현재 사진과 인식 목록을 초기화할까요?'};render();}
      else if(action==='reauth'){if(onReauthenticate)await onReauthenticate();else route('login');}
      else if(action==='error-back')dismissError();
    }catch(e){handleError(e);render();}
  });
  root.addEventListener('submit',async e=>{
    e.preventDefault();if(busy)return;const form=e.target,values=Object.fromEntries(new FormData(form));busy=true;error='';
    try{
      if(form.id==='login-form'){
        form.querySelector('[name=password]').value='';render();const result=await api('/login',values);user=result.user;setHint(user.owner);batch=await storage.sync(user.owner,user.epoch);page=user.card?'home':'card';
        await checkApproval();const server=await api('/session');const pending=server.jobs.find(j=>j.batchId===batch.batchId&&j.epoch===batch.epoch);if(pending)batch=await storage.job(user.owner,pending);
      }else if(form.id==='card-form'||(form.id==='settings-form'&&editing)){
        user=(await api('/card',{first:values.first,last:values.last},'PUT')).user;batch=await storage.change(user.owner,s=>({...s,plan:null,revision:s.revision+1}));page='home';editing=false;
      }else page='home';
    }catch(e){handleError(e);}finally{delete values.password;busy=false;render();}
  });
  function keydown(e){if(e.key==='Escape'&&menu){e.preventDefault();closeMenu();}if(e.key==='Tab'&&(menu||popup)){const container=document.querySelector(menu?'#attachment-overlay':'.popup-overlay');const buttons=Array.from(container.querySelectorAll('button'));if(e.shiftKey&&document.activeElement===buttons[0]){e.preventDefault();buttons.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===buttons.at(-1)){e.preventDefault();buttons[0].focus();}}}
  document.addEventListener('keydown',keydown);
  function popstate(){if(root.querySelector('.error-dialog')){history.pushState({page},'','#'+page);dismissError();return;}error='';closeMenu();page=location.hash.slice(1)||'home';if(!['home','photos','review','settings'].includes(page))page='home';render();}
  window.addEventListener('popstate',popstate);
  if(storage.channel)storage.channel.onmessage=async e=>{if(e.data.owner===user?.owner){const next=await storage.read(user.owner);if(next.epoch!==batch?.epoch||next.revision!==batch?.revision){batch=next;popup=null;error='';if(!batch.photos.length)page='home';render();}}};
  try{config=await api('/config');if(!installed&&config.deviceOnly){render();return;}const session=await api('/session');user=session.user;setHint(user.owner);batch=await storage.sync(user.owner,user.epoch);page=user.card?'home':'card';await checkApproval();const job=session.jobs.find(j=>j.batchId===batch.batchId&&j.epoch===batch.epoch);if(job)batch=await storage.job(user.owner,job);if(hosted&&user.card){if(batch.job||eligible().length)page='review';else if(batch.photos.length)page='photos';}}
  catch(e){page='login';if(e.code!=='AUTH')error=errorText(e);}
  history.replaceState({page},'','#'+page);render();
  if(hosted&&page==='review'&&batch?.job&&['running','done'].includes(batch.job.status))await poll();
  return {dispose(){disposed=true;clearTimeout(pollTimer);closeMenu();release();document.removeEventListener('keydown',keydown);window.removeEventListener('popstate',popstate);storage.channel?.close();}};
}
