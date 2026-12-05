'use strict';
const assert=require('assert').strict;
const {menuQuote}=require('../drink-menu');
const {decide,advise,findRows}=require('../advisor');
const {productSpec}=require('../web/model');
const spec=productSpec('老盐百香果','700毫升');
const doc={source:'老盐百香果 · 菜单',body:'# 老盐百香果\n价格 ¥11\n杯型\n大杯 700 ml\n加料 +¥3',url:'https://cafe.example/a'};
const row=menuQuote(doc,spec)[0];
assert.equal(row.cents,1100);assert.equal(row.menuSize,700);
for(const body of [doc.body+'\n# 芒果冰',doc.body+'\n价格 ¥8',doc.body+'\n会员专享',doc.body.replace('¥11','¥11起'),doc.body.replace('¥11','+¥11'),doc.body+'\n小杯 350ml']){
  assert.deepEqual(menuQuote({...doc,body},spec),[]);
}
assert.deepEqual(menuQuote(doc,productSpec('老盐百香果','500毫升')),[]);
assert.equal(menuQuote(doc,productSpec('老盐百香果','500毫升'),true)[0].relation,'同名不同杯量');
const similar=menuQuote({...doc,body:doc.body.replace('老盐百香果','百香果茶'),source:'百香果茶菜单'},spec,true)[0];
assert.equal(similar.relation,'同口味相似饮品');
const f={product:'老盐百香果',serving:'700毫升',cost:'6',fee:'2',margin:'40',testPrice:'5'};
const d=decide(f,[similar,row]);assert.equal(d.anchor,1100);assert.equal(d.price,1100);assert.equal(d.floor,613);assert.equal(d.contribution,478);assert.equal(d.testContribution,-110);
assert.equal(decide(f,[]).price,1035);
assert.equal(decide({...f,cost:'',margin:''},[]).price,null);
assert.equal(decide({...f,cost:'8',fee:'',margin:''},[]).price,1000);
assert.equal(decide({...f,cost:'15',fee:'',margin:''},[row]).price,1875);
assert.throws(()=>decide({...f,fee:'80'},[]),/100%/);
async function run(){
  const search=async()=>({rows:[row]});
  const read=async()=>JSON.stringify({action:'price',product:'老盐百香果',cost:'100'});
  const r=await advise({message:'给老盐百香果定价'},read,'vision',search);
  assert.equal(r.facts.cost,'');assert.equal(r.decision.price,1100);
  const follow=await advise({facts:f,message:'为什么？'},async()=>JSON.stringify({action:'talk',reply:'参考同容量菜单。'}),'model',search);
  assert.equal(follow.reply,'参考同容量菜单。');
  const offline=await advise({direct:true,facts:f},null,'规则',async()=>{throw Error('网络未连接');});
  assert.equal(offline.decision.price,1035);assert.match(offline.warning,/未连接/);
  const steps=[];
  await findRows(spec,async(_,k)=>{steps.push(k);return {rows:k==='similar'?[similar]:[]};});
  assert.deepEqual(steps,[undefined,'volume','similar']);
  console.log('Passed scoped drink quotes, similar cups, conservative costs, chat grounding and offline fallback.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
