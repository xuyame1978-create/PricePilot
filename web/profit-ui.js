'use strict';
let activeProfitView=null;
const curveHistory=new Map();

function profitScope(source){
  return JSON.stringify([source.key,source.data.name,source.data.unit,source.owner.facts?.serving||'']);
}
function profitModes(source){
  const data=source.data,settings=source.settingsOwner.curveSettings||{};
  const choices=ProfitCurve.groups(data).map(group=>({
    id:JSON.stringify([group.store,group.label,group.sku]),mode:'observed',group,
    label:'本店实测 · '+[group.store,group.label,group.sku].filter(Boolean).join(' / ')
  }));
  if(source.owner.competition && data.stock!=null)choices.push({id:'competition',mode:'competition',config:source.owner.competition,label:'竞争情景 · 已设客群'});
  choices.push({id:'elastic',mode:'elastic',parameters:settings.elastic,label:'价格弹性模型 · 情景假设'});
  if(settings.manual)choices.push({id:'manual',mode:'manual',manual:settings.manual,label:'我的两档销量假设'});
  return choices;
}
function profitSaved(source){
  const key=profitScope(source);
  if(!curveHistory.has(key)){
    if(curveHistory.size>=80)curveHistory.delete(curveHistory.keys().next().value);
    curveHistory.set(key,{id:null,price:null});
  }
  return curveHistory.get(key);
}
function profitInputs(source){
  const {data}=source, points=source.settingsOwner.curveSettings?.manual||[], bounds=ProfitCurve.range(data);
  const unit=esc(data.unit||'件');
  return `<p>估计同一试卖周期内，两种售价各能卖多少${unit}。两档之间按直线估算销量。</p>
    ${[0,1].map(i=>`<div class="api-grid">${amountField(i?'较高售价（元）':'较低售价（元）','price'+i,cash(points[i]?.price??bounds[i]),{min:.01})}
      ${amountField('该价位销量（'+unit+'）','units'+i,points[i]?.units??'',{max:100000,step:1})}</div>`).join('')}`;
}
function curveForm(source){
  return `<form id="profit-manual" data-source="${esc(profitScope(source))}">${profitInputs(source)}${errLine}<button class="primary">按这两档销量画线</button></form>`;
}
function moneyAxis(cents){
  const amount=cents/100;
  return Math.abs(amount)>=100000?'¥'+boardNumber.format(amount/10000)+'万':boardMoney(cents);
}
function curveAmount(curve,value){
  return curve.indexed?boardNumber.format(value):boardMoney(value);
}
function elasticSettings(source){
  const p=source.settingsOwner.curveSettings?.elastic||{},d=source.data;
  return `<form id="profit-elastic-form" data-source="${esc(profitScope(source))}">
    ${amountField('基准售价（元）','reference',cash(p.reference??d.recommended??d.prices[0]),{min:.01})}
    ${amountField('基准价处的价格敏感度（弹性绝对值）','sensitivity',p.sensitivity??2,{min:.1,max:10})}
    <p class="footnote">填 2 表示在基准价附近，涨价 1%，需求约减少 2%。可用其他数值比较不同客群。</p>
    ${amountField('基准售价下本周期的需求量（'+esc(d.unit||'件')+'，选填）','baseline',p.baseline??'',{optional:true,max:100000,step:1})}
    <p class="footnote">按全程有货估计。留空时用指数比较，填写后可查看金额并计入试算库存。</p>
    ${errLine}<button class="primary">更新弹性曲线</button></form>`;
}
function profitPanel(source){
  activeProfitView=null;
  if(source.data.cost==null)return '<section class="board-box profit-box"><h2>售价与利润</h2><p>补上每份变动成本，即可拖动售价试算。</p></section>';
  const {data}=source, options=profitModes(source),saved=profitSaved(source);
  const choice=options.find(c=>c.id===saved.id)||options[0];
  const storedFixed=source.settingsOwner.curveSettings?.fixed?.[choice.id]??null;
  let curve;
  try{curve=ProfitCurve.build(data,{...choice,fixed:storedFixed});}catch(err){
    return `<section class="board-box profit-box"><h2>售价与利润</h2><p role="alert">${esc(err.message)}</p>
      ${profitPicker(options,choice)}${choice.mode==='elastic'?button('profit-elastic','修改弹性参数','secondary'):button('profit-edit','填写两档销量','secondary')}${choice.mode==='competition'?button('competition-edit','修改客群假设','secondary'):''}</section>`;
  }
  const rows=curve.rows, index=ProfitCurve.nearest(rows,saved.id===choice.id && saved.price!=null?saved.price:(curve.reference??data.recommended??rows[0].price));
  const elastic=choice.mode==='elastic',fixed=curve.fixed;
  const measure=curve.indexed?'总贡献指数':fixed==null?'总贡献':'利润';
  const best=curve.winners[0], bestRow=rows[best];
  // Scale to the change in period profit so a shallow interior peak remains
  // visible on a phone. Tick labels report the actual monetary range.
  const pad=Math.max(curve.indexed ? .01 : 1,(curve.top-curve.bottom)*.12);
  const low=curve.bottom>0?Math.max(0,curve.bottom-pad):curve.bottom-pad;
  const high=curve.top<0?Math.min(0,curve.top+pad):curve.top+pad;
  const x=p=>1000*(p-rows[0].price)/(rows[rows.length-1].price-rows[0].price);
  const y=v=>8+164*(high-v)/(high-low);
  const path=rows.map((r,i)=>(i?'L':'M')+x(r.price).toFixed(2)+' '+y(r.value).toFixed(2)).join(' ');
  const demandY=qty=>rows[0].demand>0?62-56*qty/rows[0].demand:62;
  const demandPath=elastic?rows.map((r,i)=>(i?'L':'M')+x(r.price).toFixed(2)+' '+demandY(r.demand).toFixed(2)).join(' '):'';
  const ctx={source,choice,curve,x,y,measure,index};
  activeProfitView=ctx;
  const unit=esc(data.unit||'件'), scope=choice.mode==='observed'?'每个可比时段':'本次试卖周期';
  const specific=elastic?`按基准价 ${boardMoney(curve.reference)}、基准需求弹性 −${curve.sensitivity} 试算。${curve.indexed?'基准销量未知，需求指数和基准销售额都以 100 为尺度。':'基准需求为 '+curve.baseline+' '+(data.unit||'件')+(data.stock==null?'，库存未知。':'，销量受试算库存约束。')}`:choice.mode==='observed'?'圆点为完整时段的实测均值，线上的其他售价为区间估算。':choice.mode==='competition'?'销量随售价按已保存的 HCMP 客群假设变化，销量以试算库存为上限。':'曲线使用你填写的两档销量，区间内按直线估算。';
  const flat=curve.winners.length===rows.length;
  const bounds=`${boardMoney(rows[0].price)} 至 ${boardMoney(rows[rows.length-1].price)}`;
  const bestText=flat?'全区间并列':curve.winners.length>1?'含并列价位':best===0||best===rows.length-1?'最高点在区间边界':elastic?'模型峰值':'区间内最高';
  const axis=curve.indexed?v=>boardNumber.format(v):moneyAxis;
  return `<section class="board-box profit-box" id="profit-panel"><div class="profit-title"><h2>售价与利润</h2>${profitPicker(options,choice)}</div>
    <p class="profit-source">${esc(specific)}${curve.indexed?' 填入基准需求可查看金额。':' '+scope+' · '+(fixed==null?'固定成本待分摊，当前显示总贡献。':'已扣固定成本 '+boardMoney(fixed)+'。')}</p>
    <div class="profit-summary"><div><small>正在试算的售价</small><strong id="profit-price">${boardMoney(rows[index].price)}</strong></div>
      <div><small id="profit-quantity-label">估算销量</small><b id="profit-units"></b></div>
      <div><small>${curve.indexed?measure:scope+measure}</small><b id="profit-value"></b></div><div><small>${elastic?'当前价的需求弹性':'销量弧弹性'}</small><b id="profit-arc"></b></div></div>
    <div class="profit-plot" aria-label="横轴为售价，纵轴为${measure}"><div class="profit-y"><span>${axis(high)}</span><span>${axis((low+high)/2)}</span><span>${axis(low)}</span></div>
      <svg id="profit-graph" viewBox="0 0 1000 180" preserveAspectRatio="none" role="img" aria-label="${measure}随售价变化，可直接拖动绿色游标">
        ${[high,(low+high)/2,low].map(v=>`<path class="curve-grid" d="M0 ${y(v)}H1000"/>`).join('')}
        ${low<0&&high>0?`<path class="curve-zero" d="M0 ${y(0)}H1000"/>`:''}
        <path class="curve-line" d="${path}"/><line class="curve-cursor" id="profit-cursor" y1="3" y2="177"/></svg>
      <div class="profit-markers" aria-hidden="true">${rows.filter(r=>r.measured).map(r=>profitDot('measured',x(r.price),y(r.value))).join('')}
        ${bestRow?profitDot('best',x(bestRow.price),y(bestRow.value)):''}${profitDot('current',x(rows[index].price),y(rows[index].value))}</div></div>
    ${elastic?`<div class="profit-demand"><span>${curve.indexed?'需求指数':'需求量'}<small id="profit-demand-value"></small></span>
      <svg viewBox="0 0 1000 66" preserveAspectRatio="none" role="img" aria-label="同一售价下的需求曲线">
        <path d="${demandPath}"/><line id="demand-cursor" y1="1" y2="65"/></svg></div>`:''}
    <div class="profit-slider"><label for="profit-slider">拖动售价</label><input id="profit-slider" type="range" min="0" max="${rows.length-1}" step="1" value="${index}">
      <div class="profit-range"><span>${boardMoney(rows[0].price)}</span><span>${boardMoney(rows[rows.length-1].price)}</span></div></div>
    ${bestRow?`<div class="profit-best"><div><strong>${bestText} · ${boardMoney(bestRow.price)} / ${unit}</strong><p>${measure} ${curveAmount(curve,curve.top)}${curve.top<0?'，各档均亏损，本档亏损最少':''}${flat?'，拖动范围内各档结果相同':''}。</p></div>
      ${button('profit-peak','定位最高点','secondary')}</div>`:''}
    <div class="profit-tools">${elastic?button('profit-elastic','调整弹性与基准需求','secondary'):''}${button('profit-edit',choice.mode==='manual'?'修改销量假设':'用两档销量试算','text')}
      ${curve.indexed?'':button('profit-fixed','设置本周期固定成本','text')}</div>
    <details><summary>查看曲线依据</summary><p>比较 ${bounds} 范围内全部 ${rows.length} 个可选售价。${elastic?'弹性参数属于情景假设，可在上方调整。':'弧弹性按相邻两档销量与售价的相对变化计算。计算区间为 <span id="profit-interval"></span>。'}</p>
    ${elastic?`<p>指数需求模型：需求比 = exp[−${curve.sensitivity} ×（售价 ÷ 基准价 − 1）]。当前需求点弹性 = −${curve.sensitivity} × 售价 ÷ 基准价。</p><p>总贡献 =（售价 ×（1 − 手续费率）− 单位变动成本）× 可售出的数量。手续费按期望收入计，假设按标价成交、无报损。固定分摊从总贡献中扣除。${curve.indexed?'指数视图以基准销售额为 100，暂不计库存截断及固定费用。':''}</p>`:choice.mode==='observed'?`<p>${esc(choice.label)}。每档至少两个全程有货的可比时段。按当前成本复算，保留实际折扣、手续费及报损。未试价的销量、每件扣费后实收和时段报损在相邻两档间线性变化。若一端零成交，区间内沿用另一端的实收比例。</p>${curve.anchors.map(a=>'<p>'+boardMoney(a.price)+' · '+a.n+' 个时段 · 平均 '+boardNumber.format(a.units)+' '+unit+' · 总贡献均值 '+boardMoney(a.actual)+'</p>').join('')}`:choice.mode==='manual'?`<p>按标价成交，手续费率 ${compact(data.feeBps??0)}%，按已售数量扣除单位成本。假设未计报损。${curve.anchors.map(a=>boardMoney(a.price)+' 售 '+a.units+' '+unit).join('，')}。</p>`:'<p>客群、竞争报价、购买机会及价格敏感度来自下方「竞争情景试算」。弹性根据当前价附近的模型销量计算，已包括库存上限。</p>'}</details></section>`;
}
function profitPicker(options,choice){
  return options.length===1?`<span class="profit-mode">${esc(choice.label)}</span>`:`<label class="profit-picker">需求依据 <select id="profit-mode">${options.map(o=>`<option value="${esc(o.id)}" ${choice.id===o.id?'selected':''}>${esc(o.label)}</option>`).join('')}</select></label>`;
}
function profitDot(kind,x,y){
  return `<i class="curve-dot ${kind}" style="left:${x/10}%;top:${y/1.8}%"></i>`;
}
function selectProfitIndex(index){
  const v=activeProfitView,slider=$('#profit-slider');
  if(!v || !slider || !v.curve.rows[index])return;
  const r=v.curve.rows[index],saved=profitSaved(v.source);
  v.index=index;saved.id=v.choice.id;saved.price=r.price;
  slider.value=index;slider.setAttribute('aria-valuetext',boardMoney(r.price)+'，'+v.measure+curveAmount(v.curve,r.value));
  $('#profit-price').textContent=boardMoney(r.price);
  $('#profit-units').textContent=boardNumber.format(r.units);
  $('#profit-quantity-label').textContent=v.curve.indexed?'需求指数（基准 100）':(r.measured?'实测平均销量':'估算销量')+'（'+(v.source.data.unit||'件')+'）';
  $('#profit-value').textContent=curveAmount(v.curve,r.value);
  $('#profit-arc').textContent=r.arc==null?'无法计算':boardNumber.format(r.arc);
  const interval=$('#profit-interval');
  if(interval)interval.textContent=boardMoney(r.arcFrom)+' 至 '+boardMoney(r.arcTo);
  const x=v.x(r.price),y=v.y(r.value);
  const line=$('#profit-cursor');line.setAttribute('x1',x);line.setAttribute('x2',x);
  const demandCursor=$('#demand-cursor');
  if(demandCursor){
    demandCursor.setAttribute('x1',x);demandCursor.setAttribute('x2',x);
    $('#profit-demand-value').textContent=boardNumber.format(r.demand)+(v.curve.indexed?'':' '+(v.source.data.unit||'件'));
  }
  const dot=$('#profit-panel .curve-dot.current');dot.style.left=x/10+'%';dot.style.top=y/1.8+'%';
}
function drawProfitPanel(){
  if(!activeProfitView || !$('#profit-slider'))return;
  selectProfitIndex(activeProfitView.index);
  const graph=$('#profit-graph');
  function move(event){
    const rect=graph.getBoundingClientRect(),v=activeProfitView,rows=v.curve.rows;
    const pos=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
    selectProfitIndex(ProfitCurve.nearest(rows,rows[0].price+pos*(rows[rows.length-1].price-rows[0].price)));
  }
  graph.onpointerdown=e=>{if(e.button!==0 || !e.isPrimary)return;graph.setPointerCapture(e.pointerId);move(e);};
  graph.onpointermove=e=>{if(graph.hasPointerCapture(e.pointerId))move(e);};
  graph.onpointerup=e=>{if(graph.hasPointerCapture(e.pointerId)){move(e);graph.releasePointerCapture(e.pointerId);}};
}
function currentProfitSource(){
  return boardSources().find(s=>s.key===boardSource);
}
function profitAction(action){
  const source=currentProfitSource();
  if(!source)return;
  if(action==='profit-peak'){selectProfitIndex(activeProfitView.curve.winners[0]);return;}
  if(action==='profit-edit'){dialog('设置两档销量',curveForm(source));return;}
  if(action==='profit-elastic'){dialog('调整价格弹性与基准需求',elasticSettings(source));return;}
  const choice=activeProfitView.choice,fixed=activeProfitView.curve.fixed;
  dialog('本周期固定成本',`<form id="profit-fixed-form" data-source="${esc(profitScope(source))}" data-choice="${esc(choice.id)}">
    ${amountField('分摊到这款商品、同一试卖时段或周期的固定成本（元）','fixed',fixed==null?'':cash(fixed),{optional:true})}
    <p>填 0 表示确认不计固定成本，留空显示总贡献。</p>${errLine}<button class="primary">更新曲线</button></form>`);
}
async function saveProfit(form,v){
  const source=currentProfitSource();
  if(!source || form.dataset.source!==profitScope(source))throw Error('商品已切换，请重新打开试算。');
  const settings={...source.settingsOwner.curveSettings};
  if(form.id==='profit-elastic-form'){
    const parameters={reference:PP.money(v.reference),sensitivity:Number(v.sensitivity),
      baseline:v.baseline.trim()===''?null:PP.quantity(v.baseline)};
    ProfitCurve.build(source.data,{mode:'elastic',parameters});
    settings.elastic=parameters;
    Object.assign(profitSaved(source),{id:'elastic',price:parameters.reference});
  }else if(form.id==='profit-manual'){
    const points=ProfitCurve.manualPoints(PP.money(v.price0),PP.quantity(v.units0),PP.money(v.price1),PP.quantity(v.units1));
    ProfitCurve.build(source.data,{mode:'manual',manual:points});
    settings.manual=points;
    Object.assign(profitSaved(source),{id:'manual',price:points[0].price});
  }else{
    const fixed=v.fixed.trim()===''?null:PP.money(v.fixed,'本周期固定成本');
    settings.fixed={...settings.fixed,[form.dataset.choice]:fixed};
  }
  source.settingsOwner.curveSettings=settings;
  await persist();render('scenarios');
}
