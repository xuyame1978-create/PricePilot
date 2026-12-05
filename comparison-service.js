'use strict';
const {worthBuy,isDrink,menuSearch} = require('./quote-providers');
const {productSpec} = require('./web/model');
const {searchHaina} = require('./haina');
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
  return {...fields, configured: !!config.endpoint, hasKey: !!config.secret,
    haina:{configured:!!config.haina?.secret,product:!!config.haina?.product,discount:!!config.haina?.discount},
    retail:{appKey:config.retail?.appKey||'',configured:!!config.retail?.secret}};
}
module.exports = function comparisonService({read, write, protect, request, sign}) {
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
    const settings = {...current, ...cfg, secret};
    await write(settings);
    return publicSettings(settings);
  }
  async function saveRetail(input) {
    const current=await read();
    let probe;
    if(input.remove===true)delete current.retail;
    else {
      const appKey=String(input.appKey||'').trim(),key=String(input.key||'').trim();
      if(!/^[!-~]{1,200}$/.test(appKey) || key && !/^[!-~]{1,512}$/.test(key))throw Error('请核对值得买的 App Key 和 App Secret。');
      const secret=key?await protect(key):appKey===current.retail?.appKey && current.retail.secret;
      if(!secret)throw Error('请填写这个 App Key 对应的 App Secret。');
      const retail={appKey,secret};
      if(input.probeQuery!==undefined) {
        const query=String(input.probeQuery).trim();
        if(!query || query.length>120)throw Error('请输入 1 至 120 字的试查商品。');
        probe=await worthBuy(query,retail,request,sign,extract);
      }
      current.retail=retail;
    }
    await write(current);
    return probe?{settings:publicSettings(current),probe}:publicSettings(current);
  }
  async function saveHaina(input) {
    const current=await read();
    if(input.remove===true) {
      const next={...current};
      delete next.haina;
      await write(next);
      return {settings:publicSettings(next)};
    }
    const key=String(input.key||'').trim(), query=String(input.probeQuery||'').trim();
    if(!query || query.length>120)throw Error('请输入 1 至 120 字的试查品名和规格。');
    if(key && !/^[!-~]{1,2048}$/.test(key))throw Error('请核对海纳 API Key，避免空格或换行。');
    if(!key && !current.haina?.secret)throw Error('请输入海纳控制台签发的 API Key。');
    const secret=key?await protect(key):current.haina.secret;
    const probe=await searchHaina(query,{secret,product:input.product===true,discount:input.discount===true},request);
    const next={...current,haina:{secret,product:probe.verified.includes('product'),discount:probe.verified.includes('discount')}};
    await write(next);
    return {settings:publicSettings(next),probe};
  }
  async function handle(action, input = {}) {
    const saves={save,'save-retail':saveRetail,'save-haina':saveHaina};
    if (Object.hasOwn(saves,action)) {
      const result = saving.then(() => saves[action](input));
      saving = result.catch(() => {});
      return result;
    }
    const cfg = await read();
    if (action === 'settings') return publicSettings(cfg);
    if (!['lookup','retail','search','haina'].includes(action)) throw Error('无法识别该比价操作。');
    const query = String(input.query || '').trim();
    if (!query || query.length > 120) throw Error('请输入 1 至 120 字的商品名称或规格。');
    if(action==='retail')return worthBuy(query,cfg.retail,request,sign,extract);
    if(action==='haina')return searchHaina(query,cfg.haina,request);
    if(action==='lookup') {
      const drink=input.channel==='menu' || input.channel!=='retail' && isDrink(productSpec(query));
      const sources=[];
      if(drink)sources.push(['公开饮品菜单',menuSearch(query,request)]);
      else {
        if(cfg.haina?.secret)sources.push(['海纳',searchHaina(query,cfg.haina,request)]);
        if(cfg.retail?.secret)sources.push(['值得买',worthBuy(query,cfg.retail,request,sign,extract)]);
      }
      if(cfg.endpoint)sources.push(['自有接口',handle('search',{query})]);
      const results=await Promise.allSettled(sources.map(s=>s[1]));
      const offers=[],warnings=[],names=[];
      let total=0,skipped=0;
      results.forEach((r,i)=>{
        if(r.status==='rejected'){warnings.push(sources[i][0]+'：'+r.reason.message);return;}
        const g=r.value;
        names.push(g.source); total+=g.total;skipped+=g.skipped;
        if(g.warning)warnings.push(g.warning);
        for(const o of g.offers)offers.push({...o,source:o.source||g.source});
      });
      if(!sources.length)warnings.push('电商比价尚未授权。可在「比价接口」连接海纳、值得买或自有服务。');
      if(!drink && !offers.length && input.publicFallback===true) {
        const spec=productSpec(query),{searchMarket}=require('./market');
        const {referencePrice,usableQuote}=require('./web/model');
        try {
          const web=await searchMarket(query);
          for(const row of web.rows) {
            const price=referencePrice(row,spec.size?.amount);
            if(!usableQuote(row) || !(price>0))continue;
            offers.push({title:row.source,shop:'',price:price/100,currency:'CNY',
              spec:spec.size?spec.size.amount+spec.size.unit:row.unit,link:row.url,source:'公开商品页',
              relation:row.label,terms:row.context});
          }
          names.push('公开商品页检索');total+=offers.length;
          warnings.push('已补查公开商品页，找到 '+offers.length+' 条可核对的报价。');
        } catch(error) {warnings.push('公开报价补查未完成。'+error.message);}
      }
      return {query,source:names.join('、')||'比价查询',time:new Date().toISOString(),total,skipped,offers,warning:warnings.join(' ')};
    }
    if (!cfg.endpoint) throw Error('请先接入自己的比价 API。');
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
  }
  return handle;
};
