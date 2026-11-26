import {parseReceipt} from './parse.js';
const assets=new URL('./ocr-assets/',import.meta.url);
const languageHost='https://cdn.jsdelivr.net/npm/@tesseract.js-data/kor@1.0.0/4.0.0_best_int';
export async function recognizeReceipt(photo) {
  const [{default:Tesseract},{localModel}]=await Promise.all([
    import('./ocr-assets/tesseract.esm.min.js'),import('./ocr-assets/model-location.js')
  ]);
  let worker, timer, finished=false, fail;
  const failure=new Promise((_,reject)=>{fail=reject;timer=setTimeout(()=>reject(Error('인식 시간 초과')),90000);});
  async function read() {
    worker=await Tesseract.createWorker('kor',1,{
      workerPath:new URL('worker.min.js',assets).href,workerBlobURL:false,
      corePath:new URL('tesseract-core-lstm.js',assets).href,langPath:localModel?assets.href:languageHost,
      cachePath:'corp-card-kor-1',errorHandler:reason=>fail(Error(String(reason)))
    });
    if(finished){await worker.terminate();return;}
    const {data}=await worker.recognize(new Uint8Array(await photo.arrayBuffer()),{}, {text:true,blocks:true});
    const lines=(data.blocks||[]).flatMap(b=>b.paragraphs||[]).flatMap(p=>p.lines||[]);
    const clear=lines.filter(l=>l.confidence>=80 && l.words?.every(w=>w.confidence>=75));
    // Masked middle/end digits may have very low confidence. Only the label and
    // leading four digits have to be reliable. Never skip an uncertain leading token.
    const cardLines=lines.filter(l=>/^카드\s*(번호|No\.?)/i.test(l.text.trim())).map(l=>{
      const reliable=[];
      for(const word of l.words||[]){
        if(word.confidence<75) break;
        reliable.push(word.text);
      }
      return reliable.join('');
    });
    const text=[...clear.map(l=>l.text),...cardLines].join('\n');
    return parseReceipt(text,data.confidence);
  }
  try {return await Promise.race([read(),failure]);}
  finally {finished=true;clearTimeout(timer);if(worker)await worker.terminate();}
}
