import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createReadStream } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version='1.59.1';
const manifestSha256='a3f11f2aed7f559ee6e88f5c337798195571a2d4fae21ec23e5b3cf78b994172';
const cacheManifestSha256='5a88327ff9ac400b82a709928a9f598b4bd200e85943a04a12edc38311376c4d';
const revisions=Object.freeze({chromium:'1217',ffmpeg:'1011'});
const executablePath='chromium_headless_shell-1217/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const ffmpegPath='ffmpeg-1011/ffmpeg-mac';
const bundlePath=fileURLToPath(new URL('../../',import.meta.url));
const require=createRequire(import.meta.url);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=(code,message,cause)=>Object.assign(new Error(message,{cause}),{code});

function checked(path,kind,missing,invalid) {
  try {
    const st=lstatSync(path);
    if(!st[kind]()||realpathSync(path)!==path)throw fail(invalid,`Unexpected private dependency path: ${path}`);
    return st;
  }catch(error){if(error.code==='ENOENT')throw fail(missing,`Missing private dependency: ${path}`,error);throw error;}
}

export function loadPrivatePlaywright(expected) {
  const bundle=realpathSync(bundlePath);
  const root=join(bundle,'vendor','playwright-core',version);
  const manifest=join(bundle,'THIRD-PARTY.json');
  const missing='PLAYWRIGHT_CORE_MISSING', invalid='PLAYWRIGHT_CORE_PATH_MISMATCH';
  checked(root,'isDirectory',missing,invalid);
  checked(manifest,'isFile',missing,invalid);
  const bytes=readFileSync(manifest);
  if(sha(bytes)!==manifestSha256)throw fail('PLAYWRIGHT_CORE_INTEGRITY_MISMATCH','Private Playwright Core provenance manifest digest mismatch');
  const [{files}]=JSON.parse(bytes).components;
  const named=new Map(files.map(x=>[x.path,x]));
  const pkg=join(root,'package.json');
  checked(pkg,'isFile',missing,invalid);
  let pkgInfo;
  try{pkgInfo=JSON.parse(readFileSync(pkg));}catch(error){throw fail('PLAYWRIGHT_CORE_VERSION_MISMATCH','Unreadable private Playwright Core package metadata',error);}
  if(pkgInfo.name!=='playwright-core'||pkgInfo.version!==version)throw fail('PLAYWRIGHT_CORE_VERSION_MISMATCH',`Private Playwright Core must be ${version}`);
  let count=0;
  function walk(dir,prefix='') {
    for(const d of readdirSync(dir,{withFileTypes:true})){
      const pathname=join(dir,d.name), key=prefix+d.name;
      if(d.isDirectory()){checked(pathname,'isDirectory',missing,invalid);walk(pathname,`${key}/`);continue;}
      const st=checked(pathname,'isFile',missing,invalid);
      const want=named.get(key);
      if(!want||want.bytes!==st.size||want.sha256!==sha(readFileSync(pathname)))throw fail('PLAYWRIGHT_CORE_INTEGRITY_MISMATCH',`Private Playwright Core file mismatch: ${key}`);
      count++;
    }
  }
  walk(root);
  if(count!==named.size)throw fail(missing,'Incomplete private Playwright Core tree');
  const browsers=JSON.parse(readFileSync(join(root,'browsers.json'))).browsers;
  if(browsers.find(b=>b.name==='chromium-headless-shell')?.revision!==revisions.chromium||browsers.find(b=>b.name==='ffmpeg')?.revision!==revisions.ffmpeg)throw fail('BROWSER_REVISION_MISMATCH','Unexpected private Chromium or FFmpeg revision');
  const entry=join(root,'index.js');
  if(require.resolve(entry)!==entry||realpathSync(entry)!==entry)throw fail(invalid,'Loaded Playwright Core entry is not the private entry');
  const identity=Object.freeze({version,root,entry,manifestSha256,revisions});
  if(expected!==undefined && JSON.stringify(expected)!==JSON.stringify(identity))throw fail('PLAYWRIGHT_CORE_IDENTITY_MISMATCH','Host and Runner Playwright Core identities differ');
  const {chromium}=require(entry);
  if(typeof chromium?.launchServer!=='function'||typeof chromium?.connect!=='function')throw fail('PLAYWRIGHT_CORE_API_MISMATCH','Private Playwright Core does not expose the expected Chromium API');
  return {chromium,identity};
}

export async function verifyBrowserCache({cache:expectedCache,executable:expectedExecutable}={}) {
  if(process.platform!=='darwin'||process.arch!=='arm64')throw fail('BROWSER_PLATFORM_MISMATCH','Expected the verified macOS arm64 browser cache');
  const manifest=readFileSync(new URL('../../fixtures/chromium-1217-static-files.json',import.meta.url));
  if(sha(manifest)!==cacheManifestSha256)throw fail('BROWSER_INTEGRITY_MISMATCH','Browser cache manifest digest mismatch');
  const {cache,files}=JSON.parse(manifest);
  const executable=join(cache,executablePath);
  const ffmpeg=join(cache,ffmpegPath);
  if((expectedCache!==undefined&&expectedCache!==cache)||(expectedExecutable!==undefined&&expectedExecutable!==executable))throw fail('BROWSER_PATH_MISMATCH','Expected the pinned Chromium executable and cache');
  if(!files.some(f=>f.path===executablePath)||!files.some(f=>f.path===ffmpegPath))throw fail('BROWSER_REVISION_MISMATCH','Pinned Chromium or FFmpeg file absent from browser cache manifest');
  try {
    const root=await lstat(cache);
    if(!root.isDirectory()||(root.mode&0o777)!==0o700||await realpath(cache)!==cache)throw fail('BROWSER_PATH_MISMATCH','Unsafe browser cache root');
    for(const f of files){
      const path=join(cache,f.path);
      if(!path.startsWith(cache+'/')||await realpath(path)!==path)throw fail('BROWSER_PATH_MISMATCH','Unsafe browser cache component path');
      const st=await lstat(path);
      if(!st.isFile()||st.size!==f.bytes)throw fail('BROWSER_INTEGRITY_MISMATCH',`Browser component size mismatch: ${f.path}`);
      const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);
      if(hash.digest('hex')!==f.sha256)throw fail('BROWSER_INTEGRITY_MISMATCH',`Browser component hash mismatch: ${f.path}`);
    }
  }catch(error){if(error.code==='ENOENT')throw fail('BROWSER_CACHE_MISSING','Pinned Chromium or FFmpeg cache is missing',error);throw error;}
  return {cache,executable,ffmpeg,revisions,verifiedFiles:files.length};
}
