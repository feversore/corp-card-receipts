import {hash} from './store.js';
import {fail} from './errors.js';
import {parseReceipt} from '../dist/parse.js';
export function azureFields(result){
  const documents=result?.documents||[];if(documents.length!==1)return {manualReview:true};
  const doc=documents[0],f=doc.fields||{};
  // Low-confidence words are not used for identifiers or tax amounts.
  const lines=(result.pages||[]).flatMap(p=>(p.lines||[]).filter(l=>{const words=(p.words||[]).filter(w=>w.span?.offset>=l.spans?.[0]?.offset&&w.span?.offset<l.spans?.[0]?.offset+l.spans?.[0]?.length);return words.length>0&&words.every(w=>w.confidence>=.85);}).map(l=>l.content));
  const r=parseReceipt(lines.join('\n'));
  const reliable=k=>f[k]?.confidence>=.85;
  const text=k=>f[k]?.valueString;
  if(reliable('MerchantName'))r.merchant=text('MerchantName')||'';
  if(reliable('TransactionDate'))r.date=f.TransactionDate.valueDate||'';
  if(reliable('Total'))r.total=f.Total.valueCurrency?.amount??f.Total.valueNumber??null;
  if(reliable('TotalTax'))r.vat=f.TotalTax.valueCurrency?.amount??f.TotalTax.valueNumber??null;
  r.manualReview=!(reliable('MerchantName')&&reliable('TransactionDate')&&reliable('Total'));
  if(r.manualReview)r.approval='';return r;
}
export class Azure {
  constructor(store,env=process.env,fetcher=fetch){this.store=store;this.env=env;this.fetch=fetcher;const limit=Number(env.AZURE_MONTHLY_PAGE_LIMIT||450);this.limit=Number.isSafeInteger(limit)?Math.min(500,Math.max(0,limit)):0;}
  get enabled(){return this.env.EXTERNAL_RECEIPTS_ALLOWED==='true'&&this.env.AZURE_F0_CONFIRMED==='true'&&Boolean(this.env.AZURE_DOCUMENT_ENDPOINT&&this.env.AZURE_DOCUMENT_KEY);}
  endpoint(){const u=new URL(this.env.AZURE_DOCUMENT_ENDPOINT);if(u.protocol!=='https:'||!/^([a-z0-9-]+\.)?(cognitiveservices\.azure\.com|api\.cognitive\.microsoft\.com)$/.test(u.hostname)||u.username||u.password||u.port)fail('OCR_CONFIG','사진 인식 서비스 설정을 확인해 주세요.',503);return u.origin;}
  headers(){return {'Ocp-Apim-Subscription-Key':this.env.AZURE_DOCUMENT_KEY};}
  async start(owner,bytes,type){
    if(!this.enabled)fail('OCR_CONFIG','외부 사진 인식 서비스가 연결되지 않았습니다.',503);
    if(bytes.length>4*1024*1024||!['image/jpeg','image/png'].includes(type))fail('IMAGE','JPEG·PNG 이미지를 4MB 이하로 선택해 주세요.',400);
    const isPNG=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),isJPEG=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    if(type==='image/png'?!isPNG:!isJPEG)fail('IMAGE','이미지 파일을 확인해 주세요.',400);
    const id=hash(owner+':'+hash(bytes));const old=this.store.get('ocr',id);if(old&&!(old.rejected&&old.retryAfter<Date.now()))return {id,status:old.status};
    const month=new Date().toISOString().slice(0,7),endpoint=this.endpoint();
    this.store.tx(()=>{const usage=this.store.get('quota',month)||{count:0};if(usage.count>=this.limit)fail('QUOTA','이번 달 무료 인식 한도를 사용했습니다. 사진은 보관됩니다.',429);usage.count++;this.store.put('quota',month,'system',usage);this.store.put('ocr',id,owner,{id,owner,status:'starting',created:Date.now()});});
    // Reserve first. A network timeout may have been accepted; do not automatically submit twice.
    try{const response=await this.fetch(endpoint+'/documentintelligence/documentModels/prebuilt-receipt:analyze?api-version=2024-11-30&stringIndexType=utf16CodeUnit',{method:'POST',headers:{...this.headers(),'content-type':'application/json'},body:JSON.stringify({base64Source:bytes.toString('base64')}),redirect:'error',signal:AbortSignal.timeout(25000)});
      if(response.status!==202){this.store.put('ocr',id,owner,{id,owner,status:'failed',rejected:true,retryAfter:Date.now()+Math.max(60,Number(response.headers.get('retry-after'))||60)*1000,code:response.status===429?'QUOTA':'OCR_SERVICE'});return {id,status:'failed'};}
      const url=new URL(response.headers.get('operation-location'));if(url.origin!==endpoint||!url.pathname.startsWith('/documentintelligence/documentModels/prebuilt-receipt/analyzeResults/'))fail('OCR_SERVICE','사진 인식 응답을 확인할 수 없습니다.',502);
      this.store.put('ocr',id,owner,{id,owner,status:'running',url:url.href});return {id,status:'running'};
    }catch{this.store.put('ocr',id,owner,{id,owner,status:'failed',code:'OCR_UNCERTAIN'});return {id,status:'failed'};}
  }
  async result(owner,id){const job=this.store.get('ocr',id);if(!job||job.owner!==owner)fail('NOT_FOUND','인식 작업을 찾을 수 없습니다.',404);if(job.status==='done')return {id,status:'done',result:job.result};if(job.status==='failed'&&job.code==='QUOTA')fail('QUOTA','무료 AI 인식의 사용 한도에 도달했습니다. 사진은 보관됩니다. 잠시 후 다시 시도해 주세요.',429);if(job.status==='failed'||job.status==='starting')fail(job.code||'OCR_UNCERTAIN','사진 인식 서비스의 결과를 확인할 수 없습니다. 사진은 보관됩니다.',503);
    const res=await this.fetch(job.url,{headers:this.headers(),redirect:'error',signal:AbortSignal.timeout(15000)});if(!res.ok)fail('OCR_SERVICE','사진 인식 서비스를 확인할 수 없습니다.',503);const data=await res.json();if(data.status==='succeeded'){job.result=azureFields(data.analyzeResult);job.status='done';this.store.put('ocr',id,owner,job);await this.fetch(job.url,{method:'DELETE',headers:this.headers(),redirect:'error',signal:AbortSignal.timeout(10000)}).catch(()=>{});return {id,status:'done',result:job.result};}
    if(data.status==='failed'){job.status='failed';job.code='OCR_SERVICE';this.store.put('ocr',id,owner,job);fail('OCR_SERVICE','사진 인식에 실패했습니다. 사진은 보관됩니다.',503);}return {id,status:'running'};
  }
}
