import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,readdir,rename,lstat} from 'node:fs/promises';
import {resolve,join,dirname,relative,sep} from 'node:path';

const [mode,dirArg,fileArg]=process.argv.slice(2);
if(!['backup','restore'].includes(mode)||!dirArg||!fileArg) throw Error('Usage: node scripts/portable-state.mjs backup|restore DATA_DIR SNAPSHOT_FILE (stop all writers first)');
const dir=resolve(dirArg),file=resolve(fileArg);
if(file===dir||file.startsWith(dir+sep)) throw Error('Snapshot must be outside DATA_DIR');
const raw=process.env.STATE_BACKUP_KEY_HEX??'';
if(!/^[a-fA-F0-9]{64}$/.test(raw)) throw Error('STATE_BACKUP_KEY_HEX must contain 32 random bytes encoded as hex');
const key=Buffer.from(raw,'hex'),aad=Buffer.from('BASIT_STATE_V1');
const hash=b=>createHash('sha256').update(b).digest('hex');
async function collect(root){
 const out=[];
 async function walk(p){
  for(const name of (await readdir(p)).sort()){
   const full=join(p,name),st=await lstat(full);
   if(st.isSymbolicLink())throw Error('Symlinks not supported');
   if(st.isDirectory())await walk(full);
   else if(st.isFile()){
    const b=await readFile(full);
    out.push({path:relative(root,full).split(sep).join('/'),sha256:hash(b),data:b.toString('base64')});
   }else throw Error('Unsupported file type');
  }
 }
 await walk(root);return out;
}
if(mode==='backup'){
 if(process.env.STATE_WRITERS_STOPPED!=='yes')throw Error('Stop all writers and explicitly set STATE_WRITERS_STOPPED=yes');
 const files=await collect(dir);
 if(!files.length)throw Error('Refusing empty backup');
 const plain=Buffer.from(JSON.stringify({version:1,createdAt:new Date().toISOString(),files}));
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);
 const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
 const envelope=JSON.stringify({version:1,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:encrypted.toString('base64')});
 await mkdir(dirname(file),{recursive:true});
 await writeFile(file,envelope,{flag:'wx',mode:0o600});
 console.log('Encrypted snapshot created: '+files.length+' files');
}else{
 if(process.env.STATE_WRITERS_STOPPED!=='yes')throw Error('Stop all writers before restore');
 const e=JSON.parse(await readFile(file,'utf8'));
 if(e.version!==1)throw Error('Unsupported snapshot version');
 const d=createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'hex'));d.setAAD(aad);d.setAuthTag(Buffer.from(e.tag,'hex'));
 const payload=JSON.parse(Buffer.concat([d.update(Buffer.from(e.ciphertext,'base64')),d.final()]).toString('utf8'));
 if(payload.version!==1||!Array.isArray(payload.files)||!payload.files.length)throw Error('Invalid snapshot');
 const seen=new Set();
 for(const f of payload.files){
  if(typeof f.path!=='string'||f.path.includes('\\')||f.path.includes(':')||f.path.split('/').some(p=>!p||p==='.'||p==='..')||seen.has(f.path))throw Error('Invalid snapshot path');
  seen.add(f.path);
  if(hash(Buffer.from(f.data,'base64'))!==f.sha256)throw Error('Checksum mismatch');
 }
 try{await lstat(dir);throw Error('Restore destination already exists; choose a new directory');}catch(e){if(e.code!=='ENOENT')throw e;}
 const staging=dir+'.restore-'+randomBytes(8).toString('hex');
 await mkdir(staging,{recursive:false,mode:0o700});
 for(const f of payload.files){
  const p=join(staging,...f.path.split('/'));await mkdir(dirname(p),{recursive:true});await writeFile(p,Buffer.from(f.data,'base64'),{flag:'wx',mode:0o600});
 }
 await rename(staging,dir);
 console.log('Restored '+payload.files.length+' verified files into new directory');
}
