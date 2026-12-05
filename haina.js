'use strict';
const PP = require('./web/model');

const capabilities = {
  product: {name:'海纳商品检索', url:'https://gw-openapi.zhidemai.com/product/v1'},
  discount: {name:'海纳好价检索', url:'https://gw-openapi.zhidemai.com/hj-search/discount/v2'},
};
const conditionPattern = /会员|券|起购|起批|满减|满\s*\d|促销|折扣|折后|限时|拼团|凑单|买赠|买.{0,4}送|补贴|到手|定金|预售|另付|另收|起售|多规格|任选|随机|(?:\d|元)起/;
function plain(value) {
  if (typeof value!=='string' && typeof value!=='number') return '';
  const text=String(value).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  return /^(?:null|none|undefined|\[\]|\{\})$/i.test(text)?'':text.slice(0,600);
}
function details(value) {
  if(Array.isArray(value))return value.slice(0,6).map(details).filter(Boolean).join('，').slice(0,600);
  if(value && typeof value==='object') {
    return Object.entries(value).filter(([key])=>!/(?:id|url|link|image|pic|time)$/i.test(key))
      .slice(0,12).map(([,v])=>details(v)).filter(Boolean).join(' ').slice(0,600);
  }
  return plain(value);
}
function money(value) {
  const m=/^(?:人民币\s*|CNY\s*|[¥￥]\s*)?(\d{1,7}(?:\.\d{1,2})?)\s*元?$/i.exec(plain(value));
  return m && +m[1]>0 && +m[1]<=1000000 ? Number(m[1]) : null;
}
function link(value) {
  try {
    const u=new URL(value);
    if(['https:','http:'].includes(u.protocol) && !u.username && !u.password)return u.href;
  } catch {}
  return '';
}
// Retain explicit sale quantities from the title. A multi-size listing cannot establish a single SKU price.
function titleSpec(title) {
  const normalized=title.normalize('NFKC');
  const quantities=normalized.match(new RegExp('\\d+(?:\\.\\d+)?\\s*(?:'+PP.measureUnits+')(?![a-z])','ig'))||[];
  const counts=normalized.match(new RegExp('每[盒包袋组套]\\s*(?:装|含|有)?\\s*'+PP.countDigits+'\\s*[双件只片支条个瓶]|'+PP.countDigits+'\\s*[双件只片支条个瓶](?:装|[/／][盒包袋组套])','g'))||[];
  return [...new Set([...quantities,...counts])].join('、');
}
// Drop only the explicitly matched sale quantity when comparing names.
function saleIdentity(title) {
  let name=title.normalize('NFKC');
  const measures=new Set(),packs=new Set(),units=new Set();
  for(const part of titleSpec(name).split('、').filter(Boolean)) {
    name=name.split(part).join('');
    const amount=new RegExp('^(\\d+(?:\\.\\d+)?)\\s*('+PP.measureUnits+')$','i').exec(part);
    if(amount) {
      const size=PP.measurement(amount[1],amount[2]);
      measures.add(size.amount+size.unit);
    } else {
      const parsed=PP.countPack(part);
      const m=new RegExp('('+PP.countDigits+')\\s*([双件只片支条个瓶])').exec(part);
      if(m)packs.add(PP.pieceCount(m[1])+m[2]);
      if(parsed)units.add(parsed.sale);
    }
  }
  return {name:name.replace(/[\s【】（）()\[\]]/g,'').toLowerCase(),measure:[...measures].join('、'),
    pack:[...packs].join('、'),sale:[...units].join('、')};
}
function pageUnit(query,offer) {
  if(!offer.hainaPage || !offer.spec || !offer.link || !offer.shop)return '';
  const own=saleIdentity(query),peer=saleIdentity(offer.title);
  if(!own.name || own.name!==peer.name || own.measure!==peer.measure || own.pack!==peer.pack ||
     (!own.measure && !own.pack) || (own.sale && own.sale!==peer.sale) || [own.measure,own.pack,peer.sale].some(s=>s.includes('、')))return '';
  return peer.sale || peer.pack || peer.measure;
}
function offerFrom(row,kind) {
  if(!row || typeof row!=='object')return null;
  const title=plain(row.title),page=money(row.page_price),listed=money(row.price),deal=money(row.digital_price)??listed;
  const discount=kind==='discount',price=discount?deal:page??listed;
  if(!title || price==null || (plain(row.currency) && !/^(CNY|RMB|人民币|元)$/i.test(plain(row.currency))) ||
    /(?:HK\$|US\$|NT\$|USD|HKD|美元|港元|港币|日元|新台币)/i.test([row.price,row.page_price,row.digital_price,title].join(' ')))return null;
  const terms=[];
  if(plain(row.price) && listed==null)terms.push('原始报价：'+plain(row.price));
  for(const [field,label] of [['promotional_info','促销'],['coupon','优惠券'],['activity','活动'],['product_buy_step','购买步骤']]) {
    const value=details(row[field]);
    if(value)terms.push(label+'：'+value);
  }
  const restricted=terms.length>0 || conditionPattern.test(title) || (page!=null && listed!=null && listed!==page);
  const relation=discount?'活动报价':page!=null?'商品页面价':'平台报价';
  if(discount && page!=null)terms.unshift('页面价 '+page.toFixed(2)+' 元');
  if(!discount && listed!=null && page!=null && listed!==page)terms.push('另报 '+listed.toFixed(2)+' 元，条件待核');
  if(discount && plain(row.pubdate))terms.push('发布于 '+plain(row.pubdate));
  terms.push(discount?'以活动有效期和购买门槛为准':'购买条件及运费以商品页为准');
  return {title,price,currency:'CNY',shop:[...new Set([plain(row.mall_name),plain(row.shop_name)].filter(Boolean))].join(' · '),
    spec:titleSpec(title),terms:terms.join('；'),link:link(row.url)||link(row.direct_link),
    source:capabilities[kind].name,relation,hainaPage:!discount && page!=null && !restricted};
}
async function searchOne(kind,query,secret,request,id) {
  const {url}=capabilities[kind];
  const reply=await request({url,secret,auth:'header',header:'x-api-key',timeout:30000,
    body:JSON.stringify({product_query:query,request_from:'haina',question_id:id})});
  if(reply.status!==200) {
    const hint={401:'密钥无效，请重新复制完整的海纳 API Key。',403:'请在海纳控制台核对密钥状态及此项权限。',422:'请求参数未通过校验。',429:'请求受限，请核对调用额度或稍后重试。',502:'上游服务暂不可用。',504:'上游服务超时。'};
    throw Error('HTTP '+reply.status+'，'+(hint[reply.status]||'请稍后重试。'));
  }
  let data;
  try { data=JSON.parse(reply.raw); } catch { throw Error('响应不是有效 JSON。'); }
  if(data?.error_code!==0 && data?.error_code!=='0') {
    const code=String(data?.error_code??'').match(/^\d{1,10}$/)?.[0];
    throw Error('未完成查询'+(code?'（业务码 '+code+'）':'')+'，请核对服务权限。');
  }
  if(!Array.isArray(data.data?.rows))throw Error('响应缺少报价列表。');
  const offers=[],seen=new Set();
  let skipped=0;
  for(const row of data.data.rows) {
    const o=offerFrom(row,kind);
    if(!o){skipped++;continue;}
    const identity=JSON.stringify([o.link,o.shop,o.title,o.price,o.terms]);
    if(!seen.has(identity) && offers.length<40){seen.add(identity);offers.push(o);}
  }
  return {kind,offers,total:data.data.rows.length,skipped};
}
async function searchHaina(query,cfg,request) {
  if(!cfg?.secret)throw Error('请先在「比价接口」连接海纳 API Key。');
  const kinds=Object.keys(capabilities).filter(k=>cfg[k]);
  if(!kinds.length)throw Error('请至少选择一项海纳检索。');
  const id='pp-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
  const results=await Promise.allSettled(kinds.map(k=>searchOne(k,query,cfg.secret,request,id+'-'+k)));
  const ok=results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
  const errors=results.flatMap((r,i)=>r.status==='rejected'?[capabilities[kinds[i]].name+'：'+r.reason.message]:[]);
  if(!ok.length)throw Error(errors.join(' '));
  return {query,source:ok.map(r=>capabilities[r.kind].name).join('、'),verified:ok.map(r=>r.kind),offers:ok.flatMap(r=>r.offers),
    total:ok.reduce((n,r)=>n+r.total,0),skipped:ok.reduce((n,r)=>n+r.skipped,0),time:new Date().toISOString(),warning:errors.join(' ')};
}
module.exports={searchHaina,pageUnit};
