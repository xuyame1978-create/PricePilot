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
  for(const s of [
    '采购单价（每件）270元，包装费和运费共13元，其他单位变动成本每件7元',
    '进货单价：每件270元；单件包装运输费：13元；其他费用每件7元',
    '拿货270，包装4元，另有9元运费，杂费7元',
    '我进了20件外套，每件270元，包装运输13元，杂费7元',
    '每件成本是270＋13＋7元',
    '| **原料成本（元/件）** | 270 |\n| 包材费 | 13 |\n| 加工费 | 7 |',
  ])assert.equal(PP.costSummary(PP.readUnitCosts(s)).total,29000,s);
  assert.deepEqual(PP.readUnitCosts('拿货20件；采购价300元/箱；单件成本30*20；固定成本200元'),{});
  assert.deepEqual(PP.readUnitCosts('采购价1,200元/件'),{purchase:120000});
  assert.equal(PP.readStock('库存改为12杯'),12);
  const noRows=async()=>({rows:[]});
  const noOptions=await advise({message:'品名：帆布袋。库存20件，每件采购价为270元，包装和运费每件13元，其他费用每件7元'},null,'',noRows);
  assert.equal(noOptions.decision.cost,29000);assert.equal(noOptions.decision.price,36250);
  const single=await advise({facts:noOptions.facts,message:'试卖价改成310元，库存改为12件，手续费改成2%'},blocked,'test',noRows);
  assert.equal(single.facts.product,'帆布袋');assert.equal(single.facts.brief.quantity,12);assert.equal(single.decision.testContribution,1380);
  const totals=await advise({facts:single.facts,message:'单件成本合计290元'},blocked,'test',noRows);
  const correction=await advise({facts:totals.facts,message:'包装运输改为10元'},null,'',noRows);
  assert.equal(correction.decision.cost,28700);
  const bare=await advise({facts:{product:'杯子'},history:[{role:'assistant',text:'每份变动成本合计多少元？'}],message:'12元'},null,'',noRows);
  assert.equal(bare.decision.price,1500);
  const quote='供应商算给我一件是 51 元';
  const reader=async()=>JSON.stringify({action:'talk',costItems:[{kind:'purchase',quote},{kind:'extra',quote:'每件额外费用500元'}]});
  const natural=await advise({facts:{product:'棉服'},message:quote+'。包装每件4元。'},reader,'test',noRows);
  assert.equal(natural.decision.cost,5500);assert.equal(natural.decision.price,6875);
  const peer=await advise({facts:{product:'棉服'},message:'竞品的'+quote+'。本店包装每件4元。'},reader,'test',noRows);
  assert.equal(peer.decision.cost,null);
  // Revisit a dashboard with an older independent trial while a new quote arrives.
  const vm=require('vm'),fs=require('fs');
  const db={products:[],scenarioBoard:{name:'以前的试算'},activeBoard:'draft'};
  const ui=vm.createContext({PP,HCMP:require('../web/hcmp'),db,conversation:{result:null},modal:{open:false},page:'scenarios',render(){},persist:async()=>{}});
  vm.runInContext(fs.readFileSync(require.resolve('../web/scenario-ui'),'utf8'),ui);
  await ui.syncAdvisorBoard(noOptions);
  assert.equal(db.activeBoard,'chat');assert.equal(db.scenarioBoard.name,'以前的试算');
  let board=ui.boardSources()[0].data;
  assert.equal(board.prices.join(','),'36250');assert.equal(board.stock,20);
  await ui.syncAdvisorBoard(single);
  board=ui.boardSources()[0].data;
  const row=ui.boardRows(board).find(r=>r.label==='中性' && r.price===31000);
  assert.equal(row.units,7);assert.equal(row.contribution,7*1380);assert.equal(row.remaining,5);
  console.log('Verified unit purchase costs, fee assumptions, candidate pricing, user quotes and scenario math.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
