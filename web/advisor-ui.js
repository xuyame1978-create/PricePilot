'use strict';
const newConversation=()=>({messages:[],facts:{},result:null,sourceId:null,saved:false});
let conversation=(()=>{try{return JSON.parse(sessionStorage.getItem('pricing-chat-v1'))||newConversation();}catch{return newConversation();}})();
let advisorBusy=false,advisorError='',chatDraft='',advisorModel='';
function rememberConversation(){
  conversation.messages=conversation.messages.slice(-16);
  try{sessionStorage.setItem('pricing-chat-v1',JSON.stringify(conversation));}catch{}
}
function decisionText(d,f){
  if(!d?.price)return '尚缺报价和成本。';
  return `${f.product} ${f.serving||''}试卖 ${compact(d.price)} 元/${d.unit}。${d.basis}。`+
    (d.reference?`参照 ${d.reference.source}，${d.reference.context}。`:'')+
    (d.cost==null?'本店成本待补。':`已知单件变动成本 ${compact(d.cost)} 元，手续费率${f.fee===''?'暂按':'为'} ${compact(d.fee)}%，已知成本保本线 ${compact(d.floor)} 元，单件贡献 ${compact(d.contribution)} 元。固定成本另计。`)+
    (d.assumed?'暂按目标贡献率 20% 试算。':'')+
    (d.testContribution!=null?'试算卖 '+compact(d.test)+' 元，每份'+(d.testContribution<0?'亏 ':'贡献 ')+compact(Math.abs(d.testContribution))+' 元。':'');
}
function optionAnalysis(d,f){
  const costs=PP.costSummary(f.costParts);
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
  const simulation=d.scenarios?.map(s=>`<tr><td>${esc(s.label)}</td><td>${compact(s.price)}</td><td>${s.units}</td><td>${compact(s.revenue)}</td><td>${compact(s.contribution)}</td><td>${s.remaining}</td></tr>`).join('');
  return parts+`<h3>候选售价</h3><div class="table-wrap"><table><thead><tr><th>单件售价</th><th>单件销售贡献</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${peers?`<details><summary>店主观察到的相似款报价</summary><p>${esc([f.brief.style,f.brief.attributes].filter(Boolean).join(' · '))}</p><ul>${peers}</ul><p>尚未独立核实各店成交价、优惠和销量。充绒量相同仍需核对尺码、蓬松度、做工和品牌。</p></details>`:''}
    ${f.brief.segments?`<details><summary>顾客支付意愿与调价观察</summary><p>以下是试卖假设。价格敏感型更在意同类商品的实际到手价；品质偏好型可能为可核对的用料和做工多付；体验偏好型更看重试穿、版型与售后。各类顾客愿意多付多少仍待实测。</p><p>记录相近时段的客流、试穿、成交、退货与剩余尺码。如果竞品降价、换季库存积压，复核低价档；若顾客认可穿着体验且高价档总贡献更高，再考虑提价。</p></details>`:''}
    ${simulation?`<details><summary>查看三种销量情景</summary><p>库存 ${f.brief.quantity} 件。三个情景分别取库存的 30%、60%、90%，四舍五入到整件。各档使用相同销量便于对照，实际需求须用试卖验证。金额单位为元。</p><div class="table-wrap"><table><thead><tr><th>假设</th><th>售价</th><th>件数</th><th>销售额</th><th>销售贡献</th><th>剩余</th></tr></thead><tbody>${simulation}</tbody></table></div></details>`:''}`;
}
function decisionCard(result){
  if(!result)return '';
  const {decision:d,facts:f}=result;
  const ref=d.reference;
  return `<section class="advisor-card"><div class="row"><b>${esc(f.product)} ${esc(f.serving)}</b><span>${esc(d.basis)}</span></div>
    ${d.price?`<h2>${compact(d.price)} 元 <small>/ ${esc(d.unit)}</small></h2>`:'<h3>补一个成本就能继续</h3>'}
    ${ref?`<p>行情参照 ${compact(d.anchor)} 元。${esc(ref.relation||ref.label)}${ref.menuSize?' · '+ref.menuSize+' 毫升/杯':''}。${ref.needsConfirmation?'请核对本店规格和渠道。':''}</p>`:''}
    ${d.cost!=null?`<p>单份成本 ${compact(d.cost)} 元 · 保本价 ${compact(d.floor)} 元${d.price?' · 单份贡献 '+compact(d.contribution)+' 元':''}。</p>
    <p>${f.fee===''?'手续费暂按 0%':`手续费率 ${compact(d.fee)}%`}。${d.assumed?'行情缺失或参照价未超过保本价，暂按 20% 目标贡献率试算，可在下方修改。':f.margin!==''?'店主目标贡献率 '+compact(d.margin)+'%。':''}</p>`:'<p>成本待补，暂不能判断每份赚多少。</p>'}
    ${d.test!=null?`<p>试算售价 ${compact(d.test)} 元，${d.testContribution==null?'单份贡献待补成本':d.testContribution<0?'每份亏 '+compact(-d.testContribution)+' 元':'单份贡献 '+compact(d.testContribution)+' 元'}。</p>`:''}
    ${optionAnalysis(d,f)}
    ${result.warning?`<p>${esc(result.warning)}</p>`:''}
    <details><summary>查看定价依据</summary>
    ${d.count?`<p>本组 ${d.count} 个来源。按同类销售单位的价格排序，取中位一档，偶数时取较低一档。</p>`:''}
    ${d.evidence.map(q=>`<p>${sourceHTML(q)} · ${esc(q.context)}${q.published?' · 发布于 '+esc(q.published):''} · 查询于 ${esc(new Date(q.observedAt).toLocaleDateString('zh-CN'))}</p>`).join('')}
    ${d.cost!=null?`<p>成本目标价 = 单份变动成本 ÷（1 − 手续费率 − 目标贡献率），向上取整到分。${d.target!=null?'本次成本目标价 '+compact(d.target)+' 元。':''}有行情时取参照价与成本目标价中较高的一项。固定成本另计。</p>`:''}
    </details>
    ${d.price?`<button type="button" class="primary" data-act="advisor-adopt" ${conversation.saved||advisorBusy?'disabled':''}>${conversation.saved?'已存入商品账本':'采用这个试卖价'}</button>`:''}</section>`;
}
function advisorPanel(){
  const f=conversation.facts;
  return `<section class="advisor-panel" id="advisor"><div class="row"><h1>和 AI 商量定价</h1><button type="button" data-act="advisor-clear" class="text" ${advisorBusy?'disabled':''}>新对话</button></div>
    <div id="advisor-status" class="footnote">${esc(advisorModel||'正在读取模型设置…')} · 云端模型会收到本轮对话和定价依据。</div>
    <div class="advisor-log" role="log">${conversation.messages.map(t=>`<div class="chat-turn ${t.role==='user'?'mine':''}"><small>${t.role==='user'?'你':esc(t.model||'定价助手')}</small><p>${esc(t.text)}</p></div>`).join('')}</div>
    <form id="advisor-chat"><label class="field"><span>你的定价问题</span><textarea name="message" maxlength="8000" rows="3" required placeholder="说说想卖的商品，或追问刚才的价格是怎么算的">${esc(chatDraft)}</textarea></label>
    <div class="row"><span role="status">${advisorBusy?'正在核对，请稍候…':''}</span><button class="primary" ${advisorBusy?'disabled':''}>发送</button></div></form>
    ${advisorError?`<p role="alert">${esc(advisorError)} ${button('model-settings','模型接入','secondary')}</p>`:''}
    ${decisionCard(conversation.result)}
    <details class="advisor-parameters" ${conversation.result&&!conversation.result.decision.price?'open':''}><summary>填写成本、规格或目标，直接试算</summary>
    <form id="advisor-direct">${field('商品名称','product',f.product||'')}${field('单份容量或重量（选填，含单位）','serving',f.serving||'',{optional:true})}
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
async function askAdvisor(message,facts,sourceId){
  if(advisorBusy)return;
  const direct=!!facts, previous=conversation.result,history=conversation.messages.slice();
  if(direct && previous && facts.product===conversation.facts.product && !sourceId){
    facts={...conversation.facts,...facts};
    if(facts.cost!==conversation.facts.cost)delete facts.costParts;
  }
  advisorBusy=true;advisorError='';chatDraft='';
  const text=message||('给'+facts.product+' '+(facts.serving||'')+'核算试卖价'+(facts.cost?'，每份成本 '+facts.cost+' 元':''));
  conversation.messages.push({role:'user',text});repaintAdvisor();
  try{
    const r=await aiCall('advisor',{message:text,direct,facts:facts||conversation.facts,history,previous:previous?decisionText(previous.decision,previous.facts):''});
    if(r.decision){
      const changed=r.facts.product!==conversation.facts.product;
      conversation.sourceId=sourceId??(changed?null:conversation.sourceId);
      conversation.facts=r.facts;conversation.result=r;conversation.saved=false;
    }
    if(!r.decision && r.facts)conversation.facts=r.facts;
    conversation.messages.push({role:'assistant',model:r.model,text:r.reply+(r.decision?.price?'\n'+decisionText(r.decision,r.facts):'')});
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
  conversation.messages.push({role:'assistant',text:snapshot?decisionText(snapshot.decision,snapshot.facts):
    '我们可以继续核算 '+conversation.facts.product+'。'+(p?.cost==null?'每份变动成本合计多少元？':'已带入账本成本 '+compact(p.cost)+' 元。')});
  if(snapshot && snapshot.decision.cost===p.cost){conversation.result={...snapshot};conversation.saved=true;}
  advisorError='';chatDraft='';rememberConversation();go('home');
}
async function adoptAdvisor(el){
  const r=conversation.result;if(!r?.decision.price||advisorBusy||conversation.saved||el.disabled)return;
  el.disabled=true;
  const d=r.decision,q=d.reference,f=r.facts,name=PP.productSpec(f.product,f.serving).query;
  const ref={product:name,price:d.price,unit:d.unit,method:d.basis,quote:q?.context||decisionText(d,f),source:q?.source||'本店成本试算',
    url:q?.url||'',date:q?.observedAt||stamp(),area:q?.area||'',advisor:{facts:f,decision:d}};
  const product=db.products.find(p=>p.id===conversation.sourceId && !p.garment && (p.name===name||p.name===f.product));
  const saved=await saveReportPlan(name,d.price,d.cost,ref,product);
  conversation.sourceId=saved.id;
  conversation.saved=true;rememberConversation();go('compare');notify('试卖价已存入商品账本');
}
