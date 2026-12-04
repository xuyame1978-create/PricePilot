'use strict';
const assert = require('assert').strict;
const G = require('../web/garment');
const intake = '我进了 20 件羽绒服，拿货价 360 元';
const g = {...G.parseIntake(intake),brand:'验收品牌',style:'YR-01',attributes:'充绒量 120 克',
  quotes:[],trial:{price:10000,units:null,referenceUnits:null}};
const p = {id:'coat',name:g.name,garment:g,records:[],plans:[]};
assert.deepEqual([g.name,g.quantity,g.purchase,g.description],['羽绒服',20,36000,intake]);
assert.equal(G.terms(g),null);
g.extra=2000; g.feeBps=200;
assert.deepEqual(G.terms(g),{variable:38000,floor:38776});
assert.equal(G.scenario(g,38775).feasible,false);
assert.equal(G.scenario(g,38776).feasible,true);
assert.deepEqual(G.scenario(g,10000,2),{price:10000,units:2,fee:200,contribution:-28200,feasible:false,total:-56400});
assert.equal(G.terms({...g,feeBps:0}).floor,38000);
assert.equal(G.scenario(g,10000,null).total,null);
assert.throws(()=>G.terms({...g,feeBps:10000}));
function quote(id,match,offer,price) {
  return {id,match,offer,price,shipping:0,reviewedAt:'test',identity:G.identity(p)};
}
g.quotes=[quote('retail','exact','public',39900),quote('similar','similar','public',29900),
  {...quote('member','exact','conditional',null),member:35900,conditions:'年费会员'},
  {...quote('shipping?','exact','public',18000),shipping:null}];
assert.equal(G.reference(p).price,39900);
assert.deepEqual(G.reference(p).compared,['retail']);
let exp=G.exportData(p,'test');
assert.equal(exp.Product.break_even_yuan,387.76);
assert.equal(exp.TrialPlan.custom.contribution_per_piece_yuan,-282);
assert.equal(exp.MarketQuote[2].used_in_reference,false);
assert.equal(exp.MarketQuote[2].member_price_yuan,359);
assert.deepEqual(exp.SalesObservation,[]);
g.quotes.shift();
assert.equal(G.reference(p).match,'similar');
assert.equal(G.reference(p).market,29900);
assert.equal(G.reference(p).price,38776);
g.style='different'; assert.equal(G.reference(p),null); g.style='YR-01';
const source='验收品牌 YR-01 羽绒服，充绒量120克。普通单件价399元，会员价359元，限年费会员。包邮';
const hints=G.quoteHints(p,source);
assert.equal(hints.match,'exact');
assert.equal(hints.member,'359');
assert.equal(hints.offer,'public');
assert.equal(G.quoteHints(p,'普通单件价399元，仅限年费会员').offer,'conditional');
assert.equal(G.quoteHints(p,'会员包邮').shipping,'');
assert.equal(hints.shipping,'0');
assert.equal(G.quoteHints(p,source.replace('120克','80克')).match,'similar');
assert.equal(G.quoteHints(p,'非会员价399元，会员价359元').member,'359');
assert.equal(G.quoteHints(p,'满两件包邮').shipping,'');
console.log('通过服装进货识别、成本底线、亏损、条件价排除、档案变更和 JSON 口径校验。');
