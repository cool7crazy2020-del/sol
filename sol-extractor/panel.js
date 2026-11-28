const $=id=>document.getElementById(id);
let extracted=null,solCaptured=null,bestMatch=null;
function isTapstitch(tab){try{const u=new URL(tab?.url||"");return u.hostname==="tapstitch.com"||u.hostname==="www.tapstitch.com"}catch(_){return false}}

async function refreshSavedMatches(){const data=await chrome.storage.local.get("solImageMatches");const entries=Object.values(data.solImageMatches||{});$("savedMatches").textContent=entries.length?entries.length+" confirmed match(es): "+entries.map(x=>x.solName+" → "+x.tapTitle).join(" · "):"No confirmed image matches saved yet."}
$("captureSolProduct").addEventListener("click",async()=>{const button=$("captureSolProduct"),status=$("solProductStatus");button.disabled=true;status.textContent="Capturing SOL product…";solCaptured=null;bestMatch=null;$("compareImages").disabled=true;$("confirmMatch").disabled=true;$("matchResults").replaceChildren();try{const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!tab?.url||new URL(tab.url).hostname!=="shopsol.vercel.app")throw new Error("Open a SOL product detail page first.");const result=await chrome.tabs.sendMessage(tab.id,{type:"SOL_CAPTURE_STORE_PRODUCT"});if(!result?.ok)throw new Error(result?.error||"Could not capture SOL product.");solCaptured=result.data;status.textContent=solCaptured.name+" · "+(solCaptured.color||"default color")+" · "+solCaptured.images.length+" image(s).";$("compareImages").disabled=false}catch(e){status.textContent=e.message||"Capture failed."}finally{button.disabled=false}});
async function imageHash(url){const response=await fetch(url,{mode:"cors",credentials:"omit"});if(!response.ok)throw new Error("Image unavailable");const blob=await response.blob(),bitmap=await createImageBitmap(blob),canvas=new OffscreenCanvas(9,8),ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(bitmap,0,0,9,8);bitmap.close();const px=ctx.getImageData(0,0,9,8).data;let bits="";for(let y=0;y<8;y++)for(let x=0;x<8;x++){const l=(y*9+x)*4,r=l+4,lum=i=>.299*px[i]+.587*px[i+1]+.114*px[i+2];bits+=lum(l)>lum(r)?"1":"0"}return bits}
function hashDistance(a,b){let d=0;for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])d++;return d}
$("compareImages").addEventListener("click",async()=>{const button=$("compareImages"),results=$("matchResults");button.disabled=true;results.replaceChildren();bestMatch=null;$("confirmMatch").disabled=true;try{if(!solCaptured||!extracted)throw new Error("Capture a SOL product and extract a Tapstitch product first.");const origins=[...new Set([...solCaptured.images,...extracted.images].map(src=>{try{return new URL(src).origin+"/*"}catch(_){return null}}).filter(Boolean))];const granted=await chrome.permissions.request({origins});if(!granted)throw new Error("Allow image access to the product image hosts to compare these pictures.");const sh=[],th=[];for(const url of solCaptured.images){try{sh.push({url,hash:await imageHash(url)})}catch(_){}}for(const url of extracted.images){try{th.push({url,hash:await imageHash(url)})}catch(_){}}if(!sh.length||!th.length)throw new Error("Images could not be compared. Their host may block browser image access.");let best={distance:64};for(const s of sh)for(const t of th){const d=hashDistance(s.hash,t.hash);if(d<best.distance)best={distance:d,solUrl:s.url,tapUrl:t.url}}const score=Math.round((1-best.distance/64)*100);bestMatch={...best,score};const card=document.createElement("div");card.className="card";const h=document.createElement("strong");h.textContent="Visual similarity: "+score+"%";card.append(h);const p=document.createElement("p");p.className="muted";p.textContent=score>=85?"Strong visual match; verify garment and color.":score>=70?"Possible match; manually verify.":"Weak match; do not assume these are the same garment.";card.append(p);const grid=document.createElement("div");grid.className="preview";for(const src of [best.solUrl,best.tapUrl]){const img=document.createElement("img");img.src=src;img.alt="Compared product image";grid.append(img)}card.append(grid);results.append(card);$("confirmMatch").disabled=score<70}catch(e){const p=document.createElement("p");p.className="muted";p.textContent=e.message||"Comparison failed.";results.append(p)}finally{button.disabled=false}});
$("confirmMatch").addEventListener("click",async()=>{if(!solCaptured||!extracted||!bestMatch)return;const key=[solCaptured.id||solCaptured.name,solCaptured.color||"default"].join("::"),data=await chrome.storage.local.get("solImageMatches"),matches=data.solImageMatches||{};matches[key]={solId:solCaptured.id||"",solName:solCaptured.name,solColor:solCaptured.color||"",solImage:bestMatch.solUrl,tapTitle:extracted.title,tapItem:extracted.item||"",tapColors:extracted.colors||[],tapSizes:extracted.sizes||[],tapImages:extracted.images,score:bestMatch.score,confirmedAt:new Date().toISOString()};await chrome.storage.local.set({solImageMatches:matches});$("solProductStatus").textContent="Remembered: "+solCaptured.name+" → "+extracted.title+" ("+bestMatch.score+"%).";$("confirmMatch").disabled=true;await refreshSavedMatches()});refreshSavedMatches();

