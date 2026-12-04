'use strict';
const PP = (() => {
  const example = '我的帆布笔袋每件成本 13.30 元，想比较 19 元和 29 元';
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
  function extract(raw) {
    const s = raw.normalize('NFKC').trim();
    const costMatch =
      /(?:单件变动成本|单位成本|成本)(?:为|是|价)?\s*[:：¥￥]?\s*(\d+(?:\.\d{1,2})?)(?![\d.])/.exec(s);
    const head = costMatch ? s.slice(0, costMatch.index) : s.split(/[,，。;；]/)[0];
    const name = head
      .replace(/^(?:我的|这款|这件|这个|我想给|我想为|给)/, '')
      .replace(/(?:[,，\s]*(?:每件|单件|每个|每只|的))?[,，\s]*$/, '')
      .trim();
    const tail = costMatch ? s.slice(costMatch.index + costMatch[0].length) : s;
    const pair =
      /(?:比较|售价|定价|卖|试价|价格)\s*[:：为]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*(?:元|块钱|块)?\s*(?:还是|或者|或|和|与|、|\/|对比|跟)\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)(?![\d.])/.exec(
        tail,
      );
    return { name, cost: costMatch?.[1] || '', a: pair?.[1] || '', b: pair?.[2] || '' };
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
    if (header?.includes('listed_price'))
      throw Error('这是挂牌观察表，只能说明开价。请使用门店收银汇总表。');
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
        const demo = r.is_simulated === 'true',
          list = money(r.unit_list_price),
          units = quantity(r.units_sold);
        const discount = money(r.discount_total, '优惠', 1e11),
          refund = money(r.refund_total, '退款', 1e11);
        const net = money(r.net_item_revenue, '净销售额', 1e11),
          cost = money(r.variable_cost_total, '变动成本', 1e11);
        if (list * units - discount - refund !== net)
          throw Error('标价 × 件数 − 优惠 − 退款与净销售额不符。');
        const id = JSON.stringify([demo, r.store_id, date, r.product_id, r.currency, list]);
        if (result.has(id)) throw Error('表内有重复汇总项，请保留一个版本。');
        result.set(id, {
          id,
          kind: 'csv',
          demo,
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
  return { example, money, quantity, dateCheck, cash, compact, extract, trial, salesCsv };
})();
