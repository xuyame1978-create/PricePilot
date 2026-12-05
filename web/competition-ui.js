'use strict';
function competitionPanel(source) {
  const {data,owner}=source, cfg=owner.competition, unit=esc(data.unit||'件');
  const floor=PP.breakEvenPrice(data.cost,data.feeBps??0);
  let result, problem;
  if(cfg)try {result=HCMP.evaluate(data,cfg);}catch(err){problem=err.message;}
  const rows=result?.rows || data.prices.map(price=>({price,feasible:price>=floor,
    unit_contribution:PP.priceContribution(price,data.cost,data.feeBps??0)}));
  const frontier=result?.rows.filter(r=>r.frontier).map(r=>boardMoney(r.price));
  const offers=data.offers || [];
  const fmt=n=>boardNumber.format(n);
  return `<section class="board-box competition" id="competition-panel">
    <div class="row"><h2>竞争情景试算</h2>${button('competition-edit',cfg?'修改客群假设':'设置客群假设','secondary')}</div>
    <p>每${unit}保本价 <strong>${boardMoney(floor)}</strong>，固定成本另计。${result?'下表按店主填写的购买机会与价格敏感程度模拟。':'填入你的客群假设后，可比较顾客选本店、选竞品或不买时的销量与贡献。'}</p>
    ${data.equivalence?.needed!=null?`<p>按原价 ${boardMoney(data.equivalence.from)} 卖 ${data.equivalence.units} ${unit}的总贡献计算，改卖 ${boardMoney(data.equivalence.to)} 至少要卖 <strong>${data.equivalence.needed} ${unit}</strong>。</p>`:''}
    ${problem?`<p role="alert">${esc(problem)}</p>`:''}
    <div class="table-wrap"><table><thead><tr><th>候选售价</th><th>每${unit}贡献</th>${result?`<th>模拟销量（${unit}）</th><th>模拟总贡献</th><th>期末库存（${unit}）</th>`:''}<th>比较结果</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><td>${boardMoney(r.price)}</td><td>${r.unit_contribution<0?'亏 '+boardMoney(-r.unit_contribution):boardMoney(r.unit_contribution)}</td>${result?`<td>${fmt(r.expected_sales)}</td><td>${boardMoney(r.expected_contribution)}</td><td>${fmt(r.ending_inventory)}</td>`:''}<td>${!r.feasible?'低于保本线':!result?'达到保本线':r.frontier?'可选方案':'有更优方案'}</td></tr>`).join('')}</tbody></table></div>
    ${result?`<p><strong>${frontier.length?'本组假设下可选 '+frontier.join('、'):'所有候选价均低于保本线'}</strong></p>
      <p class="footnote">同时比较总贡献、销量和剩余库存。若另一档至少一项更好、其余都不差，则标为“有更优方案”。销量为期望值，可有小数，最多售出 ${data.stock} ${unit}。售罄后的转购未计入。</p>`:''}
    <details><summary>查看竞争情景的依据</summary>
      <p>孙香玉 HCMP 分群选择模型 · 单商品试算。售价和每${unit}贡献按本店成本核算。模型结果独立于收银和实际试卖记录。</p>
      ${offers.length?offers.map(q=>`<p><strong>${esc(q.label)}</strong> · ${q.price==null?'价格待核对':boardMoney(q.price)} · ${esc(q.excluded||q.relation||'普通同数量报价')}<br><small>${esc(q.detail)}</small></p>`).join(''):'<p>当前没有已核对的普通竞品报价。可在假设窗口补一条，或只比较本店与不购买。</p>'}
      ${result?`<p>同价参照 ${boardMoney(cfg.reference)}。以下次数与加价幅度由店主设定，每次只选一个销售单位。</p>
      ${cfg.manual?`<p>手填普通报价 · ${esc(cfg.manual.label)} · ${boardMoney(cfg.manual.price)}</p>`:''}
      ${cfg.groups.map(g=>`<p><b>${esc(g.name)}</b> · 本店 ${g.own} 次 · 不买 ${g.outside} 次${result.offers.filter(q=>g.counts[q.id]).map(q=>' · '+esc(q.label)+' '+g.counts[q.id]+' 次').join('')} · 加价 ${boardMoney(g.half)} 时相对不买的选择意愿减半。</p>`).join('')}`:''}
    </details></section>`;
}
function competitionGroup(data, group={}) {
  const opts={min:1,max:100000,step:1}, peers=(data.offers||[]).filter(q=>!q.excluded && q.price>0);
  const peerInput=(key,label)=>`<label class="field"><span>${esc(label)}（次）</span><input type="number" data-peer="${esc(key)}" min="0" max="100000" step="1" value="${esc(group.counts?.[key]??'')}"></label>`;
  return `<fieldset class="competition-group"><legend>顾客分组</legend>
    ${field('这组顾客怎么称呼？','groupName',group.name||'',{placeholder:'例如通勤顾客'})}
    <div class="api-grid">${amountField('选本店（次）','own',group.own??'',opts)}${amountField('不购买（次）','outside',group.outside??'',opts)}
    ${peers.map(q=>peerInput(q.id,'选 '+q.label)).join('')}
    ${peerInput('manual-peer','选手填竞品，未填报价可留空')}</div>
    ${amountField('加价多少元，选该款相对不买的意愿减半？','half',group.half?cash(group.half):'',{min:0.01})}
    <button type="button" class="text" data-act="competition-remove">移除这组</button></fieldset>`;
}
function editCompetition(source) {
  const {data,owner}=source,cfg=owner.competition;
  const peers=(data.offers||[]).filter(q=>!q.excluded && q.price>0);
  dialog('设置竞争情景',`<form id="competition-form" data-source="${esc(source.key)}">
    <p><strong>${esc(data.name)}</strong> · 对同一个试卖周期作假设。每次购物只买一${esc(data.unit||'件')}，也可不购买。</p>
    ${amountField('假设各款都卖多少元时比较顾客偏好？','reference',cash(cfg?.reference||data.recommended||data.prices[0]),{min:0.01})}
    ${peers.length?`<p>同行报价 · ${peers.map(q=>esc(q.label)+' '+boardMoney(q.price)).join('、')}。填写次数前请确认是同数量普通单买价。同一商品有多条报价时只选一条。</p>`:''}
    <details ${cfg?.manual?'open':''}><summary>补充一条同数量普通竞品报价</summary>
    ${field('竞品名称与价格来源','peerLabel',cfg?.manual?.label||'',{optional:true})}
    ${amountField('无会员或用券条件的单份含运价（元）','peerPrice',cfg?.manual?cash(cfg.manual.price):'',{optional:true,min:0.01})}</details>
    <p>假设各款同价，这段时间会有多少次选本店、选各竞品、或什么都没买？合计为试卖期的购买机会。每组本店和不买至少各填 1 次，不参与比较的竞品留空。</p>
    <div id="competition-groups">${(cfg?.groups||[{}]).map(g=>competitionGroup(data,g)).join('')}</div>
    ${button('competition-add','添加一类顾客','secondary')}${errLine}<button class="primary">保存假设并比较</button></form>`);
}
function competitionAction(action,el) {
  const source=boardSources().find(s=>s.key===boardSource);
  if(!source)return;
  if(action==='competition-edit')return editCompetition(source);
  const groups=$('#competition-groups');
  if(action==='competition-add' && groups.children.length<4)groups.insertAdjacentHTML('beforeend',competitionGroup(source.data));
  if(action==='competition-remove' && groups.children.length>1)el.closest('fieldset').remove();
  groups.closest('form').querySelector('[data-act="competition-add"]').disabled=groups.children.length>=4;
  for(const b of groups.querySelectorAll('[data-act="competition-remove"]'))b.disabled=groups.children.length===1;
}
async function saveCompetition(form,v) {
  const source=boardSources().find(s=>s.key===form.dataset.source);
  if(!source || source.key!==boardSource)throw Error('看板数据已切换，请重新打开试算。');
  const manual=v.peerLabel.trim()||v.peerPrice?{label:v.peerLabel.trim(),price:PP.money(v.peerPrice,'竞品普通价')}:null;
  const groups=[...form.querySelectorAll('fieldset')].map(group=>{
    const get=name=>group.querySelector('[name="'+name+'"]').value;
    const counts={};
    for(const input of group.querySelectorAll('[data-peer]')){
      if(input.value && Number(input.value)>0)counts[input.dataset.peer]=PP.quantity(input.value);
    }
    return {name:get('groupName').trim(),own:PP.quantity(get('own'),false),outside:PP.quantity(get('outside'),false),
      half:PP.money(get('half'),'加价幅度'),counts};
  });
  const config={reference:PP.money(v.reference,'参照价'),groups,manual};
  HCMP.evaluate(source.data,config);
  source.owner.competition=config;
  if(source.key==='chat' && conversation.result){
    conversation.result.competition=config;rememberConversation();
  }
  followBoard(source.key);
  await persist();render('scenarios');$('#competition-panel').scrollIntoView({block:'start'});
}
