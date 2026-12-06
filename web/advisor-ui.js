'use strict';
const newConversation=()=>({messages:[],facts:{},result:null,sourceId:null,saved:false});
let conversation=(()=>{try{return JSON.parse(sessionStorage.getItem('pricing-chat-v1'))||newConversation();}catch{return newConversation();}})();
let advisorBusy=false,advisorError='',chatDraft='',advisorModel='',trialDraft=null;
function rememberConversation(){
  conversation.messages=conversation.messages.slice(-16);
  try{sessionStorage.setItem('pricing-chat-v1',JSON.stringify(conversation));}catch{}
}
async function saveLatestPricing(result) {
  const last=db.latestPricing;
  db.latestPricing={facts:result.facts,decision:result.decision,model:result.model,warning:result.warning,demandInitialWarning:result.demandInitialWarning,sourceId:conversation.sourceId,competition:result.competition};
  db.resumeLatestPricing=true;
  if(last?.facts?.product===result.facts.product && last.facts.serving===result.facts.serving && last.curveSettings)
    db.latestPricing.curveSettings=last.curveSettings;
  await persist();
}

function decisionText(d,f){
  if(!d?.price)return '尚缺报价和成本。';
  return `${f.product} ${f.serving||''}试卖 ${compact(d.price)} 元/${d.unit}。${d.basis}。`+
    (d.demand?.price?'按本店实收、销量和报损比较等长时段。':d.reference?`参照 ${d.reference.source}，${d.reference.context}。`:'')+
    (d.cost==null?'本店成本待补。':`已知每${d.unit}变动成本 ${compact(d.cost)} 元，手续费率${f.fee===''?'暂按':'为'} ${compact(d.fee)}%，已知成本保本线 ${compact(d.floor)} 元，每${d.unit}贡献 ${compact(d.contribution)} 元。固定成本另计。`)+
    (d.marketCheck?d.marketCheck:'')+(d.assumed?'暂按目标贡献率 20% 试算。':'')+
    (d.testContribution!=null?'试算卖 '+compact(d.test)+' 元，每份'+(d.testContribution<0?'亏 ':'贡献 ')+compact(Math.abs(d.testContribution))+' 元。':'');
}
function optionAnalysis(d,f){
  const costs=PP.costSummary(f.costParts);
  if(d.retail)return packAnalysis(d,f,costs);
  const parts=costs.detail?`<p>店主提供的成本明细：${esc(costs.detail)}${costs.explicit?'；店主填写的单件合计优先采用':''}。未提供的费用待核，固定成本另计。</p>`:'';
  if(!d.options)return parts;
  const rows=d.options.map(o=>`<tr><td>${compact(o.price)} 元</td><td>${compact(o.contribution)} 元</td></tr>`).join('');
  const fill=s=>Number(/充绒量\s*(\d+(?:\.\d+)?)\s*(?:克|g)/i.exec(s)?.[1]);
  const own=fill(f.brief.attributes);
  const peers=f.brief.peers.map(r=>{
    const theirs=fill(r.excerpt),diff=theirs-own;
    const compare=Number.isFinite(diff)?(diff===0?'与本款充绒量相同。':`比本款${diff>0?'多':'少'} ${Math.abs(diff)} 克。`):'';
    return `<li>${esc(r.excerpt)}。${esc(compare)}</li>`;
  }).join('');
  return parts+`<h3>候选售价</h3><div class="table-wrap"><table><thead><tr><th>单件售价</th><th>单件销售贡献</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${peers?`<details><summary>店主观察到的相似款报价</summary><p>${esc([f.brief.style,f.brief.attributes].filter(Boolean).join(' · '))}</p><ul>${peers}</ul><p>尚未独立核实各店成交价、优惠和销量。充绒量相同仍需核对尺码、蓬松度、做工和品牌。</p></details>`:''}
    ${f.brief.segments?`<details><summary>顾客支付意愿与调价观察</summary><p>以下是试卖假设。价格敏感型更在意同类商品的实际到手价；品质偏好型可能为可核对的用料和做工多付；体验偏好型更看重试穿、版型与售后。各类顾客愿意多付多少仍待实测。</p><p>记录相近时段的客流、试穿、成交、退货与剩余尺码。如果竞品降价、换季库存积压，复核低价档；若顾客认可穿着体验且高价档总贡献更高，再考虑提价。</p></details>`:''}
    `;
}
function packAnalysis(d,f,costs){
  const r=d.retail,{sale,piece,count}=r.pack;
  const money=PP.cash;
  const table=(head,rows)=>`<div class="table-wrap"><table><thead><tr>${head.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  const options=d.options||[], offers=r.offers;
  const priceRows=options.map(o=>[money(o.price),money(o.contribution),(100*o.contribution/o.price).toFixed(2)+'%']);
  const ownCotton=/(\d+(?:\.\d+)?)\s*%\s*棉|棉含量\s*(\d+(?:\.\d+)?)\s*%/.exec(r.profile);
  function differences(o){
    const theirCotton=/棉含量\s*(\d+(?:\.\d+)?)\s*%/.exec(o.raw);
    const fabric=ownCotton && theirCotton?`棉含量 ${theirCotton[1]}%，本款 ${ownCotton[1]||ownCotton[2]}%。`:'';
    return fabric+o.raw.replace(/^[-•*]\s*/,'');
  }
  const quoteRows=offers.map(o=>[esc(o.label)+'款',o.pieces?money(o.total/o.pieces):'数量待核',
    money(o.total)+' 元',o.pieces?o.pieces+' '+piece:'待核',esc(o.condition)+' · '+(o.comparable?'同数量普通价，可对照':o.conditional?'附条件参照':'不同包装参照')]);
  const trialPrice=r.comparison?.from??d.price;
  const coupons=offers.filter(o=>o.conditional && o.packs>1).map(o=>{
    const regular=offers.find(q=>q.label===o.label && q.comparable);
    if(!regular || trialPrice==null || o.pieces!==count*o.packs)return '';
    const diff=trialPrice-regular.total;
    const perPack=o.total/o.packs, delta=trialPrice-perPack;
    return `<p>只想买 ${count} ${piece}的顾客，本店一${sale} ${money(trialPrice)} 元，${esc(o.label)} 款普通价 ${money(regular.total)} 元，${diff===0?'两者同价':'本店'+(diff<0?'少付':'多付')+' '+money(Math.abs(diff))+' 元'}。对方券后须一次买 ${o.pieces} ${piece}、付 ${money(o.total)} 元，折合每 ${count} ${piece} ${money(perPack)} 元，${delta===0?'与本店持平':'比本店每'+sale+(delta>0?'便宜':'贵')+' '+money(Math.abs(delta))+' 元'}。${o.total>trialPrice?'若选这笔多件优惠，今天要多付 '+money(o.total-trialPrice)+' 元。':''}</p>`;
  }).join('');
  const e=r.equivalence;
  const threshold=!e?'':e.needed==null?'<p>按当前贡献无法计算正的追平销量。</p>':
    `<p>${money(e.from)} 元卖 ${e.units} ${sale}，总贡献 ${money(e.goal)} 元。改卖 ${money(e.to)} 元，每${sale}贡献 ${money(e.per)} 元。${money(e.goal)} ÷ ${money(e.per)} 向上取整是 <strong>${e.needed} ${sale}</strong>（${e.extra>=0?'多卖':'少卖'} ${Math.abs(e.extra)} ${sale}）。卖 ${e.needed-1} ${sale}贡献 ${money((e.needed-1)*e.per)} 元，卖 ${e.needed} ${sale}贡献 ${money(e.needed*e.per)} 元。${e.within===false?'当前库存不足以达到该目标。':''}</p>`;
  const low=options.filter(o=>o.price<d.price && o.contribution>0).pop();
  const high=options.find(o=>o.price>d.price);
  return `<h3>${r.demo?'题设演示数据':'本店输入'}与成本核算</h3>
    <p>每${sale} ${count} ${piece}${f.brief.quantity?'，库存 '+f.brief.quantity+' '+sale+'（共 '+f.brief.quantity*count+' '+piece+'）':''}。${esc(costs.detail)}${d.cost==null?'':`。每${sale}变动成本 <b>${money(d.cost)} 元</b>，折合每${piece} <b>${money(d.cost/count)} 元</b>`}。固定开支另计。</p>
    ${r.profile?`<details><summary>核对商品标签与材料</summary><p>${esc(r.profile)}</p></details>`:''}
    ${offers.length?`<h3>同类商品的购买门槛</h3><p>按提供的报价换算。相同数量可以直接比较一次支出，品质和品牌仍需逐款核对。</p>
    ${table(['商品','元 / '+piece,'一次至少支付','一次拿到','条件与可比性'],quoteRows)}
    <details><summary>查看逐款报价与品质差异</summary>${offers.filter(o=>o.packs===1).map(o=>'<p>'+esc(differences(o))+'</p>').join('')}</details>${coupons}`:''}
    ${priceRows.length?`<h3>候选${sale}价与贡献</h3>${table(['元 / '+sale,'每'+sale+'贡献（元）','贡献率'],priceRows)}`:''}
    ${d.packAnchor!=null?`<p>普通同数量报价的中位数为 ${money(d.packAnchor)} 元。${options.length?'在达到成本目标的候选价里，首试最接近这个位置的一档。':'结合该位置与已知成本目标选取试卖价。'}</p>`:''}
    ${d.price?`<p><strong>货架价：每${sale} ${money(d.price)} 元，共 ${count} ${piece}。</strong>${low?'价格阻力持续时可小范围试 '+money(low.price)+' 元。':''}${high?'高价备选为 '+money(high.price)+' 元，需用实际成交验证。':''}</p>`:''}
    ${threshold?'<h3>降价要多卖多少</h3>'+threshold:''}
    ${d.scenarios?.length?`<details><summary>${r.days?r.days+' 天':''}销量假设与库存（${d.scenarios.length} 组）</summary><p>保守、中性、乐观分别假设售出库存的 30%、60%、90%，取整到${sale}。每个价格使用相同数量独立比较，期间假设不补货。</p>${table(['假设','元 / '+sale,'售出（'+sale+'）','销售额（元）','总贡献（元）','剩余（'+sale+'）'],d.scenarios.map(s=>[s.label,money(s.price),s.units,money(s.revenue),money(s.contribution),s.remaining]))}</details>`:''}
    <details><summary>顾客如何比较，以及何时换价</summary><p>价格敏感型会比较每${piece}单价，也会看今天最少要付多少钱。只需要一${piece}时，能单买的商品可能更合适。品质偏好型会核对标签、手感和做工，耐用性等性能仍需试用或检测。便利偏好型会看一${sale}的款式和配色是否都用得上。</p>
    <p>${r.days?'记录 '+r.days+' 天的试卖。':''}记录相近时段的客流、拿起后放回的原因、成交${sale}数、折扣、退货和实际总贡献。常有人拿单买价来比，就记录对方需要的数量；竞品取消券，先核实新门槛；拿起又放回，问清是价格、配色、尺码还是整${sale}数量。只有在可比时段看到调价后总贡献提高，才保留新价。</p>
    <p>试卖仍需观察本店实际需求和退货。要核算净利润，还需固定成本分摊。各类顾客占比和价格弹性保留为未知。</p></details>`;
}
function decisionCard(result){
  if(!result)return '';
  const {decision:d,facts:f}=result;
  const ref=d.reference;
  return `<section class="advisor-card"><div class="row"><b>${esc(f.product)} ${esc(f.serving)}</b><span>${esc(d.basis)}</span></div>
    ${d.price?`<h2>${compact(d.price)} 元 <small>/ ${esc(d.unit)}</small></h2>`:d.cost===0?'<h3>成本为零，尚缺可核对的价格参照</h3>':'<h3>补一个成本就能继续</h3>'}
    ${ref?`<p>行情参照 ${compact(d.anchor)} 元。${esc(ref.relation||ref.label)}${ref.menuSize?' · '+ref.menuSize+' 毫升/杯':''}。${ref.needsConfirmation?'请核对本店规格和渠道。':''}</p>`:''}
    ${d.marketCheck?`<p>${esc(d.marketCheck)}</p>`:''}
    ${d.cost!=null?`<p>每${esc(d.unit)}成本 ${compact(d.cost)} 元 · 保本价 ${compact(d.floor)} 元${d.price?' · 每'+esc(d.unit)+'贡献 '+compact(d.contribution)+' 元':''}。</p>
    <p>${f.fee===''?'手续费暂按 0%':`手续费率 ${compact(d.fee)}%`}。${d.assumed?(d.packAnchor!=null?'筛选候选价时暂按 20% 目标贡献率，可在下方修改。':'行情缺失或参照价未超过保本价，暂按 20% 目标贡献率试算，可在下方修改。'):f.margin!==''?'店主目标贡献率 '+compact(d.margin)+'%。':''}</p>`:'<p>成本待补，暂不能判断每份赚多少。</p>'}
    ${d.test!=null?`<p>试算售价 ${compact(d.test)} 元，${d.testContribution==null?'单份贡献待补成本':d.testContribution<0?'每份亏 '+compact(-d.testContribution)+' 元':'单份贡献 '+compact(d.testContribution)+' 元'}。</p>`:''}
    ${optionAnalysis(d,f)}
    ${demandPanel(d.demand,d.unit,d.demandBase?.price??d.price,d.fee,d.cost,d.options?.map(o=>o.price))}
    ${result.warning?`<p>${esc(result.warning)} ${/连接海纳|海纳尚未连接|密钥|权限/.test(result.warning)?'<a href="#price-api">打开比价接口</a>':''}</p>`:''}
    <details><summary>查看定价依据</summary>
    ${d.attempts?.length?`<h3>本次查价</h3>${d.attempts.map(a=>'<p>'+esc(a.query)+' · '+(a.error?'查询未完成':'返回 '+esc(a.total)+' 条')+'</p>').join('')}`:''}
    ${d.count && !d.marketCheck?`<p>本组 ${d.count} 个来源。按同类销售单位的价格排序，取中位一档，偶数时取较低一档。</p>`:''}
    ${d.marketCheck && d.anchor?'<p>相同店家只计一次。至少两家且过半的可比店家落在同一价带，带内最高价至多比最低价高 25%。取带内中位数，偶数时取中间两价的平均。</p>':''}
    ${d.attempts && d.count===1?'<p>当前最接近的规格只有一个可用来源，试卖时还需核对其他门店。</p>':''}
    ${d.evidence.map(q=>`<p>${sourceHTML(q)} · ${esc(q.context)}${q.published?' · 发布于 '+esc(q.published):''} · 查询于 ${esc(new Date(q.observedAt).toLocaleDateString('zh-CN'))}</p>`).join('')}
    ${otherQuoteEvidence([...(d.heldOffers||[]),...(d.otherOffers||[])])}
    ${conditionalEvidence(d.conditionalOffers)}
    ${d.cost!=null?`<p>成本目标价 = 单份变动成本 ÷（1 − 手续费率 − 目标贡献率），向上取整到分。${d.target!=null?'本次成本目标价 '+compact(d.target)+' 元。':''}${d.demand?.price?'本次由本店销量和时段贡献选价，成本目标价仅供对照。':d.packAnchor!=null?'普通同数量报价用于在满足目标的候选价中选档。':d.anchor?'本次取行情参照与成本目标价中较高的一项。':'本次试卖起点来自成本目标。'}固定成本另计。</p>`:''}
    </details>
    ${d.price?`<div class="hero-actions"><button type="button" class="primary" data-act="advisor-adopt" ${conversation.saved||advisorBusy?'disabled':''}>${conversation.saved?'已存入商品账本':'采用这个试卖价'}</button></div>`:''}</section>`;
}
function advisorPanel(){
  const f=conversation.facts;
  const trial=trialDraft||f;
  return `<section class="advisor-panel" id="advisor"><h1>新品试卖定价</h1>
    <form id="advisor-trial"><div class="api-grid">${field('商品名称','product',trial.product||'',{placeholder:'例如女式中长款羽绒服',maxLength:100})}
    ${field('销售规格','serving',trial.serving||'',{placeholder:'每件充绒180克、每盒3双或700毫升/杯',maxLength:100})}</div>
    ${amountField('每个销售单位的总成本（元）','cost',trial.cost??'',{placeholder:'进货、包装、运输等合计'})}
    <p class="footnote">按卖给顾客的一件、一盒或一杯填写成本。整盒销售就填整盒成本。</p>
    <button class="primary" ${advisorBusy?'disabled':''}>查海纳并推荐试卖价</button>
    <span role="status">${advisorBusy && trialDraft?'正在检索并核对报价…':''}</span></form>
    ${advisorError?`<p role="alert">${esc(advisorError)} ${/模型/.test(advisorError)?button('model-settings','模型接入','secondary'):''}</p>`:''}
    ${trialDraft?'':decisionCard(conversation.result)}
    <div class="row"><h2>和 AI 商量定价</h2><button type="button" data-act="advisor-clear" class="text" ${advisorBusy?'disabled':''}>新对话</button></div>
    <div id="advisor-status" class="footnote">${esc(advisorModel||'正在读取模型设置…')} · 云端模型会收到本轮对话和定价依据。</div>
    <div class="advisor-log" role="log">${conversation.messages.map(t=>`<div class="chat-turn ${t.role==='user'?'mine':''}"><small>${t.role==='user'?'你':esc(t.model||'定价助手')}</small><p>${esc(t.text)}</p></div>`).join('')}</div>
    <form id="advisor-chat"><label class="field"><span>你的定价问题</span><textarea name="message" maxlength="8000" rows="3" required placeholder="说说想卖的商品，或追问刚才的价格是怎么算的">${esc(chatDraft)}</textarea></label>
    <div class="row"><span role="status">${advisorBusy?'正在核对，请稍候…':''}</span><button class="primary" ${advisorBusy?'disabled':''}>发送</button></div></form>
    <details class="advisor-parameters" ${conversation.result&&!conversation.result.decision.price?'open':''}><summary>填写成本、规格或目标，直接试算</summary>
    <form id="advisor-direct">${field('商品名称','product',f.product||'')}${field('销售规格（选填）','serving',f.serving||'',{optional:true,placeholder:'例如每盒3双、39—44码或700毫升'})}
    ${amountField('每份变动成本（元）','cost',f.cost||'',{optional:true})}
    ${amountField('手续费率（%）','fee',f.fee||'',{optional:true,max:99.99})}
    ${amountField('目标贡献率（%）','margin',f.margin||'',{optional:true,max:99.99})}
    <button class="secondary" ${advisorBusy?'disabled':''}>核算试卖价</button></form></details></section>`;
}
function repaintAdvisor(){
  const panel=$('#advisor');
  if(panel){panel.outerHTML=advisorPanel();const log=$('.advisor-log');log.scrollTop=log.scrollHeight;}
}
async function checkAdvisorModel(){
  const el=$('#advisor-status');if(!el)return;
  try{const s=await aiCall('status');advisorModel=s.model&&(s.provider!=='openai'||s.hasKey)?'当前模型 '+s.model:'尚未启用模型，可点右上角「模型接入」';}
  catch{advisorModel='暂时无法读取模型状态';}
  if(el.isConnected)el.textContent=advisorModel+' · 云端模型会收到本轮对话和定价依据。';
}
async function askAdvisor(message,facts,sourceId,freshTrial=false){
  if(advisorBusy)return;
  const direct=!!facts, previous=conversation.result,history=conversation.messages.slice();
  if(freshTrial){
    trialDraft={...facts};
    const last=conversation.facts;
    if(last.hainaTrial && facts.product===last.product && facts.serving===last.serving){
      facts={...facts,fee:last.fee,margin:last.margin,brief:{quantity:last.brief?.quantity}};
    }
    facts.hainaTrial=true;
  }
  if(!freshTrial && direct && previous && facts.product===conversation.facts.product && !sourceId){
    facts={...conversation.facts,...facts};
    if(facts.cost!==conversation.facts.cost)delete facts.costParts;
  }
  advisorBusy=true;advisorError='';chatDraft='';
  const text=message||('给'+facts.product+' '+(facts.serving||'')+'核算试卖价'+(facts.cost?'，每份成本 '+facts.cost+' 元':''));
  conversation.messages.push({role:'user',text});repaintAdvisor();
  try{
    const r=await aiCall('advisor',{message:text,direct,facts:facts||conversation.facts,productId:sourceId??conversation.sourceId,history,previous:previous?decisionText(previous.decision,previous.facts):''});
    if(r.decision){
      const changed=r.facts.product!==conversation.facts.product || freshTrial && r.facts.serving!==conversation.facts.serving;
      if(!changed && r.facts.serving===previous?.facts.serving)r.competition=previous?.competition;
      conversation.sourceId=r.productId??sourceId??(changed?null:conversation.sourceId);
      conversation.facts=r.facts;conversation.result=r;conversation.saved=false;
    }
    if(!r.decision && r.facts)conversation.facts=r.facts;
    trialDraft=null;
    conversation.messages.push({role:'assistant',model:r.model,text:r.reply+(r.decision?.price?'\n'+decisionText(r.decision,r.facts):'')});
    if(r.decision?.price)await saveLatestPricing(r).catch(issue);
  }catch(e){advisorError=e.message;chatDraft=direct?'':text;conversation.messages.pop();}
  finally{advisorBusy=false;rememberConversation();repaintAdvisor();}
}
function resumePricing(p){
  if(advisorBusy)return;
  const snapshot=p?.report?.advisor;
  conversation=newConversation();
  conversation.sourceId=p?.id||null;
  conversation.facts=snapshot?{...snapshot.facts,cost:p.cost==null?'':cash(p.cost)}:{
    product:p?.name||articleDraft.product,serving:p?'':articleDraft.serving,cost:p?.cost==null?'':cash(p.cost)};
  if(snapshot && snapshot.decision.cost!==p.cost)delete conversation.facts.costParts;
  if(snapshot){conversation.result=Demand.apply(snapshot,p,p.cost);conversation.facts=conversation.result.facts;conversation.saved=conversation.result.decision.price===p.report.price && snapshot.decision.cost===p.cost;}
  conversation.messages.push({role:'assistant',text:snapshot?decisionText(conversation.result.decision,conversation.facts):
    '我们可以继续核算 '+conversation.facts.product+'。'+(p?.cost==null?'每份变动成本合计多少元？':'已带入账本成本 '+compact(p.cost)+' 元。')});
  advisorError='';chatDraft='';trialDraft=null;rememberConversation();go('home');
}
async function adoptAdvisor(el){
  const r=conversation.result;if(!r?.decision.price||advisorBusy||conversation.saved||el.disabled)return;
  el.disabled=true;
  const d=r.decision,q=d.demand?.price?null:d.reference,f=r.facts,name=PP.productSpec(f.product,f.serving,f.hainaTrial).query;
  const garment=Demand.match(db.products,f,conversation.sourceId);
  if(garment?.garment){
    db.current=garment.id;
    const terms=Garment.trialTerms(garment.garment);
    if(terms?.variable!==d.cost || (garment.garment.feeBps??0)!==d.fee){
      go('garment-profile');notify('请先核对档案成本和手续费，再采用本次售价');return;
    }
    const ref=Garment.trialOffer(garment);
    await submitTrial(garment,{price:cash(d.price),units:'',referenceUnits:''},ref?.price===d.price?'adoptReference':'adoptCustom');
    conversation.sourceId=garment.id;conversation.saved=true;rememberConversation();go('garment-prices');return;
  }
  const ref={product:name,price:d.price,unit:d.unit,method:d.basis,quote:q?.context||decisionText(d,f),source:d.demand?.price?'本店可比试卖时段':q?.source||(d.marketCheck && d.anchor?'多店可比报价与本店成本':d.retail?.demo?'题设演示报价与成本':d.packAnchor!=null?'店主提供的同数量报价与成本':'本店成本试算'),
    url:q?.url||'',date:q?.observedAt||stamp(),area:q?.area||'',advisor:{facts:f,decision:d,competition:r.competition}};
  const product=db.products.find(p=>p.id===conversation.sourceId && !p.garment && (p.name===name||p.name===f.product));
  const saved=await saveReportPlan(name,d.price,d.cost,ref,product);
  conversation.sourceId=saved.id;
  conversation.saved=true;rememberConversation();go('compare');notify('试卖价已存入商品账本');
}
