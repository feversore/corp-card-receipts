import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
for(const folder of ['dist','server','scripts','tests'])for(const file of await readdir(folder)){
  if(!/\.(mjs|js)$/.test(file)||file==='site-proxy.js')continue;
  const result=spawnSync(process.execPath,['--check',folder+'/'+file],{encoding:'utf8'});
  if(result.status){process.stderr.write(result.stderr);process.exit(result.status);}
}
console.log('JavaScript syntax checks passed');
