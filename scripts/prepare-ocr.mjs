import {createRequire} from 'node:module';
import {copyFile,mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const require=createRequire(import.meta.url);
const root=name=>dirname(require.resolve(name+'/package.json'));
const out=new URL('../dist/ocr-assets/',import.meta.url);
await mkdir(out,{recursive:true});
const files=[
 ['tesseract.js','dist/tesseract.esm.min.js'],['tesseract.js','dist/worker.min.js'],
 ['tesseract.js','dist/worker.min.js.LICENSE.txt'],['tesseract.js','dist/tesseract.min.js.LICENSE.txt'],
 ['tesseract.js','LICENSE.md'],['tesseract.js-core','LICENSE'],
 ['tesseract.js-core','tesseract-core-lstm.js'],['tesseract.js-core','tesseract-core-lstm.wasm']
];
for(const [pkg,file] of files) await copyFile(join(root(pkg),file),new URL(file.split('/').at(-1),out));
let localModel=false;
try {
  await copyFile(join(root('@tesseract.js-data/kor'),'4.0.0_best_int/kor.traineddata.gz'),new URL('kor.traineddata.gz',out));
  localModel=true;
} catch(e) {
  if(!['MODULE_NOT_FOUND','ENOENT'].includes(e.code)) throw e;
  console.info('Korean language data will be downloaded on first photo recognition.');
}

await writeFile(new URL('model-location.js',out),'export const localModel = '+localModel+';\n');
