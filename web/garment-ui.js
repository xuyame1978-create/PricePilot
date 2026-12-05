'use strict';
let garmentDraft = null;
let quoteLeads = [];
let pendingGarmentSearch = null;
let garmentSearchVersion = 0;
const matchNames = { exact:'同款', similar:'相似款', unknown:'待核实', incomparable:'不可比较' };
const offerNames = { public:'普通顾客单买一件', conditional:'会员或附条件', unknown:'价格条件待核对' };
const garmentPages = ['photo-intake','intake','garment-profile','garment-quotes','garment-prices'];
const steps = ['描述进货','补商品档案','核对同行报价','比较试卖方案'];
const garmentMoney = n => n == null ? '待补' : compact(n) + ' 元';
const inputMoney = n => n == null ? '' : cash(n);
function longField(label, name, value, placeholder='', required=false) {
  return `<label class="field"><span>${esc(label)}</span><textarea rows="3" maxlength="4500" name="${name}" placeholder="${esc(placeholder)}" ${required?'required':''}>${esc(value)}</textarea></label>`;
}
function selectField(label, name, values, selected) {
  return `<label class="field"><span>${esc(label)}</span><select name="${name}">${Object.entries(values).map(([val,label])=>`<option value="${esc(val)}" ${selected===val?'selected':''}>${esc(label)}</option>`).join('')}</select></label>`;
}
function garmentHeader(index,p) {
  return `<div class="garment-head"><span>${p ? esc(p.name) : '服装进货定价'}</span><h1>${steps[index]}</h1></div>
    <div class="garment-steps">${steps.map((label,i)=>i===index?`<strong aria-current="step">${i+1} ${label}</strong>`:`<span>${i+1} ${label}</span>`).join('')}</div>`;
}
function garmentIntakePage() {
  return `<section class="garment-sheet">${garmentHeader(0)}<button class="secondary photo-entry" type="button" data-act="photo-new">拍照 / 上传服装资料</button><form class="panel" id="garment-intake">
    ${longField('这批衣服怎么进的？','description',garmentDraft?.description || '', '说出品名、进货件数和单件拿货价',true)}
    ${errLine}<button class="primary">识别并填写商品档案</button></form></section>`;
}
function startGarment(text) {
  garmentDraft = { ...Garment.parseIntake(text), id:null };
  quoteLeads = [];
  go('garment-profile');
}
function profilePage(p) {
  const g = garmentDraft || (p?.garment && {...p.garment,name:p.name,id:p.id});
  if (!g) return garmentIntakePage();
  const missing = !g.name ? '这是什么衣服？' : g.purchase == null && g.statedTotal==null ? '每件实际拿货多少元？' :
    g.extra == null && g.feeBps == null ? '为了算保本价，每件还有多少变动成本，成交时收多少手续费？' :
    g.extra == null ? '除拿货价外，每件还有多少变动成本？' : g.feeBps == null ? '成交时按实收金额收取多少手续费？' :
    !g.style ? '吊牌上有没有厂家款号可以核对同款？' : '';
  return `<section class="garment-sheet">${garmentHeader(1,g)}
    ${g.id?photoArchive(p,true):'<button type="button" class="secondary photo-entry" data-act="photo-attach">保存档案并补拍资料</button>'}
    <form class="panel" id="garment-profile-form"><details><summary>查看进货原话</summary><blockquote>${esc(g.description)}</blockquote></details>
    <h2>这批进货</h2>${g.id?photoCostLink(p):''}${missing?`<p class="conditions">${missing}</p>`:''}
    <div class="garment-fields">${field('商品名称','name',g.name)}
    ${amountField('进货件数','quantity',g.quantity??'',{min:1,step:1,max:100000,optional:true})}
    ${amountField('单件进货价（元）','purchase',inputMoney(g.purchase),{optional:true})}
    ${g.statedTotal!=null?amountField('原文单件变动成本合计（元）','statedTotal',inputMoney(g.statedTotal),{optional:true}):''}
    ${amountField('包装运输及其他单件变动成本合计（元）','extra',inputMoney(g.extra),{optional:true})}
    ${amountField('成交手续费率（%）','fee',inputMoney(g.feeBps),{max:99.99,optional:true})}</div>
    ${g.costDetail?`<p>从进货原话识别：${esc(g.costDetail)}。</p>`:''}<p class="footnote">费用未知可留空，试算时会标明假设。件数是进货数量，固定成本另计。</p>
    <h2>用来核对同款</h2><div class="garment-fields">${field('品牌','brand',g.brand,{optional:true})}${field('厂家款号','style',g.style,{optional:true})}
    ${field('颜色、尺码或规格','spec',g.spec,{optional:true})}${longField('面料、成分比例或充绒量','attributes',g.attributes)}</div>
    <details ${g.sku||g.supplier||g.proof?'open':''}><summary>款号来源、本店 SKU 与供应商（选填）</summary>
    ${field('资料来源或凭证','proof',g.proof,{optional:true,placeholder:'如吊牌、进货单或店主口述'})}
    ${field('本店 SKU','sku',g.sku,{optional:true})}${field('厂家或供应商','supplier',g.supplier,{optional:true})}</details>
    <p class="footnote">新建档案或修改商品身份后，会用商品名、品牌、厂家款号和规格查找公开报价。</p>
    ${errLine}<button class="primary">保存档案，核对同行报价</button></form></section>`;
}
const optionalMoney = value => value == null || String(value).trim()==='' ? null : PP.money(value);
async function saveGarmentProfile(v, next='quotes') {
  const editing = garmentDraft ? garmentDraft.id : current()?.id;
  let p = db.products.find(row=>row.id===editing && row.garment);
  const priorIdentity=p ? Garment.identity(p) : null;
  const name=v.name.trim();
  if(!name) throw Error('请填写商品名称。');
  const values={quantity:v.quantity===''?null:PP.quantity(v.quantity,false),purchase:optionalMoney(v.purchase),
    extra:optionalMoney(v.extra),statedTotal:optionalMoney(v.statedTotal),feeBps:optionalMoney(v.fee),updatedAt:stamp()};
  if(values.statedTotal!=null && values.purchase!=null && ((values.extra==null && values.purchase>values.statedTotal) || (values.extra!=null && values.purchase+values.extra!==values.statedTotal)))
    throw Error('进货价与附加费用须与填写的成本合计一致，请核对后保存。');
  if(values.feeBps!=null && values.feeBps>=10000) throw Error('成交手续费率须小于 100%。');
  for(const key of ['brand','style','sku','supplier','spec','attributes','proof']) values[key]=v[key].trim();
  if (!p) {
    if(!garmentDraft) throw Error('请先描述这批进货。');
    p={id:id(),name,prices:[],base:0,qty:0,cost:null,records:[],plans:[],
      garment:{description:garmentDraft.description,quotes:[],trial:{price:null,units:null,referenceUnits:null}}};
    db.products.push(p);
  }
  p.name=name;Object.assign(p.garment,values);
  p.cost = Garment.trialTerms(p.garment)?.variable??null;
  db.current=p.id;
  if(productBoard(p))followBoard('product-'+p.id);
  await persist();
  garmentDraft=null;
  if (next==='photo') { quoteLeads=[];startPhotos(p.id);return; }
  if (priorIdentity !== Garment.identity(p)) { quoteLeads=[];pendingGarmentSearch=p.id; }
  go('garment-quotes');
}
function sourceLink(q) {
  return /^https?:\/\//i.test(q.url||'') ? `<a href="${esc(q.url)}" target="_blank" rel="noopener noreferrer">${esc(q.source||'查看来源')}</a>` : esc(q.source || '来源待补');
}
function evidenceRow(p,q,ref,editable) {
  const stale=!!q.reviewedAt && q.identity!==Garment.identity(p);
  return `<article class="quote-row"><div><strong>${esc(matchNames[q.match])} · ${esc(q.source || '来源待补')}</strong>
    ${q.price!=null?`<b>${garmentMoney(q.price)} / 件</b>`:''}</div>
    <p>${esc(offerNames[q.offer])}${q.member!=null?' · 会员价 '+garmentMoney(q.member):''} · ${q.shipping==null?'运费待核对':'单件运费 '+garmentMoney(q.shipping)}</p>
    ${q.offer==='public'&&q.member!=null?'<p>普通价可用于参照，会员价单列。</p>':''}${q.conditions?`<p>购买条件：${esc(q.conditions)}</p>`:''}<p>匹配依据：${esc(q.reason || '待核对款号、规格或属性差异')}</p>
    <p class="footnote">${stale?'商品身份已修改，请重新核对此条。':!q.reviewedAt?'尚未核对。':ref?.selected.includes(q.id)?'本次参考价取自此条。':ref?.compared.includes(q.id)?'已纳入本组比较。':Garment.eligibility(p,q)||'另组参照。'}</p>
    <details><summary>来源与报价原文</summary><p>${sourceLink(q)} · ${esc(q.observedAt||'观察时间未知')}</p><blockquote>${esc(q.raw)}</blockquote></details>
    ${editable?`<button type="button" class="secondary" data-act="garment-edit-quote" data-id="${esc(q.id)}">核对或修改</button>`:''}</article>`;
}
function leadRows(leads) {
  return leads.map((lead,i)=>`<article class="quote-row"><strong>${sourceLink(lead)}</strong><p>${esc(lead.raw.slice(0,300))}</p><button class="secondary" data-act="garment-lead" data-index="${i}">选取并核对</button></article>`).join('');
}
function quotesPage(p) {
  const g=p.garment,ref=Garment.reference(p),leads=quoteLeads.filter(l=>l.productId===p.id);
  return `<section class="garment-sheet">${garmentHeader(2,p)}<div class="panel"><div class="row"><h2>同行报价</h2><button class="text" data-act="garment-edit-profile">修改档案</button></div>
    <p>${esc([g.brand,g.style,g.spec,g.attributes].filter(Boolean).join(' · ')||'尚未填写身份线索，可先保存报价，再核对同款关系。')}</p>
    <div class="hero-actions"><button class="primary" data-act="garment-add-quote">录入一条报价</button><button class="secondary" data-act="garment-search">查找公开报价</button></div>
    <p role="status" id="garment-search-status"></p>
    <div id="garment-leads">${leadRows(leads)}</div>
    ${g.quotes.map(q=>evidenceRow(p,q,ref,true)).join('') || '<p class="muted">还没有已录入的报价。可先按成本试算，稍后再补市场依据。</p>'}
    </div><a class="primary link-btn" href="#garment-prices">比较试卖方案</a></section>`;
}
async function searchGarment(p,button) {
  const request=++garmentSearchVersion, identity=Garment.identity(p);
  button.disabled=true;const status=$('#garment-search-status');
  status.textContent='正在按品名、品牌和款号搜索公开报价…';
  try {
    const g=p.garment, query=[g.brand,g.style,p.name,g.spec].filter(Boolean).join(' ').slice(0,120);
    const result=await aiCall('garment-search',{product:query});
    if(request!==garmentSearchVersion || current()?.id!==p.id || identity!==Garment.identity(p))return;
    quoteLeads=result.leads.map(lead=>({...lead,productId:p.id}));
    if(!$('#garment-leads'))return;
    $('#garment-leads').innerHTML=leadRows(quoteLeads);
    $('#garment-search-status').textContent=result.leads.length?'公开网页摘录待核对。请确认款号、标价和购买条件。':'暂未找到可核对的价格摘录，可以录入店内看到的报价。';
  }catch(e){status.textContent=e.message+' 也可以手动录入。';}
  finally{button.disabled=false;}
}
function quoteDialog(p,q={}) {
  const guesses=Garment.quoteHints(p,q.raw||'');
  dialog(q.id?'核对同行报价':'录入同行报价',`<form id="garment-quote-form" data-id="${esc(q.id||'')}">
    ${longField('报价原文或价签摘录','raw',q.raw,'粘贴品名、规格、价格及适用条件',true)}
    <button type="button" class="secondary" data-act="garment-read-quote">从原文提取待核对信息</button>
    <button type="button" class="text" data-act="garment-ai-quote">用已配置模型核对原句</button>
    <p class="footnote">调用模型时将发送本条摘录及商品身份字段。</p><p role="status" class="quote-ai"></p>
    ${field('门店或资料来源','source',q.source)}${field('来源网址（选填）','url',q.url,{optional:true})}
    ${field('观察时间','observedAt',q.observedAt||stamp())}
    <div class="garment-fields">${selectField('与本店商品的关系','match',matchNames,q.match||guesses.match)}
    ${selectField('报价适用条件','offer',offerNames,q.offer||guesses.offer)}
    ${amountField('普通标价（元/件）','price',q.price==null?guesses.price:cash(q.price),{optional:true})}
    ${amountField('会员或活动价（元/件）','member',q.member==null?guesses.member:cash(q.member),{optional:true})}
    ${amountField('单件运费（元，自取或包邮填 0）','shipping',q.shipping==null?guesses.shipping:cash(q.shipping),{optional:true})}</div>
    ${longField('同款证据或相似款差异','reason',q.reason??guesses.reason,'如品牌、厂家款号和充绒量是否一致')}
    ${longField('会员、优惠或起购条件','conditions',q.conditions??guesses.conditions,'如付费会员、须买两件、活动期限')}
    ${errLine}<button class="primary">保存核对结果</button></form>`);
}
async function saveQuote(p,form,v) {
  const source=v.source.trim(),raw=v.raw.trim(),reason=v.reason.trim(),conditions=v.conditions.trim(),url=v.url.trim();
  if(!source||!raw)throw Error('请保留来源和报价原文。');
  if(url && !/^https?:\/\/[^\s]+$/i.test(url))throw Error('来源网址须为 HTTP 或 HTTPS 链接。');
  const q={id:form.dataset.id||id(),source,raw,url,observedAt:v.observedAt.trim(),match:v.match,offer:v.offer,
    price:optionalMoney(v.price),member:optionalMoney(v.member),shipping:optionalMoney(v.shipping),reason,conditions,
    reviewedAt:stamp(),identity:Garment.identity(p)};
  if(q.price===0||q.member===0||q.price==null&&q.member==null)throw Error('请填写至少一项大于零的报价。');
  if(q.offer==='public'&&q.price==null)throw Error('普通顾客单件价须有明确的普通标价。');
  if((q.member!=null||q.offer==='conditional')&&!conditions)throw Error('请注明会员或优惠条件，未知的细节可写“待核实”。');
  if(q.match!=='unknown'&&!reason)throw Error('请写明判断所依据的款号、属性或差异。');
  const i=p.garment.quotes.findIndex(old=>old.id===q.id);
  if(i===-1)p.garment.quotes.push(q);else p.garment.quotes[i]=q;
  await persist();render('garment-quotes');
}

