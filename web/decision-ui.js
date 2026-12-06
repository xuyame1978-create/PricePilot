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
  if (r.contribution == null) return step('先算清卖货留下了多少钱', '已取得本月净销售额。补齐已售商品的进货、包装、手续费等变动成本，才能核算销售贡献。', 1, '补商品成本');
  if (r.margin != null && r.margin <= 0) return step(r.margin < 0 ? '先查每笔销售为什么会亏' : '卖货刚好抵掉变动成本', '核对折后成交价、进货成本、手续费和报损。维持当前贡献率，增加销售额无法弥补已有亏损。', 1, '核对商品成本');
  if (r.overhead == null) return step('再补一步，就能判断经营盈亏', '销售贡献已经算出。补齐房租、员工工资等固定开支，就知道当月卖货是否养得起这家店。', 2, '补固定开支');
  if (r.revenue <= 0) return step('先核对零销售或净退款的原因', '对照当月销售与退款记录，确认营业天数和销售额归属，再选择有代表性的月份估算保本线。', 0, '核对净销售额');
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
function decisionProjection(r,sales) {
  if (sales==null || sales<0 || r.margin==null || r.revenue==null || r.revenue<=0 || r.overhead==null) return null;
  const cash=Math.round(sales*r.margin)-r.overhead;
  return {cash,economic:r.labor==null||r.dep==null?null:cash-r.labor-r.dep};
}
function decisionSimResult(r, sales, label) {
  const projected=decisionProjection(r,sales);
  if(!projected)return '<p>请输入有效的非负金额，最多保留两位小数。</p>';
  return `<div><span>预计经营结余</span><b class="${decisionTone(projected.cash)}">${decisionProfit(projected.cash)}</b></div><div><span>${label}</span><b class="${decisionTone(projected.economic)}">${decisionProfit(projected.economic)}</b></div>`;
}
function decisionAfterLabel(a) {
  return a.ownerMode==='exclude'?'扣除折旧后（暂不计老板劳动）':'计入老板劳动和折旧后';
}
function decisionPage() {
  const c=interviewContext(),r=Finance.calculate(c.a,c.book),advice=decisionAdvice(c,r);
  const label=decisionAfterLabel(c.a),sim=decisionProjection(r,r.revenue);
  main.oninput = event => {
    if (event.target.id==='decision-sales')
      $('#decision-projection').innerHTML=decisionSimResult(r,Finance.numeric('revenue',event.target.value),label);
  };
  const action=advice.index!=null?`data-act="decision-step" data-step="${advice.index}"`:`data-act="decision-target" data-value="${advice.amount/100}"`;
  const basis=c.a.costMode==='unit'?'按代表商品估算全店贡献':'按本月销售与成本核算';
  const metric=(name,n,desc)=>`<div class="dc-metric"><span>${name}</span><strong class="${decisionTone(n)}">${decisionProfit(n)}</strong><small>${desc}</small></div>`;
  return `<section class="dc-page"><div class="dc-head"><h1>决策看板</h1><button class="secondary" data-act="fi-scope" aria-label="切换月份和门店">${esc(c.month)} · ${esc(c.store||'全部门店')} ▾</button></div>
    <section class="dc-verdict"><div class="dc-callout"><p>${basis}</p><h2>${advice.title}</h2><p>${advice.detail}</p><div class="dc-actions"><button class="primary" ${action}>${advice.action}</button>${r.revenue==null?'<button class="secondary" data-act="wb-start">导入经营 Excel</button>':''}</div></div>
    <div class="dc-metrics">${metric('本月经营结余',r.cash,'销售贡献扣除房租、工资等固定开支')}${metric(label,r.economic,c.a.ownerMode==='exclude'?'本次按访谈选择，仅补计折旧':'再扣除未计的老板劳动和本月折旧')}</div></section>
    <div class="dc-grid">${decisionFloors(r,c.a.ownerMode==='exclude')}<section class="dc-panel dc-simulator"><h2>换个销售额，会剩多少钱？</h2>${sim?`<p>假设商品组合、销售贡献率和各项固定开支维持本月水平。</p><label for="decision-sales">假设月净销售额（元）</label><input id="decision-sales" type="number" min="0" step="0.01" value="${r.revenue/100}"><div class="dc-output" id="decision-projection" aria-live="polite">${decisionSimResult(r,r.revenue,label)}</div><small>试算仅供比较，实际经营记录单独保存。</small>`:`<p>有正的月净销售额、商品成本和固定开支后，就能在这里改一个数字，看看利润会怎样变化。</p>`}</section></div>
    ${decisionBasis(c,r)}</section>`;
}
