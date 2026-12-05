'use strict';
let boardSource='', boardBand='中性';
const boardNumber=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const boardMoney=cents=>'¥'+boardNumber.format(cents/100);

function advisorBoard(snapshot,name,cost) {
  if(!snapshot?.decision?.price)return null;
  const {facts,decision}=snapshot, brief=facts.brief;
  const prices=boardPrices([...(brief?.prices||[]),decision.price,decision.test]);
  return {name,stock:brief?.quantity??null,cost,prices,demand:decision.demand,unit:decision.retail?.pack.sale||brief?.saleUnit||(facts.hainaTrial?decision.unit:'件'),demo:!!decision.retail?.demo,days:decision.retail?.days||null,recommended:decision.price,test:decision.test??null,
    offers:HCMP.advisorOffers(facts,decision),equivalence:decision.retail?.equivalence,
    feeBps:facts.fee==='' || facts.fee==null ? null : decision.fee};
}
function boardPrices(values) {
  return [...new Set(values.filter(n=>Number.isSafeInteger(n) && n>0))].sort((a,b)=>a-b);
}
function productBoard(p) {
  let data=p.garment?HCMP.garmentBoard(p,Garment):advisorBoard(Demand.apply(p.report?.advisor,p,p.cost),p.name,p.cost);
  if(!data && !p.garment && p.records?.length && p.prices?.length){
    data={name:p.name,unit:p.report?.unit||'件',cost:p.cost,feeBps:p.report?.feeBps??null,stock:null,
      prices:boardPrices(p.prices),recommended:p.plans?.at(-1)?.price??p.report?.price,offers:[]};
  }
  if(data && !data.demo){
    const {study}=productStudy(p);
    data.demand=study;
    if(study.price){data.recommended=study.price;data.prices=boardPrices([...data.prices,study.price]);}
  }
  return data;
}
function boardSources() {
  const sources=[];
  const r=db.latestPricing || conversation.result;
  const chat=advisorBoard(r,r?.facts.product,r?.decision.cost);
  if(chat)sources.push({key:'chat',type:'最近定价对话',data:chat,owner:r,settingsOwner:db.products.find(p=>p.id===r.sourceId)||r});
  if(db.scenarioBoard)sources.push({key:'draft',type:'独立试算',data:db.scenarioBoard,owner:db.scenarioBoard,settingsOwner:db.scenarioBoard});
  for(const p of db.products){
    const data=productBoard(p);
    if(data)sources.push({key:'product-'+p.id,type:'商品账本',data,owner:p.garment || p.report?.advisor || p,settingsOwner:p});
  }
  return sources;
}
function followBoard(key) {
  boardSource=key;
  db.activeBoard=key;
}
async function syncAdvisorBoard(result) {
  const last=db.latestPricing;
  db.latestPricing={facts:result.facts,decision:result.decision,model:result.model,warning:result.warning,demandInitialWarning:result.demandInitialWarning,sourceId:conversation.sourceId,competition:result.competition};
  db.resumeLatestPricing=true;
  if(last?.facts?.product===result.facts.product && last.facts.serving===result.facts.serving && last.curveSettings)
    db.latestPricing.curveSettings=last.curveSettings;
  followBoard('chat');
  if(page==='scenarios'){
    if(modal.open)modal.addEventListener('close',()=>{if(page==='scenarios')render('scenarios');},{once:true});
    else render('scenarios');
  }
  await persist();
}
function openBoard(key) {
  boardSource=key;
  boardBand='中性';
  go('scenarios');
}
function boardRows(data) {
  const options=data.prices.map(price=>({price,contribution:PP.priceContribution(price,data.cost,data.feeBps??0)}));
  return PP.salesScenarios(data.stock,options);
}
function boardButton(source) {
  return `<button type="button" class="secondary" data-act="board-open" data-source="${esc(source)}">查看销量情景看板与竞争试算</button>`;
}
function boardForm(data) {
  const unit=esc(data?.unit||'件');
  return `<form id="scenario-form">
    ${field('商品名称','name',data?.name||'')}
    <div class="api-grid">${amountField('试算库存（'+unit+'，选填）','stock',data?.stock??'',{min:1,max:100000,step:1,optional:true})}
    ${amountField('每'+unit+'已知变动成本（元）','cost',data?.cost!=null?cash(data.cost):'')}</div>
    ${field('候选售价（元，用顿号或空格分隔）','prices',data?data.prices.map(compact).join('、'):'')}
    ${amountField('成交手续费率（%，未知可留空）','fee',data?.feeBps==null?'':compact(data.feeBps),{optional:true,max:99.99})}
    <p class="footnote">保存为本机独立试算，只更新看板参数。</p>${errLine}
    <button class="primary">更新看板</button></form>`;
}
async function saveBoardInput(v) {
  const name=v.name.trim();
  if(!name)throw Error('请填写商品名称。');
  const prices=[...new Set(v.prices.normalize('NFKC').trim().split(/[\s、,，;；]+/).map(x=>PP.money(x,'候选售价')))].sort((a,b)=>a-b);
  if(prices.length>10 || prices.includes(0))throw Error('请填入 1 至 10 个大于零的候选售价。');
  const data={name,stock:v.stock===''?null:PP.quantity(v.stock,false),cost:PP.money(v.cost,'单件成本'),prices,
    feeBps:v.fee.trim()===''?null:PP.money(v.fee,'手续费率',99.99)};
  const source=boardSources().find(s=>s.key===boardSource)?.data;
  if(source?.name===name){
    data.unit=source.unit;
    data.demo=source.demo;
    data.days=source.days;
    data.offers=source.offers;
    data.competition=boardSources().find(s=>s.key===boardSource)?.owner.competition;
    data.curveSettings=boardSources().find(s=>s.key===boardSource)?.settingsOwner.curveSettings;
  }
  db.scenarioBoard=data;
  followBoard('draft');
  await persist();render('scenarios');
}
function boardChart(data,rows) {
  const unit=esc(data.unit||'件');
  const active=rows.filter(r=>r.label===boardBand);
  const first=active[0];
  // One scale across prices, metrics and demand scenarios; losses extend left of zero.
  const min=Math.min(0,...rows.map(r=>r.contribution));
  const max=Math.max(0,...rows.map(r=>r.revenue),...rows.map(r=>r.contribution));
  const span=max-min||1;
  const origin=-100*min/span;
  function meter(value,key) {
    const left=value<0?(value-min)*100/span:origin;
    return `<div class="board-bar-line"><span class="board-track" aria-hidden="true" style="--zero:${origin}%"><i class="${value<0?'loss':key}" style="left:${left}%;width:${Math.abs(value)*100/span}%"></i></span><span class="sr">${key==='revenue'?'销售额':'销售贡献'}</span><b class="${value<0?'board-loss':''}">${boardMoney(value)}</b></div>`;
  }
  const chart=active.map(r=>`<div class="board-chart-row"><strong class="board-price">${boardMoney(r.price)}</strong><div class="board-bar-pair">${meter(r.revenue,'revenue')}${meter(r.contribution,'contribution')}</div></div>`).join('');
  const percent=100*first.units/data.stock;
  return `<div class="board-panels"><section class="board-box board-stock"><h2>库存去向</h2>
    <div class="board-donut" style="--sold:${percent}%"><div><small>假设售出</small><strong>${boardNumber.format(first.units)}<em> ${unit}</em></strong></div></div>
    <dl><div><dt><i></i>假设售出</dt><dd>${boardNumber.format(first.units)} ${unit}</dd></div><div><dt><i></i>剩余库存</dt><dd>${boardNumber.format(first.remaining)} ${unit}</dd></div></dl></section>
    <section class="board-box board-chart"><h2>各售价的销售额与贡献</h2>
    <div class="board-legend"><span><i></i>销售额</span><span><i></i>销售贡献</span></div>
    ${chart}<p class="footnote">销售贡献已扣单件变动成本和试算手续费，固定成本另计。</p></section></div>`;
}
function scenarioPage() {
  const sources=boardSources();
  const selected=sources.find(s=>s.key===(boardSource || db.activeBoard)) ||
    sources.find(s=>s.key==='chat') || sources.find(s=>s.key==='product-'+db.current) || sources[0];
  const head='<h1>销量与利润看板</h1>';
  if(!selected)return `<section class="scenario-page">${head}<div class="board-box board-empty"><h2>试算一款商品的利润曲线</h2><p>填入商品成本和一个参考售价，就能拖动价格，比较需求和总贡献。</p>${button('board-edit','填写试算参数','primary')}</div></section>`;
  boardSource=selected.key;
  const d=selected.data, unit=esc(d.unit||'件');
  const picker=sources.length>1?`<label class="board-picker">看板数据<select id="board-source">${sources.map(s=>`<option value="${esc(s.key)}" ${s.key===selected.key?'selected':''}>${esc(s.type)} · ${esc(s.data.name)}</option>`).join('')}</select></label>`:'';
  const heading=`<div class="board-heading"><div>${head}<p><strong>${esc(d.name)}</strong> · ${esc(selected.type)}${d.demo?' · 演示数据':''}${d.days?' · '+Number(d.days)+' 天试卖':''}</p></div>
    <div class="board-controls">${picker}${button('board-edit','调整试算参数','secondary')}</div></div>
    <div class="board-inputs">${d.recommended?'<span>推荐试卖价 <b>'+boardMoney(d.recommended)+'</b></span>':''}${d.test && d.test!==d.recommended?'<span>自定试售价 <b>'+boardMoney(d.test)+'</b></span>':''}<span>试算库存 <b>${d.stock==null?'待补':boardNumber.format(d.stock)+' '+unit}</b></span><span>每${unit}成本 <b>${d.cost==null?'待补':boardMoney(d.cost)}</b></span><span>手续费率 <b>${d.feeBps==null?'暂按 0':compact(d.feeBps)}%</b></span></div>`;
  if(d.stock==null || d.cost==null){
    const missing=[d.stock==null?'库存数量':'',d.cost==null?'单件成本':''].filter(Boolean).join('和');
    const complete=selected.key==='chat' && db.latestPricing
      ?`<form id="board-complete">${d.stock==null?amountField('这批有多少'+unit+'？','stock','',{min:1,max:100000,step:1}):''}${d.cost==null?amountField('每件已知变动成本（元）','cost',''):''}${errLine}<button class="primary">更新定价与看板</button></form>`
      :button('board-edit','填写缺少的参数','secondary');
    return `<section class="scenario-page">${heading}${profitPanel(selected)}${demandPanel(d.demand,d.unit,d.recommended,d.feeBps,d.cost,d.prices)}<div class="board-box"><h2>补充${missing}即可查看销量情景</h2>${complete}</div></section>`;
  }
  const rows=boardRows(d);
  return `<section class="scenario-page">${heading}${profitPanel(selected)}${demandPanel(d.demand,d.unit,d.recommended,d.feeBps,d.cost,d.prices)}${competitionPanel(selected)}
    <details class="board-details inventory-scenarios"><summary>固定销量对照（按库存比例试算）</summary>
    <div class="board-switch" role="group" aria-label="选择销量情景">${PP.salesAssumptions.map(({label,percent})=>`<button type="button" data-act="board-band" data-band="${label}" aria-pressed="${label===boardBand}"><span>${label}</span><small>${boardNumber.format(rows.find(r=>r.label===label).units)} ${unit} · ${percent}%</small></button>`).join('')}</div>
    <div id="board-plot" aria-live="polite">${boardChart(d,rows)}</div>
    <p class="board-assumption">销量按库存比例四舍五入到整${unit}。同一情景的各售价使用相同销量，实际需求待试卖验证。</p>
    <details class="board-details"><summary>全部情景明细（${rows.length} 组）</summary><div class="table-wrap"><table><thead><tr><th>情景</th><th>试卖价</th><th>假设销量</th><th>销售额</th><th>销售贡献</th><th>剩余库存</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r.label}</td><td>${boardMoney(r.price)}</td><td>${r.units} ${unit}</td><td>${boardMoney(r.revenue)}</td><td>${boardMoney(r.contribution)}</td><td>${r.remaining} ${unit}</td></tr>`).join('')}</tbody></table></div></details></details>
    </section>`;
}
function boardAction(action,el) {
  if(action==='board-open'){openBoard(el.dataset.source);return;}
  const data=boardSources().find(s=>s.key===boardSource)?.data;
  if(action==='board-edit'){dialog('试算参数',boardForm(data));return;}
  if(action==='board-band' && data && PP.salesAssumptions.some(s=>s.label===el.dataset.band)){
    boardBand=el.dataset.band;
    for(const b of main.querySelectorAll('[data-band]'))b.setAttribute('aria-pressed',String(b.dataset.band===boardBand));
    $('#board-plot').innerHTML=boardChart(data,boardRows(data));
  }
}
