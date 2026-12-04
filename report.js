'use strict';
// First isolate the original price clauses. Models may label evidence, but may
// never supply the amount, denominator or calculated price.
const piece = '(?:个|只|件|枚|块|条|杯|份|片|支|瓶|碗|袋|盒|本|双|副|台|套|包|箱|根|把|顶|张|盘|卷|罐|对)';
const { measurement, measureUnits } = require('./web/model');
const measuredUnit = '(?:' + measureUnits + ')(?![a-z])';
const number = '(\\d+(?:\\.\\d{1,2})?)';
const price = number + '\\s*元';
const div = '(?:\\s*(?:[/／]|每|一|1)\\s*)';
function money(s) {
  return Math.round(Number(s) * 100);
}
function quotedUnit(s, unit) {
  // A suffix "/500克" includes a numeric denominator; look for it before "/克".
  let m = s.match(new RegExp(price + '\\s*[/／]\\s*(\\d+(?:\\.\\d+)?)\\s*(' + unit + ')', 'i'));
  if (m) return { cents: money(m[1]), quantity: +m[2], unit: m[3] };
  m = s.match(new RegExp(price + div + '(' + unit + ')', 'i'));
  if (m) return { cents: money(m[1]), quantity: 1, unit: m[2] };
  m = s.match(
    new RegExp(
      '(?:每|单|一)(?:(\\d+(?:\\.\\d+)?)\\s*)?(' +
        unit +
        ')\\s*(?:的)?(?:标价|定价|售价|卖价|单价|价格|卖|售)?\\s*(?:是|为|约|仅|只需|[:：])?\\s*' +
        price,
      'i',
    ),
  );
  if (m) return { cents: money(m[3]), quantity: Number(m[1] || 1), unit: m[2] };
  return null;
}
function classify(clause, context) {
  const s = clause.normalize('NFKC').replace(/\s+/g, ' ');
  if (/半(?:斤|公斤|千克|升|公升)|每(?:两|三|四|五|六|七|八|九|十)(?:个|只|件|斤|公斤|毫升|升)/.test(s))
    return { kind: 'other', label: '计价数量待确认' };
  if (/(?:[-−负]\s*\d|\d+\.\d{3,}\s*元)/.test(s)) return { kind: 'other', label: '金额待核对' };
  if ((s.match(/\d+(?:\.\d+)?\s*元/g) || []).length > 1)
    return { kind: 'other', label: '同一句含多个价位，请核对' };
  if (/港元|港币|美元|美金|日元|欧元|台币|HK\$|USD|€|\$/i.test(context))
    return { kind: 'other', label: '其他币种' };
  if (/(?:\d+(?:\.\d+)?\s*元?\s*[-~～至到]\s*\d+)|(?:元起|元以上|元以下)/.test(s))
    return { kind: 'other', label: '区间或起步价' };
  if (/优惠|满减|券后|折后|团购|会员|买.{0,5}送|套餐|特价|促销|第二件|限时/.test(context))
    return { kind: 'other', label: '优惠或套餐' };
  if (/顾客|小票|成交|实付|实收|花(?:了|约|费|\\s*\\d)|买到|称了|到手共有/.test(context))
    return { kind: 'other', label: '购买记录' };
  if (
    /成本|利润|营业额|流水|租金|批发|进货|毛利|运费|配送费|预计|拟售|计划|假设|建议|可能|尚未|并非|不是|不再|原价|曾售|不到|不足|低于|高于|超过|涨价|涨了|涨幅|降了|差价|降幅|便宜了|补贴/.test(
      s,
    )
  )
    return { kind: 'other', label: '非明确零售报价' };
  let m = s.match(
    new RegExp(price + '\\s*(?:[买装]|到手|可买|一份)?\\s*(约|大约)?\\s*(\\d+)\\s*(' + piece + ')'),
  );
  if (m && +m[3] > 1)
    return {
      kind: 'pack',
      label: '整份报价',
      cents: money(m[1]),
      quantity: +m[3],
      unit: m[4],
      approx: !!m[2],
    };
  m = s.match(
    new RegExp('(\\d+)\\s*(' + piece + ')\\s*(?:装|一份|一袋|一盒)\\s*(?:售价|售|卖|约)?\\s*' + price),
  );
  if (m && +m[1] > 1)
    return { kind: 'pack', label: '整份报价', cents: money(m[3]), quantity: +m[1], unit: m[2] };
  const rate = quotedUnit(s, measuredUnit);
  if (rate && rate.quantity > 0) {
    const size = measurement(rate.quantity, rate.unit);
    return size.kind === 'volume' ? { ...rate, kind: 'volume', label: '按容量报价', milliliters: size.amount } :
      { ...rate, kind: 'weight', label: '称重报价', grams: size.amount };
  }
  const p = quotedUnit(s, piece);
  if (p && p.quantity === 1) return { ...p, kind: 'piece', label: '按件报价' };
  const labelled = /(?:在售价|零售价|售价|标价)\s*[:：为是]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元$/.exec(s);
  if (labelled && new RegExp('\\d\\s*' + measuredUnit, 'i').test(context.normalize('NFKC')))
    return { kind: 'piece', unit: '份', cents: money(labelled[1]), label: '规格零售报价' };
  return { kind: 'other', label: '计价单位待确认' };
}
function breadNames(text) {
  return [
    ...new Set(
      text.match(
        /(?:蜂蜜(?:脆底)?小面包|(?:迷你|原味|黄油|夹馅|火腿芝士)?可颂|盐面包|(?:牛奶|南瓜橙皮|椰香牛奶)?吐司|牛角包|贝果|法棍|(?:全麦|奶香|巧克力|原味)面包)/g,
      ) || [],
    ),
  ];
}
function readReport(text, target = '') {
  function namedProduct(part) {
    const names = breadNames(part);
    if (target && part.includes(target)) names.push(target);
    const distinct = [...new Set(names)].filter(
      (name) => !names.some((other) => other !== name && other.includes(name)),
    );
    return distinct.length === 1 ? distinct[0] : '';
  }
  const rows = [];
  const nonRmbContext = /港元|港币|美元|美金|日元|欧元|台币|香港|澳门|台湾|HK\$|USD|€|\$/i.test(text);
  for (const sentence of text
    .split(/[。！!？?；;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    let subject = '';
    for (const clause of sentence
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const named = namedProduct(clause);
      if (named) subject = named;
      if (!/\d/.test(clause) || !/元|港币|美元|HK\$/i.test(clause)) continue;
      // A price-only follow-up may refer to the previous subject in this sentence.
      const follows = /^(?:每|单买|按|也可|可称重|售价|挂牌|零售价|标价|价格|\d)/.test(clause);
      const product = named || (follows ? subject : '');
      if (!product) subject = '';
      const item =
        nonRmbContext && !/人民币|RMB|CNY/i.test(sentence)
          ? { kind: 'other', label: '含外币，人民币口径待确认' }
          : classify(clause, sentence);
      rows.push({ quote: clause, context: sentence, product, ...item });
    }
  }
  if (rows.length > 80) throw Error('请选取同一商圈或商品的相关段落，每次最多分析 80 条报价。');
  return rows;
}
function grounded(value, original) {
  return typeof value === 'string' && value.trim() && value.length <= 120 && original.includes(value.trim())
    ? value.trim()
    : '';
}
function applyLabels(rows, labels, text) {
  const annotations = Array.isArray(labels?.rows) ? labels.rows : [];
  return rows.map((r, i) => {
    const a = annotations.find((x) => x && x.index === i);
    if (!a) return r;
    const named = grounded(a.product, text);
    const product = r.product && !named.includes(r.product) ? r.product : named;
    const area = grounded(a.area, text);
    const date = grounded(a.date, text);
    if (a.exclude === true && ['piece', 'weight', 'volume'].includes(r.kind))
      return {
        ...r,
        product: product || r.product,
        area,
        date,
        needsConfirmation: true,
        label: '零售口径待确认',
      };
    return { ...r, product: product || r.product, area, date };
  });
}
module.exports = { readReport, applyLabels };
