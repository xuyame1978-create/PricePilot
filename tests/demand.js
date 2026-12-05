'use strict';
const assert=require('node:assert/strict');
const D=require('../web/demand'), PP=require('../web/model'), G=require('../web/garment');
const createService=require('../pricing-service');
const facts={product:'验算通勤衬衫',serving:'每件',cost:'60',fee:'',margin:'',hainaTrial:true};
function sale(day,price,units,extra={}){
  return {id:'r'+day,kind:'manual',store:'甲店',date:'2026-12-'+String(day).padStart(2,'0'),price:units?price:null,
    units,net:price*units,refund:0,discount:0,demo:false,period:{label:'工作日晚间',trialPrice:price,wasted:0,availability:'full'},...extra};
}
const rows=[sale(1,10000,10),sale(2,10000,10),sale(3,13000,4),sale(4,13000,4)];
const product={id:'shirt',name:'验算通勤衬衫 每件',report:{advisor:{facts}},records:rows};
const study=(items,opts={})=>D.evaluate({records:items},{cost:6000,fee:0,...opts});
const initial=study(rows);
assert.equal(initial.price,10000);
assert.deepEqual(initial.groups[0].levels.map(v=>[v.meanUnits,v.mean]),[[10,40000],[4,28000]]);
assert.equal(study(rows.slice(0,3)).price,null);
assert.equal(study(rows,{cost:11000}).price,13000);
assert.equal(study(rows,{minimum:14000}).price,null);
assert.equal(study(rows,{candidates:[10000,15000]}).price,null);
const zero=sale(5,10000,0);
assert.equal(study([...rows,zero]).price,13000);
const stockout={...zero,period:{...zero.period,availability:'stockout'}};
assert.equal(study([...rows,stockout]).price,10000);
assert.equal(study([...rows,{...zero,demo:true}]).price,10000);
assert.equal(study([...rows,{...zero,period:undefined}]).price,10000);
assert.equal(study([...rows,{...zero,period:{...zero.period,availability:undefined}}]).price,10000);
assert.equal(study([...rows,{...zero,refund:500}]).price,10000);
const waste={...zero,period:{...zero.period,wasted:2}};
assert.equal(study([...rows,waste]).groups[0].levels[0].mean,68000/3);
const other=rows.map((r,i)=>({...r,store:'乙店',net:i<2?70000:r.net,discount:i<2?30000:0}));
assert.equal(study([...rows,...other]).price,null);assert(study([...rows,...other]).conflict);
assert.equal(study([...rows,...other],{store:'乙店'}).price,13000);
const iso=rows.map((r,i)=>i<2?r:{...r,period:{...r.period,label:'节庆'}});assert.equal(study(iso).price,null);
const header='source_name,collected_at,store_id,business_date,product_id,product_name,currency,unit_list_price,units_sold,discount_total,refund_total,net_item_revenue,variable_cost_total,is_simulated,trial_group,stock_status,waste_units';
const csv=[header,...rows.map(r=>['POS','2026-12-05T22:00:00+08:00',r.store,r.date,'shirt',product.name,'CNY',r.price/100,r.units,0,0,r.net/100,60*r.units,'false','整日','full',0].join(','))].join('\n');
const imported=PP.salesCsv(csv,product.name);
assert.equal(study(imported).price,10000);
assert.equal(study([...imported,{...imported[0],list:9000}]).price,null);
assert.equal(study([...imported,rows[0]]).price,null);
assert.equal(study(imported.map((r,i)=>i<2?{...r,sku:'other'}:r)).price,null);
assert.throws(()=>PP.salesCsv(csv.replace(',full,0',',missing,0'),product.name),/供货状态/);
assert.equal(D.match([product],{...facts,serving:'每盒2件'}),null);
assert.equal(D.match([product,{...product,id:'dup'}],facts),null);
assert.equal(D.match([product,{...product,id:'dup'}],facts,'shirt'),product);
const g={...product,garment:{description:'',purchase:6000,feeBps:0,extra:0,quotes:[]}};
assert.equal(G.trialOffer(g).price,10000);
(async()=>{
  const service=createService({read:async()=>({}),fallbackKey:()=>'',readProducts:()=>[product],
    comparison:async()=>({offers:[],total:0,time:new Date().toISOString()})});
  const res=await service('advisor',{facts,direct:true});
  assert.equal(res.decision.price,10000);assert.equal(res.decision.basis,'本店可比时段贡献');assert.equal(res.productId,'shirt');
  assert.equal(res.decision.contribution,4000);assert.equal(res.decision.demandBase.price,7500);
  assert.equal(D.apply(res,{records:[]}).decision.price,7500);
  assert.equal(D.apply(res,product,11000).decision.price,13000);
  assert.deepEqual(D.experiment(10000,0,6000),[10000,11000]);
  console.log('需求学习通过：销量与贡献取舍、补录后反转、成本底线、重复及重叠日、缺货与多店分组、收银和定价入口。');
})().catch(e=>{console.error(e);process.exitCode=1});
