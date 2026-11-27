// Fetch public runtime files before receiving the first photo. Use only verified local blobs for inference.
const registry='https://cdn.jsdelivr.net/npm/';
const ort=registry+'onnxruntime-web@1.24.3/dist/ort-wasm-simd-threaded.jsep.';
const models='https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/';
const files=[
  ['worker',registry+'@paddleocr/paddleocr-js@0.4.2/dist/assets/worker-entry-C9UNuyOJ.js','477db3f009c118823a5f9ebe15f1e96c1c464165715ba28a9884290f61addf52','text/javascript'],
  ['mjs',ort+'mjs','9a99acd12acc495184c9ea4d458ac9424f8180aacfbc7b8371ed64f9351e4a81','text/javascript'],
  ['wasm',ort+'wasm','2e0a3d0e3f6b7c13ecfaba38c13691fd19c9ed470e72f9d7d8416ca59ab6dbcd','application/wasm'],
  ['det',models+'PP-OCRv5_mobile_det_onnx_infer.tar','781056046c9ed77a15c94681605db6a0f62317c2e9cce6931c71da2478d4bc30','application/octet-stream'],
  ['rec',models+'korean_PP-OCRv5_mobile_rec_onnx_infer.tar','568ed8b43a260adc9f484d92105e425ea8cddf8ce16940c177bc12864cfb0eb0','application/octet-stream']
];
try {
  const urls={};
  for(const [key,url,expected,type] of files) {
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    if(!response.ok)throw Error();
    const bytes=await response.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==expected)throw Error();
    urls[key]=URL.createObjectURL(new Blob([bytes],{type}));
  }
  await import(urls.worker);
  self.postMessage({kind:'runtime-ready',urls});
}catch{self.postMessage({kind:'runtime-failed'});}
