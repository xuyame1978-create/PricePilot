'use strict';
let photoDraft,photoStream,photoCameraTicket=0;
function freshPhoto(target=''){
  return {target,file:null,url:'',model:'',kind:'label',rows:[],warning:'',focus:0,phase:'choose',status:''};
}
function stopPhotoCamera(){
  photoCameraTicket++;
  if(photoStream)photoStream.getTracks().forEach(track=>track.stop());
  photoStream=null;
}
function startPhotos(target){
  if(photoDraft?.url)URL.revokeObjectURL(photoDraft.url);
  photoDraft=freshPhoto(target);
  garmentDraft=null;
  go('photo-intake');
}
function imageFigure(url,box){
  const overlay=box?`<i class="photo-box" style="left:${box[0]/10}%;top:${box[1]/10}%;width:${(box[2]-box[0])/10}%;height:${(box[3]-box[1])/10}%"></i>`:'';
  return `<div class="photo-image"><img src="${esc(url)}" alt="服装资料原图">${overlay}</div>`;
}
function photoArchive(p,editing=false){
  const photos=p?.garment?.photos||[];
  return `<section class="photo-archive"><button type="button" class="secondary" data-act="photo-attach">${editing?'保存档案并补拍资料':'给这件衣服补拍资料'}</button>
    ${photos.length?`<details><summary>查看已确认的图片凭证（${photos.length}）</summary>${photos.map((s,i)=>`<p><button class="text" data-act="photo-source" data-index="${i}">${esc(s.filename)} · ${esc(PhotoIntake.kinds[s.kind])}第 ${s.line} 行</button> ${esc(Object.entries(s.confirmed).map(([k,v])=>PhotoIntake.labels[k]+' '+v).join(' · '))}</p>`).join('')}</details>`:''}</section>`;
}
function photoCostLink(p){
  const photos=p.garment.photos||[];
  for(let i=photos.length-1;i>=0;i--){
    const value=photos[i].confirmed.purchase;
    if(value) return PP.money(value)===p.garment.purchase?`<button type="button" class="text" data-act="photo-source" data-index="${i}">进货价 ${compact(p.garment.purchase)} 元 · 采购单第 ${photos[i].line} 行</button>`:'';
  }
  return '';
}
function photoText(row){
  const t=row.translation, parts=t?.text || Object.entries(t?.fields||{}).map(([k,v])=>PhotoIntake.labels[k]+'：'+v).join(' · ');
  return `${parts?`<p class="photo-zh"><strong>中文译文</strong><br>${esc(parts)}</p>`:''}
    ${row.evidence?`<details class="photo-wording" ${parts?'':'open'}><summary>识别原文</summary><blockquote>${esc(row.evidence)}</blockquote></details>`:''}`;
}
function currencyNote(row){
  if(!row.currency || row.currency==='CNY')return '';
  const code=row.currency==='unknown'?'待确认':row.currency;
  return `<p class="conditions">原单币种：${esc(code)}${row.currencyEvidence?'（'+esc(row.currencyEvidence)+'）':''}。原单金额留在凭证中；人民币成本可另在商品档案填写。</p>`;
}
function openPhotoSource(i){
  const s=current()?.garment.photos?.[i];
  if(!s)return;
  dialog('图片凭证 · 第 '+s.line+' 行',`${imageFigure('/api/photos/'+encodeURIComponent(s.image),s.box)}
    <p>${esc(s.filename)} · ${esc(PhotoIntake.kinds[s.kind])}${s.box?' · 方框为模型估计的位置':''}</p>${photoText(s)}${currencyNote({...s,currencyEvidence:s.currency_evidence})}
    ${s.evidence?`<button class="secondary" data-act="photo-archive-translate" data-index="${i}">${s.translation?'重新翻译凭证':'翻译并保存中文凭证'}</button><small class="photo-translation-status" role="status"></small>`:''}
    <details><summary>展开到原始尺寸</summary><div class="photo-full"><img src="/api/photos/${encodeURIComponent(s.image)}" alt="原始尺寸"></div></details><dl class="photo-audit">${PhotoIntake.keysFor(s.kind).map(key=>`<div><dt>${PhotoIntake.labels[key]}</dt><dd>${esc(s.confirmed[key]||'待确认')}${s.read_values?.[key]&&s.read_values[key]!==s.confirmed[key]?`（识别原值 ${esc(s.read_values[key])}）`:''}</dd></div>`).join('')}</dl>`);
}
function blankPhotoRow(i,kind){
  const fields=Object.fromEntries(PhotoIntake.keysFor(kind).map(k=>[k,'']));
  return {line:i,evidence:'',box:null,readValues:{},values:fields,uncertain:Object.keys(fields),target:'',include:true};
}
function destinations(row){
  return `<option value="">新建商品档案</option>`+db.products.filter(p=>p.garment).map(p=>`<option value="${esc(p.id)}" ${row.target===p.id?'selected':''}>${esc([p.name,p.garment.style,p.garment.spec].filter(Boolean).join(' · '))}</option>`).join('');
}
function rowCheck(row,kind){
  if(kind!=='invoice')return '';
  if(row.currency && row.currency!=='CNY')return '';
  try{
    const r=PhotoIntake.checkLine(row.values);
    if(r.expected==null)return '件数或单价待确认。';
    return `${r.qty} 件 × ${compact(r.price)} 元 = ${compact(r.expected)} 元。${r.amount==null?'原单行金额待确认。':r.mismatch?'与原单 '+compact(r.amount)+' 元不符，请核对。':'与原单金额相符。'}`;
  }catch(e){return e.message;}
}
function targetSummary(row){
  const p=db.products.find(p=>p.id===row.target);
  return p?`写入「${esc(p.name)}」。有值的字段会更新，留空的字段保留原值。当前进货价 ${garmentMoney(p.garment.purchase)}，件数 ${p.garment.quantity??'待补'}。`:'';
}
function photoRow(row,i,kind){
  return `<fieldset class="photo-row" data-row="${i}"><legend>第 ${row.line} 行${row.values.name?' · '+esc(row.values.name):''}</legend>
    <div class="row"><label><input type="checkbox" data-key="include" ${row.include?'checked':''}> 存入此行</label>
    <button type="button" class="text" data-act="photo-locate" data-index="${i}">对照原图第 ${row.line} 行</button></div>
    ${photoText(row)}${currencyNote(row)}
    ${row.foreign && (!row.translation?.text || ['name','attributes'].some(k=>row.readValues[k]&&!row.translation?.fields[k]))?'<p class="footnote">部分内容仅有原文，可点翻译重试，或对照照片填写中文。</p>':''}
    ${row.evidence?`<button class="text" type="button" data-act="photo-translate" data-index="${i}">${row.translation?'重新翻译':'翻译成中文'}</button><small role="status" class="photo-translation-status"></small>`:''}
    ${kind==='invoice'?`<label class="field photo-line-number"><span>原图商品行号</span><input data-key="line" type="number" min="1" max="9999" step="1" value="${row.line}"></label>`:''}
    <label class="field"><span>存入哪件商品</span><select data-key="target">${destinations(row)}</select></label><p class="footnote photo-target">${targetSummary(row)}</p>
    <div class="garment-fields">${PhotoIntake.keysFor(kind).map(k=>`<label class="field"><span>${PhotoIntake.labels[k]} <small class="photo-pending">${!row.values[k]?'待确认':''}</small></span>
    ${k==='attributes'?`<textarea rows="2" data-key="attributes" aria-label="${PhotoIntake.labels[k]}" maxlength="450">${esc(row.values[k])}</textarea>`:`<input data-key="${k}" aria-label="${PhotoIntake.labels[k]}" maxlength="120" value="${esc(row.values[k])}" ${['purchase','quantity','amount'].includes(k)?'inputmode="decimal"':''} ${['purchase','amount'].includes(k)&&row.currency&&row.currency!=='CNY'?'disabled':''}>`}</label>`).join('')}</div>
    <p class="photo-math" aria-live="polite">${esc(rowCheck(row,kind))}</p></fieldset>`;
}
function photoPage(){
  const d=photoDraft||(photoDraft=freshPhoto());
  const review=d.phase==='review',busy=['reading','saving'].includes(d.phase);
  return `<section class="garment-sheet photo-sheet"><div class="garment-head"><span>服装进货定价</span><h1>拍照录入</h1></div>
    <p>上传吊牌、洗水标或采购单。外文资料自动译成简体中文，可逐行对照原文后入档。</p>
    <div class="photo-layout"><div class="panel photo-original"><h2>${d.file?'对照原图':'选择资料'}</h2>
    ${d.file?`<button type="button" class="photo-preview" data-act="photo-zoom" aria-label="放大原图">${imageFigure(d.url,d.rows[d.focus]?.box)}</button><p class="footnote">${esc(d.file.name)} · 点图可放大</p>`:''}
    <div class="hero-actions"><label class="secondary file">${d.file?'换一张照片':'上传照片'}<input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp" ${busy?'disabled':''}></label>
    <button class="secondary" data-act="photo-camera" ${busy?'disabled':''}>打开摄像头</button></div>
    <div id="photo-camera"></div>
    ${d.file&&!review?`<p class="footnote">点击识别后，图片将发给「模型接入」中启用的模型。原图在确认入档后保存到本机。</p>
    <button class="primary" data-act="photo-read" ${busy?'disabled':''}>${d.phase==='reading'?'正在识别并翻译…':'识别图片并译成中文'}</button>
    ${!busy?`<details><summary>手动对照原图录入</summary><button class="text" data-act="photo-manual" data-kind="label">吊牌 / 洗水标</button> <button class="text" data-act="photo-manual" data-kind="invoice">采购单</button></details>`:''}`:''}
    <p role="status" id="photo-status">${esc(d.status)}</p>
    ${d.needsSettings?'<button class="secondary" data-act="model-settings">去配置模型</button>':''}</div>
    ${review?`<section class="panel photo-review"><h2>${esc(PhotoIntake.kinds[d.kind])} · 核对后入档</h2>
    <p>${esc(d.model||'手动录入')} · ${d.rows.length} 行。请对照原图改正识别值，缺项可留待确认。</p>
    ${d.warning?`<p class="conditions">${esc(d.warning)}</p>`:''}
    ${d.rows.map((r,i)=>photoRow(r,i,d.kind)).join('')}
    ${d.kind==='invoice'?'<button class="text" data-act="photo-add-line">补录漏掉的一行</button>':''}
    ${errLine}<button class="primary" data-act="photo-confirm">确认并存入商品档案</button></section>`:''}
    </div></section>`;
}
function refreshPhoto(){if(page==='photo-intake')render('photo-intake');}
function loadPhoto(file){
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error('请选择 12 MB 以内的 JPG、PNG 或 WebP 照片。');
  const target=photoDraft.target;
  if(photoDraft.url)URL.revokeObjectURL(photoDraft.url);
  photoDraft={...freshPhoto(target),file,url:URL.createObjectURL(file)};
  refreshPhoto();
}
const fileData=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('读取图片失败。'));r.readAsDataURL(blob);});
async function modelImage(url){
  const img=new Image();img.src=url;
  try{await img.decode();}catch{throw Error('图片无法打开，请重新选择或另存为 JPG。');}
  let scale=Math.min(1,3600/Math.max(img.width,img.height));
  for(let i=0;i<5;i++){
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',0.9);
    if(data.length<4*1024*1024)return data;
    scale*=0.75;
  }
  throw Error('请将长单分段拍摄后识别。');
}
async function recognizePhoto(){
  const d=photoDraft;
  if(!d?.file||d.phase!=='choose')return;
  d.phase='reading';d.status='正在检查模型…';d.needsSettings=false;refreshPhoto();
  try{
    const cfg=await aiCall('status');
    if(!cfg.model||(cfg.provider==='openai'&&!cfg.hasKey)){d.needsSettings=true;throw Error('请先配置支持图片输入的模型，或对照原图手动录入。');}
    d.status='正在用 '+cfg.model+' 读取图片…';refreshPhoto();
    const result=await aiCall('garment-photo',{image:await modelImage(d.url)});
    d.model=result.model;d.kind=result.kind;d.warning=result.warning;
    if(!result.rows.length)throw Error(result.warning||'没有读到商品行。请重拍清晰的资料，或手动补录。');
    d.rows=result.rows.map(row=>({...row,include:true,readValues:{...row.values},values:{...row.values,...row.translation?.fields},target:result.rows.length===1?d.target:''}));
    d.phase='review';d.status='';
  }catch(e){d.phase='choose';d.status=e.message;}
  if(d===photoDraft)refreshPhoto();
}
async function openCamera(){
  stopPhotoCamera();
  const token=photoCameraTicket, d=photoDraft;
  const area=$('#photo-camera');
  area.textContent='正在打开摄像头…';
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error();
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}},audio:false});
    if(token!==photoCameraTicket||photoDraft!==d||!area.isConnected){stream.getTracks().forEach(t=>t.stop());return;}
    photoStream=stream;
    area.innerHTML='<video autoplay playsinline muted></video><button class="primary" data-act="photo-capture">拍下这张</button> <button class="text" data-act="photo-stop">关闭摄像头</button>';
    const video=area.querySelector('video');video.srcObject=stream;await video.play();
  }catch{if(token===photoCameraTicket){stopPhotoCamera();area.textContent='无法使用摄像头。请检查设备和摄像头权限，或上传已有照片。';}}
}
async function snapCamera(){
  const video=$('#photo-camera video');
  if(!video?.videoWidth)throw Error('摄像头还未就绪。');
  const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;c.getContext('2d').drawImage(video,0,0);
  const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',0.94));
  if(!blob)throw Error('拍照失败，请重试。');
  loadPhoto(new File([blob],'服装资料-'+Date.now()+'.jpg',{type:blob.type}));
}
function editPhotoRow(el){
  const wrap=el.closest('[data-row]'), key=el.dataset.key;
  if(!wrap||!key||photoDraft?.phase!=='review')return;
  const r=photoDraft.rows[Number(wrap.dataset.row)];
  if(key==='target'){r.target=el.value;wrap.querySelector('.photo-target').innerHTML=targetSummary(r);}
  else if(key==='include')r.include=el.checked;
  else if(key==='line') {r.line=Number(el.value);wrap.querySelector('legend').textContent='第 '+r.line+' 行';wrap.querySelector('[data-act="photo-locate"]').textContent='对照原图第 '+r.line+' 行';}
  else {r.values[key]=el.value;(r.edited||(r.edited={}))[key]=true;el.closest('label').querySelector('small').textContent=el.value.trim()?'':'待确认';wrap.querySelector('.photo-math').textContent=rowCheck(r,photoDraft.kind);}
}
async function translatePhotoRow(el,archived){
  const i=Number(el.dataset.index), draft=photoDraft, product=current();
  const row=archived?product?.garment?.photos?.[i]:draft?.rows?.[i];
  if(!row?.evidence || el.disabled)return;
  const status=el.nextElementSibling;
  el.disabled=true;status.textContent='正在用已配置的模型翻译这一行…';
  try{
    const result=await aiCall('photo-translate',{evidence:row.evidence,readValues:row.readValues||row.read_values,currency:row.currency,currencyEvidence:row.currencyEvidence||row.currency_evidence});
    if(!el.isConnected || (archived?current()!==product || !modal.open:draft!==photoDraft || draft.phase!=='review'))return;
    row.translation={text:result.translation.text || row.translation?.text || '',fields:{...row.translation?.fields,...result.translation.fields}};
    if(archived){
      await persist();
      if(el.isConnected && modal.open)openPhotoSource(i);
    }else{
      for(const [key,value] of Object.entries(result.translation.fields)){
        if(!row.edited?.[key])row.values[key]=value;
      }
      refreshPhoto();
    }
  }catch(err){status.textContent=err.message;}
  finally{el.disabled=false;}
}
async function confirmPhoto(el){
  const d=photoDraft;
  if(d.phase!=='review')return;
  const rows=d.rows.filter(r=>r.include);
  if(!rows.length)throw Error('请至少选择一行。');
  const doc={kind:d.kind,filename:d.file.name,model:d.model};
  d.phase='saving';el.disabled=true;
  const section=el.closest('.photo-sheet');section.inert=true;
  try{
    await writeQueue;
    if(writeError)throw Error('账本存在未保存更改，请刷新后重试。');
    const original=(await fileData(d.file)).split(',')[1];
    const response=await workbenchFetch('/api/photo-commit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...doc,original,rows,rev:revision})});
    const result=await response.json();if(!response.ok)throw Error(result.error);
    revision=result.rev;db=result.data||db;
    URL.revokeObjectURL(d.url);photoDraft=null;garmentDraft=null;
    if(result.saved.length===1)go('garment-profile');else go('products');
    notify('已存入 '+result.saved.length+' 行'+(result.duplicates.length?'，已跳过 '+result.duplicates.length+' 行重复资料':''));
  }finally{d.phase='review';el.disabled=false;section.inert=false;}
}
async function photoAction(action,el){
  const d=photoDraft;
  switch(action){
    case 'photo-new':startPhotos('');break;
    case 'photo-attach':{
      const profile=$('#garment-profile-form');
      if(!profile){startPhotos(current().id);break;}
      if(profile.reportValidity() && !el.disabled){
        el.disabled=true;
        try{await saveGarmentProfile(Object.fromEntries(new FormData(profile)),'photo');}
        finally{el.disabled=false;}
      }
      break;
    }
    case 'photo-camera':await openCamera();break;
    case 'photo-stop':stopPhotoCamera();$('#photo-camera').textContent='';break;
    case 'photo-capture':await snapCamera();break;
    case 'photo-read':await recognizePhoto();break;
    case 'photo-translate':await translatePhotoRow(el,false);break;
    case 'photo-archive-translate':await translatePhotoRow(el,true);break;
    case 'photo-manual':d.kind=el.dataset.kind;d.model='';d.warning='';d.status='';d.rows=[{...blankPhotoRow(1,d.kind),target:d.target}];d.phase='review';refreshPhoto();break;
    case 'photo-add-line':d.rows.push(blankPhotoRow(Math.max(0,...d.rows.map(r=>r.line))+1,d.kind));refreshPhoto();break;
    case 'photo-confirm':await confirmPhoto(el);break;
    case 'photo-source':openPhotoSource(Number(el.dataset.index));break;
    case 'photo-locate':d.focus=Number(el.dataset.index);
    case 'photo-zoom':{
      const r=d.rows[d.focus];dialog('对照原图'+(r?' · 第 '+r.line+' 行':''),`${imageFigure(d.url,r?.box)}<p>${esc(r?.evidence||d.file.name)}</p>${r?.box?'<small>方框为模型估计的位置。</small>':''}<details><summary>展开到原始尺寸</summary><div class="photo-full"><img src="${esc(d.url)}" alt="原始尺寸"></div></details>`);break;
    }
  }
}
document.addEventListener('input',e=>{if(e.target.dataset.key)editPhotoRow(e.target);});
document.addEventListener('change',e=>{
  if(e.target.id==='photo-file'){try{loadPhoto(e.target.files[0]);}catch(err){issue(err);}}
  else if(e.target.dataset.key)editPhotoRow(e.target);
});
window.addEventListener('pagehide',stopPhotoCamera);
