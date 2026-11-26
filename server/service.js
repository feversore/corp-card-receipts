import {randomBytes,randomUUID} from 'node:crypto';
import {hash} from './store.js';
import {fail,AppError,publicError} from './errors.js';
import {normalize,readable,classify,countsMatch,period,koreaDay,reconcile,categories,sum} from '../dist/rules.js';
const active=j=>j.status!=='done'&&j.status!=='cancelled';
const uid=()=>randomUUID();
export class Service {
  constructor(store,intranet,{clock=()=>new Date()}={}){this.store=store;this.intranet=intranet;this.clock=clock;this.tail=Promise.resolve();}
  serial(fn){const p=this.tail.then(fn);this.tail=p.catch(()=>{});return p;}
  user(owner){const u=this.store.get('user',owner);if(!u)fail('AUTH','인트라넷에 다시 로그인해 주세요.',401);return u;}
  safeUser(u){return {owner:u.id,login:u.login,card:u.card,epoch:u.epoch,connected:u.connected,verifiedAt:u.verifiedAt};}
  async login(login,password,subject='',expectedOwner=''){
    if(typeof login!=='string'||!login.trim()||login.length>100||typeof password!=='string'||!password||password.length>256)fail('LOGIN','아이디 또는 비밀번호를 확인해 주세요.',400);
    return this.serial(async()=>{
      const result=await this.intranet.login({login:login.trim(),password});
      const owner=hash(result.identity);if(expectedOwner&&owner!==expectedOwner)fail('OWNER','작업을 시작한 본인 계정으로 로그인해 주세요.',403);
      const old=this.store.get('user',owner);
      const u={...old,id:owner,login:login.trim(),identity:result.identity,claimant:result.claimant,password,browserState:result.state,card:old?.card||null,epoch:old?.epoch||0,connected:true,verifiedAt:this.clock().toISOString()};
      const token=randomBytes(32).toString('base64url');
      this.store.tx(()=>{this.store.put('user',owner,owner,u);this.store.put('session',hash(token),owner,{owner,subject,expires:Date.now()+30*86400000});});
      return {token,user:this.safeUser(u)};
    });
  }
  session(token,subject=''){const s=token&&this.store.get('session',hash(token));if(!s||s.subject!==subject||s.expires<Date.now())fail('AUTH','인트라넷에 다시 로그인해 주세요.',401);return this.user(s.owner);}
  async connection(owner){return this.serial(async()=>{const u=this.user(owner);try{const result=await this.intranet.connect(u);await result.close();u.browserState=result.state;u.connected=true;u.verifiedAt=this.clock().toISOString();}catch(e){u.connected=false;this.store.put('user',owner,owner,u);throw e;}this.store.put('user',owner,owner,u);return this.safeUser(u);});}
  card(owner,first,last){return this.store.tx(()=>{if(![first,last].every(x=>typeof x==='string'&&/^\d{4}$/.test(x)))fail('CARD','앞·뒤 네 자리를 숫자로 입력해 주세요.',400);const u=this.user(owner);u.card={owner,first,last};this.store.put('user',owner,owner,u);for(const p of this.store.all('plan',owner))this.store.remove('plan',p.id);return this.safeUser(u);});}
  reset(owner){return this.store.tx(()=>{const u=this.user(owner);u.epoch++;this.store.put('user',owner,owner,u);for(const p of this.store.all('plan',owner))this.store.remove('plan',p.id);for(const r of this.store.all('receipt',owner))if(!r.jobId)this.store.remove('receipt',`${owner}:${r.id}`);return this.safeUser(u);});}
  plan(owner,{batchId,epoch,rows}){return this.store.tx(()=>{
    const u=this.user(owner);if(!u.card)fail('CARD','법인카드를 먼저 등록해 주세요.');if(epoch!==u.epoch)fail('STALE','사진 목록이 초기화되었습니다.');
    if(typeof batchId!=='string'||batchId.length>100||!Array.isArray(rows)||!rows.length||rows.length>100||new Set(rows.map(r=>r.id)).size!==rows.length)fail('COUNT','사진 목록을 다시 확인해 주세요.',400);
    const prior=this.store.all('receipt',owner),results=[],records=prior.filter(r=>r.jobId||r.batchId!==batchId);
    for(const raw of rows){const r=normalize(raw);if(!/^[\w-]{1,100}$/.test(r.id)||!Object.hasOwn(categories,r.category)||!/^([a-f0-9]{64})$/.test(r.hash))fail('INPUT','사진 정보를 확인할 수 없습니다.',400);
      const old=prior.find(x=>x.id===r.id&&x.jobId);const check=old?{status:'excluded',reason:'이미 접수한 영수증입니다.',match:old.id}:classify(r,u.card,records,koreaDay(this.clock()));
      const item={...r,...check,owner,last:u.card.last,batchId,epoch};results.push(item);
      if(readable(r)&&!old){records.push(item);this.store.put('receipt',`${owner}:${r.id}`,owner,item);}
    }
    // Removed/unreadable images must not leave stale duplicate reservations.
    for(const r of prior)if(r.batchId===batchId&&!r.jobId&&!results.some(x=>x.id===r.id&&readable(x)))this.store.remove('receipt',`${owner}:${r.id}`);
    if(!countsMatch(rows.length,results))fail('COUNT','인식 결과의 개수가 맞지 않습니다.');
    const plan={id:uid(),owner,batchId,epoch,card:u.card,results,created:this.clock().toISOString()};
    for(const p of this.store.all('plan',owner))if(p.batchId===batchId)this.store.remove('plan',p.id);
    this.store.put('plan',plan.id,owner,plan);return plan;
  });}
  accept(owner,planId){return this.store.tx(()=>{
    const existing=this.store.all('job',owner).find(j=>j.planId===planId);if(existing)return this.publicJob(existing);
    const p=this.store.get('plan',planId),u=this.user(owner);if(!p||p.owner!==owner||p.epoch!==u.epoch)fail('STALE','사진을 업로드해 목록을 다시 확인해 주세요.');
    if(JSON.stringify(p.card)!==JSON.stringify(u.card))fail('CARD_CHANGED','카드가 변경되었습니다. 사진을 다시 업로드해 주세요.');
    const prior=this.store.all('receipt',owner),targets=p.results.filter(r=>r.status==='eligible');if(!targets.length)fail('EMPTY','등록할 영수증이 없습니다.');
    const unresolved=this.store.all('job',owner).find(active);if(unresolved)fail('UNRESOLVED','이전 등록 작업의 결과를 먼저 확인해 주세요.');
    for(const r of targets){if(prior.find(x=>x.id===r.id)?.jobId)fail('DUPLICATE','이미 접수한 영수증입니다.');const c=classify(r,p.card,prior.filter(x=>x.id!==r.id),koreaDay(this.clock()));if(c.status!=='eligible')fail('CHANGED',c.reason||'등록 대상이 변경되었습니다.');}
    const months=[...new Set(targets.map(r=>r.date.slice(0,7)))];if(months.length!==1)fail('PERIOD','등록할 사용월을 확인해 주세요.');
    const job={id:uid(),owner,planId,batchId:p.batchId,epoch:p.epoch,card:p.card,rows:targets,month:months[0],status:'queued',created:this.clock().toISOString(),attempts:[],matched:[],notified:false};
    this.store.put('job',job.id,owner,job);for(const r of targets)this.store.put('receipt',`${owner}:${r.id}`,owner,{...r,jobId:job.id,status:'processing'});
    return this.publicJob(job);
  });}
  publicJob(j){return {id:j.id,batchId:j.batchId,epoch:j.epoch,status:j.status,error:j.error||null,receiptIds:j.rows.map(r=>r.id),finished:j.finished||null};}
  jobs(owner){return this.store.all('job',owner).map(j=>this.publicJob(j));}
  job(owner,id){const j=this.store.get('job',id);if(!j||j.owner!==owner)fail('NOT_FOUND','등록 작업을 찾을 수 없습니다.',404);return j;}
  retry(owner,id){return this.store.tx(()=>{const j=this.job(owner,id);if(j.status==='done')return this.publicJob(j);j.status='queued';j.error=null;this.saveJob(j);return this.publicJob(j);});}
  notice(owner,id){return this.store.tx(()=>{const j=this.job(owner,id);const show=j.status==='done'&&!j.notified;if(show){j.notified=true;this.saveJob(j);}return {show};});}
  async cancelUnsent(owner,id){return this.serial(()=>this.store.tx(()=>{const j=this.job(owner,id);if(j.status==='done')return {cancelled:false};if(j.attempts.length||['running','verifying'].includes(j.status))return {cancelled:false};j.status='cancelled';this.saveJob(j);for(const r of j.rows){const saved=this.store.get('receipt',owner+':'+r.id);if(saved?.jobId===j.id){delete saved.jobId;saved.status='eligible';this.store.put('receipt',owner+':'+r.id,owner,saved);}}return {cancelled:true};}));}
  saveJob(j){this.store.put('job',j.id,j.owner,j);}
  finish(j){j.status='done';j.error=null;j.finished=this.clock().toISOString();this.store.tx(()=>{this.saveJob(j);for(const r of j.rows)this.store.put('receipt',`${j.owner}:${r.id}`,j.owner,{...r,status:'done',jobId:j.id,finished:j.finished});});}
  async run(id){return this.serial(async()=>{
    const j=this.store.get('job',id);if(!j||!['queued','running','verifying'].includes(j.status))return;
    let connection;try{
      j.status='running';this.saveJob(j);const u=this.user(j.owner);connection=await this.intranet.connect(u);
      u.connected=true;u.verifiedAt=this.clock().toISOString();u.browserState=connection.state;this.store.put('user',u.id,u.id,u);
      const doc=await connection.document(j.month);let live=await doc.snapshot();
      if(j.before&&!j.attempts.length){delete j.before;this.saveJob(j);}
      if(j.before){
        const result=reconcile(j.before,live,j.rows,j.card,u.claimant);j.lastObserved=live;this.saveJob(j);
        if(result.state==='done'){this.finish(j);return;}
        if(result.state==='uncertain')fail('UNCERTAIN','인트라넷에서 등록 내역을 확인해 주세요.');
        j.matched=result.matched;
        // A lost save may still commit later. Absence alone never authorizes a second save.
        const attempt=j.attempts.at(-1);if(attempt?.outcome!=='settled')fail('UNCERTAIN','인트라넷 저장 결과를 확인하고 있습니다.');
        if(!(await doc.isSettled(attempt)))fail('UNCERTAIN','인트라넷 저장 결과를 확인하고 있습니다.');
      }else{
        // Existing same-field claims cannot be attributed safely without approval IDs.
        if(live.rows.some(a=>j.rows.some(r=>a.claimant===u.claimant&&a.last===j.card.last&&a.date===r.date&&a.business===r.business&&a.total===r.total)))fail('EXISTING','인트라넷에 같은 거래 후보가 있습니다. 등록 내역을 확인해 주세요.');
        j.before=live;this.saveJob(j);
      }
      const remaining=j.rows.filter(r=>!j.matched.some(m=>m.id===r.id));
      if(remaining.some(r=>period(r.date,koreaDay(this.clock()))!=='eligible'))fail('PERIOD','해당 사용월의 등록 기간이 아닙니다.');
      await doc.prepare(remaining,j.card,u.claimant);
      const fresh=await doc.persistedSnapshot();if(JSON.stringify(fresh)!==JSON.stringify(live))fail('CONCURRENT','인트라넷 내역이 변경되었습니다. 다시 확인해 주세요.');
      if(remaining.some(r=>period(r.date,koreaDay(this.clock()))!=='eligible'))fail('PERIOD','해당 사용월의 등록 기간이 아닙니다.');
      const attempt={id:uid(),started:this.clock().toISOString(),ids:remaining.map(r=>r.id),outcome:'unknown'};
      j.attempts.push(attempt);j.status='verifying';this.saveJob(j); // persisted BEFORE the only Save click
      const result=await doc.save();if(result?.settled){attempt.outcome='settled';attempt.marker=result.marker;this.saveJob(j);}
      live=await doc.reload();j.lastObserved=live;const check=reconcile(j.before,live,j.rows,j.card,u.claimant);
      if(check.state==='done'){this.finish(j);return;}
      fail('UNCERTAIN','인트라넷 저장 결과를 확인하고 있습니다.');
    }catch(e){if(!j.attempts.length)delete j.before;j.status=e.code==='AUTH'?'reauth':j.attempts.some(a=>a.outcome==='unknown')||e.code==='UNCERTAIN'?'uncertain':'failed';j.error=publicError(e);this.saveJob(j);if(e.code==='AUTH'){const u=this.user(j.owner);u.connected=false;this.store.put('user',u.id,u.id,u);}}
    finally{if(connection)await connection.close();}
  });}
  async tick(){const j=this.store.all('job').find(j=>['queued','running','verifying'].includes(j.status));if(j)await this.run(j.id);}
}
