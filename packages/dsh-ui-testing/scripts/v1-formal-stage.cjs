// Read-only staging of an allowlisted installation policy. No actual pnpm invocation.
const fs=require('node:fs'),p=require('node:path'),o=require('node:os'),a=require('node:assert/strict');
const {createHash}=require('node:crypto'),{createRequire}=require('node:module'),{spawnSync}=require('node:child_process');
const [stage,archive,plans]=process.argv.slice(2);
a.match(stage,/^\/private\/tmp\/dsh-v1-formal\.[a-zA-Z0-9]+$/);a.equal(fs.realpathSync(stage),stage);a.equal(fs.statSync(stage).mode&0o777,0o700);
const sha=(file,algo='sha256')=>createHash(algo).update(fs.readFileSync(file)).digest('hex');
const archiveVersion=p.basename(archive).match(/^dsh-ui-testing-(0[.]3[.]0-v1[.][1234])[.]tgz$/)?.[1];
const pins={'0.3.0-v1.1':['d2e0e3635b867d83a591a7dfbf2e595d6d3bfdcabe026ebd022ea2b900d1de4b','ed5d721fd818341c55fa51619dcf48a0cf3c8bf2625a14e526854ec6aefcf414'],
 '0.3.0-v1.2':['eb9d9885a0952253bc979df84bd3c93d4da60a08bbe5d2f47c1b0392dffb8300','a09a1d791bedbcb62cbb8eb51cff874e7ebdaa7e64554d58be4502d0a72043a2'],
 '0.3.0-v1.3':['83600041487382f2d5a03a2d0b8f591ca74d10238dbcb566a5f62a1cfe0da518','28536c7738866f5b70257e83e32cba94cc5f736c9cee8dcb5037f5fafb9d229c'],
 '0.3.0-v1.4':['a0e7382d5c28774216eb83a3ba8e4f7c80a0a07969804aea7de108ba30473e89','c55d6dfa8d81d9d4841a5bb496af13c93b2e9e96335d51040b5689276559b520']};
