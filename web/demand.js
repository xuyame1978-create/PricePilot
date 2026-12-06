'use strict';
// Empirical demand at tested shelf prices. One complete, comparable selling
// period is one observation, including a period with zero units sold.
const Demand = (() => {
  const math=typeof module==='object' && module.exports?require('./model'):PP;
  const market=typeof module==='object' && module.exports?require('./market-basis'):MarketBasis;
  const norm=s=>String(s??'').normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const valid=n=>Number.isSafeInteger(n)&&n>=0;
  const key=(...v)=>JSON.stringify(v);
  function match(products,facts,id) {
    const name=norm(facts.product),spec=norm(facts.serving);
    const matches=(products||[]).filter(p=>{
      const prior=p.report?.advisor?.facts;
      if(prior)return norm(prior.product)===name && norm(prior.serving)===spec;
      if(p.garment)return norm(p.name)===name && !!spec && norm(p.garment.spec)===spec;
      return norm(p.name)===norm([facts.product,facts.serving].filter(Boolean).join(' '));
    });
    return matches.find(p=>p.id===id)||(matches.length===1?matches[0]:null);
  }
  function evaluate(product,{cost,fee=0,minimum=0,candidates=[],store='',evidence=false}={}) {
    const groups=new Map(), excluded={}, days=new Map(), seen=new Set(),pending=new Map(),skus=new Map();
    const records=(product?.records||[]).filter(r=>!r.demo && (!store || r.store===store));
    for(const r of records){
      const k=key(r.store,r.date);
      if(!days.has(k))days.set(k,{csv:new Map(),manual:new Set()});
      const day=days.get(k);
      if(r.kind==='csv'){
        day.csv.set(r.sku,(day.csv.get(r.sku)||0)+1);
        if(!skus.has(r.store))skus.set(r.store,new Set());
        skus.get(r.store).add(r.sku);
      }
      if(r.kind==='manual' && r.period)day.manual.add(r.period.label);
    }
    const skip=reason=>{excluded[reason]=(excluded[reason]||0)+1;};
    for(const r of records){
      const period=r.period,day=days.get(key(r.store,r.date));
      if(!period?.label){
        skip('缺少完整可比时段');
        const price=r.kind==='csv'?r.list:r.price;
        if(valid(price) && price>0 && valid(r.units) && valid(r.net)){
          const k=key(r.store,r.kind,r.sku,price);
          const a=pending.get(k)||{store:r.store,sku:r.sku,kind:r.kind,price,units:0,net:0,dates:new Set()};
          a.units+=r.units;a.net+=r.net;a.dates.add(r.date);pending.set(k,a);
        }
        continue;
      }
      if(period.availability!=='full'){skip(period.availability==='stockout'?'时段内缺货':'供货情况待确认');continue;}
      if(r.kind==='csv' && (day.csv.get(r.sku)!==1 || day.manual.size)){skip('同日多档标价或与手记时段重叠');continue;}
      if(r.kind==='manual'&&day.csv.size){skip('手记时段与同日收银记录重叠');continue;}
      if(r.refund){skip('退款对应的退货件数待核');continue;}
      if(!r.store || !r.date || !valid(period.trialPrice) || !period.trialPrice || !valid(r.units) ||
          !valid(r.net) || !valid(period.wasted) || r.net>period.trialPrice*r.units){skip('实收、标价或报损待核');continue;}
      const sku=r.kind==='csv'?r.sku:skus.get(r.store)?.size===1?[...skus.get(r.store)][0]:'';
      const gkey=key(r.store,period.label,sku);
      const periodKey=key(gkey,r.date);
      if(seen.has(periodKey)){skip('重复时段');continue;}
      seen.add(periodKey);
      if(!groups.has(gkey))groups.set(gkey,{store:r.store,label:period.label,sku,prices:new Map()});
      const prices=groups.get(gkey).prices;
      if(!prices.has(period.trialPrice))prices.set(period.trialPrice,[]);
      prices.get(period.trialPrice).push(r);
    }
    const known=valid(cost)&&valid(fee)&&fee<10000;
    const floor=known?Math.max(minimum,math.breakEvenPrice(cost,fee)):null;
    const results=[];
    for(const group of groups.values()){
      const levels=[];
      for(const [price,periods] of group.prices){
        const latest=periods.sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8);
        let units=0,net=0,wasted=0,fees=0;
        for(const r of latest){units+=r.units;net+=r.net;wasted+=r.period.wasted;fees+=known?Math.round(r.net*fee/10000):0;}
        const n=latest.length,total=known?net-fees-cost*(units+wasted):null;
        levels.push({price,n,units,net,wasted,total,meanUnits:units/n,mean:known?total/n:null,from:latest[n-1].date,to:latest[0].date,
          eligible:known && price>=floor && (!candidates.length || candidates.includes(price)) && total>0 && n>=2,
          ...(evidence?{recordIds:latest.map(r=>r.id)}:{})});
      }
      levels.sort((a,b)=>a.price-b.price);
      const ranked=levels.filter(row=>row.eligible).sort((a,b)=>b.mean-a.mean);
      const enough=levels.filter(row=>row.n>=2 && (!candidates.length || candidates.includes(row.price))).length>=2;
      const winner=enough && ranked.length && (ranked.length===1 || ranked[0].mean>ranked[1].mean)?ranked[0].price:null;
      results.push({store:group.store,label:group.label,sku:group.sku,levels,winner:winner||null,enough});
    }
    const compared=results.filter(g=>g.enough);
    const price=compared.length && compared[0].winner && compared.every(g=>g.winner===compared[0].winner)?compared[0].winner:null;
    const unconfirmed=[...pending.values()].map(({dates,...row})=>({...row,days:dates.size}));
    return {groups:results,price,excluded,unconfirmed,records:records.length,conflict:compared.some(g=>g.winner!==compared[0].winner)};
  }
  function reviewSaved(result){
    const d=result?.decision, facts=result?.facts;
    if (!facts || !d?.reference || d.marketCheck || d.retail || d.options) return result;
    const rows=d.evidence?.length?d.evidence:[d.reference];
    const options=rows.map(row=>({row,price:math.referencePrice(row),tier:row.trialTier??1})).filter(o=>o.price>0);
    const review=market.assess(facts,options,options);
    if(!review)return result;
    const anchor=review.anchor??null;
    const terms=market.terms(d.cost,d.fee,facts.margin,anchor);
    const base={...terms,basis:anchor && anchor>=terms.target?'多店可比价带':terms.price?'成本试算':'待补成本',
      contribution:terms.price && d.cost!=null?math.priceContribution(terms.price,d.cost,d.fee):null};
    return {...result,decision:{...d,...base,demandBase:undefined,anchor,reference:null,unit:review.unit||d.unit,
      evidence:review.accepted.map(o=>o.row),count:review.accepted.length,marketCheck:review.reason,heldOffers:review.held}};
  }
  function apply(result,p,currentCost){
    if(!result?.decision || !result.facts || result.facts.brief?.retail?.demo)return result;
    result=reviewSaved(result);
    const old=result.decision,base={...(old.demandBase||{price:old.price,basis:old.basis,assumed:old.assumed,contribution:old.contribution})};
    let facts=result.facts;
    const d={...old,...base,demandBase:base};
    if(valid(currentCost) && currentCost!==d.cost){
      facts={...facts,cost:math.cash(currentCost)};delete facts.costParts;
      d.cost=currentCost;d.floor=math.breakEvenPrice(d.cost,d.fee);
      const anchor=d.packAnchor??d.anchor??0;
      Object.assign(d,market.terms(d.cost,d.fee,facts.margin,anchor));
      const contribution=price=>math.priceContribution(price,d.cost,d.fee);
      if(d.options)d.options=d.options.map(o=>({...o,contribution:contribution(o.price)}));
      d.price=d.options?.find(o=>o.price>=Math.max(anchor,d.target) && o.contribution>0)?.price??Math.max(anchor,d.target);
      d.basis=anchor>d.target?'行情参照':'当前成本试算';d.contribution=contribution(d.price);
      if(d.test!=null)d.testContribution=contribution(d.test);
      if(d.scenarios && facts.brief?.quantity && d.options)d.scenarios=math.salesScenarios(facts.brief.quantity,d.options);
      if(d.retail?.equivalence){
        const t=d.retail.equivalence,goal=contribution(t.from)*t.units,per=contribution(t.to);
        const needed=goal>0 && per>0?Math.ceil(goal/per):null,stock=facts.brief?.quantity;
        d.retail={...d.retail,equivalence:{...t,goal,per,needed,extra:needed==null?null:needed-t.units,
          within:stock==null?null:needed!=null && needed<=stock}};
      }
      if(d.price>100000000){d.price=null;d.contribution=null;d.basis='当前成本与费率超出可试算范围';}
      Object.assign(base,{price:d.price,basis:d.basis,assumed:d.assumed,contribution:d.contribution});
    }
    d.demand=evaluate(p,{cost:d.cost,fee:d.fee,minimum:facts.margin?d.target:0,candidates:d.options?.map(o=>o.price)});
    if(d.demand.price){
      d.price=d.demand.price;d.basis='本店可比时段贡献';d.assumed=false;
      d.contribution=math.priceContribution(d.price,d.cost,d.fee);
    }
    const initialWarning=result.demandInitialWarning??result.warning;
    const warning=d.demand.price?initialWarning?.replace('本次按本店成本试算。','成本试算仅作起点。'):initialWarning;
    return {...result,facts,decision:d,demandInitialWarning:initialWarning,warning};
  }
  function experiment(base,fee,cost,candidates=[]){
    if(!valid(cost)||!valid(base)||!base)return null;
    const floor=math.breakEvenPrice(cost,fee||0);
    const other=candidates.filter(v=>v!==base && v>=floor).sort((a,b)=>Math.abs(a-base)-Math.abs(b-base))[0];
    const second=other??(candidates.length?null:Math.ceil(base*110/100));
    return base>=floor && second>0 && second<=100000000 && second!==base?[base,second]:null;
  }
  return {evaluate,match,apply,experiment,reviewSaved};
})();
if(typeof module==='object' && module.exports)module.exports=Demand;
