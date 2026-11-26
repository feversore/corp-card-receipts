import {parseReceipt} from './parse.js';

const assets=new URL('./ocr-assets/',import.meta.url);
const fields=['merchant','date','business','first','total','net','vat','approval','approvedAt','paidAt'];
const hasValue=v=>v!=null && v!=='';

// Read values from the whole page. Uncertain words elsewhere on a line should
// trigger review, without erasing every readable field on that line.
export function extractFields(data) {
  const lines=(data.blocks||[]).flatMap(b=>b.paragraphs||[]).flatMap(p=>p.lines||[]);
  const trusted=lines.filter(l=>l.confidence>=80 && l.words?.length && l.words.every(w=>w.confidence>=75)).map(l=>l.text);
  for(const l of lines.filter(l=>/^카\s*드\s*(?:번\s*호|No\.?)/i.test(l.text.trim()))) {
    const prefix=[];
    for(const word of l.words||[]) {
      if(word.confidence<75) break;
      prefix.push(word.text);
    }
    trusted.push(prefix.join(''));
  }
  const secure=parseReceipt(trusted.join('\n'));
  const row=parseReceipt(data.text || lines.map(l=>l.text).join('\n'),data.confidence);
  // A guessed card prefix could exclude the user's card. Only use a reliable prefix.
  row.first=secure.first && (!row.first || row.first===secure.first)?secure.first:'';
  if(fields.some(k=>hasValue(row[k]) && row[k]!==secure[k])) row.manualReview=true;
  if(row.manualReview) row.approval='';
  return row;
}

async function photoBytes(photo) {
  const url=URL.createObjectURL(photo);
  const canvas=document.createElement('canvas');
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const longest=Math.max(image.naturalWidth,image.naturalHeight);
    if(longest>=900 && longest<=2400 && ['image/jpeg','image/png'].includes(photo.type)) {
      return new Uint8Array(await photo.arrayBuffer());
    }
    const target=longest<900?Math.min(2*longest,1500):Math.min(longest,2400);
    const scale=target/longest;
    canvas.width=Math.round(image.naturalWidth*scale);
    canvas.height=Math.round(image.naturalHeight*scale);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!png) throw Error('image');
    return new Uint8Array(await png.arrayBuffer());
  } catch {
    // Let Leptonica try formats the browser cannot draw.
    return new Uint8Array(await photo.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
    canvas.width=canvas.height=0;
  }
}

export async function recognizeReceipt(photo) {
  let worker,timer,closed=false,stage='engine',rejectWorker;
  const failure=new Promise((_,reject)=>{rejectWorker=reject;timer=setTimeout(()=>reject(Error('timeout')),90000);});
  async function read() {
    const {default:Tesseract}=await import('./ocr-assets/tesseract.esm.min.js');
    worker=await Tesseract.createWorker('kor',1,{
      workerPath:new URL('worker.min.js',assets).href,workerBlobURL:false,
      corePath:new URL('tesseract-core-lstm.js',assets).href,langPath:assets.href,
      cacheMethod:'none',errorHandler:()=>rejectWorker(Error(stage))
    });
    if(closed) {await worker.terminate();return;}
    stage='photo';
    const bytes=await photoBytes(photo);
    const output={text:true,blocks:true};
    const first=extractFields((await worker.recognize(bytes,{},output)).data);
    if([first.total,first.date,first.merchant].every(hasValue)) return first;
    // Sparse text layout can recover separated columns on till and card slips.
    await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SPARSE_TEXT});
    const second=extractFields((await worker.recognize(bytes,{},output)).data);
    for(const key of fields) {
      if(!hasValue(first[key]) && hasValue(second[key])) {
        first[key]=second[key];first.manualReview=true;
      } else if(hasValue(second[key]) && first[key]!==second[key]) {
        first[key]=['net','vat','total'].includes(key)?null:'';
        first.manualReview=true;
      }
    }
    first.cancelled ||= second.cancelled;
    if(first.manualReview) first.approval='';
    return first;
  }
  try {return await Promise.race([read(),failure]);}
  catch(error) {throw Error(error.message==='timeout'?'timeout':stage);}
  finally {closed=true;clearTimeout(timer);if(worker)await worker.terminate();}
}
