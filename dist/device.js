// Installed clients call typed native operations. No password is kept in web storage.
import {categories,normalize,classify,period,reconcile,rowDifferences} from './rules.js';

const calls=new Map();
window.receiptNativeReply=(id,result,error)=>{
  const done=calls.get(id);if(!done)return;
  calls.delete(id);clearTimeout(done.timer);
  if(error)done.reject(Error(error));else done.resolve(result);
};
function call(command,args={}){
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    const timer=setTimeout(()=>{calls.delete(id);reject(Error('기기 연결이 지연되었습니다. 다시 시도해 주세요.'));},30000);
    calls.set(id,{resolve,reject,timer});
    const payload=JSON.stringify({id,command,args});
    if(window.webkit?.messageHandlers?.receiptDevice)window.webkit.messageHandlers.receiptDevice.postMessage(payload);
    else window.prompt('receipt-device',payload);
  });
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(read, pendingReason){
  const end=Date.now()+15000;
  let reason;
  do{
    try{
      const value=await read();
      const message=pendingReason(value);
      if(!message)return value;
      reason=Error(message);
    }catch(e){reason=e;}
    await pause(160);
  }while(Date.now()<end);
  throw reason;
}
const failAuth=()=>Object.assign(Error('인트라넷에 다시 로그인해 주세요.'),{code:'AUTH'});
const get=key=>JSON.parse(localStorage.getItem('device:'+key)||'null');
const put=(key,value)=>localStorage.setItem('device:'+key,JSON.stringify(value));
export function deviceAPI(remote){
  let user,known=get('account'),running=null;
  const stepNames={
    probe:'로그인 상태 확인', logout:'로그아웃', budgetReady:'월 예산 목록 확인',
    budget:'월 예산 선택', snapshot:'전체청구내역 조회', add:'청구 행 추가',
    rowReady:'추가된 행 확인', calendar:'사용일 달력 열기', year:'사용 연도 선택',
    month:'사용 월 선택', day:'사용일 선택', fill:'청구 항목 입력',
    readDraft:'입력값 대조', save:'저장'
  };
  async function action(op,args={},view='primary'){
    const menu=['비용관리 메뉴','비용청구 메뉴'][args.index];
    const step=op==='menu'||op==='menuReady'?menu:stepNames[op];
    const invoke=()=>call('action',{view,op,...args});
    try{
      // The installed driver throws this lookup error before clicking a date control.
      if(['calendar','year','month','day'].includes(op)){
        const end=Date.now()+5000;
        for(;;){
          try{return await invoke();}
          catch(e){
            if(e.message!=='인트라넷 화면 구성을 확인해 주세요.'||Date.now()>=end)throw e;
            await pause(160);
          }
        }
      }
      return await invoke();
    }catch(e){
      const context=view==='verify'?'별도 화면 재조회 · ':'';
      throw Error(context+step+' 단계에서 중단되었습니다. '+e.message);
    }
  }
  const navigate=(path,view='primary')=>call('navigate',{path,view});
  async function authenticate(credentials, view='primary'){
    await navigate(credentials?'login':'home',view);
    let info=await waitFor(()=>action('probe',{},view),v=>!v&&'로그인 화면을 확인할 수 없습니다.');
    if(credentials&&!info.login){
      await action('logout',{},view);
      info=await waitFor(()=>action('probe',{},view),v=>!v?.login&&'로그인 입력 화면이 열리지 않았습니다.');
    }
    if(info.login){
      try{await call('signIn',{view,...credentials});info=await waitFor(()=>action('probe',{},view),v=>!v?.identity&&'로그인한 직원을 확인할 수 없습니다.');}
      catch{throw failAuth();}
    }
    if(known&&info.identity!==known.identity){
      const previous=get(known.owner+'/job');
      if(!credentials||(previous&&!['done','cancelled'].includes(previous.status)))throw failAuth();
    }
    if(credentials)await call('remember',credentials);
    const owner=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(info.identity))),x=>x.toString(16).padStart(2,'0')).join('');
    known={owner,...info,login:credentials?.login||known?.login};put('account',known);
    user={...known,card:get(owner+'/card'),epoch:get(owner+'/epoch')||0,connected:true};
    return user;
  }
  const read=key=>get(user.owner+'/'+key);
  const write=(key,v)=>put(user.owner+'/'+key,v);
  async function openBudget(j,view){
    await authenticate(null,view);
    const args={identity:user.identity,claimant:user.claimant,month:j.month};
    const act=(op,fields)=>action(op,{...args,...fields},view);
    for(let index=0;index<2;index++){
      await waitFor(()=>act('menuReady',{index}),v=>!v&&['비용관리 메뉴를 찾지 못했습니다.','비용청구 메뉴를 찾지 못했습니다.'][index]);
      await act('menu',{index});
    }
    await waitFor(()=>act('budgetReady'),v=>!v&&j.month+' 사용월의 팀별월정기예산/전략기획팀 항목을 선택할 수 없습니다.');await act('budget');await waitFor(()=>act('snapshot'),v=>!v&&'전체청구내역이 열리지 않았습니다.');
    return act;
  }
  async function run(j){
    const lock={month:j.month,job:j.id};
    let acquired=false;
    try{
      await remote('/device/lock',lock);acquired=true;
      const act=await openBudget(j,'primary');
      const live=await act('snapshot');
      if(!j.attempted){
        if(j.rows.some(r=>period(r.date)!=='eligible'))throw Error('해당 사용월의 청구 기간을 확인해 주세요.');
        if(live.rows.some(a=>j.rows.some(r=>a.claimant===user.claimant&&a.last===j.card.last&&a.date===r.date&&a.business===r.business&&a.total===r.total)))throw Error('인트라넷에 같은 거래 후보가 있습니다.');
        for(const row of j.rows){
          const index=await act('add');const fields={index,date:row.date};
          await waitFor(()=>act('rowReady',fields),v=>!v&&'추가한 청구 행이 열리지 않았습니다.');
          for(const op of ['calendar','year','month','day'])await act(op,fields);
          await act('fill',{...fields,row,last:j.card.last});
          await waitFor(()=>act('readDraft',fields),actual=>{
            const differences=rowDifferences(row,actual,j.card,user.claimant);
            if(!differences.length)return '';
            return row.date+' 영수증의 입력값을 확인해 주세요. 확인이 필요한 항목은 '+differences.join(', ')+'입니다.';
          });
        }
        const inspect=await openBudget(j,'verify');
        if(JSON.stringify(await inspect('snapshot'))!==JSON.stringify(live))throw Error('청구 내역이 변경되었습니다. 다시 확인해 주세요.');
        if(j.rows.some(r=>period(r.date)!=='eligible'))throw Error('청구 기간이 지났습니다.');
        j.before=live;j.attempted=true;j.status='verifying';write('job',j);
        await act('save');
      }
      // Reopen in a separate view. A lost response never triggers a second save.
      const deadline=Date.now()+20000;
      do{
        const inspect=await openBudget(j,'verify');
        const check=reconcile(j.before,await inspect('snapshot'),j.rows,j.card,user.claimant);
        if(check.state==='done'){await remote('/device/unlock',lock);acquired=false;j.status='done';j.error=null;delete j.before;write('job',j);return;}
        await pause(750);
      }while(Date.now()<deadline);
      throw Error('저장 결과를 확정할 수 없습니다. 인트라넷 등록 내역을 확인해 주세요.');
    }catch(e){if(acquired&&!j.attempted){try{await remote('/device/unlock',lock);}catch{}}j.status=e.code==='AUTH'?'reauth':j.attempted?'uncertain':'failed';j.error={message:e.message};write('job',j);}
  }
  const start=j=>{if(!running)running=run(j).finally(()=>{running=null;});return j;};
  return async function api(path,body,method){
    if(path==='/config')return remote(path);
    if(path==='/device/approval'&&user)return remote(path,{});
    if(path==='/login')return {user:await authenticate(body)};
    if(path==='/session'){
      if(!known)throw failAuth();
      if(!user)await authenticate(null);
      const job=read('job');return {user,jobs:job?[job]:[]};
    }
    if(!user)throw failAuth();
    if(path==='/connection')return {user:await authenticate(null)};
    const job=read('job'),pending=job&&!['done','cancelled'].includes(job.status);
    if(path==='/card'||path==='/reset'){
      if(pending)throw Error('진행 중인 등록 결과를 먼저 확인해 주세요.');
      if(path==='/card'){
        if(![body.first,body.last].every(s=>/^\d{4}$/.test(s)))throw Error('카드 앞·뒤 네 자리를 확인해 주세요.');
        user.card={owner:user.owner,...body};write('card',user.card);
      }else{
        write('completed',[]);
        write('job',null);
        user.epoch++;
        write('epoch',user.epoch);
      }
      write('plan',null);return {user};
    }
    if(path==='/plans'){
      if(pending||!user.card||body.epoch!==user.epoch)throw Error('진행 중인 작업을 확인해 주세요.');
      const results=[],history=read('completed')||[];
      for(const raw of body.rows){
        const row=normalize(raw);
        if(!categories[row.category])throw Error('계정항목을 확인해 주세요.');
        results.push({...row,...classify(row,user.card,[...history,...results]),owner:user.owner,last:user.card.last});
      }
      const plan={id:crypto.randomUUID(),results,epoch:user.epoch,batchId:body.batchId};write('plan',plan);return plan;
    }
    if(path==='/jobs'){
      if(job?.planId===body.planId)return job;
      if(pending)throw Error('이전 등록 결과를 먼저 확인해 주세요.');
      const p=read('plan');if(!p||p.id!==body.planId||p.epoch!==user.epoch)throw Error('영수증 목록을 다시 확인해 주세요.');
      const rows=p.results.filter(r=>r.status==='eligible');
      if(!rows.length||new Set(rows.map(r=>r.date.slice(0,7))).size!==1)throw Error('등록할 사용월을 확인해 주세요.');
      const next={id:crypto.randomUUID(),planId:p.id,epoch:p.epoch,batchId:p.batchId,card:user.card,rows,month:rows[0].date.slice(0,7),receiptIds:rows.map(r=>r.id),status:'queued'};
      write('job',next);return start(next);
    }
    if(!job||!path.startsWith('/jobs/'+job.id))throw Error('등록 작업을 찾을 수 없습니다.');
    const op=path.split('/')[3];
    if(op==='cancel-unsent'){
      if(running||job.attempted)throw Error('등록 결과를 먼저 확인해 주세요.');
      await remote('/device/unlock',{month:job.month,job:job.id});write('job',null);return {cancelled:true};
    }
    if(op==='notice'){
      if(job.status!=='done'||job.notified)return {show:false};
      const saved=(read('completed')||[]).filter(r=>period(r.date)!=='expired');write('completed',[...saved,...job.rows.filter(r=>!saved.some(s=>s.id===r.id))]);
      job.notified=true;write('job',job);void call('notify',{job:job.id}).catch(()=>{});return {show:true};
    }
    if(op==='retry'&&job.status!=='done'){job.status='queued';write('job',job);}
    if(['queued','verifying'].includes(job.status))start(job);
    return job;
  };
}
