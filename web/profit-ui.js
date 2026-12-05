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
  if(settings.manual)choices.push({id:'manual',mode:'manual',manual:settings.manual,label:'我的两档销量假设'});
  if(!choices.length)choices.push({id:'preview',mode:'preview',label:'每份贡献试算'});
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
function profitPanel(source){
  activeProfitView=null;
  if(source.data.cost==null)return '<section class="board-box profit-box"><h2>售价与利润</h2><p>补上每份变动成本，即可拖动售价试算。</p></section>';
  const {data}=source, options=profitModes(source),saved=profitSaved(source);
  const choice=options.find(c=>c.id===saved.id)||options[0];
  const fixed=source.settingsOwner.curveSettings?.fixed?.[choice.id]??null;
  let curve;
  try{curve=ProfitCurve.build(data,{...choice,fixed});}catch(err){
    return `<section class="board-box profit-box"><h2>售价与利润</h2><p role="alert">${esc(err.message)}</p>
      ${profitPicker(options,choice)}${button('profit-edit','填写两档销量','secondary')}${choice.mode==='competition'?button('competition-edit','修改客群假设','secondary'):''}</section>`;
  }
  const rows=curve.rows, index=ProfitCurve.nearest(rows,saved.id===choice.id && saved.price!=null?saved.price:(data.recommended??rows[0].price));
  const preview=choice.mode==='preview', measure=preview?'每份贡献':fixed==null?'总贡献':'利润';
  const best=curve.winners[0], bestRow=rows[best];
  // Scale to the change in period profit so a shallow interior peak remains
  // visible on a phone. Tick labels report the actual monetary range.
  const pad=Math.max(1,(curve.top-curve.bottom)*.12);
  const low=curve.bottom>0?Math.max(0,curve.bottom-pad):curve.bottom-pad;
  const high=curve.top<0?Math.min(0,curve.top+pad):curve.top+pad;
  const x=p=>1000*(p-rows[0].price)/(rows[rows.length-1].price-rows[0].price);
  const y=v=>8+164*(high-v)/(high-low);
  const path=rows.map((r,i)=>(i?'L':'M')+x(r.price).toFixed(2)+' '+y(r.value).toFixed(2)).join(' ');
  const ctx={source,choice,curve,x,y,measure,index};
  activeProfitView=ctx;
  const unit=esc(data.unit||'件'), scope=choice.mode==='observed'?'每个可比时段':'本次试卖周期';
  const specific=choice.mode==='observed'?'圆点为完整时段的实测均值，线上的其他售价为区间估算。':choice.mode==='competition'?'销量随售价按已保存的 HCMP 客群假设变化，销量以试算库存为上限。':choice.mode==='manual'?'曲线使用你填写的两档销量，区间内按直线估算。':'当前可拖动查看每份贡献。填写两个售价各能卖多少，即可看到总贡献峰值。';
  const flat=curve.winners.length===rows.length;
  const bounds=`${boardMoney(rows[0].price)} 至 ${boardMoney(rows[rows.length-1].price)}`;
  const bestText=preview?'':flat?'全区间并列':curve.winners.length>1?'含并列价位':best===0||best===rows.length-1?'最高点在区间边界':'区间内最高';
  return `<section class="board-box profit-box" id="profit-panel"><div class="profit-title"><h2>售价与利润</h2>${profitPicker(options,choice)}</div>
    <p class="profit-source">${esc(specific)}${!preview?' '+scope+' · '+(fixed==null?'固定成本待分摊，当前显示总贡献。':'已扣固定成本 '+boardMoney(fixed)+'。'):''}</p>
    <div class="profit-summary"><div><small>正在试算的售价</small><strong id="profit-price">${boardMoney(rows[index].price)}</strong></div>
      <div><small id="profit-quantity-label">${preview?'每'+unit+'贡献':'估算销量（'+unit+'）'}</small><b id="profit-units"></b></div>
      ${preview?'':`<div><small>${scope}${measure}</small><b id="profit-value"></b></div><div><small>销量弧弹性</small><b id="profit-arc"></b></div>`}</div>
    <div class="profit-plot" aria-label="横轴为售价，纵轴为${measure}"><div class="profit-y"><span>${moneyAxis(high)}</span><span>${moneyAxis((low+high)/2)}</span><span>${moneyAxis(low)}</span></div>
      <svg id="profit-graph" viewBox="0 0 1000 180" preserveAspectRatio="none" role="img" aria-label="${measure}随售价变化，可直接拖动绿色游标">
        ${[high,(low+high)/2,low].map(v=>`<path class="curve-grid" d="M0 ${y(v)}H1000"/>`).join('')}
        ${low<0&&high>0?`<path class="curve-zero" d="M0 ${y(0)}H1000"/>`:''}
        <path class="curve-line" d="${path}"/><line class="curve-cursor" id="profit-cursor" y1="3" y2="177"/></svg>
      <div class="profit-markers" aria-hidden="true">${rows.filter(r=>r.measured).map(r=>profitDot('measured',x(r.price),y(r.value))).join('')}
        ${bestRow?profitDot('best',x(bestRow.price),y(bestRow.value)):''}${profitDot('current',x(rows[index].price),y(rows[index].value))}</div></div>
    <div class="profit-slider"><label for="profit-slider">拖动售价</label><input id="profit-slider" type="range" min="0" max="${rows.length-1}" step="1" value="${index}">
      <div class="profit-range"><span>${boardMoney(rows[0].price)}</span><span>${boardMoney(rows[rows.length-1].price)}</span></div></div>
    ${bestRow?`<div class="profit-best"><div><strong>${bestText} · ${boardMoney(bestRow.price)} / ${unit}</strong><p>${measure} ${boardMoney(curve.top)}${curve.top<0?'，各档均亏损，本档亏损最少':''}${flat?'，拖动范围内各档结果相同':''}。</p></div>
      ${button('profit-peak','定位最高点','secondary')}</div>`:''}
    <div class="profit-tools">${preview?'':button('profit-edit',choice.mode==='manual'?'修改销量假设':'用自己的销量试算','text')}
      ${preview?'':button('profit-fixed','设置本周期固定成本','text')}</div>
    ${preview?curveForm(source):`<details><summary>查看曲线依据</summary><p>比较 ${bounds} 范围内全部 ${rows.length} 个可选售价，按计算值比较峰值，金额显示至分。弧弹性用两档销量的变化率除以售价的变化率，两者均以两档均值为基数。选中档的计算区间为 <span id="profit-interval"></span>。</p>
    ${choice.mode==='observed'?`<p>${esc(choice.label)}。每档至少两个全程有货的可比时段。按当前成本复算，保留实际折扣、手续费及报损。未试价的销量、每件扣费后实收和时段报损在相邻两档间线性变化。若一端零成交，区间内沿用另一端的实收比例。</p>${curve.anchors.map(a=>'<p>'+boardMoney(a.price)+' · '+a.n+' 个时段 · 平均 '+boardNumber.format(a.units)+' '+unit+' · 总贡献均值 '+boardMoney(a.actual)+'</p>').join('')}`:choice.mode==='manual'?`<p>按标价成交，手续费率 ${compact(data.feeBps??0)}%，按已售数量扣除单位成本。假设未计报损。${curve.anchors.map(a=>boardMoney(a.price)+' 售 '+a.units+' '+unit).join('，')}。</p>`:'<p>客群、竞争报价、购买机会及价格敏感度来自下方「竞争情景试算」。弹性根据当前价附近的模型销量计算，已包括库存上限。</p>'}</details>`}</section>`;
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
  slider.value=index;slider.setAttribute('aria-valuetext',boardMoney(r.price)+'，'+v.measure+boardMoney(r.value));
  $('#profit-price').textContent=boardMoney(r.price);
  $('#profit-units').textContent=r.units==null?boardMoney(r.value):boardNumber.format(r.units);
  if($('#profit-value')){
    $('#profit-quantity-label').textContent=(r.measured?'实测平均销量':'估算销量')+'（'+(v.source.data.unit||'件')+'）';
    $('#profit-value').textContent=boardMoney(r.value);
    $('#profit-arc').textContent=r.arc==null?'无法计算':boardNumber.format(r.arc);
    $('#profit-interval').textContent=boardMoney(r.arcFrom)+' 至 '+boardMoney(r.arcTo);
  }
  const x=v.x(r.price),y=v.y(r.value);
  const line=$('#profit-cursor');line.setAttribute('x1',x);line.setAttribute('x2',x);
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
  const choice=activeProfitView.choice,fixed=activeProfitView.curve.fixed;
  dialog('本周期固定成本',`<form id="profit-fixed-form" data-source="${esc(profitScope(source))}" data-choice="${esc(choice.id)}">
    ${amountField('分摊到这款商品、同一试卖时段或周期的固定成本（元）','fixed',fixed==null?'':cash(fixed),{optional:true})}
    <p>填 0 表示确认不计固定成本，留空显示总贡献。</p>${errLine}<button class="primary">更新曲线</button></form>`);
}
async function saveProfit(form,v){
  const source=currentProfitSource();
  if(!source || form.dataset.source!==profitScope(source))throw Error('商品已切换，请重新打开试算。');
  const settings={...source.settingsOwner.curveSettings};
  if(form.id==='profit-manual'){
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
