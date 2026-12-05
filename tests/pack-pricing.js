'use strict';
const assert=require('assert').strict,PP=require('../web/model'),{advise}=require('../advisor');
const text=`请为一款新品**四双装运动袜**制定销售价格。以下商品、成本和竞品报价均为演示数据。
进货 **40盒，每盒4双，共160双**。进货价11元/盒，包装运输2元/盒，其他费用1元/盒。暂不计支付手续费。
店员记录了相似款的报价。
- **A 款**售价6元/双。
- **B 款**售价20元/包，每包4双。
- **C 款**售价28元/盒，每盒4双。购买两盒可用券，实付48元；单盒不可用券。
- **D 款**售价30元/盒，每盒6双。
比较本店 **20元、24元、28元**三个候选盒价，以10天为试卖周期，设置销量假设。
如果卖24元时能卖出10盒，降到20元后至少要卖出多少盒？`;
const search=async()=>{throw Error('Unexpected online lookup');};
async function run(){
  for(const serving of ['每盒4双','39—44码','160双','700毫升','4']){
    const model=async()=>JSON.stringify({action:'price',product:'运动袜',serving});
    const r=await advise({message:text},model,'text',search);
    const d=r.decision, retail=d.retail;
    assert.equal(r.facts.serving,'每盒4双');assert.equal(r.facts.fee,'0');assert.equal(d.cost,1400);assert.equal(d.price,2400);
    assert.deepEqual([d.unit,d.scenarios.length,r.facts.brief.quantity,retail.days,retail.demo],['盒',9,40,10,true]);
    assert.deepEqual(retail.offers.map(o=>[o.total,o.pieces,o.comparable]),[[600,1,false],[2000,4,true],[2800,4,true],[4800,8,false],[3000,6,false]]);
    assert.deepEqual([retail.equivalence.goal,retail.equivalence.needed,retail.equivalence.extra],[10000,17,7]);
    const update=await advise({facts:r.facts,message:'进货价改为3元/双'},null,'',search);
    assert.equal(update.decision.cost,1500);
    const direct=await advise({direct:true,facts:r.facts},null,'',search);
    assert.equal(direct.decision.price,r.decision.price);assert.deepEqual(direct.decision.retail,r.decision.retail);
  }
  const direct=await advise({direct:true,facts:{product:'中筒袜',serving:'4双/盒',cost:'16'}},null,'',search);
  assert.equal(direct.decision.price,2000);assert.equal(direct.decision.unit,'盒');
  const standalone=await advise({message:'给短袜定价，适穿39—44码，进货价3元/双'},async()=>JSON.stringify({action:'price',serving:'每盒39双'}),'text',async()=>({rows:[]}));
  assert.equal(standalone.facts.serving,'');assert.equal(standalone.decision.cost,300);
  assert.equal(PP.productSpec('短袜','39—44码').size,null);
  assert.equal(PP.productSpec('饮料','700毫升').size.amount,700);
  const pack=PP.countPack('每盒4双');assert.equal(PP.readStock('库存160双',pack),40);
  assert.throws(()=>PP.readStock('库存40盒，共100双',pack),/不符/);
  assert.throws(()=>PP.readStock('库存19双',pack),/零数/);
  console.log('Verified count-pack specifications, sales units, conditional peer prices, cost updates, demand scenarios and contribution equivalence.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
