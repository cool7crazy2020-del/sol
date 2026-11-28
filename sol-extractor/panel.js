const $=id=>document.getElementById(id);
let extracted=null,solCaptured=null,bestMatch=null;
function isTapstitch(tab){try{const u=new URL(tab?.url||"");return u.hostname==="tapstitch.com"||u.hostname==="www.tapstitch.com"}catch(_){return false}}
async function refreshSavedMatches(){const data=await chrome.storage.local.get("solImageMatches");const entries=Object.values(data.solImageMatches||{});$("savedMatches").textContent=entries.length?entries.length+" saved supplier match(es): "+entries.map(x=>x.solName+" → "+x.tapTitle).join(" · "):"No saved supplier matches yet."}
$("captureSolProduct").addEventListener("click",async()=>{const button=$("captureSolProduct"),status=$("solProductStatus");button.disabled=true;status.textContent="Loading your SOL catalog…";solCaptured=null;$("compareImages").disabled=true;try{const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!tab?.url||new URL(tab.url).hostname!=="shopsol.vercel.app")throw new Error("Open the live SOL storefront in a tab first.");const result=await chrome.tabs.sendMessage(tab.id,{type:"SOL_CAPTURE_STORE_PRODUCT"});if(!result?.ok)throw new Error(result?.error||"Could not read the SOL catalog.");solCaptured=result.data;status.textContent=solCaptured.products.length+" SOL product(s) loaded, including their saved color galleries.";if(extracted)$("compareImages").disabled=false}catch(e){status.textContent=e.message||"Catalog load failed."}finally{button.disabled=false}});
async function imageHash(url){const response=await fetch(url,{mode:"cors",credentials:"omit"});if(!response.ok)throw new Error("Image unavailable");const blob=await response.blob(),bitmap=await createImageBitmap(blob),canvas=new OffscreenCanvas(9,8),ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(bitmap,0,0,9,8);bitmap.close();const px=ctx.getImageData(0,0,9,8).data;let bits="";for(let y=0;y<8;y++)for(let x=0;x<8;x++){const l=(y*9+x)*4,r=l+4,lum=i=>.299*px[i]+.587*px[i+1]+.114*px[i+2];bits+=lum(l)>lum(r)?"1":"0"}return bits}
function hashDistance(a,b){let d=0;for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])d++;return d}
function nameSimilarity(a,b){const words=s=>String(s||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").split(/\s+/).filter(w=>w.length>2);const aa=new Set(words(a)),bb=new Set(words(b));if(!aa.size||!bb.size)return 0;let n=0;for(const w of aa)if(bb.has(w))n++;return n/Math.max(aa.size,bb.size)}
let matchCandidates=[];
$("compareImages").addEventListener("click",async()=>{
 const button=$("compareImages"),results=$("matchResults");button.disabled=true;results.replaceChildren();bestMatch=null;matchCandidates=[];$("confirmMatch").disabled=true;
 try{
  if(!solCaptured?.products?.length||!extracted)throw new Error("Load the SOL catalog and extract a Tapstitch product first.");
  const tapVariants=extracted.colorVariants?.length?extracted.colorVariants:[{color:"",images:extracted.images}];
  const allUrls=[...new Set([...tapVariants.flatMap(v=>v.images||[]),...solCaptured.products.flatMap(p=>[...(p.images||[]),...Object.values(p.colorImages||{}).flat()])].filter(Boolean))];
  const origins=[...new Set(allUrls.map(src=>{try{return new URL(src).origin+"/*"}catch(_){return null}}).filter(Boolean))];
  if(!await chrome.permissions.request({origins}))throw new Error("Allow image access to compare product photos.");
  const cache=new Map();
  async function hash(url){if(!cache.has(url)){try{cache.set(url,await imageHash(url))}catch(_){cache.set(url,null)}}return cache.get(url)}
  for(const tap of tapVariants){
   const tapHashes=(await Promise.all((tap.images||[]).map(async url=>({url,hash:await hash(url)})))).filter(x=>x.hash);
   if(!tapHashes.length)continue;
   for(const product of solCaptured.products){
    const solVariants=Object.entries(product.colorImages||{});
    const groups=solVariants.length?solVariants:[["",product.images?.length?product.images:[]]];
    for(const [solColor,imgs] of groups){
     let best={distance:64,solUrl:"",tapUrl:""};
     for(const url of imgs||[]){const sh=await hash(url);if(!sh)continue;for(const t of tapHashes){const d=hashDistance(sh,t.hash);if(d<best.distance)best={distance:d,solUrl:url,tapUrl:t.url}}}
     if(!best.solUrl)continue;
     const visual=Math.round((1-best.distance/64)*100);
     const colorName=nameSimilarity(tap.color,solColor);
     const productName=nameSimilarity(product.name,extracted.title);
     const score=Math.round(visual*.75+productName*100*.15+colorName*100*.10);
     matchCandidates.push({product,color:solColor,tapColor:tap.color,visual,score,...best});
    }
   }
  }
  const byTapColor=new Map();
  for(const item of matchCandidates.sort((a,b)=>b.score-a.score)){const key=(item.tapColor||"").toLowerCase();if(!byTapColor.has(key))byTapColor.set(key,item)}
  const chosen=[...byTapColor.values()];
  if(!chosen.length)throw new Error("No color image pairs could be compared. Check that product images are accessible.");
  const saved=await chrome.storage.local.get("solImageMatches"),matches=saved.solImageMatches||{};
  let autoSaved=0;
  for(const candidate of chosen){
   const key=[extracted.item||extracted.title,candidate.product.id||candidate.product.name,candidate.solColor||candidate.tapColor||"default"].join("::");
   const record={solId:candidate.product.id||"",solName:candidate.product.name,solColor:candidate.solColor||"",tapColor:candidate.tapColor||"",solImage:candidate.solUrl,tapTitle:extracted.title,tapItem:extracted.item||"",tapColors:extracted.colors||[],tapSizes:extracted.sizes||[],tapImages:tapVariants.find(v=>v.color===candidate.tapColor)?.images||extracted.images,score:candidate.score,confirmedAt:new Date().toISOString(),autoMatched:candidate.score>=88};
   if(candidate.score>=88){matches[key]=record;autoSaved++}
   const card=document.createElement("div");card.className="card";
   const title=document.createElement("strong");title.textContent=(candidate.tapColor||"Tapstitch color") +" → "+(candidate.product.name)+(candidate.solColor?" / "+candidate.solColor:"")+" · "+candidate.score+"%";card.append(title);
   const meta=document.createElement("p");meta.className="muted";meta.textContent="Image similarity "+candidate.visual+"%. "+(candidate.score>=88?"High-confidence match — saved automatically.":"Needs review — not saved automatically.");card.append(meta);
   const grid=document.createElement("div");grid.className="preview";for(const src of [candidate.tapUrl,candidate.solUrl]){const img=document.createElement("img");img.src=src;img.alt="Color match preview";grid.append(img)}card.append(grid);const select=document.createElement("button");select.className="secondary";select.textContent="Use this color match";select.addEventListener("click",()=>{bestMatch=candidate;results.querySelectorAll(".card").forEach(el=>el.style.outline="");card.style.outline="2px solid #eee";$("confirmMatch").disabled=false;$("solProductStatus").textContent="Selected "+(candidate.tapColor||"color")+" → "+candidate.product.name+(candidate.solColor?" / "+candidate.solColor:"")+". Click Save selected match to remember it."});card.append(select);results.append(card);
  }
  await chrome.storage.local.set({solImageMatches:matches});
  $("solProductStatus").textContent="Checked "+tapVariants.length+" Tapstitch color(s). Automatically saved "+autoSaved+" high-confidence color match(es); "+(chosen.length-autoSaved)+" need review.";
  $("confirmMatch").disabled=true;await refreshSavedMatches();
 }catch(e){const p=document.createElement("p");p.className="muted";p.textContent=e.message||"Automatic color matching failed.";results.append(p)}
 finally{button.disabled=false}
});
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
  const meta=document.createElement("div");meta.className="meta";meta.textContent=(extracted.item?"Item: "+extracted.item+" · ":"")+extracted.images.length+" image(s) · "+(extracted.colorVariants?.length||1)+" color variant(s) captured";box.append(meta);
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