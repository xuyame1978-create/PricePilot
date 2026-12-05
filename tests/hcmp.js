'use strict';
const assert=require('assert').strict;
const H=require('../web/hcmp'), G=require('../web/garment');
const input={name:'三双装棉袜',unit:'盒',cost:2040,stock:60,prices:[2990,3590,3990],feeBps:0,
  offers:[{id:'B',price:2990},{id:'C',price:3990},{id:'coupon',price:6980,excluded:'须购买六双'}]};
const config={reference:3590,groups:[
  {name:'通勤',own:20,outside:10,half:600,counts:{B:10,C:5}},
  {name:'重视价格',own:7,outside:9,half:300,counts:{B:11,C:3}}
]};
// Golden values from the unmodified upstream Python evaluate_portfolio at 94b5668.
const result=H.evaluate(input,config);
assert.deepEqual(result.rows.map(r=>r.expected_sales),[34.827191,20.365173,13.855822]);
assert.deepEqual(result.rows.map(r=>r.expected_contribution),[33086,31566,27019]);
assert.deepEqual(result.rows.map(r=>r.ending_inventory),[25.172809,39.634827,46.144178]);
assert.deepEqual(result.rows.filter(r=>r.frontier).map(r=>r.price),[2990]);
assert.deepEqual(result.rows.map(r=>r.unit_contribution),[950,1550,1950]);
for (const r of result.rows)for(const g of r.groups)assert(Math.abs(g.shares.reduce((a,s)=>a+s.share,0)-1)<1e-12);
assert.deepEqual(result.offers.map(q=>q.id),['B','C']);
const fromChat=H.advisorOffers({product:'羽绒服',brief:{peers:[
  {label:'A',price:49900,excerpt:'普通单买价 499 元'},{label:'B',price:39900,excerpt:'会员价'}]}},{});
assert.equal(fromChat[0].price,49900);
assert(fromChat[1].excluded);
assert.throws(()=>H.evaluate(input,{...config,manual:{label:'',price:2990}}));
const newQuote=H.evaluate({...input,offers:[{id:'B',price:2590},input.offers[1]]},config);
assert(newQuote.rows[1].expected_sales<result.rows[1].expected_sales);
assert.throws(()=>H.evaluate(input,{...config,groups:[{...config.groups[0],counts:{coupon:5}}]}),/重新核对/);
assert.throws(()=>H.evaluate(input,{...config,groups:[{...config.groups[0],half:0}]}));
const noPeers={reference:39900,groups:[{name:'线下',own:12,outside:4,half:5000,counts:{}}]};
const coat={id:'coat',name:'羽绒服',garment:{...G.parseIntake('我进了20件羽绒服，进货价360元，其他变动成本20元，手续费2%'),quotes:[],trial:{price:10000},competition:noPeers},prices:[],plans:[],records:[]};
const board=H.garmentBoard(coat,G);
const rows=H.evaluate({...board,prices:[10000,38100,38775,38776,39900]},noPeers).rows;
assert.deepEqual(rows.map(r=>r.feasible),[false,false,false,true,true]);
assert.equal(rows[0].unit_contribution,-28200);
assert.equal(rows[1].unit_contribution,-662);
assert(rows.slice(0,3).every(r=>!r.frontier));
const archive=G.exportData(coat,'test').competition_scenario;
assert.equal(archive.break_even,38776);
assert.equal(archive.rows.find(r=>r.price===10000).unit_contribution,-28200);
assert.equal(H.evaluate({...input,stock:1},config).rows[0].expected_sales,1);
assert(H.evaluate({...input,stock:0},config).rows.every(r=>r.expected_sales===0));
const extreme=H.evaluate({...input,prices:[1,100000000]}, {...noPeers,reference:1});
assert(extreme.rows.every(r=>Number.isFinite(r.expected_sales)));
console.log('HCMP matches upstream per-price outputs; fee floor, negative contribution, inventory, coupon eligibility and export verified.');
