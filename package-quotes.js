'use strict';
const { gramsOf } = require('./web/model');
const { readReport } = require('./report');

function weights(text) {
  return [...text.normalize('NFKC').matchAll(/(\d+(?:\.\d+)?)\s*(公斤|千克|克|斤|kg|g)(?![a-z])/gi)]
    .map(m => gramsOf(m[1], m[2]));
}
function isSingleSize(text, grams) {
  const sizes = weights(text);
  return sizes.includes(grams) && sizes.every(n => n === grams) &&
    !/约\s*\d|\d\s*[-~～至到]\s*\d|\d\s*(?:克|g)\s*起/i.test(text);
}
function multiPack(text) {
  const normalized = text.normalize('NFKC');
  return /[×x*]\s*(?:[2-9]\d*|1\d+)(?![\d.])|(?:^|[^\d.])(?:[2-9]\d*|1\d+)\s*[×x*]\s*\d|(?:[2-9]\d*|1\d+|双|[两二三四五六七八九十])\s*(?:只|袋|盒|包(?!邮)|瓶|件)|礼盒|组合装|套装|买.{0,4}送/i.test(normalized);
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
    if (r.product !== spec.name || !comparableItem(r.context, spec.name)) return false;
    if (r.kind === 'weight') {
      // Ignore the rate denominator when checking whether the sentence identifies another SKU.
      const identity = r.context.replace(/(?:元\s*[/／]|每)\s*\d+(?:\.\d+)?\s*(?:公斤|千克|克|斤|kg|g)/gi, '');
      return weights(identity).every(n => n === spec.grams);
    }
    if (r.kind !== 'piece' || ['箱', '套'].includes(r.unit)) return false;
    if (weights(r.quote).length) return isSingleSize(r.quote, spec.grams);
    const amounts = r.context.match(/\d+(?:\.\d+)?\s*元/g) || [];
    return amounts.length === 1 && isSingleSize(r.context, spec.grams);
  }).map(r => ({ ...r, product: spec.query, unit: r.kind === 'piece' ? spec.grams + '克' : r.unit }));
}

// Accept only an entire labelled retail field. A promotional field may precede
// the regular field on the same line; its amount never enters the calculation.
function sellingPrice(line, domestic) {
  const amount = '(?:[￥¥]\\s*)?(\\d+(?:\\.\\d{1,2})?)\\s*元?';
  const label = '(?:在售价|门店售价|零售价|销售价|本店价|售价)';
  const s = line.normalize('NFKC').replace(/^\s*[-*:：]\s*/, '').trim();
  const direct = new RegExp('^' + label + '\\s*[:：]?\\s*' + amount + '(?:\\s*/\\s*(?:袋|包|盒|瓶|只|份|件))?$').exec(s);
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
  const fields = lines.filter(s => /^(?:[-*:：]\s*)?(?:规格|净重|净含量|单份重量)\s*[:：]/.test(s));
  const identity = [title, ...fields].join(' · ');
  const rows = [];
  if (named(title) && comparableItem(identity, spec.name) && !excluded.test(title) &&
      isSingleSize(identity, spec.grams) && !multiPack(main) && !/起批|仅供批发|仅限会员|会员专享|人均消费|美元|港币|港元|日元|台币|USD|HKD|JPY/i.test(main) &&
      weights(main).every(n => n === spec.grams)) {
    const domestic = /淘宝|天猫|京东|人民币|CNY/i.test(main);
    const prices = lines.map(line => ({ line, cents: sellingPrice(line, domestic) })).filter(p => p.cents);
    if (prices.length && new Set(prices.map(p => p.cents)).size === 1) {
      const { line, cents } = prices[0];
      rows.push({ kind: 'piece', cents, unit: spec.grams + '克', product: spec.query,
        context: identity + ' · ' + line, quote: line, label: '同规格商品页在售价' });
    }
  }
  for (const line of lines.filter(named)) {
    if (excluded.test(line) || !comparableItem(line, spec.name)) continue;
    const prices = scopedRows(readReport(line, spec.name), spec);
    rows.push(...prices);
  }
  return rows.map(r => ({ ...r, source: title, url: doc.url, published: doc.published }));
}
module.exports = { packageQuotes, scopedRows };
