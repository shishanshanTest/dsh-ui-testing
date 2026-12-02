// Portable IPC encoding: Electron's V8 and standalone Node don't share a clone format.
const limit=8*1024*1024;
export function encodeFixtureObservation(value){
 if(!Buffer.isBuffer(value?.png)||value.png.length>limit)throw new TypeError('Invalid screenshot');
 const {png,before,...fields}=value;
 return {...fields,pngBase64:png.toString('base64'),...(before?{before:encodeFixtureObservation(before)}:{})};
}
export function decodeFixtureObservation(value){
 const {pngBase64,before,...fields}=value??{};
 if(typeof pngBase64!=='string'||pngBase64.length>Math.ceil(limit/3)*4)throw new TypeError('Invalid screenshot IPC');
 const png=Buffer.from(pngBase64,'base64');
 if(png.length>limit||png.toString('base64')!==pngBase64)throw new TypeError('Invalid screenshot encoding');
 return {...fields,png,...(before?{before:decodeFixtureObservation(before)}:{})};
}
