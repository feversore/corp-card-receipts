import {Local,photo} from './local.js';
import {icon} from './icons.js';
import {categories} from './rules.js';
import {openPaddle,openTesseract,decodeReceipt} from './web-ocr-engines.js';
import {inspectPhoto} from './web-ocr-rows.js';

const app=document.querySelector('#app'), dialog=document.querySelector('#message');
const drafts=new Local('pionnet-on-device-comparison-v1');
const engines=[['Tesseract.js',openTesseract],['PaddleOCR 한국어',openPaddle]];
let screen='home',category='lunch',batch,menu=false,busy=false,status='',urls=[],onClose=null;
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function btn(action,label,cls,attrs=''){return '<button type="button" data-act="'+action+'" class="'+cls+'" '+attrs+'>'+label+'</button>';}
function modal(text,callback) {
  document.querySelector('#message-text').textContent=text;onClose=callback;dialog.showModal();
}
dialog.querySelector('button').onclick=()=>dialog.close();
dialog.onclose=()=>{onClose?.();onClose=null;};
function review(result) {
  if(result.failed)return '<section><h2>'+esc(result.engine)+'</h2><p>모델 실행 실패 · 사진에서 다시 시도해 주세요.</p></section>';
  const rows=result.photos.flatMap(p=>p.rows);
  const incomplete=result.photos.filter(p=>!p.rows.length||p.rows.length<p.candidates.length).map(p=>p.index+1);
  return '<section><h2>'+esc(result.engine)+'</h2><p>판독 '+rows.length+'건 · 준비 '+(result.setup/1000).toFixed(1)+'초 · 사진 처리 '+(result.elapsed/1000).toFixed(1)+'초</p>'+
    (incomplete.length?'<p>사진 '+incomplete.join(', ')+' 재촬영 필요</p>':'')+
    '<ul class="receipts">'+rows.map(r=>'<li><span class="category-icon '+category+'">'+icon(category)+'</span><div class="receipt-detail"><p class="receipt-meta">'+categories[category]+' <time>'+esc(r.date)+'</time></p><strong>'+esc(r.merchant)+'</strong><p class="business">'+esc(r.business)+'</p></div><strong class="amount">'+r.total.toLocaleString('ko-KR')+'원</strong></li>').join('')+'</ul></section>';
}
function render() {
  for(const u of urls)URL.revokeObjectURL(u);urls=[];
  const isHome=screen==='home',gallery=screen==='photos',lock=busy?'disabled':'';
  const header=isHome?'<span class="brand"><img src="./brand.png" width="28" height="28" alt="">파이언넷 비용청구</span>':
    btn('back',icon('back'),'icon-button','aria-label="이전 화면" '+lock)+'<h1>영수증 '+(gallery?'사진':'이력')+'</h1>';
  let body='',foot='';
  if(isHome){
    body='<h1 class="home-title">영수증 등록</h1><p>휴대폰 판독 비교 · 사진은 이 기기에서 처리합니다.</p><div class="categories">'+Object.entries(categories).map(([k,v])=>'<div class="category">'+btn('category','<span class="category-icon '+k+'">'+icon(k)+'</span><strong>'+v+'</strong>','category-label','data-key="'+k+'"')+btn('add','＋','plus','data-key="'+k+'" aria-label="'+v+' 사진 추가"')+'</div>').join('')+'</div>';
  }else if(gallery){
    body='<div class="photo-toolbar">'+btn('add','＋','plus photo-plus','aria-label="영수증 추가" '+lock)+'</div><div class="gallery">'+batch.photos.map((p,i)=>{
      const u=URL.createObjectURL(p.blob);urls.push(u);
      return '<div class="thumbnail"><img src="'+u+'" alt="영수증 '+(i+1)+'">'+btn('remove','×','remove','data-id="'+p.id+'" aria-label="'+(i+1)+'번째 사진 삭제" '+lock)+'</div>';}).join('')+'</div><p role="status">'+esc(status)+'</p>';
    foot=btn('upload','영수증 업로드','primary',!batch.photos.length||busy?'disabled':'');
  }else{
    body=(batch.plan?.results||[]).map(review).join('');
    foot=btn('back','영수증 사진으로 돌아가기','secondary');
  }
  app.innerHTML='<div class="shell"><header>'+header+'</header><main class="'+(gallery?'photos':'')+'">'+body+'</main>'+(foot?'<footer>'+foot+'</footer>':'')+'</div>';
  if(menu){
    app.querySelector('.shell').inert=true;
    app.insertAdjacentHTML('beforeend','<div class="overlay" data-act="dismiss"><div role="dialog" aria-label="영수증 추가" aria-modal="true" class="attachment">'+[['camera','카메라','camera'],['photos','사진','photos'],['file','파일','layers']].map(([key,label,symbol])=>btn('pick',icon(symbol)+label,'menu-item','data-key="'+key+'"')).join('')+'</div></div>');
    app.querySelector('.menu-item').focus();
  }
}
async function compare(){
  const selected=batch; busy=true;const results=[];
  try{
    for(const [engine,open] of engines){
      let reader;
      try{
        status=engine+' 모델 준비 중';render();const start=performance.now();reader=await open();
        const ready=performance.now(),photos=[];
        for(const [index,p] of selected.photos.entries()){
          status=engine+' · '+(index+1)+'/'+selected.photos.length+'장 판독 중';render();
          const canvas=await decodeReceipt(p.blob);
          try{photos.push({index,...inspectPhoto(await reader.lines(canvas))});}
          finally{canvas.width=canvas.height=0;}
        }
        results.push({engine,setup:ready-start,elapsed:performance.now()-ready,photos});
      }catch{results.push({engine,failed:true});}
      finally{await reader?.close();}
    }
    if(results.every(r=>r.failed))throw Error('두 판독기를 실행하지 못했습니다. 사진을 보존했습니다. 연결을 확인하고 다시 시도해 주세요.');
    batch=await drafts.change(category,s=>{
      if(s.revision!==selected.revision)throw Error('사진이 변경되었습니다. 다시 시도해 주세요.');
      s.plan={results};return s;
    });
    modal('판독 비교 완료',()=>{screen='review';render();});
  }catch(e){modal(e.message);}
  finally{busy=false;status='';render();}
}
for(const id of ['camera','photos','file']){
  const input=document.getElementById(id);
  input.onchange=async()=>{
    const files=Array.from(input.files);input.value='';if(!files.length||busy)return;
    busy=true;screen='photos';render();
    try{
      const added=[];for(const file of files){if(file.type&&!file.type.startsWith('image/'))throw Error('영수증 이미지 파일을 선택해 주세요.');added.push(await photo(file));}
      batch=await drafts.add(category,batch.epoch,added,category);
    }catch(e){modal(e.message);}
    finally{busy=false;render();}
  };
}
function dismiss(){menu=false;render();app.querySelector('[data-act="add"]')?.focus();}
document.addEventListener('keydown',e=>{if(menu&&e.key==='Escape')dismiss();});
app.onclick=async e=>{
  const t=e.target.closest('[data-act]');if(!t||busy)return;
  try{
    switch(t.dataset.act){
      case 'add':case 'category':{
        busy=true;category=t.dataset.key||category;batch=await drafts.read(category);busy=false;
        menu=t.dataset.act==='add'||(!batch.plan&&!batch.photos.length);
        screen=!menu&&batch.plan?'review':'photos';break;
      }
      case 'pick':menu=false;render();document.getElementById(t.dataset.key).click();return;
      case 'dismiss':dismiss();return;
      case 'back':screen=screen==='review'?'photos':'home';break;
      case 'remove':busy=true;batch=await drafts.remove(category,t.dataset.id);busy=false;break;
      case 'upload':await compare();return;
    }
    render();
  }catch{busy=false;render();modal('이 기기에서 사진 저장 공간을 열 수 없습니다.');}
};
render();
