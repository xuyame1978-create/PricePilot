'use strict';
const ProfitCurve=(()=>{
  const math=typeof module==='object' && module.exports?require('./model'):PP;
  const competition=typeof module==='object' && module.exports?require('./hcmp'):HCMP;
  const positivePrice=p=>Number.isSafeInteger(p) && p>=1 && p<=100000000;
  const interpolate=(a,b,t)=>a+(b-a)*t;
  function range(data){
    const prices=[...new Set([...(data.prices||[]),data.recommended].filter(positivePrice))].sort((a,b)=>a-b);
    if(prices.length>1)return [prices[0],prices[prices.length-1]];
    const base=prices[0]||Math.max(1,data.cost||100);
    return [Math.max(1,Math.floor(base*.8)),Math.min(100000000,Math.max(base+1,Math.ceil(base*1.2)))];
  }
  function grid(low,high,extras){
    // Every drag position is evaluated. Add the exact historical/candidate
    // prices, even where an adaptive tick would skip them in a wide range.
    const step=Math.max(1,Math.ceil((high-low)/1600));
    const prices=new Set([low,high,...extras.filter(p=>positivePrice(p) && p>=low && p<=high)]);
    for(let p=low;p<high;p+=step)prices.add(p);
    return [...prices].sort((a,b)=>a-b);
  }
  function nearest(rows,price){
    let lo=0,hi=rows.length-1;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(rows[mid].price<price)lo=mid+1;else hi=mid;}
    return lo && price-rows[lo-1].price<rows[lo].price-price?lo-1:lo;
  }
  function elasticity(a,b){
    if(!a||!b || a.price===b.price || a.units+b.units===0)return null;
    return ((b.units-a.units)/(a.units+b.units))/((b.price-a.price)/(a.price+b.price));
  }
  function groups(data){
    if(data.demo)return [];
    return (data.demand?.groups||[]).map(g=>({...g,levels:g.levels.filter(l=>l.n>=2 && Number.isFinite(l.mean))})).filter(g=>g.levels.length>=2);
  }
  function observation(level,cost){
    // Level totals already include actual receipts, rounded fees and waste.
    return {price:level.price,units:level.meanUnits,waste:level.wasted/level.n,
      proceeds:level.units?(level.total+cost*(level.units+level.wasted))/level.units:null,
      actual:level.mean,n:level.n};
  }
  function manualPoints(aPrice,aUnits,bPrice,bUnits){
    if(!positivePrice(aPrice)||!positivePrice(bPrice)||aPrice>=bPrice)throw Error('第二个售价须高于第一个售价。');
    if(![aUnits,bUnits].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000))throw Error('请填写同一周期内两个售价各自的销量假设（0 至 100000）。');
    return [{price:aPrice,units:aUnits},{price:bPrice,units:bUnits}];
  }
  function between(prices,anchors,data,observed){
    const fee=data.feeBps??0, cost=data.cost;
    let next=1;
    return prices.map(price=>{
      while(next<anchors.length-1 && price>anchors[next].price)next++;
      const a=anchors[next-1],b=anchors[next],t=(price-a.price)/(b.price-a.price);
      const rawUnits=interpolate(a.units,b.units,t);
      const units=observed||data.stock==null?rawUnits:Math.min(data.stock,rawUnits);
      const measured=observed && (price===a.price?a:price===b.price?b:null);
      let contribution=units*math.priceContribution(price,cost,fee);
      if(observed){
        // At a zero-sales endpoint there is no realized unit price. Carry
        // the neighboring retention rate only for interior price estimates.
        const retentionA=a.proceeds!=null?a.proceeds/a.price:b.proceeds!=null?b.proceeds/b.price:1-fee/10000;
        const retentionB=b.proceeds!=null?b.proceeds/b.price:retentionA;
        const proceeds=interpolate(a.price*retentionA,b.price*retentionB,t);
        contribution=measured?measured.actual:units*(proceeds-cost)-cost*interpolate(a.waste,b.waste,t);
      }
      return {price,units,contribution,arc:elasticity(a,b),arcFrom:a.price,arcTo:b.price,measured:measured?.n||0};
    });
  }
  function elasticityScenario(data,settings={}){
    const reference=settings.reference??(positivePrice(data.recommended)?data.recommended:data.prices?.find(positivePrice));
    const sensitivity=settings.sensitivity??2, baseline=settings.baseline??null;
    if(!positivePrice(reference))throw Error('请提供一个大于零的基准售价。');
    if(!Number.isFinite(sensitivity)||sensitivity<0.1||sensitivity>10)throw Error('基准价的需求弹性绝对值须为 0.1 至 10。');
    if(baseline!==null && (!Number.isSafeInteger(baseline)||baseline<0||baseline>100000))throw Error('基准需求量须为 0 至 100000 的整数，未知可留空。');
    const retention=1-(data.feeBps??0)/10000;
    if(!(retention>0 && retention<=1))throw Error('请核对手续费率。');
    const scale=reference/sensitivity;
    // Q/Q0 = exp(-(p-p0)/scale). The unconstrained contribution peaks at
    // cost/retention + scale. Below the stock crossover, sales are capped
    // and contribution increases with price until demand equals stock.
    const limit=baseline!==null?data.stock:null;
    const crossover=limit>0 && baseline>0?reference+scale*Math.log(baseline/limit):0;
    const optimum=Math.max(data.cost/retention+scale,crossover);
    const clip=p=>Math.max(1,Math.min(100000000,p));
    const allowedPeak=clip(optimum);
    const prices=(data.prices||[]).filter(positivePrice);
    const low=clip(Math.floor(Math.min(reference*.9,allowedPeak-scale*.85,...prices)));
    const high=clip(Math.ceil(Math.max(reference+scale,allowedPeak+2*scale,...prices)));
    const indexed=baseline===null;
    const rows=grid(low,high,[...prices,reference,Math.floor(allowedPeak),Math.ceil(allowedPeak)]).map(price=>{
      const ratio=Math.exp((reference-price)/scale);
      const demand=indexed?100*ratio:baseline*ratio;
      const units=limit==null?demand:Math.min(limit,demand);
      const margin=price*retention-data.cost;
      // With unknown volume, value is contribution as a percentage of
      // reference revenue. It has no currency unit and needs no sales count.
      const contribution=indexed?margin/reference*units:margin*units;
      return {price,units,demand,contribution,arc:-price/scale};
    });
    return {rows,indexed,reference,sensitivity,baseline};
  }
  function build(data,{mode='elastic',group,manual,config,parameters,fixed=null}={}){
    if(!Number.isSafeInteger(data.cost)||data.cost<0)return null;
    if(fixed!==null && (!Number.isSafeInteger(fixed)||fixed<0))throw Error('请核对同一周期的固定成本分摊。');
    const observed=mode==='observed';
    let anchors=[],bounds=range(data);
    if(observed){
      anchors=(group?.levels||[]).filter(l=>l.n>=2 && Number.isFinite(l.mean)).map(l=>observation(l,data.cost)).sort((a,b)=>a.price-b.price);
      if(anchors.length<2)throw Error('这个对照组还缺两个售价各自的完整记录。');
    }
    if(mode==='manual'){
      anchors=manualPoints(manual?.[0]?.price,manual?.[0]?.units,manual?.[1]?.price,manual?.[1]?.units);
      if(data.stock!=null && anchors.some(a=>a.units>data.stock))throw Error('本周期的销量假设不能超过试算库存。');
    }
    if(anchors.length)bounds=[anchors[0].price,anchors[anchors.length-1].price];
    let rows,model;
    if(mode==='elastic'){
      model=elasticityScenario(data,parameters);
      rows=model.rows;
      if(model.indexed)fixed=null;
    }else {
      const prices=grid(...bounds,[...(data.prices||[]),data.recommended,...anchors.map(a=>a.price)]);
      if(mode==='competition'){
        const result=competition.evaluate({...data,prices},config,{frontier:false});
        rows=result.rows.map(r=>({price:r.price,units:r.expected_sales,contribution:r.expected_contribution}));
        rows.forEach((r,i)=>{
          const a=rows[Math.max(0,i-1)],b=rows[Math.min(rows.length-1,i+1)];
          r.arc=elasticity(a,b);r.arcFrom=a.price;r.arcTo=b.price;
        });
      }else if(anchors.length)rows=between(prices,anchors,data,observed);
      else throw Error('请选择需求依据。');
    }
    for(const r of rows)r.value=r.contribution-(fixed??0);
    const top=Math.max(...rows.map(r=>r.value)), bottom=Math.min(...rows.map(r=>r.value));
    // Keep all equally good prices (with a sub-cent numerical tolerance).
    const tolerance=mode==='elastic'?Math.abs(top)*Number.EPSILON*4:0.000001;
    const winners=rows.flatMap((r,i)=>Math.abs(r.value-top)<=tolerance?[i]:[]);
    return {rows,anchors,mode,fixed,top,bottom,winners,indexed:!!model?.indexed,
      reference:model?.reference,sensitivity:model?.sensitivity,baseline:model?.baseline};
  }
  return {range,nearest,groups,manualPoints,build};
})();
if(typeof module==='object' && module.exports)module.exports=ProfitCurve;
