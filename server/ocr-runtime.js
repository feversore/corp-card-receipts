// Public, version-pinned model and runtime files. Only these fixed GETs leave Sites.
const npm = 'https://cdn.jsdelivr.net/npm/';
const models = 'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/';
const ort = npm + 'onnxruntime-web@1.24.3/dist/';
const runtimeFiles = new Map([
  ['paddle-worker.js', [npm+'@paddleocr/paddleocr-js@0.4.2/dist/assets/worker-entry-C9UNuyOJ.js','477db3f009c118823a5f9ebe15f1e96c1c464165715ba28a9884290f61addf52']],
  ['det.tar', [models+'PP-OCRv5_mobile_det_onnx_infer.tar','781056046c9ed77a15c94681605db6a0f62317c2e9cce6931c71da2478d4bc30']],
  ['korean.tar', [models+'korean_PP-OCRv5_mobile_rec_onnx_infer.tar','568ed8b43a260adc9f484d92105e425ea8cddf8ce16940c177bc12864cfb0eb0']],
  ['ort-wasm-simd-threaded.jsep.mjs', [ort+'ort-wasm-simd-threaded.jsep.mjs','9a99acd12acc495184c9ea4d458ac9424f8180aacfbc7b8371ed64f9351e4a81']],
  ['ort-wasm-simd-threaded.jsep.wasm', [ort+'ort-wasm-simd-threaded.jsep.wasm','2e0a3d0e3f6b7c13ecfaba38c13691fd19c9ed470e72f9d7d8416ca59ab6dbcd']],
  ['tesseract.esm.min.js',[npm+'tesseract.js@7.0.0/dist/tesseract.esm.min.js','64871d76c75609fd5413b88a8171e2ef40deedd77d5875ba23df104b2d05eb29']],
  ['worker.min.js',[npm+'tesseract.js@7.0.0/dist/worker.min.js','576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d']],
  ['tesseract-core-lstm.js',[npm+'tesseract.js-core@7.0.0/tesseract-core-lstm.js','6510efc4e8b45c5465df30679b9911ffe0071cd2ee982fa064e6f5136ef2de85']],
  ['tesseract-core-lstm.wasm',[npm+'tesseract.js-core@7.0.0/tesseract-core-lstm.wasm','66b17df6e20c5329a17ffa9c202a47eaa3e32500b253d4c7f38e7f2bc01457c3']],
  ['kor.traineddata.gz',[npm+'@tesseract.js-data/kor@1.0.0/4.0.0_best_int/kor.traineddata.gz','78c21276ab14c9bb734d83be1055d9fe5469a4e7e977c51ad385be5737e61126']]
]);

export async function ocrRuntime(request, load=fetch) {
  const url=new URL(request.url);
  const name=url.pathname.slice('/ocr-runtime/v1/'.length);
  const entry=runtimeFiles.get(name);
  if (!entry || url.search) return new Response(null,{status:404});
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const type = name.endsWith('js')?'text/javascript':name.endsWith('.wasm')?'application/wasm':'application/octet-stream';
  // The pinned OpenCV worker generates JS bindings for WASM. Keep this permission
  // on that worker alone and restrict its network access to immutable assets.
  const scripts=name==='paddle-worker.js'?"'unsafe-eval'":"'wasm-unsafe-eval'";
  const headers={'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=31536000, immutable',
    'Content-Security-Policy':"default-src 'none'; script-src "+url.origin+"/ocr-runtime/v1/ "+scripts+"; connect-src data: "+url.origin+"/ocr-runtime/v1/; worker-src 'none'"};
  if (request.method==='HEAD') return new Response(null,{headers});
  try {
    const cache=globalThis.caches?.default;
    const cached=await cache?.match(url.href);
    if (cached) return cached;
    const upstream=await load(entry[0],{redirect:'error'});
    if (!upstream.ok) throw Error();
    const data=await upstream.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)), b=>b.toString(16).padStart(2,'0')).join('');
    if (digest!==entry[1]) throw Error();
    const response=new Response(data,{headers});
    if(cache) await cache.put(url.href,response.clone()).catch(()=>{});
    return response;
  } catch { return new Response('판독 모델을 불러오지 못했습니다.',{status:502,headers:{'Cache-Control':'no-store'}}); }
}
