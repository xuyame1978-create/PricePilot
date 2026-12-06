'use strict';

// All observed amounts and break-even thresholds come from the interview's accounting engine.
function decisionAdvice(c, r) {
  const step = (title, detail, index, action) => ({title, detail, index, action});
  const target = (title, detail, amount, action) => ({title, detail, amount, action});
  const excluded = c.a.ownerMode === 'exclude';
  if (r.revenue == null) {
    if (c.a.revenueMode === 'ledger') return step('账本有变动，先重新核对销售额', '打开销售额，核对这段时间的销售和退款，再确认本月采用的金额。', 0, '核对账本销售额');
    return step('先确认这个月实际卖了多少钱', '导入经营 Excel，或填写扣除优惠、退款后的净销售额。有了销售额和成本，就能判断店里有没有结余。', 0, '填写净销售额');
  }
  if (r.revenue <= 0) return step('先核对零销售或净退款的原因', '对照当月销售与退款记录，确认营业天数和销售额归属，再选择有代表性的月份估算保本线。', 0, '核对净销售额');
  if (r.contribution == null) return step('先算清卖货留下了多少钱', '已取得本月净销售额。补齐已售商品的进货、包装、手续费等变动成本，才能核算销售贡献。', 1, '补商品成本');
  if (r.margin != null && r.margin <= 0) return step(r.margin < 0 ? '先查哪些销售拉低了全店贡献' : '卖货刚好抵掉变动成本', '核对折后成交价、进货成本、手续费和报损。维持当前贡献率，增加销售额无法弥补已有亏损。', 1, '核对商品成本');
  if (r.overhead == null) return step('再补一步，就能判断经营盈亏', '销售贡献已经算出。补齐房租、员工工资等固定开支，就知道当月卖货是否养得起这家店。', 2, '补固定开支');
  if (r.cash < 0) return target('当月销售还没覆盖经营开支', '按当前贡献率，还差 '+financeMoney(r.cashFloor-r.revenue)+' 净销售额才能覆盖经营开支。先核对这笔差额是否能靠多卖货补上。', r.cashFloor, '试算经营保本点');
  if (r.labor == null) return step('店里有多少结余，已经算清了', '再填你自己投入的工时或替代工资，看看店里能不能付得起你的这份劳动。', 3, '核对老板工时');
  if (r.dep == null) return step('还差装修与设备这笔账', '核对本月折旧，就能判断经营结余能否覆盖长期使用设备和装修的成本。', 4, '核对本月折旧');
  if (r.economic < 0) return target(excluded ? '经营开支已覆盖，折旧还没赚回来' : '经营开支已覆盖，你的劳动和折旧还没全赚回来', '按本月卖货留下的钱来算，净销售额还要增加 '+financeMoney(r.economicFloor-r.revenue)+' 才能补平差额。', r.economicFloor, '试算这条保本线');
  if (r.economic === 0) return target('这家店刚好保本', '按已纳入的成本，本月盈亏持平。试算净销售额少一成时，会出现多大缺口。', Math.round(r.revenue*0.9), '试算销售额少一成');
  return target(excluded ? '计入折旧后仍有结余' : '这家店付得起你的工时，也覆盖了折旧', '按本月的贡献率，净销售额比保本线高 '+financeMoney(Math.max(0,r.revenue-r.economicFloor))+'。可以看看销售额少一成，还剩多少钱。', Math.round(r.revenue*0.9), '试算销售额少一成');
}

