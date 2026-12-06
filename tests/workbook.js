'use strict';
const assert=require('node:assert/strict');
const X=require('../web/sheetjs'),W=require('../web/workbook');
// Exercise the same message protocol the import page uses when switching shops.
{
  const context={XLSX:X,OperatingWorkbook:W,importScripts(){},self:{}};
  let reply;
  context.self.postMessage=value=>{reply=value;};
  const fs=require('node:fs'),vm=require('node:vm');
  vm.runInNewContext(fs.readFileSync(require.resolve('../web/workbook-worker'),'utf8'),context);
  const send=data=>{context.self.onmessage({data});assert.equal(reply.error,undefined);return reply;};
  const load=(shops,store)=>{
    const file=X.utils.book_new();
    X.utils.book_append_sheet(file,X.utils.aoa_to_sheet([['月份','门店','净销售额'],...shops.map(s=>['2026-11',s,1])]),'明细');
    return send({id:1,file:X.write(file,{type:'buffer',bookType:'xlsx'}),scope:{month:'2026-10',store}});
  };
  const single=load(Array(65).fill('饮品店'),'服装店');
  assert.equal(single.scope.store,'饮品店');assert.equal(single.scope.month,'2026-11');
  assert.equal(single.preview[0].rows.length,50);assert.equal(single.totals.results[0].cents,6500);
  const multi=load(['甲店','乙店'],'其他门店');
  assert.equal(multi.scope.store,'');assert.equal(multi.totals.results[0].cents,200);
  const filtered=send({id:2,scope:{month:'2026-11',store:'乙店'},settings:[{reverse:false}]});
  assert.equal(filtered.totals.results[0].cents,100);
  assert.equal(load(['甲店','乙店'],'甲店').scope.store,'甲店');
}
const book=X.utils.book_new();
function sheet(name,data){X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(data),name);}
sheet('销售',[['门店经营销售表'],['日期','门店','商品','数量','实际成交单价','进货单价','退款金额'],
  ['2026-11-01','甲店','衬衫',10,100,60,50],['2026-11-02','甲店','亏损款',5,80,90,0],
  ['2026-10-01','甲店','衬衫',20,100,60,0],['2026-11-01','乙店','衬衫',20,100,60,0],['合计',null,null,55,380,270,50]]);
sheet('费用',[['月份','门店','费用项目','金额'],['2026-11','甲店','房租',300],['2026-11','甲店','员工工资',100],
  ['2026-11','甲店','平台佣金',25],['2026-11','甲店','自定义开销',8]]);
sheet('总览',[['月份','净销售额'],['2026-11',99999]]);
const scope={month:'2026-11',store:'甲店'};
for(const bookType of ['xlsx','biff8']){
  const buf=X.write(book,{type:'buffer',bookType});
  if(process.argv[2]&&bookType==='xlsx')require('node:fs').writeFileSync(process.argv[2],buf);
  const sheets=W.read(buf);
  assert.equal(sheets[0].header,1);assert.equal(sheets[2].enabled,false);
  let res=W.summarize(sheets,scope);
  const cents=k=>res.results.find(t=>t.key===k)?.cents;
  assert.equal(cents('revenue'),135000);assert.equal(cents('goods'),105000);assert.equal(cents('rent'),30000);
  assert.equal(res.products.count,2);assert.equal(res.products.rows,2);
  assert.equal(res.products.leader.net,95000);assert.equal(res.products.leader.quantity,10);
  assert.equal(res.products.best.net-res.products.best.cost,35000);
  assert.equal(res.products.weak.name,'亏损款');assert.equal(res.products.weak.net-res.products.weak.cost,-5000);
  assert.equal(res.notes[0].summary,1);assert.equal(res.notes[0].other,2);assert.equal(res.notes[1].unmapped,1);
  sheets[1].categoryMap.set('自定义开销','misc');res=W.summarize(sheets,scope);assert.equal(cents('misc'),800);
  sheets[0].rows[2][5]=undefined;res=W.summarize(sheets,scope);assert.equal(res.results.find(t=>t.key==='goods').usable,false);
  assert.equal(res.products.missing,1);assert.equal(res.products.leader.cost,null);
  sheets[0].map[3]='price';assert(W.summarize(sheets,scope).problems.length);
}
const ambiguous=X.utils.book_new();
X.utils.book_append_sheet(ambiguous,X.utils.aoa_to_sheet([['销售额','优惠金额','退款金额'],[50,2,null]]),'销售');
const [unclear]=W.read(X.write(ambiguous,{type:'buffer',bookType:'xlsx'}));
assert(W.summarize([unclear],scope).problems.length);
unclear.map[0]='gross';
assert.equal(W.summarize([unclear],scope).results[0].usable,false);
unclear.blankDeductions=true;
assert.equal(W.summarize([unclear],scope).results[0].cents,4800);
unclear.map[0]='revenue';
assert.equal(W.summarize([unclear],scope).results[0].cents,5000);
assert.equal(W.guess('采购付款'),'');
assert.equal(W.guess('进货成本'),'');
assert.equal(W.guess('商品成本（元/件）'),'unitCost');
assert.equal(W.monthOf(1,true),'1904-01');
assert.equal(W.decimal('￥1,000.25'),1000.25);assert.equal(W.decimal('未知'),null);
assert.throws(()=>W.read(Buffer.from('wrong')));
console.log('Real XLS and XLSX formats, multi-sheet mappings, dates, returns, discounted price, quantity × cost, scope, invalid cells and totals passed.');
