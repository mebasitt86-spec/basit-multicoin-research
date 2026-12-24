import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../scripts/portable-state.mjs',import.meta.url));
test('portable state round trip, wrong key, overwrite and writer guard',async()=>{
 const root=await mkdtemp(join(tmpdir(),'basit-state-'));
 try{
  const source=join(root,'source'),dest=join(root,'restored'),snapshot=join(root,'state.enc');
  await mkdir(join(source,'nested'),{recursive:true});
  const original=JSON.stringify({paperOnly:true,positions:[{coin:'BTC',entry:100}]});
  await writeFile(join(source,'nested','ledger.json'),original);
  const env={...process.env,STATE_BACKUP_KEY_HEX:randomBytes(32).toString('hex'),STATE_WRITERS_STOPPED:'yes'};
  const run=(mode,dir,extra={})=>spawnSync(process.execPath,[script,mode,dir,snapshot],{env:{...env,...extra},encoding:'utf8'});
  assert.notEqual(run('backup',source,{STATE_WRITERS_STOPPED:'no'}).status,0);
  const backup=run('backup',source);assert.equal(backup.status,0,backup.stderr);
  assert.ok(!(await readFile(snapshot,'utf8')).includes(original));
  assert.notEqual(run('restore',dest,{STATE_BACKUP_KEY_HEX:randomBytes(32).toString('hex')}).status,0);
  const restore=run('restore',dest);assert.equal(restore.status,0,restore.stderr);
  assert.equal(await readFile(join(dest,'nested','ledger.json'),'utf8'),original);
  assert.notEqual(run('restore',dest).status,0);
  assert.notEqual(run('backup',source).status,0);
  const envelope=JSON.parse(await readFile(snapshot,'utf8'));
  envelope.tag='00'.repeat(16);
  await writeFile(snapshot,JSON.stringify(envelope));
  assert.notEqual(run('restore',join(root,'tampered')).status,0);
 }finally{await rm(root,{recursive:true,force:true});}
});
