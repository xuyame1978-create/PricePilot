'use strict';
const https = require('https');
const { readReport } = require('./report');

const endpoint = 'https://mcp.exa.ai/mcp';
const method = '公开网页检索 · Exa';
const unavailable = '暂时无法连接报价搜索服务，请稍后重试，也可以使用自己的报价资料。';
const limited = '报价搜索服务当前已限流，请稍后再试。';
function rpc(body, session = '', version = '') {
  const bytes = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
  return new Promise((resolve, reject) => {
    const req = https.request(
      endpoint,
      {
        method: body ? 'POST' : 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Content-Length': bytes.length,
          ...(session && { 'Mcp-Session-Id': session }),
          ...(version && { 'MCP-Protocol-Version': version }),
        },
      },
      (res) => {
        const chunks = [];
        let length = 0;
        res.on('error', reject);
        res.on('data', (b) => {
          length += b.length;
          if (length > 2 * 1024 * 1024) req.destroy(Error(unavailable));
          else chunks.push(b);
        });
        res.on('end', () => {
          try {
            if (res.statusCode === 429) throw Error(limited);
            if (res.statusCode < 200 || res.statusCode >= 300) throw Error(unavailable);
            if (!body?.id) return resolve({});
            const raw = Buffer.concat(chunks).toString('utf8');
            const lines = (res.headers['content-type'] || '').includes('text/event-stream')
              ? raw
                  .split(/\r?\n/)
                  .filter((l) => l.startsWith('data:'))
                  .map((l) => l.slice(5).trim())
              : [raw];
            const msg = lines.map((l) => JSON.parse(l)).find((m) => m.id === body.id);
            if (!msg || msg.error || msg.result?.isError) {
              if (/429|rate.limit|quota/i.test(JSON.stringify(msg || ''))) throw Error(limited);
              throw Error(unavailable);
            }
            resolve({ result: msg.result, session: res.headers['mcp-session-id'] || '' });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    const deadline = setTimeout(() => req.destroy(Error(unavailable)), 16000);
    req.on('close', () => clearTimeout(deadline));
    req.on('error', reject);
    req.end(bytes);
  });
}
async function retrieve(product) {
  const handshake = await rpc({
    id: 1,
    jsonrpc: '2.0',
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'PricePilot', version: '0.4.0' },
    },
  });
  const session = handshake.session,
    version = handshake.result.protocolVersion;
  try {
    await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, session, version);
    const result = await rpc(
      {
        id: 2,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: {
          name: 'web_search_exa',
          arguments: {
            query:
              '中国大陆「' +
              product +
              '」商家官网商品页、门店菜单或媒体实地走访，人民币零售标价，单件价格和销售规格。',
            objective:
              '优先近期的单款商品页或门店报价，摘取包含产品名、人民币零售价和单位的原句及原文链接。排除批发、促销、配件、教程和海外商品。',
            numResults: 8,
          },
        },
      },
      session,
      version,
    );
    return result.result.content;
  } finally {
    if (session) rpc(null, session, version).catch(() => {});
  }
}
function documents(content) {
  const docs = [],
    seen = new Set();
  for (const item of content || []) {
    if (item.type !== 'text' || typeof item.text !== 'string') continue;
    for (const block of item.text.split(/(?=^Title: )/m)) {
      const h =
        /^Title: ([^\n]+)\nURL: (https?:\/\/[^\s]+)\n(?:Published: ([^\n]*)\n)?[\s\S]*?^(?:Highlights|Text|Content):\s*\n([\s\S]*)/m.exec(
          block.replace(/\r/g, ''),
        );
      if (!h || docs.length >= 10) continue;
      let url;
      try {
        url = new URL(h[2]);
      } catch {
        continue;
      }
      if (
        !url.hostname.includes('.') ||
        /^(?:\d+\.){3}\d+$/.test(url.hostname) ||
        /(?:^|\.)(?:localhost|local|internal|test)$/i.test(url.hostname) ||
        url.username ||
        url.password ||
        url.port ||
        seen.has(url.href)
      )
        continue;
      seen.add(url.href);
      docs.push({
        source: h[1].trim().slice(0, 200),
        url: url.href,
        published: /^\d{4}-\d{2}-\d{2}/.test(h[3] || '') ? h[3].slice(0, 10) : '',
        body: h[4]
          .slice(0, 18000)
          .replace(/!\[[^\]]*\]\([^)\n]*\)/g, '')
          .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\n]*\)/g, '$1'),
      });
    }
  }
  return docs;
}