a.equal(fs.realpathSync(archive),archive);a.ok(pins[archiveVersion]);a.equal(sha(archive),pins[archiveVersion][0]);a.equal(sha(plans),pins[archiveVersion][1]);
const {cafsFiles,members}=JSON.parse(fs.readFileSync(plans));a.ok(cafsFiles.length<=514&&members===514);
const profile=fs.realpathSync(p.join(o.homedir(),'.dsh/profiles/desktop'));
const r=createRequire(p.join(process.resourcesPath,'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json'));
const config=r('js-yaml').load(fs.readFileSync(p.join(profile,'node_modules/.modules.yaml'),'utf8'));
const store=config.storeDir;a.equal(fs.realpathSync(store),store);a.equal(p.basename(store),'v11');a.equal(config.layoutVersion,5);
const index=p.join(store,'index.db');const indexStat=fs.lstatSync(index,{bigint:true});
const noPath=x=>a.equal(fs.lstatSync(x,{throwIfNoEntry:false}),undefined,x);
const existingCandidate=p.join(profile,'node_modules/dsh-ui-testing');
const existingCandidateStat=fs.lstatSync(existingCandidate,{throwIfNoEntry:false});
if(existingCandidateStat)a.ok(existingCandidateStat.isDirectory()&&fs.realpathSync(existingCandidate)===existingCandidate,'unexpected candidate residue');
for(const relative of ['package.json.lock','.plugin-manager/run.json'])noPath(p.join(profile,relative));
const manifest=JSON.parse(fs.readFileSync(p.join(profile,'package.json')));
const previousVersions={'0.3.0-v1.2':'0.3.0-v1.1','0.3.0-v1.3':'0.3.0-v1.2','0.3.0-v1.4':'0.3.0-v1.3'};
const previousVersion=Object.hasOwn(manifest.dependencies??{},'dsh-ui-testing')?previousVersions[archiveVersion]:null;
if(Object.hasOwn(manifest.dependencies??{},'dsh-ui-testing'))a.ok(previousVersion);
if(previousVersion){
 a.equal(manifest.dependencies['dsh-ui-testing'],'file:'+archive.replace(archiveVersion,previousVersion));
 a.equal(JSON.parse(fs.readFileSync(p.join(existingCandidate,'package.json'))).version,previousVersion);
}
const immutableLinks=Object.entries(manifest.dependencies).filter(([,spec])=>spec.startsWith('link:')).map(([name,spec])=>{
 a.match(name,/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i);
 const at=p.join(profile,'node_modules',name); const stat=fs.lstatSync(at);
 a.ok(stat.isSymbolicLink()&&fs.realpathSync(at)===fs.realpathSync(p.resolve(profile,spec.slice(5))));
 return {path:at,link:fs.readlinkSync(at),ino:String(stat.ino)};
});
for(const suffix of ['-wal','-shm'])noPath(index+suffix);
const lsof=spawnSync('/usr/sbin/lsof',['-nP','-t',index],{encoding:'utf8'});a.equal(lsof.status,1,'CAS index has open holder or cannot inspect');
const ps=spawnSync('/bin/ps',['-axo','comm='],{encoding:'utf8'});a.equal(ps.status,0);
a.ok(!ps.stdout.split('\n').some(x=>/(^|[ /])pnpm(?:\.mjs)?(?:[ :]|$)/i.test(x)),'pnpm concurrent');
const hashes=Object.fromEntries(['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','cordis.patch.yml','cordis.yml','node_modules/.modules.yaml'].map(f=>[f,sha(p.join(profile,f))]));
a.equal(hashes['pnpm-lock.yaml'],previousVersion==='0.3.0-v1.3'?'18890d269736814ea20e3fbaaa9c01e9e2eafd1b3f005640af53d8d3df28e7bf':previousVersion==='0.3.0-v1.2'?'666bc45c49d49cf3a003bb1c3063dadf835b7d116f4f8b4e7de2d98f76b1cda4':previousVersion?'c0b7e698c202f91ceae07b52ed6f4eb0dc57b0fb3c730fb043fadee453f720d2':'d5911b39d8caec8da27de1bed42261ed6dc4dcceb1b7e12137d20462fbca801b');
const id='file:'+p.relative(profile,archive);
a.match(id,/^file:[0-9a-zA-Z\/._-]+$/);
const raw=id.replace(/[\\/:*?"<>|#]/g,'+');const max=config.virtualStoreDirMaxLength??120;
const markerDir=raw.length>max?raw.slice(0,max-33)+'_'+createHash('sha256').update(raw).digest('hex').slice(0,32):raw;
const marker=p.join(markerDir,'tarball-integrity');const markerFile=p.join(store,marker);
const sri='sha512-'+createHash('sha512').update(fs.readFileSync(archive)).digest('base64');
const markerBefore=fs.lstatSync(markerFile,{throwIfNoEntry:false});
if(markerBefore)a.ok(markerBefore.isFile()&&fs.realpathSync(markerFile)===markerFile&&fs.readFileSync(markerFile,'utf8')===sri,'existing candidate marker is invalid');
const registered=p.join(store,'projects',createHash('sha256').update(profile).digest('hex').slice(0,32));
a.ok(fs.lstatSync(registered).isSymbolicLink()&&fs.realpathSync(registered)===profile);
const missing=[];
for(const entry of cafsFiles){const match=/^files\/([0-9a-f]{2})\/([0-9a-f]{126})(?:-exec)?$/.exec(entry);a.ok(match);const file=p.join(store,entry);
 a.equal(fs.realpathSync(p.dirname(file)),p.dirname(file));const item=fs.lstatSync(file,{throwIfNoEntry:false});
 if(item){a.ok(item.isFile());a.equal(sha(file,'sha512'),match[1]+match[2]);}else missing.push(file);
}
for(const dir of ['home','tmp','cache','config','data','state'])fs.mkdirSync(p.join(stage,dir),{mode:0o700});
// Restore the existing pnpm-generated verdict for the exact unchanged lockfile, not a bypass or synthesized record.
const originalPolicyReceipt=previousVersion==='0.3.0-v1.3'?'/private/tmp/dsh-v1-formal.xhY6i5SP/cache/pnpm/lockfile-verified.jsonl':previousVersion==='0.3.0-v1.2'?'/private/tmp/dsh-v1-formal.W2sNZS3h/cache/pnpm/lockfile-verified.jsonl':previousVersion?'/private/tmp/dsh-v1-formal.Jvn5ebDB/cache/pnpm/lockfile-verified.jsonl':p.join(o.homedir(),'Library/Caches/pnpm/lockfile-verified.jsonl');
const s=fs.lstatSync(originalPolicyReceipt);a.ok(s.isFile()&&s.size<8*1024*1024&&fs.realpathSync(originalPolicyReceipt)===originalPolicyReceipt);
const lockedFile=p.join(profile,'pnpm-lock.yaml');const lockedStat=fs.statSync(lockedFile,{bigint:true});
const samePathVerdicts=fs.readFileSync(originalPolicyReceipt,'utf8').split('\n').filter(line=>{
  if(!line)return false;const x=JSON.parse(line);return x.lockfile?.path===lockedFile&&x.lockfile.size===Number(lockedStat.size);
});
// A Manager rollback can atomically replace the original byte-identical lock. Leave record immutable:
// pnpm itself rederives its content hash and checks verifier compatibility before using the stale stat record.
a.ok(samePathVerdicts.length,'no shipped pnpm prior verdict for the formal lockfile');
fs.mkdirSync(p.join(stage,'cache','pnpm'),{mode:0o700});
fs.writeFileSync(p.join(stage,'cache','pnpm','lockfile-verified.jsonl'),samePathVerdicts.join('\n')+'\n',{flag:'wx',mode:0o600});
// Use only cached public metadata records for lock-referenced packages, in their original namespace.
const lockDocument=r('js-yaml').load(fs.readFileSync(lockedFile,'utf8'));
const names=[...new Set(Object.keys(lockDocument.packages).map(id=>id.slice(0,id.lastIndexOf('@'))))];
let metadataCopied=0;
for(const namespace of ['https%3A+registry.npmjs.org','https%3A+registry.npmmirror.com'])for(const kind of ['metadata','metadata-full'])for(const name of names){
 a.match(name,/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i);
 const rel=p.join('v12',kind,namespace,name+'.jsonl');
 const from=p.join(o.homedir(),'Library/Caches/pnpm',rel);const stat=fs.lstatSync(from,{throwIfNoEntry:false});
 if(!stat)continue;a.ok(stat.isFile()&&stat.size<128*1024*1024&&fs.realpathSync(from)===from,'invalid local metadata: '+rel);
 const to=p.join(stage,'cache','pnpm',rel);fs.mkdirSync(p.dirname(to),{recursive:true,mode:0o700});fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);metadataCopied++;
}
const j=JSON.stringify;
const literal=f=>`(literal ${j(f)})`, subpath=f=>`(subpath ${j(f)})`;
const exact=[...immutableLinks.map(row=>row.path),...missing,index,index+'-wal',index+'-shm',p.join(store,markerDir),p.join(store,marker),p.join(store,'projects'),registered,
  p.join(profile,'package.json'),p.join(profile,'pnpm-lock.yaml'),p.join(profile,'node_modules/.pnpm/lock.yaml'),p.join(profile,'node_modules/.modules.yaml'),p.join(profile,'node_modules/.pnpm-workspace-state-v1.json'),p.join(profile,'package.json.lock')];
const sub=[stage,p.join(profile,'.plugin-manager'),p.join(profile,'node_modules/dsh-ui-testing')];
const esc=f=>f.replace(/[.*+?^${}()|[\]\\]/g,c=>c==='.'?'[.]':'\\'+c);
const atomicTargets=[p.join(profile,'.pnpm-lock.yaml'),p.join(profile,'package.json'),p.join(profile,'pnpm-lock.yaml'),p.join(profile,'node_modules/.pnpm/lock.yaml'),p.join(profile,'node_modules/.modules.yaml'),p.join(profile,'node_modules/.pnpm-workspace-state-v1.json'),p.join(profile,'package.json.lock')];
const denySecrets=[p.join(o.homedir(),'.npmrc'),p.join(o.homedir(),'.env'),p.join(o.homedir(),'Library/Keychains')];
const sb=['(version 1)','(allow default)','(deny network*)','(deny file-write*)',
 `(allow file-write* ${[...exact.map(literal),...sub.map(subpath),literal('/dev/null'),...atomicTargets.map(f=>`(regex #${j('^'+esc(f)+'([.]|-)[a-zA-Z0-9_.]+([a-zA-Z0-9_.]|-)*$')})`),`(regex #${j('^'+esc(p.join(profile,'node_modules/dsh-ui-testing'))+'_tmp_[0-9]+_[0-9]+(/|$)')})`].join(' ')})`,
 `(deny file-read-data ${denySecrets.map(subpath).join(' ')})`].join('\n')+'\n';
fs.writeFileSync(p.join(stage,'policy.sb'),sb,{flag:'wx',mode:0o600});
fs.writeFileSync(p.join(stage,'baseline.json'),JSON.stringify({profile,store,archive,hashes,indexIdentity:[indexStat.dev,indexStat.ino,indexStat.size,indexStat.mtimeNs,indexStat.ctimeNs].map(String),marker,missingCount:missing.length,version:archiveVersion,archiveSha256:pins[archiveVersion][0],previousVersion,candidateResidue:Boolean(existingCandidateStat),immutableLinks},null,2),{flag:'wx',mode:0o600});
console.log(JSON.stringify({stage,archiveSha256:sha(archive),missingCount:missing.length,registryEntryAlreadyExists:true,formalWrites:false}));
