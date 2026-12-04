'use strict';
const { measurement, measureUnits } = require('./web/model');
const { readReport } = require('./report');

const quantities = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(' + measureUnits + ')(?![a-z])', 'gi');
const rateDenominator = new RegExp('(?:元\\s*(?:[/／]|每|一)|每|单|一)\\s*\\d+(?:\\.\\d+)?\\s*(?:' + measureUnits + ')(?![a-z])', 'gi');
function sizesIn(text) {
  return [...text.normalize('NFKC').matchAll(quantities)].map(m => measurement(m[1], m[2]));
}
function matchesSize(values, size) {
  return values.every(value => value.unit === size.unit && value.amount === size.amount);
}
function isSingleSize(text, size) {
  const sizes = sizesIn(text);
  return sizes.length > 0 && matchesSize(sizes, size) &&
    !/约\s*\d|\d\s*[-~～至到]\s*\d|\d\s*(?:公斤|千克|斤|克|毫升|公升|升|kg|ml|g|l)\s*起/i.test(text);
}
function multiPack(text) {
  const normalized = text.normalize('NFKC');
  return /[×x*]\s*(?:[2-9]\d*|1\d+)(?![\d.])|(?:^|[^\d.])(?:[2-9]\d*|1\d+)\s*[×x*]\s*\d|(?:[2-9]\d*|1\d+|双|[两二三四五六七八九十])\s*(?:只|袋|盒|包(?!邮)|瓶|杯|罐|件)|礼盒|组合装|套装|买.{0,4}送/i.test(normalized);
}
function textForMatch(s) {
  return s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}
function comparableItem(text, name) {
  return !multiPack(text) && !['鸡胗','鸡架','鸡爪','鸡腿','鸡翅','鸡皮','鸡脖','鸡肝','调料','卤料','模具','保护套','配件']
    .some(part => text.includes(part) && !name.includes(part));
}
function scopedRows(rows, spec) {
  return rows.filter(r => {
    if (!comparableItem(r.context, spec.name)) return false;
    if (r.product !== spec.name) {
      const named = r.product?.normalize('NFKC') || '';
      if (!isSingleSize(named, spec.size) ||
          textForMatch(named.replace(quantities, '').replace(/[（）()]/g, '')) !== textForMatch(spec.name)) return false;
    }
    if (r.kind === 'weight' || r.kind === 'volume') {
      if (r.kind !== spec.size.kind) return false;
      // Ignore the rate denominator when checking whether the sentence identifies another SKU.
      const identity = r.context.normalize('NFKC').replace(rateDenominator, '');
      return matchesSize(sizesIn(identity), spec.size);
    }
    if (r.kind !== 'piece' || ['箱', '套'].includes(r.unit)) return false;
    if (sizesIn(r.quote).length) return isSingleSize(r.quote, spec.size);
    const amounts = r.context.match(/\d+(?:\.\d+)?\s*元/g) || [];
    return amounts.length === 1 && isSingleSize(r.context, spec.size);
  }).map(r => ({ ...r, product: spec.query, unit: r.kind === 'piece' ? spec.size.amount + spec.size.unit : r.unit }));
}

// Accept only an entire labelled retail field. A promotional field may precede
// the regular field on the same line; its amount never enters the calculation.
function sellingPrice(line, domestic) {
  const amount = '(?:[￥¥]\\s*)?(\\d+(?:\\.\\d{1,2})?)\\s*元?';
  const label = '(?:在售价|门店售价|零售价|销售价|本店价|售价)';
  const s = line.normalize('NFKC').replace(/^\s*[-*:：]\s*/, '').trim();
  const direct = new RegExp('^' + label + '\\s*[:：]?\\s*' + amount + '(?:\\s*/\\s*(?:袋|包|盒|瓶|杯|罐|只|份|件))?$').exec(s);
  const suffix = /^(?:(?:[¥￥]\s*)?\d+(?:\.\d{1,2})?\s*元?\s*(?:优惠价|券后价|折后价)\s*)?(?:[¥￥]\s*)?(\d+(?:\.\d{1,2})?)\s*元?\s*(?:在售价|零售价)$/.exec(s);
  const match = direct || suffix;
  if (!match || (!domestic && !/[¥￥元]/.test(s))) return null;
  const cents = Math.round(Number(match[1]) * 100);
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 100000000 ? cents : null;
}
function packageQuotes(doc, spec) {
  const main = doc.body.split(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:看了又看|猜你喜欢|相关推荐|推荐商品|相关商品|其他商品|其他款式|搭配推荐)/m)[0];
  const lines = main.split(/[\n。；;]/).map(s => s.trim()).filter(s => s && s.length <= 600);
  const title = doc.source;
  const named = s => textForMatch(s).includes(textForMatch(spec.name));
  const excluded = /排行榜|合集|大全|批发|优惠券|价格表|选购|对比|教程|食谱/;
  const fields = lines.filter(s => /^(?:[-*:：]\s*)?(?:规格|净重|净含量|单份重量|单份容量|容量|体积)\s*[:：]/.test(s));
  const identity = [title, ...fields].join(' · ');
  const rows = [];
  if (named(title) && comparableItem(identity, spec.name) && !excluded.test(title) &&
      isSingleSize(identity, spec.size) && !multiPack(main) && !/起批|仅供批发|仅限会员|会员专享|人均消费|美元|港币|港元|日元|台币|USD|HKD|JPY/i.test(main) &&
      matchesSize(sizesIn(main.normalize('NFKC').replace(rateDenominator, '')), spec.size)) {
    const domestic = /淘宝|天猫|京东|人民币|CNY/i.test(main);
    const prices = lines.map(line => ({ line, cents: sellingPrice(line, domestic) })).filter(p => p.cents);
    if (prices.length && new Set(prices.map(p => p.cents)).size === 1) {
      const { line, cents } = prices[0];
      rows.push({ kind: 'piece', cents, unit: spec.size.amount + spec.size.unit, product: spec.query,
        context: identity + ' · ' + line, quote: line, label: '同规格商品页在售价' });
    }
    if (!prices.length) {
      const fields = lines.filter(s => /^(?:零售价|在售价|售价|单价)\s*[:：]/.test(s));
      if (fields.length === 1) {
        const line = fields[0], rate = readReport(line)[0];
        if (rate?.kind === spec.size.kind)
          rows.push(...scopedRows([{ ...rate, product: spec.name, context: identity + ' · ' + line }], spec));
      }
    }
  }
  for (const line of lines.filter(named)) {
    if (excluded.test(line) || !comparableItem(line, spec.name)) continue;
    if (named(title) && (!matchesSize(sizesIn(identity), spec.size) || !comparableItem(identity, spec.name))) continue;
    const prices = scopedRows(readReport(line, spec.name), spec);
    rows.push(...prices);
  }
  return rows.map(r => ({ ...r, source: title, url: doc.url, published: doc.published }));
}
module.exports = { packageQuotes, scopedRows };
