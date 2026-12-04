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
console.log(
  'Passed quote parsing, source binding, deduplication, incompatible units, foreign currencies and empty results.',
);
