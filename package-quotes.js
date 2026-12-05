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
  const normalized = text.normalize('NFKC').replace(/(?:库存(?:量)?|已售|销量)\s*[:|]?\s*\d+(?:\.\d+)?\s*(?:件|盒|袋|包|瓶|罐|杯|只)/g,'');
  return /[×x*]\s*(?:[2-9]\d*|1\d+)(?![\d.])|(?:^|[^\d.])(?:[2-9]\d*|1\d+)\s*[×x*]\s*\d|(?:[2-9]\d*|1\d+|双|[两二三四五六七八九十])\s*(?:只|袋|盒|包(?!邮)|瓶|杯|罐|件)|礼盒|组合装|套装|买.{0,4}送/i.test(normalized);
}
function textForMatch(s) {
  return s.normalize('NFKC').replace(/\([a-z][a-z .-]*\)/gi,'').replace(/经典(?=原味)/g,'').replace(/\s+/g, '').toLowerCase();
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
  const label = '(?:在售价|门店售价|本店售价|零售价|销售价|本店价|售价|价格)';
  const s = line.normalize('NFKC').replace(/^\s*[-*]\s*/, '').trim()
    .replace(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/,'$1: $2')
    .replace(/\s+会员(?:价)?\s*:\s*[¥￥]?\s*\d+(?:\.\d{1,2})?\s*元?$/,'').trim();
  const direct = new RegExp('^' + label + '\\s*[:：]?\\s*' + amount + '(?:\\s*/\\s*(?:袋|包|盒|瓶|杯|罐|只|份|件))?$').exec(s);
  const suffix = /^(?:(?:[¥￥]\s*)?\d+(?:\.\d{1,2})?\s*元?\s*(?:优惠价|券后价|折后价)\s*)?(?:[¥￥]\s*)?(\d+(?:\.\d{1,2})?)\s*元?\s*(?:在售价|零售价)$/.exec(s);
  const match = direct || suffix;
  if (!match || (!domestic && !/[¥￥元]/.test(s))) return null;
  const cents = Math.round(Number(match[1]) * 100);
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 100000000 ? cents : null;
}
function productSection(body) {
  return body.split(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:看了又看|猜你喜欢|相关推荐|推荐商品|相关商品|其他商品|其他款式|搭配推荐|用户评论|商品百科)/m)[0];
}
const unavailable=/已(?:经)?(?:过期|售罄|下架|停售|结束)|不再销售|库存[：:\s|]*0(?:\D|$)|(?:^|\n)\s*过期/;
function paidShipping(main) {
  return main.split('\n').map(s=>s.trim()).find(s=>{
    if(s.length>350 || !/^(?:[|*-]\s*)?(?:运费|配送费|邮费)(?:\s*[:：|]|\s*另)/.test(s))return false;
    return /另(?:计|收|付)|到付|不包邮|满.{1,12}包邮/.test(s) ||
      [...s.matchAll(/\d+(?:\.\d+)?/g)].some(n=>Number(n[0])>0);
  });
}
function titledItem(title,spec) {
  if (!textForMatch(title).includes(textForMatch(spec.name)) || !comparableItem(title,spec.name)) return false;
  return !['草莓','抹茶','柠檬','巧克力味','无糖','0糖','迷你','混合口味','多口味'].some(term=>title.includes(term) && !spec.name.includes(term));
}
// Keep deal terms as a separate piece of evidence, never as a single-pack retail rate.
function packageCondition(doc,spec) {
  const main=productSection(doc.body);
  if(!titledItem(doc.source,spec) || !isSingleSize(doc.source,spec.size) || /排行榜|合集|批发|多款可选/.test(doc.source))return null;
  const shipping=paidShipping(main);
  if(shipping){
    const lines=main.split('\n').map(s=>s.trim());
    const prices=lines.map(line=>({line,cents:sellingPrice(line,/淘宝|天猫|京东|人民币|CNY/i.test(main))})).filter(p=>p.cents);
    if(prices.length && new Set(prices.map(p=>p.cents)).size===1)
      return {source:doc.source,url:doc.url,published:doc.published,quote:prices[0].line+' · '+shipping,label:'运费或自提条件另计'};
  }
  const line=main.split(/[\n。]/).map(s=>s.trim()).find(s=>s.length<=350 &&
    /(?:活动售价|活动价格|券前价|日常售价|单件售价)\s*[:：]?\s*[¥￥]?\d+(?:\.\d+)?\s*元/.test(s) &&
    /领券|优惠券|用券|满.{1,12}减|会员|下单.{0,5}[2-9]件/.test(s) && /(?:实付|到手|券后).{0,8}\d+(?:\.\d+)?\s*元/.test(s));
  if(!line)return null;
  return {source:doc.source,url:doc.url,published:doc.published,quote:line,label:unavailable.test(main)?'已过期或停售的活动记录':'活动记录，时效和资格待核'};
}
function packageQuotes(doc, spec) {
  const main = productSection(doc.body);
  if(unavailable.test(doc.body) || paidShipping(main) || /活动售价|券前价|满.{0,10}减.{0,10}券|需用券/.test(main) && !/在售价|本店售价|日常售价|零售价/.test(main))return [];
  const lines = main.split(/[\n。；;]/).map(s => s.trim()).filter(s => s && s.length <= 600);
  const title = doc.source;
  const named = s => textForMatch(s).includes(textForMatch(spec.name));
  const excluded = /排行榜|合集|大全|批发|优惠券|价格表|选购|对比|教程|食谱/;
  const fields = lines.filter(s => /^(?:[-*:：]\s*)?(?:规格|净重|净含量|单份重量|单份容量|容量|体积|盒|袋|瓶|包)\s*[:：]/.test(s));
  const identity = [title, ...fields].join(' · ');
  const rows = [];
  const shipping=lines.find(s=>/^(?:[|*-]\s*)?运费\s*[:：|]/.test(s));
  const sizesText=main.normalize('NFKC').replace(/(?:商品重量|毛重)\s*:\s*0\s*(?:克|g)(?![a-z])/gi,'').replace(rateDenominator,'');
  if (titledItem(title,spec) && comparableItem(identity, spec.name) && !excluded.test(title) &&
      isSingleSize(identity, spec.size) && !multiPack(main) && !/起批|仅供批发|仅限会员|会员专享|人均消费|美元|港币|港元|日元|台币|USD|HKD|JPY/i.test(main) &&
      matchesSize(sizesIn(sizesText), spec.size)) {
    const domestic = /淘宝|天猫|京东|人民币|CNY/i.test(main);
    const prices = lines.map(line => ({ line, cents: sellingPrice(line, domestic) })).filter(p => p.cents);
    if (prices.length && new Set(prices.map(p => p.cents)).size === 1) {
      const { line, cents } = prices[0];
      rows.push({ kind: 'piece', cents, unit: spec.size.amount + spec.size.unit, product: spec.query,
        context: [identity,line,shipping].filter(Boolean).join(' · '), quote: line, label: '同规格商品页标价' });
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
    if (named(title) && (!titledItem(title,spec) || !matchesSize(sizesIn(identity), spec.size) || !comparableItem(identity, spec.name))) continue;
    const prices = scopedRows(readReport(line, spec.name), spec);
    rows.push(...prices);
  }
  return rows.map(r => ({ ...r, source: title, url: doc.url, published: doc.published }));
}
module.exports = { packageQuotes, packageCondition, scopedRows };
