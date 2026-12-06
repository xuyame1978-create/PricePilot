'use strict';
const {productSpec} = require('./web/model');
const {drinkFamily} = require('./drink-menu');
const {pageUnit} = require('./haina');
const marketBasis = require('./web/market-basis');
const menuHost = 'https://www.nckfhsm.com';
const smzdmUrl = 'https://openapi.smzdm.com/v1/agent/compare/price';

function isDrink(spec) {
  return !marketBasis.isCup(spec.name) && spec.size?.kind !== 'weight' && !/瓶装|罐装|袋装|盒装|冲剂|浓缩|原浆|茶叶|咖啡豆|咖啡粉|饮料粉|洗发|香水|牛奶粉/.test(spec.name)
    && (/奶茶|果茶|果汁|老盐|咖啡|拿铁|鲜榨|手打|现制|冰茶|杨枝甘露|柠檬茶|椰乳|奶盖|美式|茶饮|饮品/.test(spec.name)
      || spec.size?.kind==='volume' && drinkFamily(spec.name));
}
function signatureText(params) {
  return Object.keys(params).filter(k=>k!=='sign' && params[k]!=='').sort().map(k=>k+params[k]).join('');
}
async function worthBuy(query, cfg, request, sign, extract) {
  if (!cfg?.secret || !cfg.appKey) throw Error('请先在「比价接口」填写值得买授权的 App Key 和 App Secret。');
  const params = {app_key:cfg.appKey, timestamp:String(Math.floor(Date.now()/1000)), keyword:query,
    request_id:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12)};
  params.sign = await sign(cfg.secret, signatureText(params));
  const reply = await request({url:smzdmUrl, body:new URLSearchParams(params).toString(), format:'form'});
  if (reply.status!==200) throw Error('值得买返回 HTTP '+reply.status+'，请检查网络和接口权限。');
  let data;
  try { data=JSON.parse(reply.raw); } catch { throw Error('值得买未返回可读取的报价数据。'); }
  if (data?.error_code!==0 && data?.error_code!=='0') {
    const code=String(data?.error_code ?? '未知').slice(0,12);
    const hint=['100071','100080'].includes(code)?'请向值得买开通比价商品检索权限。':code==='100078'?'查询已限流，请稍后再试。':'请核对 App Key、App Secret、设备时间和比价权限。';
    throw Error('值得买未接受查询（'+code+'）。'+hint);
  }
  const out=extract(data,{list:'data.list',title:'goods_name',price:'title_price',shop:'mall_name',link:'url',defaultCurrency:'CNY',scale:'major'});
  for (const offer of out.offers) {
    offer.source='值得买 · 电商平台';
    offer.terms='平台展示价，单买、优惠和运费条件待核';
  }
  return {...out,source:'值得买',query};
}
function menuLinks(html) {
  const cards=html.split(/<div\s+data-product-card="1"\s*>/).slice(1);
  const seen=new Set(), links=[];
  for (const card of cards) {
    const url=card.match(/<a\s+href="(https:\/\/www\.nckfhsm\.com\/products\/[a-zA-Z0-9_-]+)"/)?.[1];
    const brand=card.match(/<a\s+href="https:\/\/www\.nckfhsm\.com\/brands\/[^"]+"[^>]*\btitle="([^"]+)"/)?.[1];
    if (url && brand && !seen.has(brand)) {seen.add(brand);links.push(url);}
  }
  return links;
}
function menuItem(html, url, spec) {
  for (const script of html.matchAll(/<script\s+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let item;
    try { item=JSON.parse(script[1]); } catch { continue; }
    const offer=item?.offers, name=item?.name, brand=item?.brand?.name;
    if(item?.['@type']!=='Product' || item.url!==url || !name || !brand || offer?.['@type']!=='Offer'
      || offer.priceCurrency!=='CNY' || offer.availability!=='https://schema.org/InStock' || !(Number(offer.price)>0)
      || !/^\d{1,6}(?:\.\d{1,2})?$/.test(String(offer.price)))continue;
    const same=name===spec.name, family=drinkFamily(spec.name);
    if(!same && !(family && name.includes(family)) && !name.includes(spec.name))continue;
    if(/套餐|双杯|兑换券|礼盒|浓缩液/.test(name))continue;
    const description=String(item.description||'');
    // A range or additional priced cup sizes cannot be bound to the base price.
    const size=/(?:[，。；]\s*)容量\s*(\d+(?:\.\d+)?)\s*ml\s*(?=[，。；]|$)/i.exec(description);
    const cups=html.match(/>杯型<\/div>([\s\S]*?)(?=<div class="text-xs font-semibold text-text-muted">|<\/section>|$)/)?.[1];
    const alternatives=cups && [...cups.matchAll(/<div\s+data-flux-badge[^>]*>([\s\S]*?)<\/div>/g)].map(m=>m[1].replace(/<[^>]*>/g,'').trim());
    const volume=size && (!alternatives || alternatives.length<=1) ? Number(size[1]) : null;
    const relation=same?(volume && spec.size?(spec.size.amount===volume?'同名同容量':'同名不同杯量'):'同名，杯量待核对'):'同口味相似饮品';
    return {title:name,shop:brand,price:Number(offer.price),currency:'CNY',spec:volume?volume+'毫升':'',link:url,
      source:'咖啡奶茶喝什么 · 品牌菜单',relation,volume,terms:'菜单参考价，具体门店和活动待核'};
  }
  return null;
}
async function menuSearch(query,request) {
  const spec=productSpec(query);
  async function page(url) {
    const reply=await request({url,body:null,format:'html'});
    if(reply.status!==200)throw Error('公开饮品菜单返回 HTTP '+reply.status+'。');
    return reply.raw;
  }
  const name=spec.name.replace(/^(?:(?:本店|自家|自有|自制|自研|独家|新品|试制款|自创款|招牌)\s*)+/,'') || spec.name;
  const terms=[...new Set([name,drinkFamily(spec.name)].filter(Boolean))];
  const lists=await Promise.allSettled(terms.map(async term=>{
    const params=new URLSearchParams({q:term,is_offline:'online'});
    if(spec.size?.kind==='volume')params.set('volume[]',spec.size.amount<=500?'small':spec.size.amount<1000?'medium':'large');
    const html=await page(menuHost+'/products?'+params);
    if(!html.includes('id="product-list-container"') && !html.includes('id="products-grid"'))throw Error('公开饮品目录格式有变，暂时无法核对。');
    return menuLinks(html).slice(0,4);
  }));
  if(lists.every(x=>x.status==='rejected'))throw lists[0].reason;
  const links=[...new Set(lists.flatMap(x=>x.status==='fulfilled'?x.value:[]))],offers=[];
  let failures=lists.filter(x=>x.status==='rejected').length;
  for(let i=0;i<links.length;i+=4) {
    const details=await Promise.allSettled(links.slice(i,i+4).map(async url=>menuItem(await page(url),url,spec)));
    for(const d of details) if(d.status==='rejected')failures++; else if(d.value)offers.push(d.value);
  }
  if(links.length && !offers.length && failures>=links.length)throw Error('饮品详情暂时无法读取，请稍后重试。');
  return {query,source:'咖啡奶茶喝什么',offers,total:offers.length,skipped:0,time:new Date().toISOString(),
    warning:failures?'部分菜单页暂未读到，已展示能够核对的结果。':''};
}
// Preserve every lead for inspection. Only an explicitly comparable ordinary offer may anchor a price.
function providerEvidence(spec,group) {
  const rows=[],leads=[],sources=[];
  const normalized=s=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  for(const o of group.offers) {
    const menu=o.source==='咖啡奶茶喝什么 · 品牌菜单';
    const source=[o.shop,o.source].filter(Boolean).join(' · ');
    const label=o.relation||'接口报价';
    const context=[o.title,o.spec,o.currency+' '+o.price,o.terms||'购买条件待核'].filter(Boolean).join(' · ');
    const evidence={source,url:o.link,quote:context,context,label,observedAt:group.time,offerTitle:o.title};
    sources.push({source,url:o.link});
    if(o.source==='海纳商品检索' || o.source==='海纳好价检索') {
      const unit=o.source==='海纳商品检索' && pageUnit(spec.query,o);
      if(unit && o.currency==='CNY')rows.push({...evidence,kind:'piece',product:spec.query,cents:Math.round(o.price*100),
        unit,relation:'同品名同规格页面价',needsConfirmation:true,haina:true,trialShop:o.shop});
      else leads.push(evidence);
      continue;
    }
    const sizeOk=menu && o.volume && (!spec.size || spec.size.kind==='volume' && spec.size.amount===o.volume);
    // A provider can explicitly report a regular single-sale price. Missing conditions remain unknown.
    const regular=!menu && /^(?:普通单买价|普通单件价|单件零售价|无条件单买价|门店普通单杯价)$/.test(o.terms);
    const identity=normalized(o.title)===normalized(spec.name);
    const measure=o.spec && /^(?:\d+(?:\.\d+)?)\s*(?:毫升|ml|升|l|克|g|千克|kg)$/i.test(o.spec);
    let sameSpec=false;
    if(spec.size && measure) {
      try {
        const reported=productSpec('商品',o.spec).size;
        sameSpec=reported.kind===spec.size.kind && reported.amount===spec.size.amount;
      } catch { /* Invalid provider quantities remain visible for review. */ }
    }
    if(o.currency==='CNY' && o.price>0 && o.link && o.shop && (sizeOk || (regular && identity && sameSpec))) {
      rows.push({...evidence,kind:'piece',product:identity?spec.query:o.title,cents:Math.round(o.price*100),
        unit:menu?'杯':'份',menuSize:menu?o.volume:undefined,brand:menu?o.shop:undefined,relation:label,
        needsConfirmation:!identity || !spec.size});
    } else leads.push(evidence);
  }
  return {rows,leads,sources};
}
module.exports={worthBuy,signatureText,isDrink,menuSearch,menuItem,providerEvidence};
