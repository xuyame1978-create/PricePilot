'use strict';
const blankArticle = () => ({ product: '', serving: '', numericUnit: '克', text: '', source: '', url: '', productId: null });
const bareSize = value => /^\d+(?:\.\d+)?$/.test(String(value).normalize('NFKC').trim());
let articleDraft = blankArticle(),
  analysis = null,
  articleAmount = '',
  articleCost = '';
function articleInput() {
  return `${advisorPanel()}<section class="article-sheet intake"><h1>你卖的是什么产品？</h1>${window.pricePilotRequest ? '' : `<button class="garment-entry" type="button" data-act="garment-new"><strong>服装进货定价</strong><span>描述进货，核对同行价，比较试卖方案 →</span></button><button class="secondary photo-entry" type="button" data-act="photo-new">拍照 / 上传服装资料</button>`}<form id="article-form">
    ${field('产品名称', 'product', articleDraft.product, { placeholder: '填写品名，也可粘贴含进货成本的定价问题', maxLength:8000 })}
    ${field('销售规格（选填）', 'serving', articleDraft.serving, { optional: true, placeholder: '例如每盒3双、39—44码或700毫升' })}
    <div id="size-unit" ${bareSize(articleDraft.serving) ? '' : 'hidden'}><label class="field"><span>单份规格的单位</span><select name="numericUnit">${['克','毫升','升','公斤','斤','双/盒','双/包','码'].map(unit => `<option ${unit === articleDraft.numericUnit ? 'selected' : ''}>${unit}</option>`).join('')}</select></label></div>
    <button class="primary">推荐一个试卖价</button>
    <p class="footnote">按品名和规格检索公开零售报价。可以在对话中补充成本或追问依据。</p>
    <details class="manual-source" ${articleDraft.text || articleDraft.source || articleDraft.url ? 'open' : ''}><summary>使用我自己的报价资料</summary>
    <label class="field"><span>媒体报道或市场报价</span><textarea name="text" maxlength="12000" rows="4" placeholder="粘贴含产品、售价和计价单位的原文">${esc(articleDraft.text)}</textarea></label>
    ${field('媒体或商家名称', 'source', articleDraft.source, { optional: true })}<label class="field"><span>原文链接（选填）</span><input name="url" type="text" inputmode="url" maxlength="1500" value="${esc(articleDraft.url)}"></label>
    <p class="footnote">启用云端模型后，手动粘贴的原文会发送至所选模型。</p></details>
    <p class="article-progress" role="status"></p>${errLine}</form></section>`;
}
function startProductRecommendation(p) {
  articleDraft = { ...blankArticle(), product: p.name, productId: p.id };
  analysis = null;
  if (location.hash !== '#home') history.pushState(null, '', '#home');
  render('home');
  $('#article-form').requestSubmit();
}
function articleDate(r) {
  if (r?.observedAt)
    return (
      (r.published ? '原文发布于 ' + r.published : '原文发布日期未注明') +
      ' · 检索于 ' +
      new Date(r.observedAt).toLocaleString('zh-CN')
    );
  const dates = [
    ...new Set(articleDraft.text.match(/\d{4}(?:年\d{1,2}月(?:\d{1,2}日)?|-\d{1,2}-\d{1,2})/g) || []),
  ];
  return r?.date || (dates.length === 1 ? `文中日期 ${dates[0]}` : '走访日期待核实');
}
function conditionalEvidence(offers) {
  if(!offers?.length)return '';
  return '<h3>另列的优惠和运费</h3><p>以下网页保留购买条件。试卖价使用普通单买报价或本店成本。</p>'+
    offers.map(q=>'<p>'+sourceHTML(q)+' · '+esc(q.label)+'<br>'+esc(q.quote)+'<br>'+esc(articleDate(q))+'</p>').join('');
}
function otherQuoteEvidence(offers) {
  if(!offers?.length)return '';
  return '<h3>其他报价 · 单列供核对</h3><p>这些报价的规格、购买条件或与本品的相似程度不同，未计入行情参照价。</p>'+
    offers.map(q=>'<p>'+sourceHTML(q)+' · '+esc(q.label)+'<br>'+esc(q.context)+'</p>').join('');
}
function articlePage() {
  if (!analysis) return articleInput();
  const r = analysis.rows[analysis.recommendation?.index];
  const online = analysis.online;
  const links = online
    ? (analysis.sources || []).filter((s) => !analysis.rows.some((row) => row.url === s.url))
    : [];
  return `<section class="article-sheet"><div class="row"><a href="#home">返回首页</a>${button('article-edit', '修改产品或资料', 'secondary')}</div>
    ${r ? `<div id="article-answer" aria-live="polite">${articleAnswer(r)}</div>` : `<h1>暂缺同款的零售报价</h1><p>${!analysis.spec.size ? '请补充款式或规格后再查，也可以粘贴同款零售报价。' : esc(analysis.spec.query) + ' 的同规格单份报价或可换算的单价暂未核实。可查看下方来源，或补充品牌、口味后再查。'}</p>`}
    ${
      r
        ? `<form id="article-use">${PP.rateSize(r) && !analysis.spec.size ? amountField('本店每份有多少' + PP.rateSize(r).unit + '？', 'amount', articleAmount, { min: 0.01, max: 1000000 }) : ''}
      ${analysis.recommendation.confirm ? `<p>请核对这条参考报价的款式和销售单位：${esc(r.source || r.product || articleDraft.product)} · ${esc(r.quote)}</p>` : ''}
      <button class="primary">${analysis.recommendation.confirm ? '确认规格并采用此价' : '采用这个价格'}</button>${errLine}
      <details class="optional-cost" ${articleCost ? 'open' : ''}><summary>核算单件贡献（选填）</summary>${amountField('每件变动成本（元）', 'cost', articleCost, { optional: true })}<p class="article-margin" aria-live="polite">${articleMargin(r)}</p></details></form>`
        : ''
    }
    ${!r&&!window.pricePilotRequest?button('advisor-from-report','继续和 AI 核算','primary'):''}
    <p class="footnote">${esc(analysis.method)}${analysis.decision ? ' · ' + analysis.decision.steps.map(esc).join('，') : ''}</p>
    ${analysis.reviewError ? `<p role="alert">核对未完成：${esc(analysis.reviewError)} ${button('model-settings', '检查模型接入', 'secondary')}</p>` : ''}
    ${analysis.warning?`<p>${esc(analysis.warning)}</p>`:''}${otherQuoteEvidence(analysis.leads)}
    <details class="article-evidence"><summary>查看报价依据（${analysis.rows.length} 条）</summary>
    <p>${online ? esc(analysis.method) : sourceHTML(articleDraft) + ' · ' + esc(analysis.method)}</p>${analysis.rows.map((q, i) => `<div><b>${esc(q.label)}${i === analysis.recommendation?.index ? ' · 当前依据' : ''}</b><p>${esc(q.context)}</p>${online ? `<p>${sourceHTML(q)} · ${esc(articleDate(q))}</p>` : ''}${q.kind === 'pack' ? `<small>按份报价，${q.approx ? '数量为约数，' : ''}仅作包装规格参考。</small>` : ''}</div>`).join('')}${conditionalEvidence(analysis.conditionalOffers)}</details>${links.length ? `<details class="article-evidence"><summary>其他检索到的网页（${links.length}）</summary>${links.map((ref) => `<p>${sourceHTML(ref)}</p>`).join('')}</details>` : ''}</section>`;
}
function sourceHTML(ref) {
  const label = esc(ref.source || '用户提供的资料');
  if (ref.source && /^https?:\/\//i.test(ref.url || ''))
    return `<a href="${esc(ref.url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  return /^https?:\/\//i.test(ref.url || '')
    ? `${label} · <a href="${esc(ref.url)}" target="_blank" rel="noopener noreferrer">来源链接</a>`
    : label;
}
function servingLabel(row, amount) {
  const rate = PP.rateSize(row);
  return rate ? amount + rate.unit : row.unit;
}
function articleAnswer(r) {
  const target = PP.referencePrice(r, articleAmount), rate = PP.rateSize(r);
  return `<div class="article-price"><span>${target === null ? '参考单价' : analysis.recommendation.confirm ? '推荐试卖价 · 规格待核对' : '推荐试卖价'}</span><h1>${target === null ? `${compact(r.cents)} 元 / ${rate.amount}${rate.unit}` : `${compact(target)} 元 / ${esc(servingLabel(r, articleAmount))}`}</h1>
    <p>${esc(articleDraft.product)}</p>
    ${rate && target !== null ? `<p>换算：${compact(r.cents)} 元 × ${esc(articleAmount)}${rate.unit} ÷ ${rate.amount}${rate.unit}，四舍五入到分。</p>` : ''}</div>
    <p class="conditions">${esc(analysis.recommendation.reason)} ${sourceHTML(analysis.online ? r : articleDraft)} · ${esc(articleDate(r))}</p>`;
}
function articleMargin(r) {
  if (articleCost.trim() === '') return '本店成本待补，可先保存试卖价。';
  const cents = PP.referencePrice(r, articleAmount);
  if (cents === null) return '补充单份规格后可计算单件贡献。';
  try {
    const margin = cents - PP.money(articleCost);
    return margin <= 0
      ? `按此试卖价，每件贡献 ${fullPrice(margin)}。请先核对成本与参考报价。`
      : `预计单件贡献 ${fullPrice(margin)}，尚未扣除固定开支。`;
  } catch {
    return '请输入有效成本。';
  }
}
async function analyzeArticle(form, v) {
  const manual = form.querySelector('.manual-source').open;
  const product = v.product.trim(),
    text = manual ? v.text.trim() : '';
  if (text && v.url && !/^https?:\/\//i.test(v.url)) throw Error('来源链接须以 http 或 https 开头。');
  if (!product) throw Error('请填写产品名称。');
  const online = !text, serving = (v.serving || '').trim(), numericUnit = v.numericUnit || '克';
  const spec = PP.productSpec(product, bareSize(serving) ? serving + numericUnit : serving);
  const existing = db.products.find(p => p.id === articleDraft.productId && p.name === product);
  articleDraft = { product, serving, numericUnit, text, source: text ? v.source.trim() : '', url: text ? v.url.trim() : '', productId: existing?.id || null };
  if(online && (!window.pricePilotRequest || spec.description)){
    await askAdvisor('',{product:spec.name,serving:spec.size?spec.size.amount+spec.size.unit:spec.description,cost:existing?.cost==null?'':cash(existing.cost)},existing?.id||null);
    $('#advisor')?.scrollIntoView({block:'start'});return;
  }
  const submit = form.querySelector('button.primary');
  form.inert = true;
  submit.disabled = true;
  form.querySelector('.article-progress').textContent = online
    ? '正在检索公开报价；已启用的模型会继续核对来源和规格…'
    : '正在核对原文报价…';
  try {
    if (!online && !sessionStorage.getItem('local-pricing')) {
      const state = await aiCall('status');
      if (!form.isConnected) return;
      if (!state.model || (state.provider === 'openai' && !state.hasKey)) {
        dialog(
          '如何识别报价？',
          `<p>可以连接模型辅助识别品名和出处，也可以使用本机规则。</p>${button('model-settings', '去配置', 'secondary')} ${button('local-pricing', '使用本机规则继续', 'primary')}`,
        );
        return;
      }
    }
    const result = online ? await aiCall('market', { product: spec.query }) : await aiCall('report', { text, product: spec.query });
    if (!form.isConnected) return;
    analysis = { ...result, spec };
    articleCost = existing?.cost == null ? '' : cash(existing.cost);
    articleAmount = spec.size ? String(spec.size.amount) : '';
    analysis.recommendation = PP.recommendQuote(result, spec.query);
    go('report');
  } finally {
    form.inert = false;
    submit.disabled = false;
    form.querySelector('.article-progress').textContent = '';
  }
}
function reportReference(p) {
  const ref = p.report;
  const measure = ref.milliliters ? { amount: ref.milliliters, per: ref.rateMilliliters, unit: '毫升' } :
    ref.grams ? { amount: ref.grams, per: ref.rateGrams, unit: '克' } : null;
  return `<section class="panel"><h3>定价依据</h3>${ref.advisor?`<p>${esc(decisionText(ref.advisor.decision,ref.advisor.facts))}</p>`:''}<p>${esc(ref.product)} · ${fullPrice(ref.price)} / ${esc(ref.unit)}</p><blockquote>${esc(ref.quote)}</blockquote>
    <p>${sourceHTML(ref)} · ${esc(ref.date)} · ${esc(ref.area || '商圈待核实')}</p>${ref.retailConfirmed ? '<p>店主已核对这条报价的零售口径。</p>' : ''}${measure ? `<p>本店单份 ${esc(measure.amount)}${measure.unit}，按 ${compact(ref.rate)} 元 / ${esc(measure.per)}${measure.unit}换算。</p>` : ''}${ref.text ? `<details><summary>查看保存的报道原文</summary><p class="original-article">${esc(ref.text)}</p></details>` : ''}</section>`;
}
function singlePricePage(p) {
  return `<div class="article-sheet"><h1>${esc(p.name)}</h1><div class="article-price"><span>已采用的试卖价</span><h2>${compact(p.report.price)} 元 / ${esc(p.report.unit)}</h2>
  ${p.cost == null ? '' : `<p>单件变动成本 ${fullPrice(p.cost)} · 单件贡献 ${fullPrice(p.report.price - p.cost - Math.round(p.report.price*(p.report.advisor?.decision.fee??p.report.feeBps??0)/10000))}</p>`}</div>
  <div class="hero-actions"><a class="primary link-btn" href="#review">记录实际成交</a>${productBoard(p)?boardButton('product-'+p.id):''}${window.pricePilotRequest?'':button('advisor-resume','和 AI 继续定价','secondary')}${button('article-cost', p.cost == null ? '补充成本' : '修改成本', 'secondary')}</div>${productDemandPanel(p)}<details class="article-evidence"><summary>查看报价依据</summary>${reportReference(p)}</details></div>`;
}
async function useArticle(v) {
  const r = analysis.rows[analysis.recommendation?.index],
    amount = analysis.spec.size?.amount ?? v.amount,
    price = PP.referencePrice(r, amount),
    name = analysis.spec.query;
  if (price === null) throw Error('请核对单份规格，换算后的单件售价须在 0.01 至 100 万元之间。');
  if (!name) throw Error('请填写本店商品名称。');
  const cost = v.cost.trim() === '' ? null : PP.money(v.cost);
  const ref = {
    text: analysis.online ? '' : articleDraft.text,
    source: analysis.online ? r.source : articleDraft.source,
    url: analysis.online ? r.url : articleDraft.url,
    observedAt: r.observedAt || '',
    date: articleDate(r),
    area: r.area || '',
    quote: r.quote,
    context: r.context,
    product: r.product || name,
    price,
    unit: servingLabel(r, amount),
    grams: r.kind === 'weight' ? Number(amount) : null,
    ...(r.kind === 'volume' ? { milliliters: Number(amount), rateMilliliters: r.milliliters } : {}),
    rate: r.cents,
    rateGrams: r.grams || null,
    method: analysis.method,
    retailConfirmed: !!analysis.recommendation.confirm,
  };
  const existing=db.products.find(item=>item.id===articleDraft.productId && item.name===articleDraft.product);
  await saveReportPlan(name,price,cost,ref,existing);
  analysis=null;articleDraft=blankArticle();go('compare');notify('已保存试卖价');
}
async function saveReportPlan(name,price,cost,ref,p){
  if (!p) {
    p = { id: id(), name, base: 0, qty: 0, records: [], plans: [] };
    db.products.push(p);
  } else if (p.prices.length === 2) {
    p.legacyTrial = { prices: p.prices, base: p.base, qty: p.qty, cost: p.cost };
    p.base = 0;
    p.qty = 0;
  }
  p.prices = [price];
  p.report = ref;
  p.cost = cost;
  p.plans.push({ kind: 'report', price, cost, at: stamp(), ...(ref.demand?{demand:ref.demand}:{}), ...(ref.advisor?{advisor:ref.advisor}:{}) });
  db.current = p.id;
  if(ref.advisor && db.latestPricing?.decision===ref.advisor.decision){
    if(db.latestPricing.curveSettings && !p.curveSettings)p.curveSettings=db.latestPricing.curveSettings;
    db.latestPricing.sourceId=p.id;db.latestPricing.saved=true;
  }
  if(productBoard(p))followBoard('product-'+p.id);
  await persist();
  storeFilter = '';
  return p;
}
function refreshArticleInputs(form) {
  articleCost = form.cost.value;
  articleAmount = form.elements.amount?.value ?? String(analysis.spec.size?.amount ?? '');
  const r = analysis.rows[analysis.recommendation?.index];
  $('#article-answer').innerHTML = articleAnswer(r);
  form.querySelector('.article-margin').textContent = articleMargin(r);
}
function trialPeriodInputs(trialPrice,period) {
  const price=period?.trialPrice??trialPrice;
  const availability=period?(period.availability||'unknown'):'full';
  return `<details class="period-fields" ${period?'open':''}><summary>按完整时段学习需求（可选）</summary>
    <p class="footnote">整段零销量也可记录。单笔小票请只记实际成交。</p><label><input name="completePeriod" type="checkbox" ${period?'checked':''}> 本笔覆盖完整时段，与同组时段等长，客流和促销条件相近</label>
    <label class="field"><span>时段内供货情况</span><select name="availability">${[['full','全程有货'],['stockout','中途缺货／断码'],['unknown','待确认']].map(([v,s])=>`<option value="${v}" ${v===availability?'selected':''}>${s}</option>`).join('')}</select></label>
    ${field('对照组（同门店、等长时段使用同一名称）', 'periodLabel', period?.label||'', { optional: true, placeholder: '如：工作日 8–10 点' })}
    <div class="pair">${amountField('该时段试卖挂牌价', 'trialPrice', price == null ? '' : compact(price), { optional: true, min: 0.01 })}
    ${amountField('确认报损件数', 'wasted', period?.wasted??'', { optional: true, step: 1, max: 100000 })}</div></details>`;
}
function collectTrialPeriod(p, v, store, recordId) {
  if (!v.completePeriod) return {};
  const label = v.periodLabel.trim();
  if (!label || !v.trialPrice || v.wasted === '') throw Error('请填写对照组、挂牌价和实际报损件数。');
  const trialPrice = PP.money(v.trialPrice),
    wasted = PP.quantity(v.wasted);
  if (!trialPrice) throw Error('试卖挂牌价须大于零。');
  if (p.records.some((r) => r.id!==recordId && r.store === store && r.date === v.date && r.period?.label === label))
    throw Error('该门店、日期和对照时段已记录。');
  return { period: { label, trialPrice, wasted,availability:v.availability } };
}
function observedTrials(p) {
  const groups = new Map();
  for (const r of p.records) {
    if (!r.period || r.demo || (storeFilter && storeFilter !== r.store)) continue;
    const key = JSON.stringify([r.store, r.period.label]);
    if (!groups.has(key)) groups.set(key, new Map());
    const prices = groups.get(key),
      entry = prices.get(r.period.trialPrice) || { count: 0, sum: 0, missing: false };
    entry.count++;
    if (r.unitCost == null || r.cost == null) entry.missing = true;
    else entry.sum += r.net - r.cost - r.period.wasted * r.unitCost;
    prices.set(r.period.trialPrice, entry);
  }
  let html = '';
  for (const [key, prices] of groups) {
    const [store, label] = JSON.parse(key);
    html += `<p><b>${esc(store)} · ${esc(label)}</b></p>`;
    const results = [...prices].map(([price, e]) => ({ price, ...e, avg: Math.round(e.sum / e.count) }));
    for (const e of results)
      html += `<p>${fullPrice(e.price)} · ${e.count} 个时段 · 平均贡献 ${e.missing ? '成本待补' : fullPrice(e.avg)}</p>`;
  }
  return html?`<details class="period-summary"><summary>查看记录当时的时段贡献</summary>${html}
    <p class="footnote">使用记录当时的成本，包含有缺货的时段。下一轮建议另按当前成本和可比时段计算。</p></details>`:'';
}

function productStudy(p,store=''){
  const g=p.garment,d=p.report?.advisor?.decision,f=p.report?.advisor?.facts;
  const fee=g?.feeBps??d?.fee??p.report?.feeBps??0,cost=g?Garment.trialTerms(g)?.variable:p.cost;
  const margin=f?.margin?PP.money(f.margin):0;
  const minimum=cost!=null && margin && fee+margin<10000?Math.ceil(cost*10000/(10000-fee-margin)):0;
  const candidates=g?PP.pricingOptions(g.description).prices:d?.options?.map(o=>o.price)||[];
  return {cost,fee,candidates,unit:g?'件':p.report?.unit||'件',study:Demand.evaluate(p,{cost,fee,minimum,candidates,store})};
}
function demandPanel(study,unit,base,fee,cost,candidates=[]){
  if(!study)return '';
  const fmt=n=>Number(n.toFixed(2)).toLocaleString('zh-CN',{maximumFractionDigits:2});
  const rows=study.groups.map(g=>{
    const lines=g.levels.map(l=>`<tr><td>${fullPrice(l.price)}</td><td>${l.n}<small class="footnote">（${esc(l.from)} 至 ${esc(l.to)}）</small></td><td>${fmt(l.meanUnits)}</td><td>${l.mean==null?'成本待补':fullPrice(Math.round(l.mean))}</td></tr>`).join('');
    return `<p><b>${esc(g.store)} · ${esc(g.label)}${g.sku?' · '+esc(g.sku):''}</b>${g.winner?' · 本组建议 '+fullPrice(g.winner):''}</p>
      <div class="table-wrap"><table><thead><tr><th>试卖挂牌价</th><th>完整时段</th><th>平均销量（${esc(unit)}）</th><th>平均时段贡献</th></tr></thead><tbody>${lines}</tbody></table></div>`;
  }).join('');
  const excluded=Object.entries(study.excluded).map(([s,n])=>esc(s)+' '+n+' 条').join('、');
  let next='';
  if(!study.price){
    const prices=Demand.experiment(base,fee,cost,candidates);
    const g=study.groups[0];
    if(study.conflict)next='门店或时段的结果不同，请按上表分别安排下一轮试卖。';
    else if(g && !g.enough){
      const short=g.levels.find(l=>l.n<2);
      next=short?'下一轮在「'+esc(g.store)+' · '+esc(g.label)+'」以 '+fullPrice(short.price)+' 再记录一个完整时段。':'本组还缺第二个售价的记录，请在相同条件下交替试卖。';
    }else if(g)next='当前样本在贡献、成本底线或候选价约束下未给出唯一可采用的售价，请继续对照。';
    else next='先在同一门店、相近客流和优惠条件下交替试两个价格；每档至少记录两个等长、全程有货的时段，零销量也计入。';
    if(prices && !g)next+=' 可试 '+fullPrice(prices[0])+' 和 '+fullPrice(prices[1])+'。'+(candidates.includes(prices[1])?'第二档取自候选价。':'第二档为上调约 10% 的试验设置。');
  }
  return `<section class="period-summary demand-panel"><h3>实际销量与下一轮定价</h3>
    ${study.price?`<p><strong>推荐复试 ${fullPrice(study.price)} / ${esc(unit)}</strong>。在可比的已试价格中，这一档平均时段贡献最高。</p>`:`<p>${next}</p>`}
    ${rows}${excluded?'<p class="footnote">未计入对照：'+excluded+'。</p>':''}
    ${study.unconfirmed?.length?`<details><summary>待核对时段的实际成交</summary><p>只统计有记录的日期。可在收银明细补上完整时段和供货情况。</p>${study.unconfirmed.map(a=>'<p>'+esc(a.store)+' · '+(a.kind==='csv'?'收银标价':'实际成交单价')+' '+fullPrice(a.price)+' · '+a.days+' 个有记录日期，售出 '+a.units+' '+esc(unit)+'，净实收 '+fullPrice(a.net)+'</p>').join('')}</details>`:''}
    ${rows?'<p class="footnote">每档取最近最多 8 个完整时段。按实收减当前费率、已售和报损的当前成本后，比较每时段平均贡献。建议适用于相同促销与供货条件，固定开支另计。</p>':''}</section>`;
}
function productDemandPanel(p,store=''){
  const {cost,fee,unit,study,candidates}=productStudy(p,store);
  const adopted=p.plans?.[p.plans.length-1]?.price??p.report?.price;
  const allow=study.price && study.price!==adopted && (!store || productStudy(p).study.price===study.price);
  return demandPanel(study,unit,adopted,fee,cost,candidates)+(allow?button('adopt-demand','采用本店试卖建议','secondary'):'');
}
function refreshDemand(p,updatedCost){
  const refresh=(snapshot,sourceId)=>{
    if(!snapshot?.decision || !snapshot.facts || Demand.match(db.products,snapshot.facts,sourceId)?.id!==p.id)return snapshot;
    return Demand.apply(snapshot,p,updatedCost);
  };
  if(db.latestPricing){
    const last=refresh(db.latestPricing,db.latestPricing.sourceId);
    if(last!==db.latestPricing && last.decision.price!==db.latestPricing.decision.price)last.saved=false;
    db.latestPricing=last;
  }
  if(conversation.result){
    const previous=conversation.result;
    conversation.result=refresh(previous,conversation.sourceId);
    if(conversation.result!==previous)conversation.facts=conversation.result.facts;
    if(conversation.result.decision.price!==previous.decision.price)conversation.saved=false;
    rememberConversation();
  }
}
async function adoptDemand(p){
  const {study,cost,fee,unit}=productStudy(p),price=study.price;
  if(!price || p.plans?.[p.plans.length-1]?.price===price)return;
  if(p.garment){go('garment-prices');return;}
  const prior=p.report?.advisor, updated=prior?Demand.apply(prior,p,cost):null;
  const advisor=updated?.decision.price===price && updated.decision.cost===cost?updated:null;
  const ref={product:p.name,price,unit,source:'本店可比试卖时段',method:'本店可比时段贡献',quote:'按同店等长时段的实收、销量与报损比较。',date:stamp(),
    demand:study,feeBps:fee,...(advisor?{advisor}:{})};
  refreshDemand(p);
  if(db.latestPricing?.decision.price===price && Demand.match(db.products,db.latestPricing.facts,db.latestPricing.sourceId)?.id===p.id){
    db.latestPricing.sourceId=p.id;db.latestPricing.saved=true;
  }
  if(conversation.result?.decision.price===price && Demand.match(db.products,conversation.facts,conversation.sourceId)?.id===p.id){
    conversation.sourceId=p.id;conversation.saved=true;rememberConversation();
  }
  await saveReportPlan(p.name,price,cost,ref,p);
  render('compare');notify('已采用本店试卖建议');
}
