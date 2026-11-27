import {readFile,readdir} from 'node:fs/promises';
export const webFiles=(await readdir('dist/web')).map(name=>'web/'+name);
const inline=async path=>(await readFile(path,'utf8')).replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'');
export const webWorker='const webGateway = (() => {\n'+(await Promise.all(['dist/rules.js','server/web-agent.js','server/web-gateway.js','server/web-claim.js'].map(inline))).join('\n')+'\nreturn webGateway;\n})();\n';
