'use strict';
const assert = require('assert').strict;
const { analyzeResults } = require('../market');
const when = '2026-12-04T09:00:00Z';
function document(title, body, url = 'https://merchant.example.cn/items/123') {
  return `Title: ${title}\nURL: ${url}\nPublished: 2026-10-02\nAuthor: N/A\nHighlights:\n${body}`;
}
function analyze(...docs) {
  return analyzeResults([{ type: 'text', text: docs.join('\n---\n') }], '保温杯', when);
}
const single = document('保温杯 500ml', '商品信息\n零售价￥ 99.00 集采价：￥ 56 原价：￥ 128\n- 单位：个');
const found = analyze(single, single);
assert.equal(found.rows.length, 1);
assert.deepEqual(
  [found.rows[0].cents, found.rows[0].unit, found.rows[0].observedAt, found.rows[0].published],
  [9900, '个', when, '2026-10-02'],
);
assert.equal(found.rows[0].needsConfirmation, false);
const uncertain = analyze(document('保温杯', '零售价：99元'));
assert.equal(uncertain.rows[0].needsConfirmation, true);
for (const [title, body] of [
  ['保温杯保护套', '零售价：8元'],
  ['保温杯', '批发价￥10'],
  ['商品介绍', '保温杯每个优惠价8元。'],
  ['保温杯', '售价：￥20起'],
  ['保温杯', '零售价￥1,299.00'],
  ['保温杯', '零售价￥39/公斤'],
  ['保温杯', '售价：￥10-20'],
  ['保温杯', '售价：￥10.5万'],
  ['保温杯', '零售价：￥99（会员专享）'],
  ['保温杯', '售价：￥19\n其他款式\n售价：￥89'],
  ['保温杯', '售价：￥10\n币种：港币'],
  ['香港保温杯', '售价：￥10'],
  ['保温杯礼盒', '零售价￥10'],
  ['其他商品', '盐面包6元/个'],
])
  assert.equal(analyze(document(title, body)).rows.length, 0, title + body);
assert.equal(analyze(document('保温杯', '保温杯28元/个。')).rows[0].cents, 2800);
assert.equal(analyze(document('保温杯', '零售价￥19.90', 'http://127.0.0.1/a')).sources.length, 0);
assert.equal(analyzeResults([], '保温杯', when).rows.length, 0);
const { productSpec, recommendQuote } = require('../web/model');
const chicken = '沟帮子烧鸡';
const target = chicken + ' 500克';
const title = chicken + '传统熏鸡500g包邮';
function weighed(title, body, query = target) {
  return analyzeResults([{ type: 'text', text: document(title, body) }], query, when);
}
for (const [name, weight] of [
  [chicken, '500克'], [chicken, '500'], [chicken, '0.5公斤'], [chicken, '1斤'],
  [chicken + '（５００Ｇ）', ''], [chicken + '，然后规格是500克', ''], [chicken + '500克装', ''],
]) assert.equal(productSpec(name, weight).query, target);
assert.throws(() => productSpec(target, '700g'), /不同/);
const retail = '商城：淘宝\n28.9优惠价 29.9在售价';
const retailQuote = weighed(title, retail);
assert.equal(retailQuote.rows.length, 1);
const pick = retailQuote.rows[recommendQuote(retailQuote, target).index];
assert.deepEqual([pick.cents, pick.unit, pick.product], [2990, '500克', target]);
assert(pick.url && pick.context.includes('500g') && pick.quote.includes('29.9在售价'));
assert.equal(weighed('苹果干', '净含量：0.5kg\n零售价：￥36.80', '苹果干 500g').rows[0].cents, 3680);
for (const [name, body] of [
  [chicken + ' 700g', retail], [chicken + ' 1500g', retail], [chicken + ' 约500g', retail],
  [title + '×2', retail], [chicken + ' 2×500g', retail], [title + ' 两袋装', retail],
  [chicken + ' 礼盒500g', retail], [chicken + '鸡胗500克', retail],
  [chicken, retail], [title, '优惠价：28.9元'], [title, '商城：淘宝\n28.9券后价'],
  [title, '售价：￥29.9起'], [title, '售价：￥29.9/公斤'], [title, '相关商品\n售价：￥28.9'],
  [title, '规格：700g\n售价：￥28.9'], [title, '起批 10 袋\n售价：￥28.9'],
  [title, '币种：港币\n售价：￥28.9'], [title, '售价：￥29.9\n售价：￥58'],
]) assert.equal(weighed(name, body).rows.length, 0, name + body);
const rate = weighed('本地门店走访', '沟帮子烧鸡每公斤售价48元。').rows[0];
assert.deepEqual([rate.kind, rate.cents, rate.grams], ['weight', 4800, 1000]);
const tea = '柠檬茶 700毫升';
for (const serving of ['700毫升', '700 mL', '０．７Ｌ', '0.7升', '0.7公升'])
  assert.equal(productSpec('柠檬茶', serving).query, tea);