function candidateEvidence(p,ref,custom=false) {
  const g=p.garment,t=Garment.terms(g);
  return `<details class="garment-basis"><summary>查看${custom?'自定售价':'推荐价'}依据</summary>
  ${custom?'<p>售价和假设销量由店主输入。以下行情供对照。</p>':''}
  ${ref?.demand?.price?'<p>采用本店等长试卖时段的销量及贡献，详见上方对照。</p>':ref?.market!=null?`<p>${ref.match==='exact'?'已核对同款':'仅有相似款'}的普通单件含运价按不同价位排序，取中间偏低一档，市场参照为 ${garmentMoney(ref.market)}。</p>`:'<p>尚无已核实的市场参照。按已知变动成本 ÷（1 − 试算手续费率 − 暂定目标贡献率 20%）计算起点。</p>'}
  ${ref?.basis==='候选价低档试卖'?'<p>从店主给定的候选售价中，选择达到上述目标且贡献为正的最低一档。</p>':''}
  <p>单件贡献 = 售价 − 拿货价 − 其他单件变动成本 − 手续费。手续费按售价乘费率，四舍五入到分。</p><p>每件拿货 ${garmentMoney(g.purchase)}，其他变动成本 ${garmentMoney(g.extra)}，成交手续费 ${g.feeBps==null?'待补':compact(g.feeBps)+'%'}。固定成本另计。</p>
  ${g.quotes.map(q=>evidenceRow(p,q,ref,false)).join('')}</details>`;
}
function unitResult(g, price, units) {
  const row=Garment.scenario(g,price,units);
  if(!row)return '<p class="muted">补齐售价及成本、费率后计算。</p>';
  return `<p class="${row.feasible?'':'loss'}"><strong>${row.contribution<0?'每件亏 '+garmentMoney(-row.contribution):'单件贡献 '+garmentMoney(row.contribution)}</strong> · 手续费 ${garmentMoney(row.fee)}${row.feasible?'':' · 低于保本价'}</p>
    ${units==null?'':`<p>假设售出 ${units} 件，总贡献 ${garmentMoney(row.total)}。</p>`}`;
}
function garmentsPrices(p) {
  const g=p.garment,t=Garment.trialTerms(g),ref=Garment.trialOffer(p),trial=g.trial;
  return `<section class="garment-sheet">${garmentHeader(3,p)}
    ${photoArchive(p)}${photoCostLink(p)}
    <div class="garment-toolbar"><a href="#garment-profile">修改商品档案</a><a href="#garment-quotes">核对同行报价（${g.quotes.length}）</a><a href="#review">试卖记录与收银导入</a>${productBoard(p)?boardButton('product-'+p.id):''}</div>
    <div class="garment-floor"><div><span>已知成本的单件保本线</span><h2>${t?garmentMoney(t.floor):'进货价待补'}</h2></div>
    <div><p>（进货价 + 其他单件变动成本）÷（1 − 手续费率），向上取整到分。</p><small>${g.extra==null?'其他费用待补，暂按 0 元。':''}${g.feeBps==null?'手续费待补，暂按 0%。':''} 固定成本另计。</small></div></div>
    ${demandPanel(ref?.demand,'件',ref?.price,g.feeBps,t?.variable,PP.pricingOptions(g.description).prices)}
    <form id="garment-trial"><div class="garment-cards"><section class="panel"><h2>推荐试卖方案</h2><h3>${ref?.price!=null?garmentMoney(ref.price)+' / 件':'待补推荐依据'}</h3>
      <p>${esc(ref?.basis||'可填写自定售价试算。')}</p>
      ${amountField('参照方案假设销量（件）','referenceUnits',trial.referenceUnits??'',{min:0,max:g.quantity??100000,step:1,optional:true})}
      <div id="garment-ref-result">${unitResult(g,ref?.price,trial.referenceUnits)}</div>
      ${candidateEvidence(p,ref)}</section>
    <section class="panel"><h2>我的试卖方案</h2>
      ${amountField('自定试卖售价（元/件）','price',inputMoney(trial.price),{optional:true})}
      ${amountField('自定方案假设销量（件）','units',trial.units??'',{min:0,max:g.quantity??100000,step:1,optional:true})}
      <div id="garment-custom-result">${unitResult(g,trial.price,trial.units)}</div>${candidateEvidence(p,ref,true)}</section></div>
    <p class="footnote">假设销量可留空。进货 ${g.quantity??'待补'} 件；实际成交从收银或试卖记录读取。</p>
    <p id="garment-choice">${p.plans.length?'最近采用的试卖价：'+garmentMoney(p.plans[p.plans.length-1].price):''}</p>
    ${errLine}<div class="hero-actions"><button class="primary" name="intent" value="save">保存试算</button>
    ${ref?.price!=null?'<button class="secondary" name="intent" value="adoptReference">采用推荐试卖价</button>':''}
    <button class="secondary" name="intent" value="adoptCustom">采用自定价</button>
    <button class="secondary" name="intent" value="export">导出 JSON</button></div>
    ${productBoard(p)?'<button class="secondary competition-link" name="intent" value="competition">比较竞争情景</button>':''}</form></section>`;
}
function readTrial(p,v) {
  const units=s=>s===''?null:PP.quantity(s);
  const trial={price:optionalMoney(v.price),units:units(v.units),referenceUnits:units(v.referenceUnits)};
  if(trial.price===0)throw Error('试卖售价须大于零。');
  if(p.garment.quantity!=null && [trial.units,trial.referenceUnits].some(n=>n!=null && n>p.garment.quantity))
    throw Error('这批货的假设销量不能超过进货件数。');
  return trial;
}
function updateTrial(form) {
  const p=current(),g=p.garment;
  try {
    const v=readTrial(p,Object.fromEntries(new FormData(form)));
    $('#garment-ref-result').innerHTML=unitResult(g,Garment.trialOffer(p)?.price,v.referenceUnits);
    $('#garment-custom-result').innerHTML=unitResult(g,v.price,v.units);
    form.querySelector('.error').textContent='';
  }catch(e){form.querySelector('.error').textContent=e.message;$('#garment-custom-result').textContent='待核对输入';}
}
async function submitTrial(p,v,intent) {
  const g=p.garment,trial=readTrial(p,v),ref=Garment.trialOffer(p);
  if(intent==='adoptCustom'||intent==='adoptReference'){
    const price=intent==='adoptCustom'?trial.price:ref?.price;
    if(price==null || !Garment.trialTerms(g)) throw Error('请先填写售价和单件进货价。');
    const units=intent==='adoptCustom'?trial.units:trial.referenceUnits;
    p.plans.push({kind:'garment',price,cost:Garment.trialTerms(g).variable,at:stamp(),units,feeBps:g.feeBps,
      purchase:g.purchase,extra:g.extra,floor:Garment.trialTerms(g).floor,
      evidence:intent==='adoptReference' && !ref.demand?.price ? g.quotes.filter(q=>ref.compared.includes(q.id)).map(q=>({id:q.id,source:q.source,excerpt:q.raw,listing_price_yuan:Garment.yuan(q.price),shipping_yuan:Garment.yuan(q.shipping),match_type:q.match,conditions:q.conditions})) : [],
      contribution:Garment.scenario(g,price).contribution,basis:intent==='adoptCustom'?'店主自定':ref.basis,
      ...(intent==='adoptReference' && ref.demand?.price?{demand:ref.demand}:{}),
      quoteIds:intent==='adoptCustom'||ref?.demand?.price?[]:ref.selected.slice()});
    p.prices=[price];
  }
  g.trial=trial;g.updatedAt=stamp();
  if(productBoard(p))followBoard('product-'+p.id);
  await persist();
  if(intent==='competition'){openBoard('product-'+p.id);return;}
  if(intent==='export'){
    const link=document.createElement('a');
    link.href='/api/garment-export?product='+encodeURIComponent(p.id)+'&revision='+revision;
    link.download='';document.body.appendChild(link);link.click();link.remove();
    notify('已保存本次试算并生成 JSON');return;
  }
  render('garment-prices');notify(intent==='save'?'试算已保存':'试卖价已采用');
}
function garmentPage(page,p) {
  if(page==='photo-intake')return photoPage();
  if(page==='intake')return garmentIntakePage();
  if(page==='garment-profile')return profilePage(p);
  if(!p?.garment)return garmentIntakePage();
  return page==='garment-quotes'?quotesPage(p):garmentsPrices(p);
}
async function garmentAction(action,p,el) {
  switch(action){
    case 'garment-new': garmentDraft=null;quoteLeads=[];go('intake');break;
    case 'garment-edit-profile': garmentDraft=null;go('garment-profile');break;
    case 'garment-search': await searchGarment(p,el);break;
    case 'garment-add-quote': quoteDialog(p);break;
    case 'garment-edit-quote': quoteDialog(p,p.garment.quotes.find(q=>q.id===el.dataset.id));break;
    case 'garment-lead': quoteDialog(p,quoteLeads.filter(l=>l.productId===p.id)[Number(el.dataset.index)]);break;
    case 'garment-read-quote': {
      const f=el.form, hints=Garment.quoteHints(p,f.elements.raw.value);
      for(const [key,val] of Object.entries(hints)) if(val!=='' && (!f.elements[key].value||f.elements[key].value==='unknown')) f.elements[key].value=val;
      notify('已提取原文线索，请核对价格、条件及同款关系');break;
    }
    case 'garment-ai-quote': {
      const form=el.form,raw=form.elements.raw.value,status=form.querySelector('.quote-ai');
      if(!raw.trim())throw Error('请先粘贴报价原文。');
      el.disabled=true;status.textContent='正在核对原文…';
      try {
        const out=await aiCall('garment-evidence',{raw,product:Garment.identity(p)});
        if(!form.isConnected||form.elements.raw.value!==raw)return;
        if(out.identity&&!form.elements.reason.value)form.elements.reason.value=out.identity;
        if(out.condition&&!form.elements.conditions.value)form.elements.conditions.value=out.condition;
        status.textContent=out.model+' · '+(out.identity||'未找到明确身份原句')+' · '+(out.condition||'未找到明确条件原句');
      }catch(e){status.textContent=e.message;}finally{el.disabled=false;}
      break;
    }
  }
}