$("extractProduct").addEventListener("click",async()=>{
 const button=$("extractProduct"),status=$("extractStatus");button.disabled=true;status.textContent="Reading the active Tapstitch product page…";$("productPreview").replaceChildren();$("sendToStudio").disabled=true;extracted=null;
 try{
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  if(!isTapstitch(tab))throw new Error("Open a Tapstitch product details page first.");
  const path=new URL(tab.url).pathname;
  if(path.includes("/order/checkout"))throw new Error("Open a product details page, not checkout.");
  const result=await chrome.tabs.sendMessage(tab.id,{type:"SOL_EXTRACT_TAPSTITCH"});
  if(!result?.ok)throw new Error(result?.error||"Product extraction failed.");
  extracted=result.data;
  const box=$("productPreview");
  const title=document.createElement("strong");title.textContent=extracted.title||"Untitled product";box.append(title);
  const meta=document.createElement("div");meta.className="meta";meta.textContent=(extracted.item?"Item: "+extracted.item+" · ":"")+extracted.images.length+" image(s)";box.append(meta);
  for(const [label,values] of [["Sizes",extracted.sizes],["Colors",extracted.colors]]){
   const line=document.createElement("div");line.className="meta";line.style.marginTop="8px";line.textContent=label+": ";
   (values||[]).forEach(value=>{const pill=document.createElement("span");pill.className="pill";pill.textContent=value;line.append(pill)});box.append(line);
  }
  const grid=document.createElement("div");grid.className="preview";
  extracted.images.slice(0,9).forEach(src=>{const img=document.createElement("img");img.src=src;img.alt="Extracted Tapstitch product mockup";img.loading="lazy";grid.append(img)});box.append(grid);
  $("sendToStudio").disabled=!extracted.images.length;status.textContent="Product extracted. Check the details and send them to Studio.";
 }catch(error){status.textContent=error.message||"Could not extract product."}
 finally{button.disabled=false}
});
$("sendToStudio").addEventListener("click",async()=>{
 if(!extracted)return;
 const button=$("sendToStudio");button.disabled=true;
 try{
  const url=new URL("https://shopsol.vercel.app/");
  url.hash="tapstitch-import="+encodeURIComponent(JSON.stringify(extracted));
  await chrome.tabs.create({url:url.href,active:true});
  $("extractStatus").textContent="SOL opened with the extracted product. Sign in if prompted and continue the import in Studio.";
 }catch(error){$("extractStatus").textContent="Could not open SOL Studio: "+error.message}
 finally{button.disabled=false}
});
$("fillAddress").addEventListener("click",async()=>{
 const button=$("fillAddress"),message=$("message");button.disabled=true;message.textContent="Preparing address…";
 try{
  let data;try{data=JSON.parse($("orderData").value)}catch(_){throw new Error("Paste valid SOL order JSON first.")}
  if(!data||!data.shipping_details)throw new Error("This order data has no shipping address.");
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  if(!isTapstitch(tab)||!new URL(tab.url).pathname.includes("/order/checkout"))throw new Error("Open Tapstitch checkout and the Edit address form first.");
  const result=await chrome.tabs.sendMessage(tab.id,{type:"SOL_FILL_TAPSTITCH_ADDRESS",order:data});
  if(!result?.ok)throw new Error(result?.error||"Could not fill the address.");
  message.textContent=result.message||"Address fields filled. Review them carefully; nothing was saved or submitted.";
 }catch(error){message.textContent=error.message||"Could not prepare the order."}
 finally{button.disabled=false}
});