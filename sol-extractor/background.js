chrome.downloads.onCreated.addListener(item=>{try{const u=new URL(item.url);if(u.protocol!=="https:"||!u.hostname.endsWith("aliyuncs.com")||!(u.pathname.toLowerCase().endsWith(".zip")||/mockup/i.test(u.pathname)))return;chrome.downloads.cancel(item.id,()=>{});(async()=>{try{const response=await fetch(u.href);if(!response.ok)throw Error("ZIP request failed: HTTP "+response.status);const buffer=await response.arrayBuffer();const b=new Uint8Array(buffer);if(b[0]!==80||b[1]!==75)throw Error("Tapstitch response was not a ZIP.");await processZip(buffer);}catch(e){chrome.runtime.sendMessage({type:"SOL_TAPSTITCH_ZIP_ERROR",error:e.message||"Could not fetch mockup ZIP."},()=>{});}})();}catch{}});
chrome.runtime.onInstalled.addListener(()=>{if(chrome.sidePanel?.setPanelBehavior)chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{});});
chrome.runtime.onMessage.addListener((message,sender)=>{if(message.type==="SOL_TAPSTITCH_ZIP_URL"&&typeof message.url==="string"){(async()=>{try{const u=new URL(message.url);if(u.protocol!=="https:"||!u.hostname.endsWith("aliyuncs.com"))throw Error("Unexpected mockup ZIP host.");const response=await fetch(u.href);if(!response.ok)throw Error("ZIP request failed: HTTP "+response.status);const buffer=await response.arrayBuffer();if(new Uint8Array(buffer)[0]!==80||new Uint8Array(buffer)[1]!==75)throw Error("Tapstitch response was not a ZIP.");await processZip(buffer);}catch(e){chrome.runtime.sendMessage({type:"SOL_TAPSTITCH_ZIP_ERROR",error:e.message||"Could not fetch mockup ZIP."},()=>{});}})();return;}if(message.type==="SOL_TAPSTITCH_ZIP_BYTES"&&message.buffer)processZip(message.buffer);});
async function processZip(buffer){try{const images=await unzipImages(buffer);if(!images.length)throw Error("ZIP contained no supported image files.");chrome.runtime.sendMessage({type:"SOL_TAPSTITCH_ZIP_READY",images,filename:"Tapstitch mockups.zip"},()=>{});}catch(e){chrome.runtime.sendMessage({type:"SOL_TAPSTITCH_ZIP_ERROR",error:e.message||"Could not process the mockup ZIP."},()=>{});}}
async function unzipImages(buffer){
  const data=new Uint8Array(buffer),view=new DataView(buffer);let eocd=-1;
  for(let p=data.length-22;p>=Math.max(0,data.length-65558);p--){if(view.getUint32(p,true)===0x06054b50){eocd=p;break;}}
  if(eocd<0)throw Error("Downloaded file is not a readable ZIP archive.");
  const count=view.getUint16(eocd+10,true),cdOffset=view.getUint32(eocd+16,true);let p=cdOffset;const out=[];
  for(let i=0;i<count;i++){
    if(view.getUint32(p,true)!==0x02014b50)throw Error("ZIP directory could not be read.");
    const method=view.getUint16(p+10,true),csize=view.getUint32(p+20,true),nlen=view.getUint16(p+28,true),xlen=view.getUint16(p+30,true),clen=view.getUint16(p+32,true),local=view.getUint32(p+42,true);
    const name=new TextDecoder().decode(data.slice(p+46,p+46+nlen));p+=46+nlen+xlen+clen;
    if(!/\.(png|jpe?g|webp|gif)$/i.test(name)||name.endsWith("/"))continue;
    if(method!==0&&method!==8)continue;
    const ln=view.getUint16(local+26,true),lx=view.getUint16(local+28,true),start=local+30+ln+lx;let raw=data.slice(start,start+csize);
    if(method===8){const ds=new DecompressionStream("deflate-raw");raw=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer());}
    const ext=name.split(".").pop().toLowerCase(),mime=ext==="jpg"||ext==="jpeg"?"image/jpeg":ext==="webp"?"image/webp":ext==="gif"?"image/gif":"image/png";
    let binary="";for(let j=0;j<raw.length;j+=0x8000)binary+=String.fromCharCode(...raw.subarray(j,j+0x8000));
    out.push({name:name.split("/").pop(),src:"data:"+mime+";base64,"+btoa(binary)});
  }return out;
}