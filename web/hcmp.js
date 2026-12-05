'use strict';
// Single-own-SKU implementation of Sun Xiangyu's HCMP V1.0a segmented choice model.
// Upstream 94b5668, backend/hcmp/model.py. Model inputs use cents and basis points.
const HCMP = (() => {
  const pricing = typeof module === 'object' && module.exports ? require('./model') : PP;
  const version = 'HCMP V1.0a · PricePilot 单商品 1';
  const validInt = (v, low, high) => Number.isSafeInteger(v) && v >= low && v <= high;
  const precision = n => Math.round(n * 1e6) / 1e6;
  function garmentBoard(p, garment) {
    const g=p.garment, t=garment.trialTerms(g);
    if (!t) return null;
    const recommended=garment.trialOffer(p)?.price??null;
    const prices=[...new Set([...pricing.pricingOptions(g.description).prices,recommended,g.trial?.price,p.prices?.[0]]
      .filter(n=>Number.isSafeInteger(n) && n>0))].sort((a,b)=>a-b);
    if (!prices.length) return null;
    const offers=g.quotes.map(q=>({id:q.id, label:q.source || '店主核对的报价',
      price:q.price==null || q.shipping==null?null:q.price+q.shipping,
      detail:[q.match==='exact'?'同款':q.match==='similar'?'相似款':'关系待核对',q.reason,q.conditions,q.raw].filter(Boolean).join(' · '),
      excluded:garment.eligibility(p,q) || (q.price+q.shipping<=0?'售价待核对':'')}));
    return {name:p.name,unit:'件',stock:g.quantity??null,cost:t.variable,prices,recommended,test:g.trial?.price??null,
      feeBps:g.feeBps??null,offers};
  }
  function retailOffers(retail) {
    return (retail?.offers || []).map(q=>({id:'pack-'+q.label+'-'+q.pieces+'-'+q.packs,label:q.label+' 款',
      price:q.total,detail:q.raw,excluded:q.conditional?'附购买条件':q.comparable?'':'购买数量不同或待核对'}));
  }
  function advisorOffers(facts,decision) {
    if(decision.retail)return retailOffers(decision.retail);
    const peers=facts.brief?.peers || [];
    const size=pricing.productSpec(facts.product || '',facts.serving,facts.hainaTrial).size;
    const offers=peers.length ? peers.map(q=>({id:'brief-'+q.label,label:q.label+' 款',price:q.price,detail:q.excerpt})) :
      (decision.evidence || []).map(q=>({id:'quote-'+(q.url || q.source),label:q.source || '公开报价',
        price:pricing.referencePrice(q,size?.amount),detail:q.context,needsReview:!!q.needsConfirmation}));
    return offers.map(q=>({...q,relation:'同数量与单买条件由店主核对',
      excluded:!q.price || q.needsReview?'规格或报价待核实':
        /会员|用券|券后|满减|满\d|起购|起订|组合装|套餐|买赠/.test(q.detail || '')?'附条件或购买门槛待核实':''}));
  }
  function alternatives(data, config) {
    const offers=(data.offers || []).filter(q=>!q.excluded && validInt(q.price,1,100000000));
    if (config.manual) {
      if (!config.manual.label?.trim() || !validInt(config.manual.price,1,100000000)) throw Error('请核对手填竞品名称和普通单买价。');
      offers.push({id:'manual-peer',label:config.manual.label,price:config.manual.price,detail:'店主填写的同销售单位普通报价'});
    }
    if (new Set(offers.map(q=>q.id)).size!==offers.length) throw Error('有重复的竞品，请先核对来源。');
    return offers;
  }
  function evaluate(data, config, {frontier=true}={}) {
    if (!config || !validInt(config.reference,1,100000000) || !Array.isArray(config.groups) ||
        !config.groups.length || config.groups.length>4) throw Error('请填写参照价和至少一组顾客假设。');
    const {cost,stock,prices}=data, fee=data.feeBps??0;
    if (!validInt(cost,0,100000000) || !validInt(stock,0,100000) || !validInt(fee,0,9999) ||
        !Array.isArray(prices) || !prices.length || !prices.every(p=>validInt(p,1,100000000))) throw Error('请核对成本、费率、库存和候选售价。');
    const peers=alternatives(data,config);
    const peerIds=new Set(peers.map(p=>p.id));
    for (const g of config.groups) {
      if (!g.name?.trim() || !validInt(g.own,1,100000) || !validInt(g.outside,1,100000) || !validInt(g.half,1,100000000))
        throw Error('每组需填写名称、选本店和不买的次数（至少 1 次），以及大于零的加价幅度。');
      for (const [key,count] of Object.entries(g.counts || {})) {
        if (!validInt(count,0,100000)) throw Error('竞品选择次数须为非负整数。');
        if (count && !peerIds.has(key)) throw Error('先前用于试算的竞品已变更。请重新核对竞品和选择次数。');
      }
    }
    const floor=pricing.breakEvenPrice(cost,fee);
    const rows=[...new Set(prices)].sort((a,b)=>a-b).map(price=>{
      const contributions=pricing.priceContribution(price,cost,fee);
      let demand=0;
      const groups=config.groups.map(g=>{
        // log(count/outside) anchors utility at the common reference price.
        // A rise of g.half cents halves the odds against not buying.
        const utility=(n,p)=>Math.log(n/g.outside)-Math.LN2*(p-config.reference)/g.half;
        const choices=[{id:'own',utility:utility(g.own,price)}, {id:'outside',utility:0}];
        let opportunities=g.own+g.outside;
        for (const q of peers) {
          const n=g.counts?.[q.id] || 0;
          if (n) {opportunities+=n;choices.push({id:q.id,utility:utility(n,q.price)});}
        }
        const peak=Math.max(...choices.map(c=>c.utility));
        const weights=choices.map(c=>Math.exp(c.utility-peak));
        const sum=weights.reduce((a,b)=>a+b,0);
        const shares=choices.map((c,i)=>({choice:c.id,share:weights[i]/sum}));
        demand+=opportunities*shares[0].share;
        return {name:g.name,opportunities,shares};
      });
      const sold=Math.min(stock,demand);
      return {price,unit_contribution:contributions,feasible:price>=floor,expected_sales:precision(sold),
        ending_inventory:precision(stock-sold),expected_revenue:Math.round(sold*price),
        expected_contribution:Math.round(sold*contributions),groups};
    });
    const feasible=rows.filter(row=>row.feasible);
    // All comparisons use the same three explicit directions. A tied plan stays eligible.
    if(frontier)for (const row of rows) row.frontier=row.feasible && !feasible.some(other=>
      other.expected_contribution>=row.expected_contribution && other.expected_sales>=row.expected_sales &&
      other.ending_inventory<=row.ending_inventory && (other.expected_contribution>row.expected_contribution ||
      other.expected_sales>row.expected_sales || other.ending_inventory<row.ending_inventory));
    return {model:version,evidence:'店主假设的竞争情景',currency:'CNY',amount_unit:'分',unit:data.unit||'件',
      product:data.name,stock,cost,fee_bps:fee,assumed_zero_fee:data.feeBps==null,break_even:floor,
      days:data.days??null,demo:!!data.demo,assumptions:config,offers:peers,rows};
  }
  return {version,evaluate,advisorOffers,garmentBoard};
})();
if (typeof module !== 'undefined' && module.exports) module.exports=HCMP;
