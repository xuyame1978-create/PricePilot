'use strict';
const assert = require('assert').strict;
const { readReport, applyLabels } = require('../report');
const row = (s) => readReport(s)[0];
const sample = readReport(
  '南北特茶点店的蜂蜜小面包9.9元约10个。附近另一家店的蜂蜜小面包按个卖1元1个，也可称重买，17.96元一公斤。一位顾客花约4元买到6个。',
);
assert.deepEqual(
  sample.map((r) => r.kind),
  ['pack', 'piece', 'weight', 'other'],
);
assert.equal(sample[1].cents, 100);
assert.equal(sample[0].approx, true);
assert.equal(sample[2].grams, 1000);
assert.equal(sample[2].cents, 1796);
assert.equal(row('荷花池的蜂蜜小面包1元/个。').kind, 'piece');
assert.equal(row('面包每斤卖8.98元。').grams, 500);
assert.equal(row('面包8.98元/500克。').grams, 500);
for (const text of [
  '面包券后1元/个。',
  '面包成本1元/个。',
  '面包-1元/个。',
  '面包1.001元/个。',
  '香港的面包1元/个。',
  '面包1至2元/个。',
  '一位顾客花4元买到6个。',
])
  assert.equal(row(text).kind, 'other', text);
assert.deepEqual(readReport('老板说附近有好几家店卖得很好。'), []);
const relabeled = applyLabels(
  sample,
  { rows: [{ index: 1, product: '虚构商品', cents: 500, area: '虚构地点' }] },
  sample.map((r) => r.context).join('。'),
);
assert.equal(relabeled[1].cents, 100);
assert.equal(relabeled[1].product, '蜂蜜小面包');
assert.equal(relabeled[1].area, '');
const mixed = readReport('羊毛围巾每条80元，帆布包每个50元。其他门店的盐面包每个6元。', '羊毛围巾');
assert.deepEqual(
  mixed.map((r) => [r.product, r.cents]),
  [
    ['羊毛围巾', 8000],
    ['', 5000],
    ['盐面包', 600],
  ],
);
assert.equal(readReport('蓝牙耳机每副128元。', '蓝牙耳机')[0].unit, '副');
const checked = applyLabels(
  sample,
  {
    rows: [
      { index: 2, exclude: true },
      { index: 3, exclude: false },
    ],
  },
  '',
);
assert.equal(checked[2].needsConfirmation, true);
assert.equal(checked[2].kind, 'weight');
assert.equal(checked[2].grams, 1000);
assert.equal(checked[3].kind, 'other');
console.log('通过报价单位、产品匹配、不可比样本和模型标注校验。');
const fs = require('fs');
const vm = require('vm');
const { recommendQuote } = vm.runInNewContext(fs.readFileSync(require.resolve('../web/model'), 'utf8') + '\nPP');
const product = '盐面包';
const rates = readReport('盐面包每个12元。盐面包每个8元。盐面包每个10元。盐面包每盒36元。盐面包会员价5元/个。', product);
const manual = recommendQuote({ rows: rates }, product);
assert.equal(rates[manual.index].cents, 1000);
assert.equal(manual.confirm, false);
assert.equal(recommendQuote({ rows: [rates[0], rates[1]] }, product).index, 1);
assert.equal(recommendQuote({ rows: rates, online: true, decision: { index: 1 } }, product).index, 1);
assert.equal(recommendQuote({ rows: rates, online: true, decision: { index: null } }, product).confirm, true);
assert.equal(recommendQuote({ rows: [{ ...rates[0], needsConfirmation: true }] }, product).confirm, true);
assert.equal(recommendQuote({ rows: [rates[4]] }, product), null);
assert.equal(recommendQuote({ rows: [rates[0]] }, '帆布笔袋'), null);
assert.equal(recommendQuote({ rows: [{ ...rates[0], kind: 'weight', grams: 0 }] }, product), null);
console.log('通过多条报价只推荐一个价、模型选择、规格确认及缺少可靠报价校验。');
const { productSpec, referencePrice } = require('../web/model');
const { scopedRows } = require('../package-quotes');
const spec = productSpec('柠檬茶', '700ml');
const forTea = text => scopedRows(readReport(text, spec.name), spec);
for (const text of ['柠檬茶每升售价20元。', '柠檬茶 2元/100mL。', '柠檬茶每0.1升2元。']) {
  const rows = forTea(text);
  assert.equal(rows.length, 1, text);
  assert.equal(rows[0].kind, 'volume');
  assert.equal(referencePrice(rows[0], spec.size.amount), 1400);
  assert.equal(recommendQuote({ rows }, spec.query).index, 0);
}
assert.equal(referencePrice(forTea('柠檬茶每升售价19.99元。')[0], 700), 1399);
assert.equal(forTea('柠檬茶0.7L，售价14元。')[0].unit, '700毫升');
for (const text of ['柠檬茶每斤20元。', '柠檬茶500毫升每杯8元。', '柠檬茶700克每杯8元。',
  '柠檬茶500ml装，每升20元。', '柠檬茶700毫升两杯装，每份20元。', '柠檬茶每100mL优惠价2元。'])
  assert.deepEqual(forTea(text), [], text);
assert.equal(forTea('柠檬茶700ml每杯14元，500ml每杯8元。').length, 1);
