const $=id=>document.getElementById(id);
let extracted=null,solCaptured=null,bestMatch=null;
function isTapstitch(tab){try{const u=new URL(tab?.url||"");return u.hostname==="tapstitch.com"||u.hostname==="www.tapstitch.com"}catch(_){return false}}
async function refreshSavedMatches(){const data=await chrome.storage.local.get("solImageMatches");const entries=Object.values(data.solImageMatches||{});$("savedMatches").textContent=entries.length?entries.length+" saved supplier match(es): "+entries.map(x=>x.solName+" → "+x.tapTitle).join(" · "):"No saved supplier matches yet."}
$("captureSolProduct").addEventListener("click",async()=>{const button=$("captureSolProduct"),status=$("solProductStatus");button.disabled=true;status.textContent="Loading your SOL catalog…";solCaptured=null;$("compareImages").disabled=true;try{const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!tab?.url||new URL(tab.url).hostname!=="shopsol.vercel.app")throw new Error("Open the live SOL storefront in a tab first.");const result=await chrome.tabs.sendMessage(tab.id,{type:"SOL_CAPTURE_STORE_PRODUCT"});if(!result?.ok)throw new Error(result?.error||"Could not read the SOL catalog.");solCaptured=result.data;status.textContent=solCaptured.products.length+" SOL product(s) loaded, including their saved color galleries.";if(extracted)$("compareImages").disabled=false}catch(e){status.textContent=e.message||"Catalog load failed."}finally{button.disabled=false}});
async function imageHash(url){const response=await fetch(url,{mode:"cors",credentials:"omit"});if(!response.ok)throw new Error("Image unavailable");const blob=await response.blob(),bitmap=await createImageBitmap(blob),canvas=new OffscreenCanvas(9,8),ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(bitmap,0,0,9,8);bitmap.close();const px=ctx.getImageData(0,0,9,8).data;let bits="";for(let y=0;y<8;y++)for(let x=0;x<8;x++){const l=(y*9+x)*4,r=l+4,lum=i=>.299*px[i]+.587*px[i+1]+.114*px[i+2];bits+=lum(l)>lum(r)?"1":"0"}return bits}
function hashDistance(a,b){let d=0;for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])d++;return d}
function nameSimilarity(a,b){const words=s=>String(s||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").split(/\s+/).filter(w=>w.length>2);const aa=new Set(words(a)),bb=new Set(words(b));if(!aa.size||!bb.size)return 0;let n=0;for(const w of aa)if(bb.has(w))n++;return n/Math.max(aa.size,bb.size)}
let matchCandidates=[];
$("compareImages").addEventListener("click",async()=>{const button=$("compareImages"),results=$("matchResults");button.disabled=true;results.replaceChildren();bestMatch=null;matchCandidates=[];$("confirmMatch").disabled=true;try{if(!solCaptured?.products?.length||!extracted)throw new Error("Load the SOL catalog and extract a Tapstitch product first.");const urls=[...new Set([...extracted.images,...solCaptured.products.flatMap(p=>[...(p.images||[]),...Object.values(p.colorImages||{}).flat()])].filter(Boolean))];const origins=[...new Set(urls.map(src=>{try{return new URL(src).origin+"/*"}catch(_){return null}}).filter(Boolean))];const granted=await chrome.permissions.request({origins});if(!granted)throw new Error("Allow image access to compare the product images.");const hashCache=new Map();async function getHash(url){if(!hashCache.has(url)){try{hashCache.set(url,await imageHash(url))}catch(_){hashCache.set(url,null)}}return hashCache.get(url)}const tapHashes=(await Promise.all(extracted.images.map(async url=>({url,hash:await getHash(url)})))).filter(x=>x.hash);if(!tapHashes.length)throw new Error("Tapstitch images could not be compared.");for(const p of solCaptured.products){const groups=Object.entries(p.colorImages||{});const variants=groups.length?groups:[["",p.images?.length?p.images:[p.image].filter(Boolean)]];for(const [color,imgs] of variants){let best={distance:64,solUrl:""};for(const sUrl of (imgs||[])){const sh=await getHash(sUrl);if(!sh)continue;for(const t of tapHashes){const d=hashDistance(sh,t.hash);if(d<best.distance)best={distance:d,solUrl:sUrl,tapUrl:t.url}}}if(best.solUrl){const visual=Math.round((1-best.distance/64)*100),name=nameSimilarity(p.name,extracted.title),score=Math.round(visual*.85+name*100*.15);matchCandidates.push({product:p,color,visual,name:Math.round(name*100),score,...best})}}}matchCandidates.sort((a,b)=>b.score-a.score);if(!matchCandidates.length)throw new Error("No usable SOL/Tapstitch image pairs found. Check that product images are publicly accessible.");bestMatch=matchCandidates[0];const top=matchCandidates.slice(0,5);for(const candidate of top){const card=document.createElement("div");card.className="card";const h=document.createElement("strong");h.textContent=candidate.product.name+(candidate.color?" · "+candidate.color:"")+" — "+candidate.score+"% match";card.append(h);const p=document.createElement("p");p.className="muted";p.textContent="Image similarity "+candidate.visual+"% · name similarity "+candidate.name+"%. "+(candidate.score>=88?"High-confidence candidate.":candidate.score>=75?"Possible match — review before saving.":"Low-confidence candidate — do not assume it is correct.");card.append(p);const grid=document.createElement("div");grid.className="preview";for(const src of [candidate.solUrl,candidate.tapUrl]){const img=document.createElement("img");img.src=src;img.alt="Candidate product comparison";grid.append(img)}card.append(grid);const choose=document.createElement("button");choose.className="secondary";choose.textContent="Select this match";choose.addEventListener("click",()=>{bestMatch=candidate;results.querySelectorAll(".card").forEach(x=>x.style.outline="");card.style.outline="2px solid #aaa";$("confirmMatch").disabled=false});card.append(choose);results.append(card)}if(bestMatch.score>=88){const key=[extracted.item||extracted.title,bestMatch.product.id||bestMatch.product.name,bestMatch.color||"default"].join("::"),saved=await chrome.storage.local.get("solImageMatches"),matches=saved.solImageMatches||{};matches[key]={solId:bestMatch.product.id||"",solName:bestMatch.product.name,solColor:bestMatch.color||"",solImage:bestMatch.solUrl,tapTitle:extracted.title,tapItem:extracted.item||"",tapColors:extracted.colors||[],tapSizes:extracted.sizes||[],tapImages:extracted.images,score:bestMatch.score,confirmedAt:new Date().toISOString(),autoMatched:true};await chrome.storage.local.set({solImageMatches:matches});$("solProductStatus").textContent="High-confidence match automatically saved: "+bestMatch.product.name+(bestMatch.color?" / "+bestMatch.color:"")+". Review the preview."; $("confirmMatch").disabled=true;await refreshSavedMatches()}else{$("solProductStatus").textContent="Found candidates, but confidence is not high enough to auto-save. Select the correct one above."}}catch(e){const p=document.createElement("p");p.className="muted";p.textContent=e.message||"Automatic matching failed.";results.append(p)}finally{button.disabled=false}});
$("confirmMatch").addEventListener("click",async()=>{if(!bestMatch||!extracted)return;const key=[extracted.item||extracted.title,bestMatch.product.id||bestMatch.product.name,bestMatch.color||"default"].join("::"),data=await chrome.storage.local.get("solImageMatches"),matches=data.solImageMatches||{};matches[key]={solId:bestMatch.product.id||"",solName:bestMatch.product.name,solColor:bestMatch.color||"",solImage:bestMatch.solUrl,tapTitle:extracted.title,tapItem:extracted.item||"",tapColors:extracted.colors||[],tapSizes:extracted.sizes||[],tapImages:extracted.images,score:bestMatch.score,confirmedAt:new Date().toISOString()};await chrome.storage.local.set({solImageMatches:matches});$("solProductStatus").textContent="Saved supplier match: "+bestMatch.product.name+(bestMatch.color?" / "+bestMatch.color:"")+" → "+extracted.title+"."; $("confirmMatch").disabled=true;await refreshSavedMatches()});refreshSavedMatches();

$("extractProduct").addEventListener("click",async()=>{
 const button=$("extractProduct"),status=$("extractStatus");button.disabled=true;status.textContent="Reading the active Tapstitch product page…";$("productPreview").replaceChildren();$("sendToStudio").disabled=true;extracted=null;
 try{
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  if(!isTapstitch(tab))throw new Error("Open a Tapstitch product details page first.");
  const path=new URL(tab.url).pathname;
  if(path.includes("/order/checkout"))throw new Error("Open a product details page, not checkout.");
  const result=await chrome.tabs.sendMessage(tab.id,{type:"SOL_EXTRACT_TAPSTITCH"});
  if(!result?.ok)throw new Error(result?.error||"Product extraction failed.");
  extracted=result.data; if(solCaptured)$("compareImages").disabled=false;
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