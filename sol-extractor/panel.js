let data=null;
const $=id=>document.getElementById(id);
function refreshSelection(){const checks=[...$("preview").querySelectorAll('input[type="checkbox"]')];const count=checks.filter(x=>x.checked).length;$("summary").textContent=checks.length?count+" of "+checks.length+" mockups selected":"";$("send").disabled=count===0;}
function renderMockups(images,title){
  $("preview").replaceChildren();$("summary").textContent="";$("send").disabled=true;
  const box=document.createElement("div"),heading=document.createElement("div");
  heading.textContent=(title||"Tapstitch product")+" — choose mockups";box.append(heading);
  const grid=document.createElement("div");grid.className="grid";
  images.forEach((entry,i)=>{const src=typeof entry==="string"?entry:entry.src;const name=typeof entry==="string"?"Mockup "+(i+1):entry.name||"Mockup "+(i+1);
    const tile=document.createElement("div");tile.className="tile";const img=document.createElement("img");img.src=src;img.alt=name;
    const label=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.checked=true;cb.dataset.url=src;cb.addEventListener("change",refreshSelection);label.append(cb,document.createTextNode(" "+name));tile.append(img,label);grid.append(tile);
  });
  box.append(grid);$("preview").append(box);$("selectAll").disabled=!images.length;$("selectNone").disabled=!images.length;refreshSelection();
}
$("extract").onclick=async()=>{
  $("status").textContent="Scanning the product page…";$("preview").replaceChildren();$("summary").textContent="";$("send").disabled=true;$("selectAll").disabled=true;$("selectNone").disabled=true;data=null;
  try{const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!tab?.url||!/tapstitch\.com/.test(tab.url))throw Error("Open a Tapstitch product page first.");
    const r=await chrome.tabs.sendMessage(tab.id,{type:"SOL_EXTRACT_TAPSTITCH"});if(!r?.ok)throw Error(r?.error||"Could not read this product page.");data=r.data;
    renderMockups(data.images,data.title);$("status").textContent=data.images.length?"Review the images below and uncheck anything you don't want.":"No large product images found. Use Download mockups to load the ZIP instead.";
  }catch(e){$("status").textContent=e.message;}
};
$("selectAll").onclick=()=>{$("preview").querySelectorAll('input[type="checkbox"]').forEach(x=>x.checked=true);refreshSelection();};
$("selectNone").onclick=()=>{$("preview").querySelectorAll('input[type="checkbox"]').forEach(x=>x.checked=false);refreshSelection();};
$("send").onclick=async()=>{
  if(!data)return;const selected=[...$("preview").querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.dataset.url);
  if(!selected.length){$("status").textContent="Select at least one mockup.";return;}
  const chosen={...data,images:selected,colorVariants:(data.colorVariants||[]).map(v=>({...v,images:(v.images||[]).filter(x=>selected.includes(x))})).filter(v=>v.images.length)};
  const url=new URL("https://shopsol.vercel.app/");url.searchParams.set("sol-import",JSON.stringify(chosen));url.searchParams.set("sol-import-unlocked","1");await chrome.tabs.create({url:url.href});$("status").textContent="SOL opened with "+selected.length+" selected mockup(s).";
};
$("downloadZip").onclick=async()=>{
  try{const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});if(!tab?.url||!/tapstitch\.com/.test(tab.url))throw Error("Open the Tapstitch product page first.");
    const r=await chrome.tabs.sendMessage(tab.id,{type:"SOL_CLICK_TAPSTITCH_DOWNLOAD"});if(!r?.ok)throw Error(r?.error||"Could not trigger download.");
    $("status").textContent="Waiting for Tapstitch's ZIP… The mockups will appear here when it finishes.";
  }catch(e){$("status").textContent=e.message;}
};
chrome.runtime.onMessage.addListener(message=>{
  if(message.type==="SOL_TAPSTITCH_ZIP_READY"){
    data=data||{source:"",title:"Tapstitch mockups",item:"",sizes:[],colors:[],images:[],colorVariants:[]};
    data.images=(message.images||[]).map(x=>x.src);renderMockups(message.images||[],data.title);
    $("status").textContent="ZIP processed. Uncheck any mockups you don't want, then import selected into SOL.";
  }else if(message.type==="SOL_TAPSTITCH_ZIP_ERROR")$("status").textContent=message.error||"Could not process the mockup ZIP.";
});