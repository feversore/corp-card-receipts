// Both engines consume the same decoded image, at the same resolution.
const assets=new URL('./ocr-assets/',import.meta.url);
const asset=name=>new URL(name,assets).href;

export async function openTesseract() {
  const {default:Tesseract}=await import(asset('tesseract.esm.min.js'));
  let failed;
  const failure=new Promise((_,reject)=>{failed=reject;});
  const creation=Tesseract.createWorker('kor',1,{
    workerPath:asset('worker.min.js'),workerBlobURL:false,corePath:asset('tesseract-core-lstm.js'),langPath:assets.href,
    errorHandler:()=>failed(Error('Tesseract.js 실행에 실패했습니다.'))
  });
  async function bounded(operation) {
    let timer;
    try{
      return await Promise.race([operation,failure,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('판독 시간이 초과되었습니다.')),180000);
      })]);
    }finally{clearTimeout(timer);}
  }
  let worker;
  try{worker=await bounded(creation);}catch(e){creation.then(w=>w.terminate(),()=>{});throw e;}
  return {
    async lines(canvas) {
      const {data}=await bounded(worker.recognize(canvas,{},{blocks:true,text:true}));
      return (data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.map(l=>({text:l.text.trim(),...l.bbox}))));
    },
    close:()=>worker.terminate()
  };
}

export async function openPaddle() {
  // Public worker distributed with @paddleocr/paddleocr-js 0.4.2. Its bundled ORT is 1.24.3.
  const worker=new Worker(new URL('./paddle-compare-worker.js',import.meta.url),{type:'module'});
  let sequence=0;
  function call(type,payload,transfer=[]) {
    const requestId=++sequence;
    return new Promise((resolve,reject)=>{
      const finish=(fn,value)=>{clearTimeout(timer);worker.onmessage=null;worker.onerror=null;fn(value);};
      const timer=setTimeout(()=>{worker.terminate();finish(reject,Error('판독 시간이 초과되었습니다.'));},180000);
      worker.onerror=()=>finish(reject,Error('PaddleOCR 실행에 실패했습니다.'));
      worker.onmessage=({data})=>{
        if(data.kind!=='worker-transport-response'||data.requestId!==requestId)return;
        if(data.status==='success')finish(resolve,data.payload);
        else finish(reject,Error(data.error?.message||'PaddleOCR 판독에 실패했습니다.'));
      };
      worker.postMessage({kind:'worker-transport-request',requestId,type,payload},transfer);
    });
  }
  try {
    const urls=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('모델 다운로드 시간이 초과되었습니다.')),180000);
      worker.onerror=()=>{clearTimeout(timer);reject(Error('PaddleOCR 모델을 불러오지 못했습니다.'));};
      worker.onmessage=({data})=>{
        clearTimeout(timer);
        if(data.kind==='runtime-ready')resolve(data.urls);
        else reject(Error('모델 다운로드 또는 무결성 확인에 실패했습니다.'));
      };
    });
    await call('init',{options:{
      pipelineConfig:{pipelineName:'OCR',warnings:[],runtimeDefaults:{text_det_limit_side_len:1536,text_det_limit_type:'max',
        text_det_max_side_limit:3000,text_det_thresh:0.3,text_det_box_thresh:0.6,text_det_unclip_ratio:2,text_rec_score_thresh:0},
        assets:{det:{url:urls.det},rec:{url:urls.rec}},
        modelSelection:{textDetectionModelName:'PP-OCRv5_mobile_det',textRecognitionModelName:'korean_PP-OCRv5_mobile_rec'},
        pipelineBatchSize:1,textDetectionBatchSize:1,textRecognitionBatchSize:1},
      ortOptions:{backend:'wasm',wasmPaths:{mjs:urls.mjs,wasm:urls.wasm},numThreads:1,disableWasmProxy:true}
    }});
  } catch(e){worker.terminate();throw e;}
  return {
    async lines(canvas) {
      const bitmap=await createImageBitmap(canvas);
      const [result]=await call('predict',{sources:[{kind:'imageBitmap',imageBitmap:bitmap}],params:{}},[bitmap]);
      return result.items.map(({text,poly})=>{
        const xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]);
        return {text,x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};
      });
    },
    close:()=>worker.terminate()
  };
}

export async function decodeReceipt(file) {
  const url=URL.createObjectURL(file);
  try {
    const img=new Image();img.src=url;await img.decode();
    const ratio=Math.min(1,2600/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  } finally {URL.revokeObjectURL(url);}
}
