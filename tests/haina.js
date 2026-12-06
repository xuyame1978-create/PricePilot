'use strict';
const assert=require('assert').strict;
const createComparison=require('../comparison-service');
const {providerEvidence}=require('../quote-providers');
const {productSpec}=require('../web/model');
const {advise}=require('../advisor');

(async()=>{
  const query='三双装通勤棉袜';
  const item={title:'通勤棉袜 3双装',page_price:'35.90',price:'¥35.90',mall_name:'测试商城',shop_name:'测试店铺',
    url:'https://example.test/sku',price_tags:'历史最低 ¥9.00',sales_cnt:'10000'};
  const coupon={title:'通勤棉袜 每盒3双',price:'两盒券后69.8元',digital_price:'69.80',page_price:'79.80',
    mall_name:'测试商城',coupon:'两盒才可用券',product_buy_step:[{step:1,content:'下单两盒领取优惠券'}],
    url:'https://example.test/promo',pubdate:'2026-10-01'};
  let cfg={retail:{appKey:'other',secret:'enc-other'}},calls=[];
  let responses={product:[item,{...item,title:'通勤棉袜 5双装'},item,{...item,title:'外币袜',currency:'HKD'},
    {...item,promotional_info:'仅限会员'},{...item,title:'通勤棉袜 3双装',url:'javascript:foo'},
    {...item,page_price:'',price:'29元起'}],discount:[coupon]};
  const request=async input=>{
    calls.push(input);
    const data=responses[input.url.endsWith('/product/v1')?'product':'discount'];
    return Array.isArray(data)?{status:200,raw:JSON.stringify({error_code:0,data:{rows:data}})}:data;
  };
  const service=createComparison({read:()=>cfg,write:next=>{cfg=next;},protect:k=>'enc-'+k,request});
  const input={key:'fixture-only',probeQuery:query,product:true,discount:true};
  const saved=await service('save-haina',input);
  assert.equal(calls.length,2);
  for(const c of calls){
    assert.equal(new URL(c.url).origin,'https://gw-openapi.zhidemai.com');
    assert.equal(c.header,'x-api-key');assert.equal(c.secret,'enc-fixture-only');
    const body=JSON.parse(c.body);
    assert.deepEqual(Object.keys(body).sort(),['product_query','question_id','request_from']);
    assert.equal(body.product_query,query);assert.equal(body.request_from,'haina');assert(body.question_id);
  }
  assert.deepEqual(saved.settings.haina,{configured:true,product:true,discount:true});
  assert(!JSON.stringify(saved).includes('fixture-only'));assert.equal(saved.probe.skipped,2);
  const group=await service('haina',{query});
  const evidence=providerEvidence(productSpec(query),group);
  assert.equal(evidence.rows.length,1);assert.equal(evidence.rows[0].cents,3590);
  const deal=evidence.leads.find(o=>o.label==='活动报价');
  assert(deal.context.includes('两盒才可用券') && deal.context.includes('69.8') && deal.context.includes('79.80'));
  assert(!JSON.stringify(evidence).includes('10000'));
  const r=await advise({direct:true,facts:{product:query,cost:'20.40'}},null,'本机',async()=>evidence);
  assert.equal(r.decision.price,2550);assert.equal(r.decision.contribution,510);
  assert.equal(r.decision.anchor,null);assert.equal(r.decision.heldOffers[0].cents,3590);
  assert(r.decision.otherOffers.some(o=>o.label==='活动报价'));
  const original=JSON.stringify(cfg);
  responses={product:{status:401,raw:''},discount:{status:401,raw:''}};
  await assert.rejects(service('save-haina',{...input,key:'wrong'}),/401/);
  assert.equal(JSON.stringify(cfg),original);
  responses={product:[],discount:{status:403,raw:''}};
  const partial=await service('save-haina',{...input,key:''});
  assert.deepEqual(partial.probe.verified,['product']);assert.match(partial.probe.warning,/403/);
  assert(!partial.settings.haina.discount);
  await service('save-retail',{remove:true});
  calls=[];const lookup=await service('lookup',{query});
  assert.equal(calls.length,1);assert.equal(lookup.source,'海纳商品检索');
  responses.product={status:200,raw:'{"error_code":0,"data":{}}'};
  await assert.rejects(service('haina',{query}),/缺少报价/);
  responses.product={status:200,raw:'{"error_code":101}'};
  await assert.rejects(service('haina',{query}),/业务码 101/);
  await service('save-haina',{remove:true});
  await assert.rejects(service('haina',{query}),/连接海纳/);
  const trialService=require('../pricing-service');
  const quote=(shop,title,price,extra={})=>({title,shop,price,currency:'CNY',source:'海纳商品检索',
    link:'https://example.test/'+encodeURIComponent(shop+title),hainaPage:true,relation:'商品页面价',terms:'页面价',...extra});
  const coats=[quote('甲','女士中长款羽绒服 白鸭绒 充绒量180克',599),
    quote('甲','女士中长款羽绒服 白鸭绒 充绒量180克 L',799),quote('乙','中长款女士羽绒服 白鸭绒 充绒量180g',699),
    quote('丙','中长款女士羽绒服 白鸭绒 充绒量180克',649),quote('丁','女士中长款羽绒服 XL 180 鹅绒充309克',1999),
    quote('戊','女士中长款羽绒服 白鸭绒 XL 180',299),quote('己','女士中长款羽绒服 白鸭绒 充绒量120克',199)];
  const socks=[quote('甲','商务中筒袜3双装',35.9),quote('乙','商务中筒袜5双装',12),quote('丙','商务中筒袜3双装',18,{hainaPage:false,terms:'新客券后'}),
    quote('丁','儿童商务中筒袜3双装',9),quote('戊','运动训练中筒袜3双装',16),quote('己','日常中筒袜3双装',39.9)];
  const callsToMarket=[];
  const price=trialService({read:()=>({}),fallbackKey:()=>'',comparison:async(action,{query})=>{
    assert.equal(action,'haina');callsToMarket.push(query);
    const offers=query==='女士中长款羽绒服'?coats:query==='中筒袜3双装'?socks:[];
    return {offers,total:offers.length,time:new Date().toISOString()};
  }});
  const calculate=facts=>price('advisor',{direct:true,facts:{...facts,hainaTrial:true}});
  const coat=await calculate({product:'女式中长款羽绒服',serving:'每件，白鸭绒，充绒量180克',cost:'340'});
  assert.deepEqual([coat.decision.count,coat.decision.price,coat.decision.contribution,coat.decision.unit],[3,64900,30900,'件']);
  assert(!coat.decision.evidence.some(q=>q.context.includes('XL 180')));
  assert.equal(coat.decision.attempts[0].total,0);assert.equal(coat.decision.attempts[1].total,7);
  const packFacts={product:'三双装通勤棉袜',serving:'每盒3双，中筒，含棉78%',cost:'20.40'};
  const pack=await calculate(packFacts);
  assert.deepEqual([pack.decision.count,pack.decision.price,pack.decision.contribution,pack.decision.unit],[2,3590,1550,'盒']);
  assert(!callsToMarket.some(s=>s.includes('340') || s.includes('20.40')));
  assert(pack.decision.otherOffers.some(q=>q.context.includes('新客券后')));
  const costly=await calculate({...packFacts,cost:'40'});
  assert.equal(costly.decision.price,5000);assert.equal(costly.decision.floor,4000);
  const empty=await calculate({product:'纸杯',serving:'50只装',cost:'8'});
  assert.equal(empty.decision.price,1000);assert.equal(empty.decision.count,0);assert.match(empty.warning,/成本试算/);
  const offline=trialService({read:()=>({}),fallbackKey:()=>'',comparison:async()=>{throw Error('请先连接海纳');}});
  const limited=await offline('advisor',{direct:true,facts:{...packFacts,hainaTrial:true}});
  assert.equal(limited.decision.price,2550);assert.match(limited.warning,/连接海纳/);
  assert.equal(limited.decision.attempts.length,1);
  console.log('海纳双权限、密钥保护、试查失败回滚、同数量页面价、活动购买门槛和定价计算通过。');
})().catch(e=>{console.error(e);process.exitCode=1;});
