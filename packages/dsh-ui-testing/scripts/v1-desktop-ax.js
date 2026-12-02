ObjC.import('AppKit'); ObjC.import('ApplicationServices');
ObjC.bindFunction('AXIsProcessTrusted',['bool',[]]);
ObjC.bindFunction('AXUIElementCreateApplication',['id',['int']]);
ObjC.bindFunction('AXUIElementCopyAttributeValue',['int',['id','id','id*']]);
ObjC.bindFunction('AXUIElementPerformAction',['int',['id','id']]);
ObjC.bindFunction('AXUIElementSetAttributeValue',['int',['id','id','id']]);
function get(node,key){var ref=Ref();return $.AXUIElementCopyAttributeValue(node,$(key),ref)===0?ref[0]:null;}
function text(node,key){const v=get(node,key);return v?ObjC.unwrap(v):'';}
function array(node,key){const v=get(node,key);return v?Array.from({length:Number(v.count)},(_,i)=>v.objectAtIndex(i)):[];}
function run(v){
 if(!$.AXIsProcessTrusted())throw Error('AX permission unavailable');
 const apps=$.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.deepseek.dsh');if(Number(apps.count)!==1)throw Error('Desktop ambiguous');
 const instance=apps.objectAtIndex(0);if(ObjC.unwrap(instance.bundleURL.path)!=='/Applications/DeepSeek Harness.app')throw Error('Unexpected app');
 const app=$.AXUIElementCreateApplication(instance.processIdentifier);
 if(v[0]==='window-actions'){
  const menu=get(app,'AXMenuBar');
  const tops=menu?array(menu,'AXChildren'):[];
  return JSON.stringify(tops.filter(e=>['File','Window','文件','窗口'].includes(text(e,'AXTitle'))).map(e=>({menu:text(e,'AXTitle'),items:array(e,'AXChildren').flatMap(m=>array(m,'AXChildren')).map(x=>text(x,'AXTitle')).filter(x=>['New Window','新建窗口','Show Main Window','显示主窗口','重新打开窗口'].includes(x))})));
 }
 if(v[0]==='front'){instance.activateWithOptions(3);const err=$.AXUIElementSetAttributeValue(app,$('AXFrontmost'),$.NSNumber.numberWithBool(true));if(err!==0)throw Error('focus denied '+err);return '';}
 const all=array(app,'AXWindows').filter(w=>text(w,'AXSubrole')==='AXStandardWindow');
 const focused=get(app,'AXFocusedWindow');
 if(v[0]==='windows'){return JSON.stringify(array(app,'AXWindows').map(w=>({role:text(w,'AXRole'),subrole:text(w,'AXSubrole'),titleIsDeepSeek:typeof text(w,'AXTitle')==='string'&&text(w,'AXTitle').includes('DeepSeek Harness')})));}
 const main=get(app,'AXMainWindow');
 const chosen=focused&&text(focused,'AXSubrole')==='AXStandardWindow'?focused:main&&text(main,'AXSubrole')==='AXStandardWindow'?main:null;
 const windows=all.length===1?all:(chosen?[chosen]:[]);if(windows.length!==1)throw Error('Desktop window ambiguous');
 const traversal=(root)=>{const result=[],stack=[root];while(stack.length){const item=stack.pop();result.push(item);if(result.length>6000)throw Error('AX budget');stack.push(...array(item,'AXChildren').reverse());}return result;};
 const web=traversal(windows[0]).filter(x=>text(x,'AXRole')==='AXWebArea');if(web.length!==1)throw Error('Desktop web area ambiguous');
 const role=v[2]||'';const needle=v[1]||'';if(!needle||needle.length>100)throw Error('Label required');
 const matches=[];
 for(const item of traversal(web[0])){
  const actualRole=text(item,'AXRole');if(role&&actualRole!==role)continue;
  const columns=['AXTitle','AXDescription','AXPlaceholderValue'].concat(actualRole==='AXStaticText'?['AXValue']:[]);
  const labels=[...new Set(columns.map(key=>text(item,key)).filter(x=>typeof x==='string'&&x.length>0&&x.length<256))];
  if(v[0]==='scan'){const subset=labels.filter(x=>x.toLowerCase().includes(needle.toLowerCase()));if(subset.length){const enabled=text(item,'AXEnabled');matches.push({role:actualRole,labels:subset,...(typeof enabled==='boolean'?{enabled}:{})});}if(matches.length>=50)break;}
  else if(labels.includes(needle))matches.push(item);
 }
 if(v[0]==='scan')return JSON.stringify(matches);
 if(matches.length!==1)throw Error('AX target not unique: '+matches.length);
 if(v[0]==='focus'&&role){const err=$.AXUIElementSetAttributeValue(matches[0],$('AXFocused'),$.NSNumber.numberWithBool(true));if(err!==0)throw Error('AXFocus '+err);return text(matches[0],'AXFocused')===true?'focused':'focus not confirmed';}
 if(v[0]==='scroll'&&role){const err=$.AXUIElementPerformAction(matches[0],$('AXScrollToVisible'));if(err!==0)throw Error('AXScrollToVisible '+err);return 'scrolled';}
 if(v[0]==='rect'&&role){
  const pos=get(matches[0],'AXPosition'),size=get(matches[0],'AXSize');
  if(!pos||!size)throw Error('AX bounds unavailable');
  return ObjC.unwrap($.CFCopyDescription(pos))+'\n'+ObjC.unwrap($.CFCopyDescription(size));
 }
 if(v[0]==='press'&&['AXButton','AXLink','AXCheckBox','AXRadioButton','AXMenuItem','AXTab','AXPopUpButton'].includes(role)){
  const err=$.AXUIElementPerformAction(matches[0],$('AXPress'));if(err!==0)throw Error('AXPress '+err);return 'pressed';
 }
 if(v[0]==='set'&&['AXTextField','AXTextArea','AXComboBox'].includes(role)&&v.length===4&&v[3].length<=8192){
  const err=$.AXUIElementSetAttributeValue(matches[0],$('AXValue'),$(v[3]));if(err!==0)throw Error('AXValue '+err);return 'set';
 }
 throw Error('Unsupported action');
}
