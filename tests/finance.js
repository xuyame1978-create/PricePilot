'use strict';
const assert=require('node:assert/strict');
const F=require('../web/finance'),service=require('../pricing-service');
const row={store:'一店',date:'2026-11-02',net:3000000,cost:1860000};
const db={products:[{records:[row,{...row,store:'二店'},{...row,date:'2026-12-01'},{...row,demo:true}]}],
  trash:[{records:[{...row,net:0,cost:0,unitCost:6000,period:{wasted:2}}]}]};
const book=F.ledger(db,'2026-11','一店');
assert.deepEqual([book.count,book.net,book.cost,book.missing],[2,3000000,1872000,0]);
const zero=keys=>Object.fromEntries(keys.map(k=>[k,'0']));
const answers={...zero(F.monthly),...zero(F.fixed),revenue:'30000',goods:'18000',fees:'600',rent:'8000',
  ownerMode:'monthly',ownerMonth:'6000',paid:'0',assetMode:'items',fitCost:'30000',fitResidual:'0',fitLife:'60',equipCost:'0'};
const calc=overrides=>F.calculate({...answers,...overrides},book);
const report=calc({});
assert.deepEqual([report.cash,report.economic,report.cashFloor,report.economicFloor],[340000,-310000,2105264,3815790]);
assert.equal(calc({paid:'1000'}).economic,-210000);
assert.equal(calc({rent:''}).cash,null);
assert.equal(calc({paid:''}).economic,null);
assert.equal(calc({ownerMode:'exclude'}).economic,290000);
assert.equal(calc({assetMode:'items',fitResidual:'32000'}).economic,null);
assert.equal(calc({ownerMode:'hourly',hours:'8',days:'25',wage:'30'}).economic,-310000);
const rep=calc({...zero(F.representative),costMode:'unit',avg:'100',buy:'60',rate:'2'});
assert.deepEqual([rep.cash,rep.economic],[340000,-310000]);
assert.equal(calc({costMode:'ledger',revenueMode:'ledger',ledgerStamp:book.stamp,unbooked:'0'}).cash,328000);
assert.equal(calc({costMode:'ledger',revenueMode:'ledger',ledgerStamp:'stale',unbooked:'0'}).cash,null);
assert.equal(calc({costMode:'unit',avg:'100'}).cash,null);
assert.equal(calc({revenue:'0'}).revenue,0);
const pay=calc({...zero(F.capital),deposit:'500',initialStock:'500',flows:'-100, 600, 1000',depositBack:'500',terminal:'0'});
assert.equal(pay.balance,50000);assert.equal(pay.payback,2.5);assert.equal(pay.cash,report.cash);
assert.equal(F.flows('100,未知'),null);assert.equal(F.numeric('rate','100'),null);
async function modelTest(){
  const s=service({read:()=>({provider:'ollama',model:'test'}),fallbackKey:()=>'',request:async()=>({message:{content:JSON.stringify({rows:[
    {key:'rent',token:'1.2万',quote:'房租1.2万元'},{key:'misc',token:'0',quote:'房租1.2万元'},
    {key:'buy',token:'80',quote:'没有这句话'}]})}})});
  assert.deepEqual((await s('finance-intake',{keys:['rent','misc'],text:'这个月房租1.2万元'})).rows,[{key:'rent',value:'12000',quote:'房租1.2万元'}]);
  console.log('Monthly interview, incomplete inputs, ledger scope, zero vs unknown, two profit measures, payback and AI quote verification passed.');
}
modelTest().catch(e=>{console.error(e);process.exitCode=1;});
