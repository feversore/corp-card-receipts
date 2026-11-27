const name='corp-card-receipts.v2';
const fresh=(owner,epoch=0)=>({owner,epoch,batchId:crypto.randomUUID(),revision:0,photos:[],plan:null,job:null,lastCategory:'lunch'});
export class Local {
  constructor(dbName=name,{keepUnreadable=false}={}){this.name=dbName;this.keepUnreadable=keepUnreadable;this.channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel(dbName):null;}
  async db(){if(this.database)return this.database;this.database=await new Promise((resolve,reject)=>{const r=indexedDB.open(this.name,1);r.onupgradeneeded=()=>r.result.createObjectStore('batches',{keyPath:'owner'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return this.database;}
  async read(owner){const db=await this.db();return new Promise((resolve,reject)=>{const r=db.transaction('batches').objectStore('batches').get(owner);r.onsuccess=()=>resolve(r.result||fresh(owner));r.onerror=()=>reject(r.error);});}
  async change(owner,fn){const db=await this.db();return new Promise((resolve,reject)=>{const tx=db.transaction('batches','readwrite'),s=tx.objectStore('batches'),request=s.get(owner);let result,error;request.onsuccess=()=>{try{result=fn(request.result||fresh(owner));s.put(result);}catch(e){error=e;tx.abort();}};tx.oncomplete=()=>{this.channel?.postMessage({owner});resolve(result);};tx.onabort=()=>reject(error||tx.error);tx.onerror=()=>reject(tx.error);});}
  sync(owner,epoch){
    return this.change(owner,s=>{
      if(s.epoch!==epoch)return fresh(owner,epoch);
      if(!s.job&&s.plan&&s.photos.some(p=>p.result&&!['openai','azure'].includes(p.recognitionProvider))){
        s.plan=null;
        s.revision++;
      }
      return s;
    });
  }
  add(owner,epoch,photos,category){return this.change(owner,s=>{if(s.epoch!==epoch)throw Error('사진 목록이 초기화되었습니다.');const hashes=new Set(s.photos.map(p=>p.hash));for(const p of photos)if(!hashes.has(p.hash)){s.photos.push({...p,category});hashes.add(p.hash);}s.lastCategory=category;s.revision++;s.plan=null;return s;});}
  remove(owner,id){return this.change(owner,s=>{s.photos=s.photos.filter(p=>p.id!==id);s.revision++;s.plan=null;return s;});}
  analysis(owner,snapshot,byPhoto,plan,provider){
    return this.change(owner,s=>{
      if(s.epoch!==snapshot.epoch||s.revision!==snapshot.revision||s.batchId!==snapshot.batchId)throw Error('사진 목록이 변경되었습니다. 다시 업로드해 주세요.');
      const results=new Map(plan.results.map(r=>[r.id,r]));
      s.photos=s.photos.flatMap(photo=>{
        const receipts=byPhoto.get(photo.id).filter(r=>results.get(r.id).status!=='unreadable');
        return receipts.length?[{...photo,result:null,receipts,recognitionProvider:provider}]:this.keepUnreadable?[{...photo,result:null,receipts:null,recognitionProvider:null}]:[];
      });
      s.plan=plan;
      return s;
    });
  }
  job(owner,job){return this.change(owner,s=>{if(!job||(job.epoch===s.epoch&&job.batchId===s.batchId))s.job=job;return s;});}
  complete(owner,job){return this.change(owner,s=>{const done=new Set(job.receiptIds);s.photos=s.photos.flatMap(p=>{
    if(!p.receipts)return done.has(p.id)?[]:[p];
    const receipts=p.receipts.filter(r=>!done.has(r.id));
    return receipts.length?[{...p,receipts}]:[];
  });s.plan=null;s.job=null;s.batchId=crypto.randomUUID();s.revision++;return s;});}
  reset(owner,epoch){return this.change(owner,()=>fresh(owner,epoch));}
}
export async function photo(file){if(file.size>25*1024*1024)throw Error('25MB 이하의 영수증 이미지를 선택해 주세요.');const bytes=await file.arrayBuffer();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');return {id:crypto.randomUUID(),hash,blob:file,created:new Date().toISOString()};}
