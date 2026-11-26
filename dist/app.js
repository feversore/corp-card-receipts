import {scanVersion,needsScanUpgrade,canRetryScan,hasReceiptValues,removeCaptureReceipt,id,changeCard,currentDay,activeMonth,monthOf,amount,sum,example,freshReceipt,fieldIssue,saveReceipt,acceptBatch,writeBatch,verifyBatch} from './model.js';
import {getState,update,getPhoto,clearHistory} from './storage.js';
import * as view from './views.js';

const $ = selector => document.querySelector(selector);
let owner = localStorage.getItem('receiptDemoProfile'), state, screen='setup', month, session, selected;
let stream, photoUrl, renderVersion=0;
let uploadedIds;
const channel = typeof BroadcastChannel==='function' ? new BroadcastChannel('receipt.demo.refresh') : null;
const notice = message => { $('#notice').textContent=message; };
const report = error => { $('#error').textContent=error?.message || '저장하지 못했습니다. 다시 시도해 주세요.'; };
function stopCamera() { if(stream) stream.getTracks().forEach(t=>t.stop()); stream=null; }
function releasePhoto() { if(photoUrl) URL.revokeObjectURL(photoUrl); photoUrl=null; }
async function mutate(who,fn,initial) {
  const result=await update(who,fn,initial);
  if(owner===who) state=result.state;
  channel?.postMessage(who);
  return result;
}
function render(focus=true) {
  const version=++renderVersion;
  releasePhoto();
  $('#bar').innerHTML=view.navbar(screen,Boolean(state));
  const r=state?.receipts.find(r=>r.id===selected);
  const main=$('#main');
  if(screen==='detail' && (!r || !['review','pending'].includes(r.status) || r.locked)) screen='history';
  if(screen==='reset') main.innerHTML=view.resetHistory(state);
  if(screen==='setup') main.innerHTML=view.setup(state);
  if(screen==='home') main.innerHTML=view.home(state);
  if(screen==='history') {
    if(uploadedIds) {
      const dates=state.receipts.filter(row=>uploadedIds.has(row.id)).map(monthOf);
      const current=activeMonth(currentDay(state));
      month=dates.includes(current)?current:dates.reverse().find(date=>date!=='unknown') || 'unknown';
      if(month!=='unknown') uploadedIds=null;
    }
    main.innerHTML=view.history(state,month);
  }
  if(screen==='capture') {main.innerHTML=view.capture(session,state);refreshGallery();}
  if(screen==='detail') {
    main.innerHTML=view.detail(state,r);
    if(!r.sample) getPhoto(owner,r.id).then(blob=>{
      if(version!==renderVersion || !blob || !$('#original')) return;
      photoUrl=URL.createObjectURL(blob); $('#original').src=photoUrl;
    }).catch(report);
  }
  document.title=main.querySelector('h1').textContent+' · 법인카드';
  if(focus) {main.querySelector('h1').focus({preventScroll:true});window.scrollTo(0,0);}
}
function go(next) {
  stopCamera();
  if(next!=='history') uploadedIds=null;
  if(session && next!=='capture') {
    for(const url of session.urls.values()) URL.revokeObjectURL(url);
    session=null;
  }
  $('#error').textContent=''; notice(''); screen=next; render();
}
function setError(form,name,text) {
  const field=form.elements.namedItem(name), el=form.querySelector('#err-'+name);
  if(!field || !el) {report(Error(text));return;}
  el.textContent=text; el.hidden=false; field.setAttribute('aria-invalid','true'); field.focus();
}
async function recover(who) {
  const current=await getState(who);
  for (const job of current?.jobs.filter(j=>j.status==='processing')||[]) {
    await mutate(who,s=>writeBatch(s,job.id));
    await mutate(who,s=>verifyBatch(s,job.id));
  }
}
async function start() {
  if(owner) state=await getState(owner);
  if(state) {
    await recover(owner); month=activeMonth(currentDay(state)); screen='home';
  }
  const url=new URL(location.href);
  if(url.searchParams.get('reset')==='history') {
    screen='reset';url.searchParams.delete('reset');
    window.history.replaceState(null,'',url);
  }
  render(false);
  if(state) {resumePhotos(owner,state).catch(report); await presentCompletion();}
}
async function resumePhotos(who,s){
  for(const row of s.receipts) {
    if(row.scan==='reading' && row.status==='review' && !row.edited && !row.locked) {
      queueRecognition(who,row.id,row.hash,row.scanAttempt);
    } else if(needsScanUpgrade(row)) {
      await retryScan(who,row.id,true);
    }
  }
}
async function retryScan(who,rid,upgrade=false) {
  const {value}=await mutate(who,s=>{
    const row=s.receipts.find(r=>r.id===rid);
    if(!canRetryScan(row) || (upgrade && !needsScanUpgrade(row))) return;
    row.scan='reading';row.scanVersion=scanVersion;row.scanAttempt=id();row.scanError='';
    return {hash:row.hash,attempt:row.scanAttempt};
  });
  if(!value) return;
  if(owner===who && screen==='history') {
    if(!upgrade && month==='unknown') uploadedIds=new Set([rid]);
    render(false);
  }
  queueRecognition(who,rid,value.hash,value.attempt);
}
async function configure(form) {
  const d=new FormData(form), first=d.get('first'), last=d.get('last');
  const who=state?owner:d.get('owner')?.trim();
  if(!state && !['demo-a','demo-b'].includes(who)) return setError(form,'owner','demo-a 또는 demo-b를 입력해 주세요.');
  if(!state && d.get('password')!=='receipt') return setError(form,'password','예시 비밀번호 receipt를 입력해 주세요.');
  for(const [name,v] of Object.entries({first,last})) if(!/^\d{4}$/.test(v)) return setError(form,name,'숫자 네 자리를 입력해 주세요.');
  const editing=Boolean(state);
  const result=await mutate(who,s=>{
    // Signing back into a demo profile reuses its saved card and receipts.
    if(editing) {changeCard(s,first,last);s.clock=d.get('clock')||'';s.captureMode=d.get('captureMode')==='camera'?'camera':'example';}
  },{first,last});
  owner=who;state=result.state;localStorage.setItem('receiptDemoProfile',who);
  await recover(who);month=activeMonth(currentDay(state));go('home');if(!editing) resumePhotos(who,state).catch(report);
  await presentCompletion();
}
async function correct(form) {
  const d=new FormData(form), fields=Object.fromEntries(d);
  for(const key of ['total','net','vat']) fields[key]=/^\d+$/.test(fields[key])?Number(fields[key]):null;
  fields.merchant=fields.merchant.trim();
  const problem=fieldIssue(fields);
  if(problem) return setError(form,...problem);
  for (const name of ['approvedAt','paidAt']) if(fields[name] && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(fields[name]))
    return setError(form,name,'시:분 또는 시:분:초 형식으로 입력해 주세요.');
  const rid=selected;
  const {value}=await mutate(owner,s=>{
    const old=editable(s,rid);
    return saveReceipt(s,{...old,...fields,scan:'finished',edited:true,manualReview:false,distinct:[]});
  });
  month=monthOf(state.receipts.find(r=>r.id===value.id));go('history');notice('거래 내역을 확인했습니다.');
}
function editable(s,rid) {
  const row=s.receipts.find(r=>r.id===rid);
  if(!row || !['review','pending'].includes(row.status) || row.locked) throw Error('현재 상태에서는 변경할 수 없습니다.');
  return row;
}
async function sampleShot() {
  const c=session, who=owner;
  const {value}=await mutate(who,s=>{
    if(c.historyVersion!==s.historyVersion) throw Error('사용내역을 초기화했습니다. 촬영 홈에서 다시 시작해 주세요.');
    const row=example(s,c.category);
    row.captureId=c.id;
    return saveReceipt(s,row);
  });
  if(session===c && owner===who) {
    refreshGallery();
    notice(value.added?'영수증을 추가했습니다.':'같은 영수증이 이미 있습니다.');
  }
}
function refreshGallery() {
  if(screen!=='capture' || !session) return;
  const rows=state.receipts.filter(r=>r.captureId===session.id);
  const gallery=$('#gallery');
  const focused=gallery.contains(document.activeElement)?document.activeElement.dataset.id:null;
  gallery.innerHTML=rows.map((row,i)=>view.thumbnail(row,session.urls.get(row.id),i+1)).join('');
  $('[data-act="finish-capture"]').disabled=rows.length===0 || session.saving>0;
  if(focused) {
    const next=Array.from(gallery.querySelectorAll('button')).find(b=>b.dataset.id===focused);
    (next || gallery.querySelector('button') || $('[data-act="shoot"]')).focus({preventScroll:true});
  }
}
async function captureInput(c,operation) {
  c.saving++;
  $('[data-act="finish-capture"]').disabled=true;
  try {await operation();}
  finally {
    c.saving--;
    if(session===c) refreshGallery();
  }
}
async function deletePhoto(receiptId) {
  const c=session;
  if(!c) return;
  const {value}=await mutate(owner,(s,photos)=>{
    const removed=removeCaptureReceipt(s,c.id,receiptId);
    for(const rid of removed) photos.delete([s.owner,rid]);
    return removed;
  });
  if(session!==c) return;
  for(const rid of value) {
    const url=c.urls.get(rid);
    if(url) URL.revokeObjectURL(url);
    c.urls.delete(rid);
  }
  refreshGallery();
  notice(value.length?'영수증을 삭제했습니다.':'현재 상태에서는 삭제할 수 없습니다.');
}
async function openCamera(fromShutter=false) {
  const c=session;
  if(c.opening || stream) return;
  if(!navigator.mediaDevices?.getUserMedia) {
    $('#frame').textContent='촬영 버튼을 눌러 카메라를 여세요.';
    if(fromShutter) $('#native-camera').click();
    return;
  }
  c.opening=true;
  try {
    const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1920}},audio:false});
    if(session!==c){media.getTracks().forEach(t=>t.stop());return;}
    stream=media;const video=document.createElement('video');
    video.muted=true;video.autoplay=true;video.playsInline=true;video.srcObject=media;video.setAttribute('aria-label','후면 카메라 미리보기');
    $('#frame').replaceChildren(video);await video.play();
    if(session!==c) return;
    notice('카메라가 준비되었습니다.');
  } catch {
    if(session===c) {
      stopCamera();
      c.nativeOnly=true;
      $('#frame').innerHTML='<span class="camera-message">촬영 버튼으로 기기 카메라를 열거나<br>왼쪽에서 사진을 선택해 주세요.</span>';
    }
  }
  finally {c.opening=false;}
}
async function shot() {
  if(session.nativeOnly) return $('#native-camera').click();
  if(!stream) return session.mode==='camera'?openCamera(true):sampleShot();
  const v=$('#frame video'),c=session,who=owner;
  if(!v?.videoWidth) throw Error('카메라를 준비하고 있습니다.');
  // Save the same centered 4:5 area that object-fit:cover displays.
  const w=Math.min(v.videoWidth,v.videoHeight*4/5), h=w*5/4;
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(w);canvas.height=Math.round(h);
  canvas.getContext('2d').drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,canvas.width,canvas.height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94));
  if(!blob) throw Error('촬영한 사진을 읽지 못했습니다.');
  await addFiles([blob],who,c.category,c);
}
async function digest(blob) {
  const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
async function addFiles(files,who,category,c,rid=null) {
  for(const file of files) {
    if(!file.type.startsWith('image/')) throw Error('이미지 파일을 선택해 주세요.');
    const hash=await digest(file);
    const {value}=await mutate(who,(s,photos)=>{
      if(c && c.historyVersion!==s.historyVersion) throw Error('사용내역을 초기화했습니다. 촬영 홈에서 다시 시작해 주세요.');
      const old=rid && editable(s,rid);
      const row={...freshReceipt(s,category), id:rid||id(), created:old?.created||new Date().toISOString(), hash,scan:'reading',scanVersion,scanAttempt:id(),captureId:c?.id};
      const saved=saveReceipt(s,row);
      if(saved.id===row.id) photos.put(file,[who,row.id]);
      if(rid && saved.id!==rid) photos.delete([who,rid]);
      return {...saved,attempt:row.scanAttempt};
    });
    if(value.added && c && session===c && owner===who) {
      c.urls.set(value.id,URL.createObjectURL(file));
      refreshGallery();
      notice('영수증을 추가했습니다.');
    }
    if(!value.added && !rid && owner===who) notice('같은 사진이 이미 있습니다. 기존 내역을 유지했습니다.');
    if(value.added || (rid && rid===value.id)) queueRecognition(who,value.id,hash,value.attempt);
  }
  if(rid && owner===who && selected===rid){month='unknown';go('history');}
  else if(owner===who && screen==='history') render(false);
}
let reading=Promise.resolve();
function queueRecognition(who,rid,hash,attempt) {
  const current=s=>s.receipts.find(r=>r.id===rid && r.hash===hash && r.scanAttempt===attempt &&
    r.scan==='reading' && r.status==='review' && !r.edited && !r.locked);
  reading=reading.then(async()=>{
    if(!current(await getState(who))) return;
    const photo=await getPhoto(who,rid);
    if(!photo) throw Error('missing');
    const {recognizeReceipt}=await import('./ocr.js');
    const fields=await recognizeReceipt(photo);
    const {value}=await mutate(who,(s,photos)=>{
      const old=current(s);
      if(!old) return;
      // Keep previously extracted values when a retry cannot read them.
      for(const key of ['merchant','date','business','first','total','net','vat','approvedAt','paidAt']) {
        if(old[key]==null || old[key]==='') continue;
        if(fields[key]!==old[key]) {
          fields[key]=old[key];fields.manualReview=true;fields.approval='';
        }
      }
      const scan=hasReceiptValues(fields)?'finished':'unreadable';
      const result=saveReceipt(s,{...old,...fields,scan,scanVersion,scanError:''});
      if(result.id!==rid) photos.delete([who,rid]);
      return result;
    });
    if(owner===who && value) {
      if(value.id!==rid && uploadedIds?.delete(rid)) uploadedIds.add(value.id);
      if(screen==='capture' && value.id!==rid) {
        const url=session.urls.get(rid);
        if(url) URL.revokeObjectURL(url);
        session.urls.delete(rid);
        refreshGallery();
      }
      if(screen==='history') render(false);
    }
  }).catch(async error=>{
    await mutate(who,s=>{
      const row=current(s);
      if(!row) return;
      row.scan='failed';row.scanVersion=scanVersion;
      row.scanError=['photo','timeout','missing'].includes(error.message)?error.message:'engine';
    });
    if(owner===who && screen==='history') render(false);
  }).catch(report);
}
async function presentCompletion() {
  const who=owner, dialog=$('#completion');
  if (!who || screen==='reset' || dialog.open || document.hidden || !state?.jobs.some(job=>job.popupPending)) return;
  // Check and consume inside the same write transaction in all tabs.
  await update(who,s=>{
    if (owner!==who || screen==='reset' || dialog.open || document.hidden) return;
    const job=s.jobs.find(j=>j.status==='done' && j.popupPending);
    if (!job) return;
    $('#completion-month').textContent=view.monthLabel(job.month)+' · 모의 인트라넷';
    $('#completion-total').textContent='영수증 '+job.rows.length+'건 · '+amount(sum(job.rows));
    dialog.showModal();
    job.popupPending=false;
    const cached=state.jobs.find(j=>j.id===job.id);
    if (cached) cached.popupPending=false;
  });
}
$('#completion').addEventListener('close',()=>{
  if (document.activeElement===document.body) $('#main h1')?.focus({preventScroll:true});
  presentCompletion().catch(report);
});
document.addEventListener('visibilitychange',()=>{if (!document.hidden) presentCompletion().catch(report);});
async function submitBatch(button) {
  const who=owner,m=month;button.disabled=true;
  const {value}=await mutate(who,s=>acceptBatch(s,m));
  if(!value) return render(false);
  if(screen==='history' && owner===who) {render(false);notice('모의 등록을 처리하고 있습니다.');}
  // Simulate a short round trip in the browser-local intranet demo.
  await new Promise(resolve=>setTimeout(resolve,700));
  await mutate(who,s=>writeBatch(s,value));
  await mutate(who,s=>verifyBatch(s,value));
  if(owner!==who) return;
  if(screen==='history') render(false);
  notice('');
  await presentCompletion();
}
async function act(button) {
  const a=button.dataset.act;
  if(a==='dismiss-completion') {$('#completion').close();return;}
  if(a==='reset-history') return go('reset');
  if(a==='confirm-reset' && screen==='reset' && owner) {
    const who=owner;
    button.disabled=true;
    try { await mutate(who,clearHistory); }
    finally { button.disabled=false; }
    if(owner===who) {
      selected=null;uploadedIds=null;month=activeMonth(currentDay(state));
      go('home');notice('사용내역을 초기화했습니다.');
    }
    return;
  }
  if(a==='switch'){localStorage.removeItem('receiptDemoProfile');owner=null;state=null;return go('setup');}
  if(a==='settings') return go('setup');
  if(a==='home') return go('home');
  if(a==='history'){if(screen==='home') month=activeMonth(currentDay(state));return go('history');}
  if(a==='unknown'){uploadedIds=null;month='unknown';return go('history');}
  if(a.startsWith('open-')){
    session={id:id(),historyVersion:state.historyVersion,category:a.slice(5),urls:new Map(),saving:0,mode:state.captureMode||'example'};
    go('capture');if(session.mode==='camera') await openCamera();return;
  }
  if(a==='shoot') return captureInput(session,shot);
  if(a==='finish-capture') {
    const rows=state.receipts.filter(row=>row.captureId===session.id);
    if(session.saving || !rows.length) return;
    uploadedIds=new Set(rows.map(row=>row.id));
    return go('history');
  }
  if(a==='delete-photo') return captureInput(session,()=>deletePhoto(button.dataset.id));
  if(a==='album') {$('#album').click();return;}
  if(a==='detail'){selected=button.dataset.id;return go('detail');}
  if(a==='retry-scan') return retryScan(owner,button.dataset.id);
  if(a==='send') return submitBatch(button);
  if(a==='replace' || a==='retake') {$(a==='replace'?'#replacement':'#retake').click();return;}
  if(['same','distinct','exclude'].includes(a)) {
    await mutate(owner,s=>{
      const r=editable(s,selected);
      if(a==='distinct'){ if(!r.match) return; saveReceipt(s,{...r,distinct:[...r.distinct,r.match]}); }
      else {r.status='excluded';r.reason=a==='same'?'기존 영수증과 같은 결제':'직원이 제외한 영수증';}
    });go('history');
  }
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b && !b.disabled) act(b).catch(report);});
document.addEventListener('submit',e=>{
  e.preventDefault();const f=e.target;
  (f.id==='setup'?configure(f):correct(f)).catch(report);
});
document.addEventListener('input',e=>{
  if(e.target.hasAttribute('aria-invalid')){e.target.removeAttribute('aria-invalid');const el=document.getElementById('err-'+e.target.name);if(el)el.hidden=true;}
});
document.addEventListener('change',e=>{
  const input=e.target;
  if(input.id==='month'){uploadedIds=null;month=input.value;render(false);$('#month').focus();notice('사용월을 변경했습니다.');}
  if(input.type==='file' && input.files.length){
    const replace=['replacement','retake'].includes(input.id), row=replace && state.receipts.find(r=>r.id===selected);
    const files=Array.from(input.files);input.value='';
    if(replace) addFiles(files,owner,row.category,null,selected).catch(report);
    else {
      const c=session;
      captureInput(c,()=>addFiles(files,owner,c.category,c)).catch(report);
    }
  }
});
channel?.addEventListener('message',async e=>{
  const who=owner;if(!who || e.data!==who) return;
  const fresh=await getState(who);
  if(owner!==who) return;
  const reset=state.historyVersion!==fresh.historyVersion;
  state=fresh;
  if(reset) {
    selected=null;uploadedIds=null;month=activeMonth(currentDay(state));
    if($('#completion').open) $('#completion').close();
    go('home');notice('사용내역을 초기화했습니다.');return;
  }
  if(screen==='reset') render(false);
  if(screen==='capture') refreshGallery();
  if(screen==='home' || screen==='history') render(false);
});
window.addEventListener('pagehide',stopCamera);
start().catch(report);
