chrome.runtime.onInstalled.addListener(()=>{if(chrome.sidePanel?.setPanelBehavior)chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{});});

const pending = new Set();
chrome.downloads.onCreated.addListener(item=>{
  const ref=item.referrer||"";
  const url=item.url||"";
  if(/tapstitch\\.com/i.test(ref)||/tapstitch\\.com/i.test(url)) pending.add(item.id);
});
chrome.downloads.onChanged.addListener(async delta=>{
  if(!pending.has(delta.id)||delta.state?.current!=="complete")return;
  pending.delete(delta.id);
  try{
    const [item]=await chrome.downloads.search({id:delta.id});
    if(!item?.url)throw Error("Could not read the Tapstitch download URL.");
    const response=await fetch(item.url,{credentials:"include"});
    if(!response.ok)throw Error("Tapstitch ZIP request failed ("+response.status+").");
    const bytes=await response.arrayBuffer();
    const images=await unzipImages(bytes);
    if(!images.length)throw Error("The ZIP contained no supported image files.");
    chrome.runtime.sendMessage({type:"SOL_TAPSTITCH_ZIP_READY",images,filename:item.filename||"Tapstitch mockups.zip"},()=>{});
  }catch(e){
    chrome.runtime.sendMessage({type:"SOL_TAPSTITCH_ZIP_ERROR",error:e.message||"Could not process the mockup ZIP."},()=>{});
  }
});

async function unzipImages(buffer){
  const data=new Uint8Array(buffer), view=new DataView(buffer);
  let eocd=-1;
  for(let p=data.length-22;p>=Math.max(0,data.length-65558);p--){if(view.getUint32(p,true)===0x06054b50){eocd=p;break;}}
  if(eocd<0)throw Error("Downloaded file is not a readable ZIP archive.");
  const count=view.getUint16(eocd+10,true), cdOffset=view.getUint32(eocd+16,true);
  let p=cdOffset; const out=[];
  for(let i=0;i<count;i++){
    if(view.getUint32(p,true)!==0x02014b50)throw Error("ZIP directory could not be read.");
    const method=view.getUint16(p+10,true), csize=view.getUint32(p+20,true), nlen=view.getUint16(p+28,true), xlen=view.getUint16(p+30,true), clen=view.getUint16(p+32,true), local=view.getUint32(p+42,true);
    const name=new TextDecoder().decode(data.slice(p+46,p+46+nlen)); p+=46+nlen+xlen+clen;
    if(!/\.(png|jpe?g|webp|gif)$/i.test(name)||name.endsWith("/"))continue;
    if(method!==0&&method!==8)continue;
    const ln=view.getUint16(local+26,true), lx=view.getUint16(local+28,true), start=local+30+ln+lx;
    let raw=data.slice(start,start+csize);
    if(method===8){const ds=new DecompressionStream("deflate-raw");raw=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer());}
    const ext=name.split(".").pop().toLowerCase(), mime=ext==="jpg"||ext==="jpeg"?"image/jpeg":ext==="webp"?"image/webp":ext==="gif"?"image/gif":"image/png";
    let binary="";for(let j=0;j<raw.length;j+=0x8000)binary+=String.fromCharCode(...raw.subarray(j,j+0x8000));
    out.push({name:name.split("/").pop(),src:"data:"+mime+";base64,"+btoa(binary)});
  }
  return out;
}