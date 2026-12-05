'use strict';
const assert=require('node:assert/strict'), C=require('../web/profit-curve'), D=require('../web/demand'), H=require('../web/hcmp');
const data={name:'衬衫',unit:'件',cost:6000,feeBps:0,stock:null,prices:[10000,13000]};
const manual=C.manualPoints(10000,10,13000,4);
const expected=(curve,p)=>curve.rows[C.nearest(curve.rows,p)];
const sample=C.build(data,{mode:'manual',manual});
assert.equal(expected(sample,10000).value,40000);
assert.equal(expected(sample,13000).value,28000);
assert.equal(sample.rows[sample.winners[0]].price,10500);
assert.equal(sample.top,40500);assert.equal(expected(sample,10500).units,9);
assert.equal(expected(sample,10500).arc,-23/7);
const withCost=C.build(data,{mode:'manual',manual,fixed:8000});
assert.equal(withCost.top,32500);assert.deepEqual(withCost.winners,sample.winners);
assert.throws(()=>C.build({...data,stock:5},{mode:'manual',manual}),/库存/);
const peakPrice=c=>c.rows[c.winners[0]].price;
const near=(actual,target,tolerance=1e-8)=>assert(Math.abs(actual-target)<=tolerance,actual+' vs '+target);
const indexed=C.build({...data,prices:[10000]});
assert.equal(indexed.indexed,true);assert.equal(peakPrice(indexed),11000);
const base=expected(indexed,10000),best=expected(indexed,11000);
assert.equal(base.units,100);assert.equal(base.value,40);assert.equal(base.arc,-2);
near(best.units,100*Math.exp(-.2));near(best.value,50*Math.exp(-.2));
assert(indexed.rows[0].price<10000 && indexed.rows.at(-1).price>15000);
for(let i=1;i<indexed.rows.length;i++){
  const left=indexed.rows[i-1],right=indexed.rows[i];
  assert(left.demand>right.demand);
  if(right.price<=11000)assert(left.value<right.value);
  if(left.price>=11000)assert(left.value>right.value);
}
const params={reference:10000,baseline:10,sensitivity:2};
const amount=C.build(data,{parameters:params,fixed:5000});
assert.equal(amount.indexed,false);assert.equal(peakPrice(amount),11000);
near(amount.top,5000*10*Math.exp(-.2)-5000);
assert.equal(peakPrice(C.build(data,{parameters:{...params,sensitivity:4}})),8500);
assert.equal(peakPrice(C.build(data,{parameters:{...params,sensitivity:1}})),16000);
const fee=C.build({...data,feeBps:200},{parameters:params});
near(peakPrice(fee),6000/.98+5000,1);
const capped=C.build({...data,stock:4},{parameters:params});
near(peakPrice(capped),10000+5000*Math.log(10/4),1);
assert.equal(expected(capped,10000).units,4);assert.equal(expected(capped,10000).demand,10);
const indexedWithStock=C.build({...data,stock:4},{fixed:5000});
assert.equal(indexedWithStock.fixed,null);assert.equal(indexedWithStock.top,indexed.top);
for(const [stock,baseline] of [[0,10],[10,0]]){
  const flat=C.build({...data,stock},{parameters:{...params,baseline},fixed:4000});
  assert.equal(flat.top,-4000);assert.equal(flat.winners.length,flat.rows.length);
}
for(const invalid of [{reference:0},{baseline:-1},{sensitivity:0},{sensitivity:11}]){
  assert.throws(()=>C.build(data,{parameters:invalid}));
}
assert.equal(C.build({...data,cost:null}),null);
assert.throws(()=>C.manualPoints(200,1,100,2));
const make=(n,price,qty,discount,waste)=>({kind:'manual',store:'甲店',date:'2026-12-0'+n,units:qty,net:price*qty-discount,
  period:{trialPrice:price,label:'晚间',availability:'full',wasted:waste}});
const rows=[make(1,10000,10,1000,1),make(2,10000,10,500,0),make(3,13000,4,900,1),make(4,13000,4,400,1)];
const observations=(records)=>D.evaluate({records},{cost:data.cost,fee:230});
const demand=observations(rows),group=C.groups({...data,demand})[0];
const curve=C.build({...data,feeBps:230,stock:1},{mode:'observed',group});
for(const actual of group.levels){
  const r=expected(curve,actual.price);
  assert.equal(r.measured,2);assert.equal(r.value,actual.mean);assert.equal(r.units,actual.meanUnits);
}
assert.equal(C.groups({...data,demand,demo:true}).length,0);
assert.equal(C.groups({...data,demand:observations(rows.slice(0,3))}).length,0);
const zeros=[make(3,13000,0,0,1),make(4,13000,0,0,0)];
const zeroGroup=observations([...rows.slice(0,2),...zeros]).groups[0];
const zeroEnd=C.build({...data,feeBps:230},{mode:'observed',group:zeroGroup});
assert.equal(expected(zeroEnd,13000).value,-3000);assert(zeroEnd.rows.every(r=>Number.isFinite(r.value)));
const noSales=C.build(data,{mode:'manual',manual:C.manualPoints(10000,0,13000,0),fixed:300});
assert.equal(noSales.winners.length,noSales.rows.length);assert.equal(noSales.top,-300);assert.equal(noSales.rows[0].arc,null);
const cfg={reference:10000,groups:[{name:'顾客',own:15,outside:15,half:2000,counts:{}}]};
const competitive=C.build({...data,stock:20},{mode:'competition',config:cfg});
for(const price of data.prices){
  const r=H.evaluate({...data,stock:20,prices:[price]},cfg).rows[0],match=expected(competitive,price);
  assert.equal(match.value,r.expected_contribution);assert.equal(match.units,r.expected_sales);
}
assert.equal(competitive.top,Math.max(...competitive.rows.map(r=>r.value)));
const wide=C.build({...data,prices:[1,1999,100000000]},{parameters:params});assert(wide.rows.length<1610);assert.equal(expected(wide,1999).price,1999);assert.equal(peakPrice(wide),11000);
console.log('通过利润峰值、区间弹性、实收优惠、费率、报损、缺货筛选、固定分摊、零销量、库存和竞争模型回归。');
