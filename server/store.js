import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {mkdirSync,chmodSync} from 'node:fs';
import {dirname} from 'node:path';
export const hash=s=>createHash('sha256').update(s).digest('hex');
export class Store {
  constructor(file,key){
    this.key=Buffer.from(key,'base64');if(this.key.length!==32)throw Error('DATA_KEY must be 32 bytes encoded in base64');
    if(file!==':memory:'){mkdirSync(dirname(file),{recursive:true,mode:0o700});}
    this.db=new DatabaseSync(file);if(file!==':memory:')chmodSync(file,0o600);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id)); CREATE INDEX IF NOT EXISTS records_owner ON records(kind,owner);');
  }
  encrypt(value,aad){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',this.key,iv);c.setAAD(Buffer.from(aad));const body=Buffer.concat([c.update(JSON.stringify(value)),c.final()]);return Buffer.concat([iv,c.getAuthTag(),body]).toString('base64');}
  decrypt(value,aad){const b=Buffer.from(value,'base64'),d=createDecipheriv('aes-256-gcm',this.key,b.subarray(0,12));d.setAAD(Buffer.from(aad));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString());}
  put(kind,id,owner,data){this.db.prepare('INSERT INTO records VALUES (?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET owner=excluded.owner,data=excluded.data').run(kind,id,owner,this.encrypt(data,`${kind}:${id}:${owner}`));return data;}
  get(kind,id){const r=this.db.prepare('SELECT * FROM records WHERE kind=? AND id=?').get(kind,id);return r?this.decrypt(r.data,`${kind}:${id}:${r.owner}`):null;}
  all(kind,owner){return (owner===undefined?this.db.prepare('SELECT * FROM records WHERE kind=?').all(kind):this.db.prepare('SELECT * FROM records WHERE kind=? AND owner=?').all(kind,owner)).map(r=>this.decrypt(r.data,`${kind}:${r.id}:${r.owner}`));}
  remove(kind,id){this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id);}
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const value=fn();if(value?.then)throw Error('Transactions must be synchronous');this.db.exec('COMMIT');return value;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  close(){this.db.close();}
}
