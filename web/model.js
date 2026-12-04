'use strict';
const PP = (() => {
  function money(value, label = '金额', max = 1000000) {
    const s = String(value).trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(s) || Number(s) > max)
      throw Error(`${label}须为 0 至 ${max} 元，最多两位小数。`);
    const [yuan, fraction = ''] = s.split('.');
    return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
  }
  function quantity(value, allowZero = true) {
    if (!/^\d+$/.test(String(value)) || +value > 100000 || (!allowZero && +value === 0))
      throw Error(`件数须为 ${allowZero ? 0 : 1} 至 100000 的整数。`);
    return Number(value);
  }
  function dateCheck(value) {
    const dt = new Date(value + 'T12:00:00Z');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(+dt) ||
      dt.toISOString().slice(0, 10) !== value
    )
      throw Error('请输入有效的营业日期。');
    return value;
  }
  const cash = (cents) => (cents / 100).toFixed(2);
  const compact = (cents) => cash(cents).replace(/\.00$/, '');
  function gramsOf(amount, unit) {
    const factor = { g: 1, 克: 1, kg: 1000, 公斤: 1000, 千克: 1000, 斤: 500 }[unit.toLowerCase()];
    return Math.round(Number(amount) * factor * 100) / 100;
  }
  function productSpec(value, weight = '') {
    const input = String(value || '').normalize('NFKC').trim();
    const match = /[\s,;(]*(?:(?:然后)?(?:单份重量|净含量|净重|规格|重量)\s*(?:为|是|:)?\s*)?(\d+(?:\.\d+)?)\s*(公斤|千克|克|斤|kg|g)\s*(?:装|\/袋|\/份)?\)?$/i.exec(input);
    const extra = String(weight).normalize('NFKC').trim();
    const explicit = /^(\d+(?:\.\d+)?)\s*(公斤|千克|克|斤|kg|g)?$/i.exec(extra);
    if (extra && !explicit) throw Error('请填写单份重量，例如 500克、500g 或 0.5公斤。');
    const embedded = match ? gramsOf(match[1], match[2]) : null;
    const grams = explicit ? gramsOf(explicit[1], explicit[2] || '克') : embedded;
    if (grams !== null && (grams <= 0 || grams > 1000000)) throw Error('单份重量须大于零且不超过 1000 公斤。');
    if (embedded !== null && embedded !== grams) throw Error('品名和规格栏里的重量不同，请核对单份重量。');
    const name = (match ? input.slice(0, match.index) : input).trim();
    if (!name) throw Error('请填写产品名称。');
    const query = grams === null ? name : name + ' ' + grams + '克';
    if (query.length > 120) throw Error('产品名称和规格合计最多 120 字。');
    return { name, grams, query };
  }
  function productMatch(row, product) {
    const normalize = (text) =>
      String(text || '')
        .normalize('NFKC')
        .replace(/\s+/g, '')
        .toLowerCase();
    const target = normalize(product),
      found = normalize(row.product),
      quote = normalize(row.quote);
    if (!target) return 'different';
    if (found) {
      if (target === found) return 'exact';
      return target.includes(found) || found.includes(target) ? 'confirm' : 'different';
    }
    if (quote.includes(target)) return 'exact';
    if (
      normalize(row.context).includes(target) ||
      /^(?:挂牌价|零售价|售价|单价|标价|每|按|称重|单买|\d)/.test(quote)
    )
      return 'confirm';
    return 'different';
  }
  function usableQuote(r) {
    return (
      (r.kind === 'piece' || (r.kind === 'weight' && Number.isFinite(r.grams) && r.grams > 0)) &&
      Number.isSafeInteger(r.cents) &&
      r.cents > 0 &&
      r.cents <= 100000000
    );
  }
  function recommendQuote(result, product) {
    const choices = result.rows
      .map((r, i) => ({ r, i, match: productMatch(r, product) }))
      .filter(({ r, match }) => usableQuote(r) && match !== 'different');
    const selected = choices.find(o => o.i === result.decision?.index);
    if (selected) {
      return {
        index: selected.i,
        confirm: selected.r.needsConfirmation || selected.match !== 'exact',
        reason: '模型从公开报价中选中了这条原文。',
      };
    }
    const exact = choices.filter(o => o.match === 'exact' && !o.r.needsConfirmation);
    const first = exact.find(o => o.r.kind === 'piece') || exact[0];
    if (!first) {
      const candidate = choices.find(o => o.r.product || o.r.context?.includes(product));
      return candidate ? { index: candidate.i, confirm: true, reason: '这条原文的品名或销售规格还需核对。' } : null;
    }
    const confirm = !!result.decision; // The model explicitly requested a spec check.
    if (!result.online && first.r.kind === 'piece') {
      const spec = r => JSON.stringify([
        r.unit, r.area || '', r.date || '',
        r.quote.match(/\d+(?:\.\d+)?\s*(?:公斤|千克|毫升|克|kg|ml|g)/gi) || [],
      ]);
      const group = exact.filter(o => o.r.kind === 'piece' && spec(o.r) === spec(first.r));
      const byPrice = [...new Map(group.map(o => [o.r.cents, o])).values()].sort((a, b) => a.r.cents - b.r.cents);
      if (byPrice.length > 1) return {
        index: byPrice[Math.floor((byPrice.length - 1) / 2)].i,
        confirm,
        reason: '采用同品、同计价口径的中间一档原文报价，偶数档取较低一档。',
      };
    }
    return { index: first.i, confirm, reason: first.r.kind === 'piece' ? '采用与品名匹配、销售单位明确的一条零售报价。' : '按原文称重报价换算本店单件价格。' };
  }
  function trial(p) {
    const unit = p.prices.map((price) => price - p.cost);
    const i = p.base,
      j = 1 - i,
      target = p.qty * unit[i];
    const needed = target <= 0 ? 0 : unit[j] > 0 ? Math.ceil(target / unit[j]) : null;
    return { unit, target, needed, total: needed === null ? null : needed * unit[j] };
  }
  function csvRows(text) {
    const rows = [];
    let row = [],
      field = '',
      quoted = false,
      closed = false;
    function finishRow() {
      row.push(field);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      field = '';
      closed = false;
    }
    const s = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') {
          field += '"';
          i++;
        } else if (c === '"') {
          quoted = false;
          closed = true;
        } else field += c;
      } else if (c === ',') {
        row.push(field);
        field = '';
        closed = false;
      } else if (c === '\n' || c === '\r') {
        finishRow();
        if (c === '\r' && s[i + 1] === '\n') i++;
      } else if (c === '"' && !field && !closed) quoted = true;
      else if (closed || c === '"') throw Error('CSV 的引号格式有误。');
      else field += c;
    }
    if (quoted) throw Error('CSV 引号未闭合。');
    finishRow();
    return rows;
  }
  function salesCsv(text, product) {
    const [header, ...rows] = csvRows(text);
    if (header?.includes('listed_price')) throw Error('这是挂牌观察表，只能说明开价。请使用门店收银汇总表。');
    const keys =
      'source_name,collected_at,store_id,business_date,product_id,product_name,currency,unit_list_price,units_sold,discount_total,refund_total,net_item_revenue,variable_cost_total,is_simulated'.split(
        ',',
      );
    if (!header || new Set(header).size !== header.length || !keys.every((k) => header.includes(k)))
      throw Error('收银表缺少字段或表头重复。请参考 store_sales.csv 的表头。');
    if (!rows.length) throw Error('表内没有销售记录。');
    const result = new Map();
    rows.forEach((row, index) => {
      try {
        if (row.length !== header.length) throw Error('列数与表头不符。');
        const r = Object.fromEntries(header.map((h, i) => [h, row[i].trim()]));
        if (keys.some((k) => r[k] === '')) throw Error('必填字段为空，未知值请先核实。');
        if (r.product_name !== product)
          throw Error(`商品“${r.product_name}”与当前商品不符。请按商品拆表后导入。`);
        if (r.currency !== 'CNY') throw Error('目前仅支持人民币 CNY。');
        const date = dateCheck(r.business_date);
        if (!/(Z|[+-]\d\d:\d\d)$/.test(r.collected_at) || !Number.isFinite(Date.parse(r.collected_at)))
          throw Error('采集时间须包含时区。');
        if (!/^(?:true|false)$/.test(r.is_simulated)) throw Error('模拟标记须为 true 或 false。');
        if (r.is_simulated === 'true') throw Error('此行标记为模拟记录，请仅导入实际成交数据。');
        const list = money(r.unit_list_price),
          units = quantity(r.units_sold);
        const discount = money(r.discount_total, '优惠', 1e11),
          refund = money(r.refund_total, '退款', 1e11);
        const net = money(r.net_item_revenue, '净销售额', 1e11),
          cost = money(r.variable_cost_total, '变动成本', 1e11);
        if (list * units - discount - refund !== net)
          throw Error('标价 × 件数 − 优惠 − 退款与净销售额不符。');
        const id = JSON.stringify([false, r.store_id, date, r.product_id, r.currency, list]);
        if (result.has(id)) throw Error('表内有重复汇总项，请保留一个版本。');
        result.set(id, {
          id,
          kind: 'csv',
          demo: false,
          date,
          store: r.store_id,
          sku: r.product_id,
          list,
          units,
          discount,
          refund,
          net,
          cost,
          source: r.source_name,
          collected: r.collected_at,
        });
      } catch (e) {
        throw Error(`第 ${index + 2} 行：${e.message}`);
      }
    });
    return [...result.values()];
  }
  return { money, quantity, dateCheck, cash, compact, productSpec, gramsOf, productMatch, recommendQuote, trial, salesCsv };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PP;
