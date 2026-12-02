import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join } from 'node:path';

const packageName='@deepseek-ai/dsh-typert-protocol';
const version='0.2.2-rc.5';
const fail=(code,message,cause)=>Object.assign(new Error(message,{cause}),{code});

export function loadDesktopTypert(installAnchor) {
  // Launcher fact, not environment, plugin config, or a require-search result.
  if(!process.versions.electron||!isAbsolute(process.resourcesPath??'')||typeof installAnchor!=='string')
    throw fail('TYPERT_INSTALL_ANCHOR_INVALID','A Desktop launcher installation anchor is required');
  const resources=realpathSync(process.resourcesPath);
  const modules=join(resources,'app.asar','dsh','node_modules');
  const anchor=join(modules,'@deepseek-ai','dsh','package.json');
  try {
    if(!isAbsolute(installAnchor)||realpathSync(installAnchor)!==anchor||realpathSync(anchor)!==anchor)
      throw new Error('Anchor does not name the running Desktop installation');
  }catch(error){throw fail('TYPERT_INSTALL_ANCHOR_INVALID','Expected the running Desktop installation anchor',error);}
  const root=join(modules,packageName);
  const manifest=join(root,'package.json');
  const entry=join(root,'lib','index.js');
  function checkedFile(path) {
    try{if(realpathSync(path)!==path||!lstatSync(path).isFile())throw new Error('Install path changed');}
    catch(error){throw fail('TYPERT_PATH_MISMATCH','Desktop Typert must be loaded from the installation tree',error);}
  }
  for(const path of [manifest,entry])checkedFile(path);
  const info=JSON.parse(readFileSync(manifest,'utf8'));
  if(info.name!==packageName||info.version!==version)
    throw fail('TYPERT_VERSION_MISMATCH',`Desktop Typert must be ${version}`);
  const require=createRequire(anchor);
  if(require.resolve(entry)!==entry)throw fail('TYPERT_PATH_MISMATCH','Resolved Typert entry is not the pinned Desktop file');
  const {TypertRemoteService}=require(entry);
  if(typeof TypertRemoteService!=='function')throw fail('TYPERT_API_MISMATCH','Desktop Typert does not expose TypertRemoteService');
  return {TypertRemoteService,version,root,entry};
}