function decisionProfit(n) {
  return n == null ? '待补资料' : n === 0 ? '持平 · ¥0' : (n < 0 ? '亏损 ' : '结余 ')+financeMoney(Math.abs(n));
}
function decisionTone(n) {
  return n == null ? 'pending' : n < 0 ? 'loss' : n > 0 ? 'gain' : '';
}
function decisionBasis(c, r) {
  const {a, entry, book} = c;
  const verified = book.count > 0 && a.ledgerStamp === book.stamp;
  const ledger = `商品账本 · ${book.count} 条记录 · ${verified?'已确认范围':'范围待确认'}`;
  const row = (name, value, source) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd><dd>${esc(source)}</dd></div>`;
  function field(k) {
    const meta=Finance.fields[k], val=Finance.numeric(k,a[k]), source=entry.sources?.[k];
    const label=OperatingWorkbook.label(k);
    return row(label==='忽略'?meta.label:label,val==null?'待填写':a[k]+' '+meta.unit,
      val==null?'待补资料':source?source.file+' · '+source.detail:'经营访谈');
  }
  const groups = [
    ['净销售额',a.revenueMode==='ledger'?row('账本净销售额',interviewValue(r.revenue),ledger):field('revenue')],
    ['变动成本',a.costMode==='ledger'?row('已售及报损成本',interviewValue(verified&&!book.missing&&a.revenueMode==='ledger'?book.cost:null),ledger)+field('unbooked'):(a.costMode==='unit'?Finance.representative:Finance.monthly).map(field).join('')],
    ['固定开支',Finance.fixed.map(field).join('')],
    ['老板劳动',a.ownerMode==='exclude'?row('补计劳动成本','本次暂不计','经营访谈选择'):a.ownerMode==='monthly'?['ownerMonth','paid'].map(field).join(''):a.ownerMode==='hourly'?['hours','days','wage','paid'].map(field).join(''):row('劳动成本','待填写','待补资料')],
    ['装修与设备',a.assetMode==='none'?row('折旧','¥0','已确认本月没有应计折旧'):a.assetMode==='monthly'?field('dep'):a.assetMode==='items'?Finance.assets.flatMap(([k])=>[k+'Cost',k+'Residual',k+'Life']).map(field).join(''):row('折旧','待填写','待补资料')]
  ];
  return `<details class="dc-evidence"><summary>查看计算依据与数据来源</summary><p>净销售额减去变动成本得到销售贡献，再扣固定开支得到经营结余。老板劳动只补尚未计入的部分；扣除这部分和折旧，得到第二个结果。</p>${groups.map(([name,rows])=>`<h3>${name}</h3><dl>${rows}</dl>`).join('')}</details>`;
}
function decisionFloors(r, excluded) {
  const after=excluded?'含折旧保本线':'含劳动和折旧保本线';
  const lines=[['本月净销售额',r.revenue,'actual'],['经营保本线',r.cashFloor,'cash'],[after,r.economicFloor,'economic']];
  const scale=Math.max(1,...lines.map(([,n])=>n??0));
  const explain=r.margin!=null && r.margin<=0?'销售贡献率未高于零，无法按增加销售额推算保本目标。':r.revenue!=null&&r.revenue<=0?'本月净销售额未高于零，请核对退款和营业情况。':r.margin==null?'补齐销售与商品成本后，才能估算保本线。':`每卖 100 元可留下 ${financeNumber.format(100*r.margin)} 元，用来覆盖固定开支。`;
  return `<section class="dc-panel dc-floors"><h2>离保本还有多远？</h2><p>${explain}</p>${lines.map(([label,n,kind])=>`<div class="dc-bar ${kind}"><div><span>${label}</span><strong>${n==null?'暂无法测算':financeMoney(n)}</strong></div><div class="dc-track"><i style="width:${100*Math.max(0,n??0)/scale}%"></i></div></div>`).join('')}</section>`;
}
function decisionProjection(r, sales, promotion=0) {
  if (sales==null || sales<0 || promotion==null || promotion<0 || r.margin==null || r.revenue==null || r.revenue<=0 || r.overhead==null) return null;
  const cash=Math.round(sales*r.margin)-r.overhead-promotion;
  return {cash,economic:r.labor==null||r.dep==null?null:cash-r.labor-r.dep};
}
function decisionAfterLabel(a) {
  return a.ownerMode==='exclude'?'扣除折旧后（暂不计老板劳动）':'计入老板劳动和折旧后';
}
function decisionPrevious(c) {
  const [year,month]=c.month.split('-').map(Number);
  const prior=month===1?(year-1)+'-12':year+'-'+String(month-1).padStart(2,'0');
  const entry=c.root.cases[JSON.stringify([prior,c.store])];
  return {month:prior,entry,r:entry?Finance.calculate(entry.answers,Finance.ledger(db,prior,c.store)):null};
}
function decisionComparable(a,b,key) {
  if(key==='revenue')return true;
  if((a.costMode==='unit')!==(b.costMode==='unit'))return false;
  return key!=='economic' || (a.ownerMode==='exclude')===(b.ownerMode==='exclude');
}
function decisionDelta(n) {
  return n===0?'持平':(n>0?'增加 ':'减少 ')+financeMoney(Math.abs(n));
}
function decisionMetrics(c,r,previous) {
  function tile(key,label) {
    const amount=r[key],value=amount==null?'待补资料':key==='revenue'?financeMoney(amount):decisionProfit(amount);
    let trend='';
    if(previous.r){
      if(previous.r[key]==null || amount==null)trend='缺少可对照的金额';
      else if(!decisionComparable(c.a,previous.entry.answers,key))trend='核算口径有变，分月查看';
      else trend='比上月'+decisionDelta(amount-previous.r[key]);
    }
    return `<div class="dc-metric"><span>${label}</span><strong class="${key==='revenue'&&amount!=null?'':decisionTone(amount)}">${value}</strong>${trend?`<small>${trend}</small>`:''}</div>`;
  }
  const before=previous.r;
  const bridge=before?.cash!=null && r.cash!=null && decisionComparable(c.a,previous.entry.answers,'cash')
    ?`<p class="dc-month-change">与上月相比，销售贡献${decisionDelta(r.contribution-before.contribution)}，固定开支${decisionDelta(r.overhead-before.overhead)}，两项合计使经营结余${decisionDelta(r.cash-before.cash)}。</p>`:'';
  return `<section class="dc-verdict"><div class="dc-metric-head"><h2>这个月生意怎么样？</h2><small>${c.a.costMode==='unit'?'按代表商品估算全店贡献':'按所选月份核算'} · ${before?'对照 '+previous.month:'暂无同店上月账目'}</small></div><div class="dc-metrics">${tile('revenue','实际卖了多少钱')}${tile('cash','扣完经营开支还剩多少')}${tile('economic',decisionAfterLabel(c.a))}</div>${bridge}</section>`;
}
function decisionExpenses(c,r) {
  const keys=(c.a.costMode||'actual')==='actual'?[...Finance.monthly,...Finance.fixed]:Finance.fixed;
  const rows=keys.map(k=>({key:k,name:OperatingWorkbook.label(k),value:Finance.numeric(k,c.a[k])})).filter(x=>x.value>0).sort((a,b)=>b.value-a.value);
  return `<section class="dc-panel"><h2>钱主要花在哪儿？</h2><p>${keys===Finance.fixed?'已填固定开支，按金额排列':'已填商品成本和经营开支，按金额排列'}</p>
  ${rows.length?`<ul class="dc-costs">${rows.slice(0,3).map(x=>`<li><div><span>${esc(x.name)}</span><b>${financeMoney(x.value)}</b></div><div class="dc-track"><i style="width:${100*x.value/rows[0].value}%"></i></div></li>`).join('')}</ul>`:'<p class="dc-note">还没有可排列的正支出。可在访谈中核对已售商品成本和月度费用。</p>'}
  <div class="dc-bridge"><span>卖货留下 ${interviewValue(r.contribution)}</span><span>固定开支 ${interviewValue(r.overhead)}</span><span>${c.a.ownerMode==='exclude'?'老板劳动暂不计':'另计老板劳动 '+interviewValue(r.labor)}</span><span>折旧 ${interviewValue(r.dep)}</span></div></section>`;
}
function decisionProductPanel(c) {
  let sample=c.a.revenueMode==='ledger'?null:c.entry.productEvidence;
  const excel=!!sample;
  if(!sample && c.book.count){
    const items=[];
    for(const p of [...db.products,...(db.trash||[])]){
      const book=Finance.ledger({products:[p]},c.month,c.store);
      if(book.count)items.push({id:p.id,name:p.name,spec:'',unit:'',net:book.net,cost:book.missing?null:book.cost,rows:book.count});
    }
    sample=OperatingWorkbook.productHighlights(items);
  }
  if(!sample)return '<section class="dc-panel"><h2>哪款商品值得盯？</h2><p class="dc-note">需要逐款的商品名和实际成交金额。已有月度总数的店，可以重新导入带商品明细的经营表；同时采用已售进货成本，就能看出哪款卖得多、哪款留下的钱多。</p><button class="text" data-act="wb-start">导入商品明细 →</button></section>';
  const marginLabel=excel?'商品毛利':'账本贡献';
  function line(title,item,val) {
    const unit=item.unit||item.spec?.match(/[/／]\s*(杯|盒|件|袋|份|瓶|双)$/)?.[1]||' 个销售单位';
    const info=[];
    if(item.quantity!=null)info.push('销售数量 '+financeNumber.format(item.quantity)+unit);
    if(item.cost!=null && item.net>0)info.push(marginLabel+'率 '+financeNumber.format(100*(item.net-item.cost)/item.net)+'%');
    return `<div><dt>${title}</dt><dd>${trialPickButton(trialMatch(item),item.name,[item.name,item.spec].filter(Boolean).join(' '))} ${esc(item.spec||'')}<strong>${financeMoney(val)}</strong></dd><small>${esc(info.join(' · '))}</small></div>`;
  }
  const help=excel?'商品毛利为净销售额减已售进货成本，包装、手续费等另计。':'账本贡献扣除记录成本及已知报损。仅比较账本有记录的商品。';
  return `<section class="dc-panel dc-products"><h2>哪款商品值得盯？</h2><p>${excel?'经营 Excel':'收银账本'} · ${sample.count} 款 · ${sample.rows} 行有商品明细</p>
    <dl>${line('销售额最高',sample.leader,sample.leader.net)}${sample.best?line('已知'+marginLabel+'最高',sample.best,sample.best.net-sample.best.cost):''}${sample.weak && sample.best.net-sample.best.cost!==sample.weak.net-sample.weak.cost?line('已知'+marginLabel+'最低',sample.weak,sample.weak.net-sample.weak.cost):''}</dl>
    <small>${help}${sample.missing?` 有 ${sample.missing} 款成本待核对。`:''}${excel?' 来源：'+esc(sample.file)+'，共 '+sample.sourceRows+' 行销售额。':''}</small></section>`;
}
function decisionCuts(c) {
  // Staff costs can already include owner pay. Keep these alternatives independent of owner labor.
  const keys=['rent','utilities','marketing','repairs','misc'];
  if((c.a.costMode||'actual')==='actual')keys.push('packing','freight','loss','other');
  return keys.map(key=>({key,label:OperatingWorkbook.label(key),amount:Finance.numeric(key,c.a[key])})).filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount);
}
function decisionSaving(r, amount, limit) {
  if(r.cash==null||amount==null||amount<0||limit==null||amount>limit)return null;
  return {cash:r.cash+amount,economic:r.economic==null?null:r.economic+amount};
}
function decisionOutcome(r,result,label,error) {
  if(!result)return `<p>${error}</p>`;
  return `<div><span>经营结余</span><b class="${decisionTone(result.cash)}">${decisionProfit(result.cash)}</b></div><div><span>${label}</span><b class="${decisionTone(result.economic)}">${decisionProfit(result.economic)}</b></div><div><span>比维持现状</span><b>${decisionDelta(result.cash-r.cash)}</b></div>`;
}
function decisionScenario(c,r,advice) {
  const cuts=decisionCuts(c),salesOK=decisionProjection(r,r.revenue)!=null,savingOK=r.cash!=null&&cuts.length>0;
  const label=decisionAfterLabel(c.a);
  const change=advice.index!=null?`<button class="primary" data-act="decision-step" data-step="${advice.index}">${advice.action}</button>`:
    `<button class="primary" data-act="decision-target" data-value="${advice.amount/100}">${advice.action}</button>`;
  const html=`<section class="dc-decision"><h2>下一步怎么选？</h2><div class="dc-callout"><h3>${advice.title}</h3><p>${advice.detail}</p><div class="dc-actions">${change}${r.revenue==null?'<button class="secondary" data-act="wb-start">导入经营 Excel</button>':''}</div></div>
  ${salesOK||savingOK?`<p class="dc-assumptions">两种办法分别和本月现状比较。先填你认为做得到的数字，再选下月愿意试的一项。</p><div class="dc-grid dc-plans">
  <section class="dc-panel dc-simulator"><h3>做活动，多卖一些</h3>${salesOK?`<label for="decision-sales">预计全月净销售额（元）</label><input id="decision-sales" type="number" min="0" step="0.01" value="${r.revenue/100}"><label for="decision-promo">为活动额外花多少钱（元）</label><input id="decision-promo" type="number" min="0" step="0.01" value="0"><div class="dc-output" id="decision-projection" aria-live="polite">${decisionOutcome(r,decisionProjection(r,r.revenue),label)}</div><small>按本月商品组合和贡献率估算。优惠请计入净销售额，新增推广支出另填。</small><button class="secondary" data-act="decision-save" data-kind="sales" disabled>记为下月试行方案</button>`:'<p>先核对正的月净销售额和贡献率，再试算活动效果。</p>'}</section>
  <section class="dc-panel dc-simulator"><h3>销量不变，省一笔开支</h3>${savingOK?`<label for="decision-expense">准备调整哪笔钱</label><select id="decision-expense">${cuts.map(x=>`<option value="${x.key}">${esc(x.label)} · 本月 ${financeMoney(x.amount)}</option>`).join('')}</select><label for="decision-saving">预计全月省多少钱（元）</label><input id="decision-saving" type="number" min="0" step="0.01" value="0" max="${cuts[0].amount/100}"><div class="dc-output" id="decision-cut-result" aria-live="polite">${decisionOutcome(r,decisionSaving(r,0,cuts[0].amount),label)}</div><small>假设客流、售价、销量和服务质量维持本月水平。请先核实合同或供应商报价。</small><button class="secondary" data-act="decision-save" data-kind="saving" disabled>记为下月试行方案</button>`:'<p>有经营结余和一项已填的正开支后，可比较节支效果。</p>'}</section></div>`:''}</section>`;
  return html;
}
function decisionReadPlan(kind,c,r) {
  if(kind==='sales'){
    const sales=Finance.numeric('revenue',$('#decision-sales').value),promo=Finance.numeric('marketing',$('#decision-promo').value);
    const result=decisionProjection(r,sales,promo);
    const hurdle=promo>0 && r.margin>0?'要赚回活动费，至少比本月多卖 '+financeMoney(Math.ceil(promo/r.margin-1e-8))+'。':'';
    return {result,changed:sales!==r.revenue||promo!==0,text:`月净销售额 ${interviewValue(sales)}，额外活动费 ${interviewValue(promo)}`,hurdle,error:'请填写有效的非负金额，最多两位小数。'};
  }
  const key=$('#decision-expense').value,limit=Finance.numeric(key,c.a[key]),saved=Finance.numeric(key,$('#decision-saving').value);
  $('#decision-saving').max=limit/100;
  return {result:decisionSaving(r,saved,limit),changed:saved>0,text:`${OperatingWorkbook.label(key)}每月节省 ${interviewValue(saved)}`,error:'节省金额须在 0 和本月该项开支之间，最多两位小数。'};
}
function decisionSaved(plan) {
  return plan?`<div class="dc-saved"><b>已选下月试行方案</b><span>${esc(plan.text)}</span><span>预计经营结余 ${decisionProfit(plan.cash)}。下月录入实际数据后可对照。</span></div>`:'';
}
async function decisionSave(el) {
  const c=interviewContext(),r=Finance.calculate(c.a,c.book),draft=decisionReadPlan(el.dataset.kind,c,r);
  if(!draft.result||!draft.changed||el.disabled)return;
  const previous=c.entry.decisionPlan,plan={text:draft.text,cash:draft.result.cash,costMode:c.a.costMode||'actual'};
  c.entry.decisionPlan=plan;el.disabled=true;
  try{await persist();}catch(e){if(c.entry.decisionPlan===plan)c.entry.decisionPlan=previous;if(el.isConnected)el.disabled=false;throw e;}
  if(el.isConnected){$('#decision-saved').innerHTML=decisionSaved(c.entry.decisionPlan);el.disabled=false;notify('已记下本店的下月试行方案');}
}
function decisionPage() {
  const c=interviewContext(),r=Finance.calculate(c.a,c.book),previous=decisionPrevious(c),advice=decisionAdvice(c,r);
  const lastPlan=previous.entry?.decisionPlan;
  const empty=!Object.keys(c.a).length&&!c.book.count&&!c.entry.productEvidence;
  main.oninput=event=>{
    if(!event.target.closest('.dc-simulator'))return;
    const kind=['decision-saving','decision-expense'].includes(event.target.id)?'saving':'sales';
    const draft=decisionReadPlan(kind,c,r);
    $(kind==='sales'?'#decision-projection':'#decision-cut-result').innerHTML=decisionOutcome(r,draft.result,decisionAfterLabel(c.a),draft.error)+(draft.result&&draft.hurdle?'<small>'+draft.hurdle+'</small>':'');
    event.target.closest('section').querySelector('[data-act=decision-save]').disabled=!draft.result||!draft.changed;
  };
  return `<section class="dc-page"><div class="dc-head"><h1>决策看板</h1><div class="dc-actions"><button class="secondary" data-act="peer-dialog">${window.pricePilotPaired?'已连电脑账本':'双端账本'}</button><button class="secondary" data-act="fi-scope" aria-label="切换月份和门店">${esc(c.month)} · ${esc(c.store||'全部门店')} ▾</button></div></div><small id="peer-live" role="status"></small>
  ${decisionMetrics(c,r,previous)}
  ${lastPlan?`<div class="dc-saved"><b>上月定的方案，这个月做到了吗？</b><span>${esc(lastPlan.text)}。原预计经营结余 ${decisionProfit(lastPlan.cash)}。</span><span>${r.cash==null?'补齐本月账目即可对照。':!decisionComparable(c.a,lastPlan,'cash')?'两个月成本口径不同，请先核对。':'本月实际比当时预计'+decisionDelta(r.cash-lastPlan.cash)+'。请核对实际执行情况。'}</span></div>`:''}
  ${empty?'':`<div class="dc-grid">${decisionExpenses(c,r)}${decisionProductPanel(c)}</div>`}
  ${trialBoard(c)}
  ${decisionScenario(c,r,advice)}<div id="decision-saved" role="status">${decisionSaved(c.entry.decisionPlan)}</div>
  <details class="dc-floor-details"><summary>核对本月销售额与两条保本线</summary>${decisionFloors(r,c.a.ownerMode==='exclude')}</details>${decisionBasis(c,r)}</section>`;
}
