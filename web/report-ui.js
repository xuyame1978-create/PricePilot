'use strict';
const blankArticle = () => ({ product: '', text: '', source: '', url: '' });
let articleDraft = blankArticle(),
  analysis = null,
  selectedQuote = null,
  articleGrams = '',
  articleCost = '';
function articleInput() {
  return `<section class="article-sheet intake"><h1>你卖的是什么产品？</h1><form id="article-form">
    ${field('产品名称', 'product', articleDraft.product, { placeholder: '填写本店产品名称' })}
    <label class="field"><span>媒体报道或市场报价</span><textarea name="text" maxlength="12000" rows="4" required placeholder="粘贴包含产品、售价和计价单位的原文">${esc(articleDraft.text)}</textarea></label>
    <details ${articleDraft.source || articleDraft.url ? 'open' : ''}><summary>添加出处或链接（选填）</summary>
    ${field('媒体或商家名称', 'source', articleDraft.source, { optional: true })}<label class="field"><span>原文链接</span><input name="url" type="url" maxlength="1500" value="${esc(articleDraft.url)}"></label></details>
    <button class="primary">推荐一个试卖价</button>
    <p class="footnote">按人民币报价计算。启用云端模型后，本次报价资料会发送至所选服务。</p>
    <p class="article-progress" role="status"></p>${errLine}</form></section>`;
}
function matchingQuotes() {
  return analysis.rows
    .map((r, i) => ({ r, i, match: PP.productMatch(r, articleDraft.product) }))
    .filter(({ r, match }) => usableQuote(r) && match !== 'different');
}
function usableQuote(r) {
  return (
    ['piece', 'weight'].includes(r.kind) &&
    Number.isSafeInteger(r.cents) &&
    r.cents > 0 &&
    r.cents <= 100000000
  );
}
function articleDate(r) {
  const dates = [
    ...new Set(articleDraft.text.match(/\d{4}(?:年\d{1,2}月(?:\d{1,2}日)?|-\d{1,2}-\d{1,2})/g) || []),
  ];
  return r?.date || (dates.length === 1 ? `文中日期 ${dates[0]}` : '走访日期待核实');
}
function articlePage() {
  if (!analysis) return articleInput();
  const choices = matchingQuotes();
  const r = analysis.rows[selectedQuote];
  return `<section class="article-sheet"><div class="row"><a href="#home">返回首页</a>${button('article-edit', '修改产品或资料', 'secondary')}</div>
    ${r ? `<div id="article-answer" aria-live="polite">${articleAnswer(r)}</div>` : `<h1>${choices.length ? '哪条报价适合你的产品？' : '还缺这款产品的零售报价'}</h1><p>${choices.length ? '请核对品名、规格和地区。确认是同款的公开零售价后，选中对应原句继续。' : '请点「修改产品或资料」，补充同款产品按件或按重量的人民币零售报价。'}</p>`}
    ${choices.length > 1 || (choices.length && !r) ? `<label class="field"><span>参考报价</span><select id="article-choice"><option value="">请选择商品与报价</option>${choices.map(({ r: q, i }) => `<option value="${i}" ${selectedQuote === i ? 'selected' : ''}>${q.needsConfirmation ? '需确认零售口径 · ' : ''}${esc(q.product || '品名待确认')} · ${esc(q.area || '地点见原文')} · ${esc(q.quote)}</option>`).join('')}</select></label>` : ''}
    ${
      r
        ? `<form id="article-use">${r.kind === 'weight' ? amountField('你家的一个有多少克？', 'grams', articleGrams, { min: 0.01, max: 1000000 }) : ''}
      ${amountField('每件变动成本（元，可稍后补）', 'cost', articleCost, { optional: true, placeholder: '暂时未知可留空' })}
      <p class="article-margin" aria-live="polite">${articleMargin(r)}</p>${errLine}
      <button class="primary">用这个价试卖</button></form>`
        : ''
    }
    <details class="article-evidence" open><summary>查看报价依据（${analysis.rows.length} 条）</summary>
    <p>${sourceHTML(articleDraft)} · ${esc(analysis.method)}</p>${analysis.rows.map((q, i) => `<div><b>${esc(q.label)}${i === selectedQuote ? ' · 当前依据' : ''}</b><p>${esc(q.context)}</p>${q.kind === 'pack' ? `<small>按份报价，${q.approx ? '数量为约数，' : ''}仅作包装规格参考。</small>` : ''}</div>`).join('')}</details></section>`;
}
function sourceHTML(ref) {
  const label = esc(ref.source || '用户粘贴的报道');
  return /^https?:\/\//i.test(ref.url || '')
    ? `${label} · <a href="${esc(ref.url)}" target="_blank" rel="noopener noreferrer">来源链接</a>`
    : label;
}
function referencePrice(r, grams) {
  if (r.kind === 'piece') return r.cents;
  const g = Number(grams);
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(grams)) || g <= 0 || g > 1000000) return null;
  const cents = Math.round((r.cents * g) / r.grams);
  return cents > 0 && cents <= 100000000 ? cents : null;
}
function articleAnswer(r) {
  const target = referencePrice(r, articleGrams),
    unit = r.kind === 'weight' ? '个' : r.unit;
  return `<div class="article-price"><span>建议试卖价</span><h1>${target === null ? '先确认单个重量' : `${compact(target)} 元 / ${esc(unit)}`}</h1>
    <p>${esc(articleDraft.product)} · ${esc(r.quote)}</p>
    ${r.kind === 'weight' && target !== null ? `<p>换算：${compact(r.cents)} 元 × ${esc(articleGrams)} 克 ÷ ${r.grams} 克，四舍五入到分。</p>` : ''}</div>
    <p class="conditions">${esc(articleDate(r))}。适用于${esc(r.area || '报道所述商圈')}、规格和渠道相近的商品。${esc(analysis.selection || (r.kind === 'piece' ? '优先选用明确的单件零售报价。' : '按报道的称重价换算本店单件价格。'))}</p>`;
}
function articleMargin(r) {
  if (articleCost.trim() === '') return '本店成本待补，可先保存试卖价。';
  const cents = referencePrice(r, articleGrams);
  if (cents === null) return '补充重量后可计算单件贡献。';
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
  if (v.url && !/^https?:\/\//i.test(v.url)) throw Error('来源链接须以 http 或 https 开头。');
  const product = v.product.trim(),
    text = v.text.trim();
  if (!product || !text) throw Error('请填写产品名称和含有报价的原文。');
  articleDraft = { product, text, source: v.source.trim(), url: v.url.trim() };
  const state = await aiCall('status');
  if (!form.isConnected) return;
  if (
    (!state.model || (state.provider === 'openai' && !state.hasKey)) &&
    !sessionStorage.getItem('local-pricing')
  ) {
    dialog(
      '如何识别报价？',
      `<p>连接模型可以辅助识别品名和出处，也可直接用本机规则核对原文报价。</p>${button('model-settings', '去配置', 'secondary')} ${button('local-pricing', '使用本机规则继续', 'primary')}`,
    );
    return;
  }
  const submit = form.querySelector('button.primary');
  form.inert = true;
  submit.disabled = true;
  form.querySelector('.article-progress').textContent = '正在核对价格原句、商品和计价单位…';
  try {
    const result = await aiCall('report', { text: articleDraft.text, product: articleDraft.product });
    if (!form.isConnected) return;
    analysis = result;
    articleCost = '';
    articleGrams = '';
    const options = matchingQuotes().filter((o) => o.match === 'exact' && !o.r.needsConfirmation);
    const pieces = options.filter(({ r }) => r.kind === 'piece');
    const ranked = pieces.length ? pieces : options;
    const specs = new Set(
      ranked.map(({ r }) =>
        [
          r.area || '',
          r.unit,
          r.date || '',
          (r.quote.match(/\d+(?:\.\d+)?\s*(?:克|毫升|公斤|ml|kg|g)/i) || [])[0] || '',
        ].join('|'),
      ),
    );
    selectedQuote = null;
    if (
      ranked.length === 1 ||
      (ranked.length && specs.size === 1 && ranked.every(({ r }) => r.kind === 'piece'))
    ) {
      const unique = [...new Map(ranked.map((o) => [o.r.cents, o])).values()].sort(
        (a, b) => a.r.cents - b.r.cents,
      );
      const pick = unique[Math.floor((unique.length - 1) / 2)];
      selectedQuote = pick.i;
      if (unique.length > 1)
        analysis.selection =
          '同款有多个按件报价，按原文价位去重后取中间一档，偶数取较低一档。请核对报价时段和商圈。';
    }
    go('report');
  } finally {
    form.inert = false;
    submit.disabled = false;
    form.querySelector('.article-progress').textContent = '';
  }
}
function reportReference(p) {
  const ref = p.report;
  return `<section class="panel"><h3>报道依据</h3><p>${esc(ref.product)} · ${fullPrice(ref.price)} / ${esc(ref.unit)}</p><blockquote>${esc(ref.quote)}</blockquote>
    <p>${sourceHTML(ref)} · ${esc(ref.date)} · ${esc(ref.area || '商圈待核实')}</p>${ref.retailConfirmed ? '<p>店主已核对这条报价的零售口径。</p>' : ''}${ref.grams ? `<p>本店单件 ${ref.grams} 克，按 ${compact(ref.rate)} 元 / ${ref.rateGrams} 克换算。</p>` : ''}${ref.text ? `<details><summary>查看保存的报道原文</summary><p class="original-article">${esc(ref.text)}</p></details>` : ''}</section>`;
}
function singlePricePage(p) {
  return `<div class="article-sheet"><h1>${esc(p.name)}</h1><div class="article-price"><span>报道参考试卖价</span><h2>${compact(p.report.price)} 元 / ${esc(p.report.unit)}</h2>
  <p>${p.cost === null ? '本店成本待补' : `单件变动成本 ${fullPrice(p.cost)} · 单件贡献 ${fullPrice(p.prices[0] - p.cost)}`}</p></div>
  <div class="hero-actions">${button('article-cost', '修改本店成本', 'secondary')}<a class="primary link-btn" href="#review">查看试卖记录</a></div>${reportReference(p)}</div>`;
}
async function useArticle(v) {
  const r = analysis.rows[selectedQuote],
    price = referencePrice(r, v.grams || ''),
    name = articleDraft.product;
  if (price === null) throw Error('请核对重量，换算后的单件售价须在 0.01 至 100 万元之间。');
  if (!name) throw Error('请填写本店商品名称。');
  const cost = v.cost.trim() === '' ? null : PP.money(v.cost);
  const ref = {
    text: articleDraft.text,
    source: articleDraft.source,
    url: articleDraft.url,
    date: articleDate(r),
    area: r.area || '',
    quote: r.quote,
    context: r.context,
    product: r.product || name,
    price,
    unit: r.kind === 'weight' ? '个' : r.unit,
    grams: r.kind === 'weight' ? Number(v.grams) : null,
    rate: r.cents,
    rateGrams: r.grams || null,
    method: analysis.method,
    retailConfirmed: !!r.needsConfirmation,
  };
  const p = {
    id: id(),
    name,
    cost,
    prices: [price],
    base: 0,
    qty: 0,
    records: [],
    report: ref,
    plans: [{ kind: 'report', price, cost, at: stamp() }],
  };
  db.products.push(p);
  db.current = p.id;
  await persist();
  storeFilter = '';
  analysis = null;
  articleDraft = blankArticle();
  go('review');
  notify('已保存报道依据和试卖价');
}
function refreshArticleInputs(form) {
  articleCost = form.cost.value;
  articleGrams = form.grams?.value || '';
  const r = analysis.rows[selectedQuote];
  $('#article-answer').innerHTML = articleAnswer(r);
  form.querySelector('.article-margin').textContent = articleMargin(r);
}
function trialPeriodInputs() {
  return `<details class="period-fields"><summary>记录可比试卖时段（选填）</summary>
    <p class="footnote">完整时段即使零销量也可记录：成交价留空，售出填 0，按实际报损核算。</p><label><input name="completePeriod" type="checkbox"> 本笔覆盖完整时段，客流与同组时段相近</label>
    ${field('对照组（同门店、等长时段使用同一名称）', 'periodLabel', '', { optional: true, placeholder: '如：工作日 8–10 点' })}
    <div class="pair">${amountField('该时段试卖挂牌价', 'trialPrice', '', { optional: true, min: 0.01 })}
    ${amountField('确认报损件数', 'wasted', '', { optional: true, step: 1, max: 100000 })}</div></details>`;
}
function collectTrialPeriod(p, v, store) {
  if (!p.report || !v.completePeriod) return {};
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
    if (r.unitCost == null) entry.missing = true;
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
  return `<section class="period-summary"><h3>本店试价对照</h3>${html || '<p>记录两种售价在同一门店、相近客流和等长时段的实收与报损后，即可比较。</p>'}
    <p class="footnote">每时段贡献 = 实收 − 已售变动成本 − 已确认报损成本。按实际记录的时段取平均。</p></section>`;
}