const otherMarket =
  /(?:新台幣|台幣|台币|港幣|港币|港元|澳门元|日元|日圓|美元|新幣|令吉|馬幣|马币|HKD|TWD|HK\$|NT\$|SGD|USD|JPY|香港|台灣|台湾|新加坡|马来西亚|澳門|澳门)/i;
const notRetail =
  /优惠|券后|领券|折后|补贴|批发|团购|原价|拼团|清仓|每满|定金|抽奖|赠品|成本|差价|涨价|降价|运费|预估|起步价|最低价|采购价|集采|二手/;
const multipack =
  /(?:\d+|[二两三四五六七八九十]+)\s*(?:件|只|个|支|盒|袋|瓶|片|罐)(?:装|组合|套装)|套装|礼盒|组合装|买.{0,6}送/;
const accessory = /笔芯|杯盖|杯刷|杯垫|替换芯|保护套|保护壳|收纳套|杯套|配件|模具|教程|食谱|制作方法|优惠券/;
function foreignDocument(doc) {
  const host = new URL(doc.url).hostname;
  return (
    /\.(?:hk|tw|jp|sg|my|mo)$/i.test(host) ||
    otherMarket.test(doc.source) ||
    /(?:币种|幣別|均为|均為|单价单位|货币)[：:\s]*(?:港元|台币|港币|美元|日元|新台幣|港幣|日圓|HKD|TWD|JPY|USD)/i.test(
      doc.body,
    )
  );
}
function comparable(text, product) {
  const mismatch = [accessory, multipack].some((re) => re.test(text) && !re.test(product));
  return !mismatch && !otherMarket.test(text);
}
function quotes(doc, target) {
  const rows = [],
    prices = new Set();
  if (foreignDocument(doc)) return rows;
  const normalized = (value) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const terms = target
    .normalize('NFKC')
    .replace(/(\d+(?:\.\d+)?\s*(?:ml|kg|mm|cm|毫升|升|克|公斤|寸|厘米|毫米))(?![a-z])/gi, ' $1 ')
    .trim()
    .split(/\s+/)
    .map(normalized);
  const titleMatches =
    terms.every((t) => normalized(doc.source).includes(t)) && comparable(doc.source, target);
  const lines = doc.body
    .split(/[。\n！？；;]/)
    .map((s) => s.trim())
    .filter((s) => s && s.length <= 600);
  function put(rate, context, product, label, confirm = false) {
    if (/夹馅|芝士|巧克力|迷你|开心果|火腿|草莓|黑松露|黑芝麻/.test(context.replace(target, '')))
      confirm = true;
    if (!rate || rate.cents <= 0 || rate.cents > 100000000 || !Number.isSafeInteger(rate.cents)) return;
    const key = [rate.cents, rate.unit, rate.grams || 0, product].join('|');
    if (prices.has(key) || rows.length >= 3) return;
    prices.add(key);
    rows.push({
      ...rate,
      context: context.slice(0, 420),
      quote: context.slice(0, 280),
      product,
      label,
      needsConfirmation: confirm,
      source: doc.source,
      url: doc.url,
      published: doc.published,
    });
  }
  for (const line of lines) {
    if (rows.length >= 3) break;
    if (!comparable(line, target) || !line.includes(target) || /\d[,，]\d{3}/.test(line)) continue;
    for (const r of readReport(line, target)) {
      if (
        !['piece', 'weight'].includes(r.kind) ||
        !r.quote.includes(target) ||
        r.product !== target ||
        notRetail.test(r.quote)
      )
        continue;
      put(r, r.quote, target, '原文零售报价');
    }
    // A named product with a regular retail price can be retained even if
    // another clause on the page describes an unrelated coupon.
    for (const clause of line.split(/[,，、]/)) {
      if (
        !clause.includes(target) ||
        notRetail.test(clause) ||
        /[~～至]|元起|元以上|元以下|(?:\d)\s*[-–]\s*\d/.test(clause)
      )
        continue;
      const rate =
        /(?:日常售价|门店售价|零售价|挂牌价|单价|售价|标价)(?:格)?\s*(?:为|是|[:：])?\s*(?:人民币\s*)?[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元(?!\s*(?:[/／]|一|每|一?斤|kg|克|公斤))/i.exec(
          clause,
        );
      if (
        rate &&
        (clause.match(/\d+(?:\.\d+)?\s*元/g) || []).length === 1 &&
        !/每斤|每公斤|每千克|每克|起售|预计|拟售|约|人均/.test(clause)
      ) {
        put(
          { kind: 'piece', unit: '销售份', cents: Math.round(Number(rate[1]) * 100) },
          clause,
          target,
          '商品零售标价 · 核对销售规格',
          true,
        );
      }
    }
  }
  // For a single-product page, bind only a labelled retail-price field.
  // Prefer its own sale unit and keep the title as evidence of product identity.
  if (titleMatches && !/排行榜|评测|推荐|合集|大全|价格表|攻略|批发|优惠|对比|选购/.test(doc.source)) {
    const explicitUnit =
      /(?:^|\n)\s*[-*]?\s*(?:销售单位|计价单位|单位)\s*[:：]\s*(个|只|件|支|本|双|台|瓶|盒|袋|套|份)\s*(?=\n|$)/.exec(
        doc.body,
      )?.[1];
    const fields = [];
    for (const line of lines) {
      const m =
        /^(?:[-*\s]+)?(?:商品)?(零售价|门店售价|官方售价|销售价|售价|本店价)\s*[:：]?\s*(?:人民币\s*)?([￥¥]\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*元)(?![\d.])/.exec(
          line,
        );
      if (
        !m ||
        !comparable(line, target) ||
        /日圓|元起|每公斤|每千克|每斤|每克/.test(line) ||
        /^\s*(?:起|至|万|千|折|[-~～／/]|每|[,，]\d{3})/.test(line.slice(m[0].length)) ||
        /会员专享|券后|折后|促销价|需领券/.test(
          line.slice(m[0].length).split(/(?:集采价|原价|批发价|会员价|优惠价)\s*[:：]/)[0],
        )
      )
        continue;
      const cents = Math.round(parseFloat(m[2].replace(/[¥￥\s]/g, '')) * 100);
      fields.push({ cents, quote: m[0] });
    }
    // Several differently priced SKUs on one page need their own product/price pair.
    if (fields.length && new Set(fields.map((f) => f.cents)).size === 1) {
      const { cents, quote } = fields[0];
      put(
        { kind: 'piece', unit: explicitUnit || '销售份', cents },
        quote + (explicitUnit ? ' · 单位：' + explicitUnit : ''),
        target,
        '商品页零售标价',
        !explicitUnit,
      );
    }
  }
  return rows;
}

function analyzeResults(content, product, observedAt) {
  const docs = documents(content),
    rows = [],
    keys = new Set();
  for (const doc of docs) {
    for (const r of quotes(doc, product)) {
      const key = [r.quote, r.cents, r.unit].join('|');
      if (keys.has(key)) continue;
      keys.add(key);
      rows.push({ ...r, observedAt });
    }
  }
  return {
    online: true,
    method,
    observedAt,
    rows,
    sources: docs.map(({ source, url, published }) => ({ source, url, published })),
  };
}
const pending = new Map();
async function searchMarket(value) {
  const product = typeof value === 'string' ? value.trim() : '';
  if (!product || product.length > 120) throw Error('请填写 1 至 120 字的产品名称。');
  if (pending.has(product)) return pending.get(product);
  if (pending.size >= 4) throw Error('还有查价任务正在进行，请稍后重试。');
  const work = retrieve(product)
    .then((content) => analyzeResults(content, product, new Date().toISOString()))
    .catch((err) => {
      throw Error(err.message === limited ? limited : unavailable);
    })
    .finally(() => pending.delete(product));
  pending.set(product, work);
  return work;
}
module.exports = { searchMarket, analyzeResults };
