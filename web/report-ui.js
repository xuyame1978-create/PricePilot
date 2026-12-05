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
  ${p.cost == null ? '' : `<p>单件变动成本 ${fullPrice(p.cost)} · 单件贡献 ${fullPrice(p.report.price - p.cost - Math.round(p.report.price*(p.report.advisor?.decision.fee||0)/10000))}</p>`}</div>
  <div class="hero-actions"><a class="primary link-btn" href="#review">记录实际成交</a>${productBoard(p)?boardButton('product-'+p.id):''}${window.pricePilotRequest?'':button('advisor-resume','和 AI 继续定价','secondary')}${button('article-cost', p.cost == null ? '补充成本' : '修改成本', 'secondary')}</div><details class="article-evidence"><summary>查看报价依据</summary>${reportReference(p)}</details></div>`;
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
  p.plans.push({ kind: 'report', price, cost, at: stamp(), ...(ref.advisor?{advisor:ref.advisor}:{}) });
  db.current = p.id;
  if(ref.advisor && db.latestPricing?.decision===ref.advisor.decision){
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
function trialPeriodInputs(trialPrice) {
  return `<details class="period-fields"><summary>记录可比试卖时段（选填）</summary>
    <p class="footnote">完整时段即使零销量也可记录：成交价留空，售出填 0，按实际报损核算。</p><label><input name="completePeriod" type="checkbox"> 本笔覆盖完整时段，客流与同组时段相近</label>
    ${field('对照组（同门店、等长时段使用同一名称）', 'periodLabel', '', { optional: true, placeholder: '如：工作日 8–10 点' })}
    <div class="pair">${amountField('该时段试卖挂牌价', 'trialPrice', trialPrice == null ? '' : compact(trialPrice), { optional: true, min: 0.01 })}
    ${amountField('确认报损件数', 'wasted', '', { optional: true, step: 1, max: 100000 })}</div></details>`;
}
function collectTrialPeriod(p, v, store) {
  if ((!p.report && !p.garment) || !v.completePeriod) return {};
  const label = v.periodLabel.trim();
  if (!label || !v.trialPrice || v.wasted === '') throw Error('请填写对照组、挂牌价和实际报损件数。');
  const trialPrice = PP.money(v.trialPrice),
    wasted = PP.quantity(v.wasted);
  if (!trialPrice) throw Error('试卖挂牌价须大于零。');
  if (p.records.some((r) => r.store === store && r.date === v.date && r.period?.label === label))
    throw Error('该门店、日期和对照时段已记录。');
  return { period: { label, trialPrice, wasted } };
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
    if (results.length > 1 && results.every((e) => !e.missing)) {
      const max = Math.max(...results.map((e) => e.avg)),
        best = results.filter((e) => e.avg === max);
      html += `<strong>${best.length === 1 ? `已试价中 ${fullPrice(best[0].price)} 的平均时段贡献最高` : '最高平均时段贡献并列'}。</strong>`;
    }
  }
  return `<section class="period-summary"><h3>本店试卖时段</h3>${html || '<p>记录这个售价在完整时段的实收与报损，即可查看时段贡献。</p>'}
    <p class="footnote">每时段贡献 = 实收 − 已售变动成本 − 已确认报损成本。按实际记录的时段取平均。</p></section>`;
}
