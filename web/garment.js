'use strict';
const Garment = (() => {
  const model = typeof module === 'object' && module.exports ? require('./model') : PP;
  const learning = typeof module === 'object' && module.exports ? require('./demand') : Demand;
  const category = /(?:羽绒服|羽绒马甲|棉服|冲锋衣|风衣|大衣|卫衣|衬衫|针织衫|毛衣|夹克|外套|连衣裙|半身裙|短裙|长裙|牛仔裤|休闲裤|运动裤|长裤|短裤|[Tt]恤|防晒衣|棒球服|运动衫|连帽衫|马甲|羊绒衫|羊毛衫|开衫|皮衣|上衣|西装|背心|衣服|套装)/;
  const norm = s => String(s || '').normalize('NFKC').trim();
  const yuan = cents => cents == null ? null : cents / 100;
  function parseIntake(value) {
    const text = norm(value);
    const costs = model.readUnitCosts(text), summary=model.costSummary(costs);
    const count = /(?:进(?:货|了)?|拿(?:货|了)?|采购(?:了)?|到货|库存|数量)\s*[:为]?\s*(\d+)\s*(?:件|套|条|双)/.exec(text) ||
      /(?:^|[，,\s])(\d+)\s*(?:件|套|条|双)/.exec(text);
    const ownText=text.split(/(?:观察到市场|市场上有|竞品(?:分析|如下)|目前观察|请你作为)/)[0];
    const names = ownText.split(/[，,。；;\n]/).map(part => {
      const match = category.exec(part);
      if (!match) return '';
      const before = part.slice(0, match.index).replace(/^.*(?:\d+\s*(?:件|套|条|双)|进了|进货|拿货|一款|品名[:：]?)/, '').trim();
      return (/^[\u3400-\u9fffA-Za-z0-9 -]{0,28}$/.test(before) ? before.replace(/^新品/,'') : '') + match[0];
    }).filter(Boolean);
    const fee = /(?:手续费(?:率)?|平台费率|费率)\s*[:为是]?\s*(\d+(?:\.\d{1,2})?)\s*%/.exec(text);
    const labelled = label => new RegExp('(?:'+label+')\\s*[:为是]?\\s*([^,。;，；\\s]{1,40})').exec(ownText)?.[1] || '';
    return { name: [...new Set(names)].length === 1 ? names[0] : '', quantity: model.readStock(text) ?? (count ? Number(count[1]) : null),
      brand:labelled('品牌(?!知名度|认知|影响力)'),style:labelled('厂家款号|款号'),sku:labelled('本店SKU|本店 SKU'),
      supplier:labelled('供应商|厂家(?!款号)'),spec:labelled('尺码|规格'),attributes:ownText.split(/[，,。;；\n]/)
        .filter(s=>/面料|填充|绒子含量|充绒量/.test(s)).map(s=>s.replace(/^商品采用/,'').trim()).join('，') || labelled('属性'),
      purchase: summary.purchase, statedTotal:costs.total??null,
      extra:costs.total!=null && summary.purchase!=null && !summary.conflict ? costs.total-summary.purchase : summary.extra,
      costDetail:summary.detail,
      feeBps: fee && Number(fee[1]) < 100 ? model.money(fee[1]) : null, description: String(value).trim() };
  }
  const isIntake = s => category.test(s) && (/进货|进了|拿货|采购|进价|到货/.test(s) || s.trim().endsWith(category.exec(s)[0]));
  function terms(g) {
    const variable=g.purchase!=null && g.extra!=null?g.purchase+g.extra:g.statedTotal;
    if (variable==null || g.feeBps == null) return null;
    if (![g.purchase,g.extra,g.statedTotal,variable,g.feeBps].filter(n=>n!=null).every(n => Number.isSafeInteger(n) && n >= 0) || g.feeBps >= 10000)
      throw Error('请核对成本，并将费率填写为 0 至 99.99%。');
    return { variable, floor: model.breakEvenPrice(variable, g.feeBps) };
  }
  function scenario(g, price, units = null) {
    const t = trialTerms(g);
    if (price == null || !t) return null;
    const fee = Math.round(price * (g.feeBps??0) / 10000);
    const contribution = model.priceContribution(price,t.variable,g.feeBps??0);
    return { price, units, fee, contribution, feasible: price >= t.floor,
      total: units == null ? null : units * contribution };
  }
  function trialTerms(g) {
    return terms({...g,extra:g.extra??(g.statedTotal!=null?null:0),feeBps:g.feeBps??0});
  }
  function trialOffer(p) {
    const g=p.garment, t=trialTerms(g), market=reference(p);
    if(!t)return market;
    const target=market?Math.max(market.market,t.floor):Math.ceil(t.variable*10000/(10000-(g.feeBps??0)-2000));
    const options=model.pricingOptions(g.description).prices;
    const demand=learning.evaluate(p,{cost:t.variable,fee:g.feeBps??0,candidates:options});
    if(demand.price)return {...(market||{market:null,selected:[],compared:[]}),price:demand.price,target,basis:'本店可比时段贡献',demand};
    if(!Number.isSafeInteger(target) || target<=0 || target>100000000)return market;
    const price=options.find(n=>n>=target && scenario(g,n).contribution>0)??target;
    return {...(market||{market:null,selected:[],compared:[]}),price,target,demand,
      basis:options.includes(price)?'候选价低档试卖':market?'同行参照':'已知成本试算'};
  }
  function identity(p) {
    const g = p.garment;
    return JSON.stringify([p.name, g.brand, g.style, g.supplier, g.spec, g.attributes].map(norm));
  }
  function eligibility(p, q) {
    if (!q.reviewedAt || q.identity !== identity(p)) return '商品身份或报价待核对';
    if (q.match !== 'exact' && q.match !== 'similar') return '同款关系待核实或不可比较';
    if (q.offer !== 'public') return '仅作条件价或待核实报价';
    if (q.price == null || q.shipping == null) return '单件标价或运费待确认';
    return '';
  }
  function reference(p) {
    const rows = p.garment.quotes.filter(q => !eligibility(p, q));
    const match = rows.some(q => q.match === 'exact') ? 'exact' : 'similar';
    const group = rows.filter(q => q.match === match);
    const levels = [...new Set(group.map(q => q.price + q.shipping))].sort((a,b) => a-b);
    if (!levels.length) return null;
    const market = levels[Math.floor((levels.length-1)/2)];
    const t = terms(p.garment);
    return { match, market, price: t ? Math.max(market, t.floor) : null,
      compared: group.map(q => q.id), selected: group.filter(q => q.price + q.shipping === market).map(q => q.id) };
  }
  function quoteHints(p, raw) {
    const s = norm(raw), g = p.garment;
    const retail = /(?:普通(?:顾客)?(?:单件)?价|非会员价|公开单件价|标价|零售价|挂牌价|门店价|公开售价)\s*[:为是]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/.exec(s);
    const member = /(?<!非)(?:会员(?:专享)?价|会员到手价)\s*[:为是]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/.exec(s);
    const ordinary = /(?:普通(?:顾客)?(?:单件)?价|非会员价|公开单件价)/.test(s);
    const limitedShipping = /(?:会员|满[^。；;，,]{1,8}|[不未]|偏远地区)[^。；;，,]{0,4}(?:包邮|免运费)|(?:包邮|免运费)[^。；;，,]{0,4}(?:限会员|需满)/.test(s);
    const shipping = /(?:单件)?运费\s*[:为是]?\s*(\d+(?:\.\d{1,2})?)/.exec(s);
    const conditional = /会员|入会|付费卡|用券|券后|满减|满\d|起购/.test(s.replace(/(?:无|无需|不需)会员(?:或优惠条件)?|非会员价/g,''));
    const normId = text => norm(text).toLowerCase();
    const ids = s.match(/[a-z]{1,10}[-_]?[0-9][a-z0-9_-]*/ig) || [];
    const sameId = g.brand && g.style && s.includes(g.brand) && ids.some(code=>normId(code)===normId(g.style));
    const differentId = !!g.style && ids.length && !ids.some(code=>normId(code)===normId(g.style));
    const differences = [];
    for (const [label,re] of [['充绒量',/充绒(?:量)?\s*[:为是]?\s*(\d+(?:\.\d+)?)\s*(?:克|g)/i],
      ['绒子含量',/(?:绒子含量|含绒量)\s*[:为是]?\s*(\d+(?:\.\d+)?)\s*%/],['面料克重',/(\d+)\s*(?:克\/平方米|g\/m2|g\/㎡)/i]]) {
      const ours=re.exec(norm(g.attributes)),theirs=re.exec(s);
      if(ours && theirs && Number(ours[1])!==Number(theirs[1])) differences.push(label+'不同（本店 '+ours[1]+'，原文 '+theirs[1]+'）');
    }
    if(differentId) differences.push('原文出现的款号与本店 '+g.style+' 不同');
    const match = differences.length ? 'similar' : sameId ? 'exact' : 'unknown';
    return { price: retail ? retail[1] : '', member: member ? member[1] : '',
      shipping: shipping ? shipping[1] : /包邮|免运费/.test(s) && !limitedShipping ? '0' : '',
      match, offer: ordinary && retail && !(conditional && !member) ? 'public' : conditional ? 'conditional' : /无会员或优惠条件/.test(s) ? 'public' : 'unknown',
      conditions: conditional ? s.split(/[。；;]/).filter(x => /会员|入会|用券|券后|满减|起购/.test(x)).join('；').slice(0,500) : '',
      reason: differences.length ? differences.join('，') : sameId ? '原文同时出现本店品牌和厂家款号；请核对尺码、面料及关键属性。' : '' };
  }
  function exportData(p, exportedAt) {
    const g=p.garment, t=terms(g), ref=reference(p), offer=trialOffer(p);
    function trial(price, qty, basis) {
      const row=scenario(g, price, qty);
      return { price_yuan:yuan(price), assumed_units:qty, basis, assumed_zero_extra:g.extra==null, assumed_zero_fee:g.feeBps==null, fee_yuan:yuan(row?.fee),
        contribution_per_piece_yuan:yuan(row?.contribution), meets_break_even:row?.feasible ?? null,
        hypothetical_total_contribution_yuan:yuan(row?.total) };
    }
    let competition;
    if(g.competition){
      const engine=typeof module==='object' && module.exports?require('./hcmp'):HCMP;
      try {competition=engine.evaluate(engine.garmentBoard(p,Garment),g.competition);}
      catch(err){competition={model:engine.version,assumptions:g.competition,requires_review:err.message};}
    }
    return { schema_version:1, exported_at:exportedAt, currency:'CNY', unit:'件', competition_scenario:competition,
      demand_learning:offer?.demand?{money_unit:'fen',...offer.demand}:null,
      Product:{id:p.id, name:p.name, intake:g.description, purchase_quantity:g.quantity, brand:g.brand, style_code:g.style,
        store_sku:g.sku, supplier:g.supplier, specifications:g.spec, attributes:g.attributes, identity_source:g.proof,
        purchase_per_piece_yuan:yuan(g.purchase), stated_unit_variable_cost_yuan:yuan(g.statedTotal), other_variable_cost_per_piece_yuan:yuan(g.extra), fee_rate_pct:yuan(g.feeBps),
        photo_sources:g.photos || [], break_even_yuan:yuan(t?.floor), fixed_cost_included:false, updated_at:g.updatedAt},
      MarketQuote:g.quotes.map(q=>({id:q.id, product_id:p.id, source:q.source, url:q.url, excerpt:q.raw, observed_at:q.observedAt,
        match_type:q.match, differences_or_evidence:q.reason, price_type:q.offer, listing_price_yuan:yuan(q.price),
        member_price_yuan:yuan(q.member), shipping_yuan:yuan(q.shipping), conditions:q.conditions, reviewed_at:q.reviewedAt,
        exclusion_reason:eligibility(p,q) || null, used_in_reference:!!ref?.compared.includes(q.id), selected_price_evidence:!!ref?.selected.includes(q.id)})),
      market_reference:ref ? { match_type:ref.match, market_price_yuan:yuan(ref.market), quote_ids:ref.selected,
        comparison_quote_ids:ref.compared, raised_to_break_even:ref.price != null && ref.price>ref.market } : null,
      TrialPlan:{reference:offer ? trial(offer.price,g.trial.referenceUnits,offer.basis||'同行报价与单件保本价') : null,
        custom:trial(g.trial.price,g.trial.units,'店主自定试卖'), adopted_price_yuan:yuan(p.plans[p.plans.length-1]?.price),
        adopted_history:p.plans.filter(plan=>plan.kind==='garment').map(plan=>({ adopted_at:plan.at,price_yuan:yuan(plan.price),
          purchase_per_piece_yuan:yuan(plan.purchase),other_variable_cost_per_piece_yuan:yuan(plan.extra),fee_rate_pct:yuan(plan.feeBps),
          break_even_yuan:yuan(plan.floor),assumed_units:plan.units,contribution_per_piece_yuan:yuan(plan.contribution),
          basis:plan.basis,demand_learning:plan.demand?{money_unit:'fen',...plan.demand}:null,quote_ids:plan.quoteIds,quote_snapshot:plan.evidence }))},
      SalesObservation:p.records.filter(r=>!r.demo).map(r=>({id:r.id,product_id:p.id,date:r.date,store:r.store,source:r.source,
        trial_period:r.period?{group:r.period.label,availability:r.period.availability||'unknown',listed_price_yuan:yuan(r.period.trialPrice),wasted_units:r.period.wasted}:null,
        units_sold:r.units,net_revenue_yuan:yuan(r.net),discount_total_yuan:yuan(r.discount),refund_total_yuan:yuan(r.refund),
        variable_cost_total_yuan:yuan(r.cost),fee_included_yuan:yuan(r.fee),recorded_fee_rate_pct:yuan(r.feeBps), actual_unit_price_yuan:yuan(r.price),
        net_average_per_piece_yuan:r.units ? yuan(Math.round(r.net/r.units)) : null, contribution_yuan:r.cost==null ? null : yuan(r.net-r.cost)})) };
  }
  return { parseIntake,isIntake,terms,trialTerms,trialOffer,scenario,identity,eligibility,reference,quoteHints,exportData,yuan };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Garment;