assert.equal(productSpec('柠檬茶，然后容量是0.7升').query, tea);
assert.throws(() => productSpec(tea, '700克'), /规格不同/);
assert.throws(() => productSpec('柠檬茶', '0毫升'), /大于零/);
assert.throws(() => productSpec('柠檬茶', '700ml×2'), /单份/);
const drink = weighed('商家菜单 · 柠檬茶', '容量：0.7L\n售价：14元/杯', tea);
assert.deepEqual(drink.rows.map(r => [r.cents, r.unit]), [[1400, '700毫升']]);
for (const title of ['柠檬茶 700g', '柠檬茶 500mL', '柠檬茶 700ml×2', '柠檬茶 700毫升 双杯装',
  '柠檬茶 700ml / 1L', '柠檬茶 约700毫升']) {
  assert.equal(weighed(title, '售价：14元/杯', tea).rows.length, 0, title);
}
assert.equal(weighed('柠檬茶 700ml', '容量：500ml\n售价：14元', tea).rows.length, 0);
assert.equal(weighed('柠檬茶 500ml', '柠檬茶每升售价20元', tea).rows.length, 0);
assert.equal(weighed('柠檬茶 0.7L', '零售价：2元/100ml', tea).rows[0].milliliters, 100);
const pack='原味夹心饼干 97克';
const listing=document('经典原味夹心饼干 · 超市','- 商品重量：0克\n- 本店售价：￥6.50元 会员：￥5.80元\n- 盒: 97g [￥0.00元]');
const deal=document('原味夹心饼干 97g 价格记录','已过期\n活动售价6.50元，领满6减5元券，下单1件实付1.50元。','https://deals.example.cn/item/1');
const market=analyzeResults([{type:'text',text:[listing,deal].join('\n---\n')}],pack,when);
assert.deepEqual(market.rows.map(r=>r.cents),[650]);
assert.equal(market.conditionalOffers.length,1);
assert.match(market.conditionalOffers[0].quote,/满6减5.*1\.50元/);
assert.match(market.conditionalOffers[0].label,/过期/);
const freight=weighed('原味夹心饼干 97g','| 价格 | ￥4.83元 |\n| 运费 | 快递:9.00 门店自提:0.01 |',pack);
assert.deepEqual(freight.rows,[]);
assert.match(freight.conditionalOffers[0].quote,/4\.83.*9\.00/);
assert.match(freight.conditionalOffers[0].label,/运费/);
assert.equal(weighed('原味夹心饼干 97g','售价：6元\n运费：0.00元',pack).rows[0].cents,600);
assert.deepEqual(weighed('原味夹心饼干 97g','| 价格 | ￥6.80元 |\n库存 99盒',pack).rows.map(q=>q.cents),[680]);
for(const [title,body] of [
  ['原味夹心饼干 97g×2','零售价：12元'],
  ['原味夹心饼干 97g','库存 99盒，起订2盒\n零售价：6元'],
  ['原味夹心饼干 97g','已下架\n零售价：6元'],
  ['原味夹心饼干 97g 草莓味','零售价：6元'],
  ['原味夹心饼干 97g','| 价格 | 6.80 |'],
  ['原味夹心饼干 97g','活动售价6元，下单两件可用券，实付9元'],
])assert.equal(weighed(title,body,pack).rows.length,0,title+body);
console.log(
  'Passed quote parsing, source binding, deduplication, incompatible units, foreign currencies and empty results.',
);
