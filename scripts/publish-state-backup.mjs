import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const file=process.argv[2],repo=process.env.STATE_BACKUP_REPO,token=process.env.STATE_BACKUP_GITHUB_TOKEN;
if(!file||!repo||!token||! /^[\w.-]+\/[\w.-]+$/.test(repo))throw Error('Provide snapshot file, STATE_BACKUP_REPO and STATE_BACKUP_GITHUB_TOKEN');
if(repo.toLowerCase()==='mebasitt86-spec/basit-multicoin-research')throw Error('Use a separate private backup repository');
const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'};
async function api(path,options={}){
 const r=await fetch('https://api.github.com/repos/'+repo+path,{...options,headers,signal:AbortSignal.timeout(60000)});
 if(!r.ok)throw Error('GitHub API '+r.status+' '+path);
 return r.json();
}
const meta=await api('');
if(meta.private!==true)throw Error('Backup repository must be private');
const bytes=await readFile(file);
const envelope=JSON.parse(bytes.toString('utf8'));
if(envelope.version!==1||! /^[a-f0-9]{24}$/.test(envelope.iv)||! /^[a-f0-9]{32}$/.test(envelope.tag)||typeof envelope.ciphertext!=='string'||!envelope.ciphertext.length)throw Error('Not an encrypted state envelope');
if(bytes.length>20*1024*1024)throw Error('Snapshot exceeds configured 20 MiB limit; use alternate encrypted object storage');
const digest=createHash('sha256').update(bytes).digest('hex');
const path='snapshots/'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+digest.slice(0,16)+'.enc.json';
const result=await api('/contents/'+path,{method:'PUT',body:JSON.stringify({message:'Encrypted paper state snapshot '+digest.slice(0,16),content:bytes.toString('base64'),branch:meta.default_branch})});
console.log(JSON.stringify({path,sha256:digest,commit:result.commit.sha}));
