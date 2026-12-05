'use strict';
const defaults = {
  endpoint: '', method: 'GET', parameter: 'q', auth: 'bearer', header: 'X-API-Key',
  list: 'items', title: 'name', price: 'price', shop: 'shop', spec: 'spec',
  terms: 'conditions', link: 'url', currency: 'currency', defaultCurrency: 'CNY', scale: 'major',
};
const paths = ['list', 'title', 'price', 'shop', 'spec', 'terms', 'link', 'currency'];
function checked(input) {
  const cfg = {};
  for (const key of Object.keys(defaults)) cfg[key] = String(input[key] ?? defaults[key]).trim();
  let url;
  try { url = new URL(cfg.endpoint); } catch { throw Error('请输入完整的查询接口地址。'); }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    throw Error('接口需使用 HTTPS。本机调试可用 HTTP 回环地址。');
  if (url.username || url.password || url.hash || url.search || url.href.length > 2000)
    throw Error('地址请只填协议、域名和路径。查询参数和密钥在下方单独填写。');
  cfg.endpoint = url.href;
  if (!['GET','POST'].includes(cfg.method) || !['none','bearer','header','query'].includes(cfg.auth))
    throw Error('请选择有效的请求方式和认证方式。');
  if (!/^[A-Za-z_][\w.-]{0,63}$/.test(cfg.parameter)) throw Error('请核对商品关键词参数名。');
  if (cfg.auth === 'query' && (!/^[A-Za-z_][\w.-]{0,63}$/.test(cfg.header) || cfg.header === cfg.parameter))
    throw Error('请填写与商品关键词不同的密钥参数名。');
  if (cfg.auth === 'header' && (!/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(cfg.header) ||
      /^(host|connection|content-.*|transfer-encoding|cookie|origin|proxy-.*|accept.*|upgrade|expect|te|trailer)$/i.test(cfg.header)))
    throw Error('请填写服务商用于密钥的请求头名称。');
  for (const key of paths) {
    if (cfg[key] && (!/^[\p{L}\p{N}_$-]+(?:\.[\p{L}\p{N}_$-]+)*$/u.test(cfg[key]) || cfg[key].length > 160))
      throw Error('字段路径请用点号分隔，不需要加引号或括号。');
  }
  if (!cfg.title || !cfg.price) throw Error('请填写商品名称和报价字段。');
  if (!/^[A-Z]{3}$/.test(cfg.defaultCurrency) || !['major','hundredth'].includes(cfg.scale))
    throw Error('请核对三位币种代码和价格单位。');
  return cfg;
}
function atPath(obj, path) {
  if (!path) return undefined;
  return path.split('.').reduce((value, part) =>
    value != null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, part) ? value[part] : undefined, obj);
}
function extract(raw, cfg) {
  const rows = cfg.list ? atPath(raw, cfg.list) : raw;
  if (!Array.isArray(rows)) throw Error('已收到 JSON，但找不到报价列表。请核对「报价列表路径」。');
  const offers = [];
  let skipped = 0;
  for (const row of rows) {
    const get = key => {
      const value = atPath(row, cfg[key]);
      return ['string', 'number'].includes(typeof value) ? String(value).trim().slice(0, 2000) : '';
    };
    const title = get('title'), amount = get('price'), currency = (get('currency') || cfg.defaultCurrency).toUpperCase();
    if (!title || !/^\d{1,10}(?:\.\d{1,4})?$/.test(amount) || !/^[A-Z]{3}$/.test(currency)) {
      skipped++;
      continue;
    }
    let link = '';
    try {
      const u = new URL(get('link'));
      if (['http:', 'https:'].includes(u.protocol) && !u.username && !u.password) link = u.href;
    } catch {}
    if (offers.length < 40) offers.push({title, price: Number(amount) / (cfg.scale === 'hundredth' ? 100 : 1),
      currency, shop: get('shop'), spec: get('spec'), terms: get('terms'), link});
  }
  if (rows.length && skipped === rows.length) throw Error('收到了报价列表，但没有可读的商品名和数字价格。请核对字段映射及币种。');
  return {offers, total: rows.length, skipped, time: new Date().toISOString()};
}
function publicSettings(config) {
  const fields = Object.fromEntries(Object.keys(defaults).map(k => [k, config[k] ?? defaults[k]]));
  return {...fields, configured: !!config.endpoint, hasKey: !!config.secret};
}
module.exports = function comparisonService({read, write, protect, request}) {
  let saving = Promise.resolve();
  async function save(input) {
    const current = await read(), cfg = checked(input);
    let secret = '';
    if (cfg.auth !== 'none') {
      const key = String(input.key || '').trim();
      if (key && (!/^[\x20-\x7e]+$/.test(key) || key.length > 4096)) throw Error('请核对密钥，避免换行或多余字符。');
      if (key) secret = await protect(key);
      else if (cfg.endpoint === current.endpoint && cfg.auth === current.auth && (cfg.auth === 'bearer' || cfg.header === current.header)) secret = current.secret || '';
      if (!secret) throw Error('请输入这个接口的密钥；服务商未要求密钥时，可选择「无需密钥」。');
    }
    const settings = {...cfg, secret};
    await write(settings);
    return publicSettings(settings);
  }
  return async (action, input = {}) => {
    if (action === 'save') {
      const result = saving.then(() => save(input));
      saving = result.catch(() => {});
      return result;
    }
    const cfg = await read();
    if (action === 'settings') return publicSettings(cfg);
    if (action !== 'search') throw Error('无法识别该比价操作。');
    if (!cfg.endpoint) throw Error('请先接入自己的比价 API。');
    const query = String(input.query || '').trim();
    if (!query || query.length > 120) throw Error('请输入 1 至 120 字的商品名称或规格。');
    const url = new URL(cfg.endpoint);
    const payload = {[cfg.parameter]: query};
    if (cfg.method === 'GET') url.searchParams.set(cfg.parameter, query);
    const reply = await request({url: url.href, body: cfg.method === 'POST' ? JSON.stringify(payload) : null,
      secret: cfg.secret, header: cfg.auth === 'bearer' ? 'Authorization' : cfg.header, auth: cfg.auth});
    if (reply.status < 200 || reply.status >= 300) {
      const guide = {401:'请检查密钥和认证方式。',403:'请检查密钥的商品查询权限。',404:'请检查查询接口路径。',429:'服务商限制了查询频率，请稍后再试。'};
      throw Error('比价接口返回 HTTP ' + reply.status + '。' + (guide[reply.status] || '请检查接口设置或稍后再试。'));
    }
    let data;
    try { data = JSON.parse(reply.raw); } catch { throw Error('接口响应不是有效 JSON，请检查是否填入了商品查询接口。'); }
    return {...extract(data, cfg), query, source: new URL(cfg.endpoint).host};
  };
};
