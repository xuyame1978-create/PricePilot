'use strict';
const assert=require('node:assert/strict');
const {advise}=require('../advisor');
const {searchTrial}=require('../haina-trial');
const policy=require('../web/market-basis'), demand=require('../web/demand');
const facts={product:'保温杯',serving:'',cost:'24.00',fee:'',margin:'',testPrice:'49'};
const webRow={product:'保温杯',kind:'piece',unit:'销售份',cents:9900,context:'零售价：99.00元',
  source:'富光保温杯500mL',url:'https://example.test/fuguang',label:'商品页零售标价',needsConfirmation:true};
const offer=(shop,title,price,extra={})=>({shop,title,price,currency:'CNY',source:'海纳商品检索',relation:'商品页面价',
  hainaPage:true,terms:'商品页面',link:'https://example.test/'+encodeURIComponent(shop+title),...extra});
const query=async (serving,offers,extra={})=>advise({direct:true,facts:{...facts,serving,hainaTrial:true,...extra}},null,'本机',null,
  (spec,f)=>searchTrial(spec,f,async()=>({offers,total:offers.length,time:'2026-12-06'})));
async function run(){
  const oldInput=await advise({direct:true,facts},null,'本机',async()=>({rows:[webRow]}));
  const d=oldInput.decision;
  assert.deepEqual([d.price,d.floor,d.contribution,d.unit,d.anchor,d.test,d.testContribution],[3000,2400,600,'只',null,4900,2500]);
  assert.match(d.marketCheck,/容量/);assert.equal(d.heldOffers[0].cents,9900);
  const withoutCost=await query('',[],{cost:''});assert.equal(withoutCost.decision.price,null);
  const legacy={facts,decision:{...d,marketCheck:undefined,price:9900,basis:'规格待核对的行情参照',
    reference:webRow,evidence:[webRow],count:1,anchor:9900,assumed:false,margin:0,contribution:7500}};
  assert.deepEqual(demand.apply(legacy).decision.price,3000);
  assert.equal(legacy.decision.price,9900);
  assert.equal(demand.apply(legacy,null,2800).decision.price,3500);
  const only=offer('甲店','甲牌 304不锈钢保温杯 500ml',99);
  const spec='500毫升，304不锈钢内胆';
  const weak=await query(spec,[only,{...only,link:'https://example.test/second-link'},offer('促销店','会员款 304保温杯 500ml',20,{hainaPage:false})]);
  assert.equal(weak.decision.price,3000);assert.equal(weak.decision.count,0);
  assert.match(weak.decision.heldOffers[0].context,/独立报价/);
  const items=[offer('甲','甲牌保温杯 500ml 304不锈钢 型号 A-18',36),offer('乙','乙牌304保温杯 0.5L 型号 B-16',40),only,
    offer('丙','双只套装 保温杯 500ml 304',16),offer('丁','儿童吸管保温杯 500ml 304',19),offer('戊','保温杯 500ml 316不锈钢',38),
    offer('己','304保温杯 350ml/500ml',12),offer('庚','304保温杯 500ml杯套',8)];
  const group=(await query(spec,items)).decision;
  assert.deepEqual([group.price,group.anchor,group.count,group.contribution],[3800,3800,2,1400]);
  assert.equal(group.reference,null);assert.match(group.marketCheck,/36.00～40.00/);
  assert(group.heldOffers.some(row=>row.cents===9900));
  assert.equal((await query(spec,[...items].reverse())).decision.price,3800);
  assert.equal((await query(spec,items,{fee:'2',margin:'40'})).decision.price,4138);
  const supported=(await query('500毫升 型号 AX-50',[
    offer('甲','AX-50 真空杯 500ml',96),offer('乙','AX-50 保温杯 500ml',102)])).decision;
  assert.equal(supported.price,9900);
  assert.equal((await query(spec,[only,{...only,shop:'乙店',link:'https://two.test/same'}])).decision.price,3000);
  assert.equal((await query(spec,[items[0],only])).decision.price,3000);
  const edited=await advise({facts:{...facts,serving:spec},message:'内胆换成316不锈钢，竞品容量是700毫升'},
    async()=>JSON.stringify({action:'price',serving:'316不锈钢'}),'测试',async()=>({rows:[]}));
  assert.equal(policy.capacity(edited.facts.serving),500);assert.equal(policy.material(edited.facts.serving),'316');
  assert.equal(policy.material('容量304毫升'), '');assert.equal(policy.material('外壳304不锈钢'), '');
  console.log('保温杯单条99元、历史恢复、多店价带、同款交叉核对、分散报价和成本底线通过。');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
