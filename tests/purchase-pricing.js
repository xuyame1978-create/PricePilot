'use strict';
const assert=require('assert').strict;
const PP=require('../web/model'), G=require('../web/garment'), {advise}=require('../advisor');
const brief=`给一款短款羽绒服定价。进货20件，拿货价270元/件，包装运输13元/件，其他变动成本7元/件。固定成本未知。
充绒量160克。竞品如下：A售价459元，充绒量100克；B售价629元，充绒量160克但品牌较知名。
比较549、649、749元三个候选售价，模拟销量情景。`;
const neverSearch=()=>{throw Error('Unexpected lookup');};
async function run(){
  const rounded=PP.salesScenarios(5,[{price:800,contribution:-216},{price:1500,contribution:470}]);
  assert.deepEqual(rounded.map(s=>s.units),[2,2,3,3,5,5]);
  assert.deepEqual(rounded[2],{label:'中性',price:800,units:3,revenue:2400,contribution:-648,remaining:2});
  assert.equal(PP.salesScenarios(1,[{price:100,contribution:25}])[0].units,0);
  const blocked=async()=>JSON.stringify({action:'talk',reply:'需要成本合计',serving:'160克',cost:'270'});
  const r=await advise({message:brief},blocked,'test',neverSearch);
  assert.equal(r.facts.cost,'290.00');assert.equal(r.facts.serving,'');assert.equal(r.decision.price,54900);
  assert.equal(r.decision.options[2].contribution,45900);assert.equal(r.facts.brief.peers.length,2);
  assert.equal(r.decision.scenarios.length,9);
  assert(r.decision.scenarios.every(s=>s.units+s.remaining===20 && s.revenue===s.price*s.units));
  const updated=await advise({facts:r.facts,message:'包装运输改为18元/件'},blocked,'test',neverSearch);
  assert.equal(updated.decision.cost,29500);assert.equal(updated.decision.contribution,25400);
  const offline=await advise({message:brief},null,'',neverSearch);
  assert.equal(offline.decision.price,54900);
  const intake=G.parseIntake(brief);
  const p={name:intake.name,garment:{...intake,quotes:[],trial:{}},plans:[],records:[]};
  assert.equal(intake.extra,2000);assert.equal(G.terms(intake),null);
  assert.equal(G.trialOffer(p).price,54900);assert.equal(G.scenario(intake,54900).contribution,25900);
  const exported=G.exportData(p,'test');assert.equal(exported.TrialPlan.reference.price_yuan,549);
  assert.equal(exported.TrialPlan.reference.assumed_zero_fee,true);assert.equal(exported.Product.fee_rate_pct,null);
  assert.equal(G.trialTerms(G.parseIntake('进了20件羽绒服，进货价270元')).floor,27000);
  assert.equal(G.trialTerms(G.parseIntake('每件成本合计290元，包装13元')).floor,29000);
  for(const s of ['固定成本300元','整批采购成本9000元','竞品A标价899，进货价350元','采购价150元/箱','进货价不是500元'])assert.deepEqual(PP.readUnitCosts(s),{});
  assert.equal(PP.costSummary(PP.readUnitCosts('进货价270元，已含包装运输13元')).total,27000);
  assert.equal(PP.costSummary(PP.readUnitCosts('进货价270元，包装4元，物流费9元')).total,28300);
  assert.equal(PP.costSummary(PP.readUnitCosts('进货价270元，包装4元，总变动成本合计274元')).total,27400);
  console.log('Verified unit purchase costs, fee assumptions, candidate pricing, user quotes and scenario math.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
