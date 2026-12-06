'use strict';
const PP=require('./web/model');
const {pageUnit}=require('./haina');
const {isDrink,providerEvidence}=require('./quote-providers');
const marketBasis=require('./web/market-basis');

const clean=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const loosePack=new RegExp('('+PP.countDigits+')\\s*([双件只片支条个瓶])\\s*装','g');
function packOf(text) {
  const explicit=PP.countPack(text);
  const counts=[...text.matchAll(loosePack)].map(m=>({count:PP.pieceCount(m[1]),piece:m[2],sale:'组'}));
  if(explicit)counts.unshift(explicit);
  if(!counts.length)return null;
  return counts.every(p=>p.count===counts[0].count && p.piece===counts[0].piece)?counts[0]:{count:-1};
}
function garmentFill(t) {
  // A size such as XL (180) and the net weight of the whole coat do not establish fill.
  const m=/(?:充绒量?|填充量|[鸭鹅]绒充)\s*[:：约为]?\s*(\d+(?:\.\d+)?)\s*(?:克|g)(?![a-z])|(\d+(?:\.\d+)?)\s*(?:克|g)(?:白|灰)?[鸭鹅]绒/i.exec(t);
  return m?Number(m[1]||m[2]):null;
}
function profile(spec,facts) {
  const own=clean(spec.name+' '+facts.serving),pack=packOf(own),coat=/羽绒服|羽绒大衣/.test(spec.name);
  const socks=/袜/.test(spec.name),cup=marketBasis.isCup(spec.name),drink=!cup && isDrink(spec);
  const style=/中长款|中长/.test(own)?'中长款':/短款/.test(own)?'短款':/长款/.test(own)?'长款':'';
  const gender=/女/.test(own)?'女士':/男/.test(own)?'男士':'';
  const cuff=/中筒/.test(own)?'中筒':/低筒|短筒/.test(own)?'短筒':'';
  const compactPack=pack && pack.count>0?pack.count+pack.piece+'装':'';
  const keywords=[spec.query];
  if(coat){
    keywords.push(gender+style+'羽绒服');
    const material=own.match(/白鸭绒|灰鸭绒|白鹅绒|灰鹅绒|鸭绒|鹅绒/);
    if(material)keywords.push(material[0]+style+'羽绒服'+gender.charAt(0));
  }
  if(socks && compactPack)keywords.push(cuff+'袜'+compactPack, '棉袜'+compactPack);
  if(cup && marketBasis.capacity(spec.query)){
    const simple='保温杯 '+marketBasis.capacity(spec.query)+'ml';
    keywords.push([simple,marketBasis.material(spec.query)].filter(Boolean).join(' '),simple);
  }
  keywords.push(spec.name);
  const explicitUnit=/(?:每|[/／]|单|一|^1)\s*([双件杯瓶袋盒包罐份支只个条])/.exec(facts.serving)?.[1];
  return {own:cup?spec.query:own,pack,coat,socks,drink,cup,style,gender,cuff,fill:coat?garmentFill(own):null,
    unit:cup?'只':pack?.sale||explicitUnit||(coat?'件':drink?'杯':socks?'双':'份'),
    keywords:[...new Set(keywords)].slice(0,3)};
}
function compareOffer(spec,p,o) {
  const t=clean(o.title);
  if(o.currency!=='CNY' || !o.link || !o.shop)return {reason:'商家、来源链接或人民币口径不完整'};
  if(!o.hainaPage || o.relation!=='商品页面价')return {reason:o.relation==='活动报价'?'活动价，资格和有效期另核':'购买条件或页面价待核'};
  if(p.cup)return marketBasis.cupMatch(p.own,o.title);
  if(/二手|租赁|代购费|预付款|盲盒|福袋|面料小样|清洗剂|羽绒服清洗|收纳袋|套券|组合任选/.test(t))return {reason:'销售内容或购买方式不同'};
  const peerPack=packOf(t);
  if(p.pack && (p.pack.count<1 || peerPack?.count!==p.pack.count || peerPack?.piece!==p.pack.piece))return {reason:'每份装数不同或未注明'};
  if(!p.pack && peerPack && peerPack.count!==1)return {reason:'对方为组合装，单份口径待核'};
  const exact=!p.coat && pageUnit(spec.query,o);
  if(exact && !p.drink)return {tier:0,reason:'同品名、同销售规格的页面价'};
  const incompatibleAudience=/儿童|童装|童袜|宝宝|婴儿/.test(t) && !/儿童|童装|童袜|宝宝|婴儿/.test(p.own) ||
    p.gender==='女士' && /男士|男款|男装/.test(t) && !/女/.test(t) ||
    p.gender==='男士' && /女士|女款|女装/.test(t) && !/男/.test(t);
  if(incompatibleAudience)return {reason:'适用人群不同'};
  if(p.coat){
    if(!/羽绒服|羽绒大衣/.test(t) || /内胆|棉服|羽绒棉|马甲|背心|滑雪|高尔夫|冲锋衣/.test(t) && !/内胆|棉服|马甲|背心|滑雪|高尔夫|冲锋衣/.test(p.own))return {reason:'商品类别或用途不同'};
    if(p.style && !t.includes(p.style) || p.style==='长款' && t.includes('中长款'))return {reason:'衣长不同或未注明'};
    if(/鸭绒/.test(p.own) && /鹅绒/.test(t) || /鹅绒/.test(p.own) && /鸭绒/.test(t))return {reason:'填充物种类不同'};
    const theirFill=garmentFill(t);
    if(p.fill && theirFill && p.fill!==theirFill)return {reason:'标明的充绒量不同（'+theirFill+' 克）'};
    const material=p.own.match(/白鸭绒|灰鸭绒|白鹅绒|灰鹅绒|鸭绒|鹅绒/)?.[0];
    const materialMatch=material && t.includes(material);
    const reason=['相似服装',materialMatch?'填充种类相符':material?'填充种类待核':'同类款式',
      p.fill?(theirFill===p.fill?'充绒量相符':'充绒量待核'):'', '尺码、绒子含量和品牌仍待核对'].filter(Boolean).join('，');
    return {tier:p.fill && theirFill===p.fill && materialMatch?1:materialMatch?2:3,reason};
  }
  if(p.socks){
    const single=!p.pack && /(?:单|1|一)双(?:装|售)?/.test(t) && !/(?:多|[2-9两三四五六七八九十])双/.test(t);
    if(!p.pack && !single || !/袜/.test(t) || p.cuff && !t.includes(p.cuff))return {reason:'筒高或装数缺少对应依据'};
    if(/运动|训练|篮球|足球|滑雪|礼盒|联名|羊毛|加绒|五指|丝袜|连裤/.test(t) && !/运动|训练|篮球|足球|滑雪|礼盒|联名|羊毛|加绒|五指|丝袜|连裤/.test(p.own))return {reason:'用途、材质或包装定位不同'};
    return {tier:/通勤|商务|绅士|日常|四季/.test(t)?1:2,reason:'相似袜款，装数相同，棉含量、加厚部位和品牌待核'};
  }
  if(!t.includes(clean(spec.name)))return {reason:'品名或品类不够接近'};
  if(/适用[于款]?|替换装|配件|保护套|配套专用|展示道具/.test(t) && !/配件|替换装|保护套|展示道具/.test(spec.name))return {reason:'可能是配件或替换商品'};
  if(p.drink && (!/杯/.test(t) || /瓶装|原浆|浓缩|冲调|冲饮|冻干|果酱|原料|果粒酱/.test(t)))return {reason:'未核实为现制单杯饮品'};
  if(spec.size){
    const matches=[...t.matchAll(new RegExp('(\\d+(?:\\.\\d+)?)('+PP.measureUnits+')(?![a-z])','ig'))];
    if(!matches.length || !matches.every(m=>{const size=PP.measurement(m[1],m[2]);return size.kind===spec.size.kind && size.amount===spec.size.amount;}))return {reason:'容量或重量不同或未注明'};
    if(/(?:克|毫升|ml|g)[×x*]\d|\d[×x*]\d|整箱|多瓶|两杯|双杯/.test(t))return {reason:'多件购买口径待核'};
  }else if(!p.pack && (!spec.description || !t.includes(clean(spec.description)))){
    const single=/^(?:每|一|单|1)(?:件|个|支|只|条)(?:装|出售)?$/.test(clean(spec.description));
    if(!single || /套装|组合|礼盒|整箱|多件|[2-9两三四五六七八九十](?:个|支|只|条|件)/.test(t))return {reason:'具体规格待核'};
  }
  return {tier:1,reason:'相似商品，品名和销售规格可对应，品牌与渠道待核'};
}
async function searchTrial(spec,facts,comparison) {
  const p=profile(spec,facts), rows=[],leads=[],attempts=[],warnings=new Set(),seen=new Set();
  if(!comparison)return {rows,leads,attempts,unit:p.unit,warning:'海纳尚未连接，本次按成本试算。'};
  for(const query of p.keywords){
    let result;
    try{result=await comparison('haina',{query});}
    catch(e){warnings.add(e.message);attempts.push({query,error:true});break;}
    if(result.warning)warnings.add(result.warning);
    attempts.push({query,total:result.total});
    for(const o of result.offers){
      const key=[o.shop,o.title,o.price,o.relation].join('|');
      if(seen.has(key))continue;
      seen.add(key);
      const match=compareOffer(spec,p,o);
      const context=o.title+' · '+o.price.toFixed(2)+' 元 · '+match.reason+' · '+o.terms;
      const quote={source:o.shop+' · '+o.source,url:o.link,observedAt:result.time,label:o.relation,context,quote:context,offerTitle:o.title};
      if(match.tier==null){leads.push(quote);continue;}
      rows.push({...quote,product:spec.query,unit:p.unit,kind:'piece',cents:PP.money(o.price),needsConfirmation:true,
        trialTier:match.tier,trialShop:o.shop,haina:true,relation:p.cup?match.reason:match.tier===0?'同品名同规格页面价':'相似款页面价参照'});
    }
    const closest=Math.min(...rows.map(q=>q.trialTier));
    const shops=new Set(rows.filter(q=>q.trialTier===closest).map(q=>q.trialShop));
    if(shops.size>=3){
      if(!p.cup)break;
      const offers=rows.map(row=>({row,price:row.cents,tier:row.trialTier}));
      if(marketBasis.assess(facts,offers,[]).anchor)break;
    }
  }
  if(!rows.length && p.drink){
    try{
      const menu=await comparison('lookup',{query:spec.query,channel:'menu'});
      const found=providerEvidence(spec,{...menu,offers:menu.offers.filter(o=>o.source==='咖啡奶茶喝什么 · 品牌菜单')});
      attempts.push({query:'品牌饮品菜单 · '+spec.query,total:found.rows.length});
      rows.push(...found.rows);leads.push(...found.leads);
    }catch(e){warnings.add(e.message);}
  }
  if(!rows.length)warnings.add('未找到能核对销售规格的普通报价，本次按本店成本试算。');
  // Keep both product pages and conditional deals visible, even after broadening the search.
  const deals=leads.filter(q=>q.label==='活动报价').slice(0,6);
  return {rows,leads:[...leads.filter(q=>q.label!=='活动报价').slice(0,8),...deals],attempts,unit:p.unit,warning:[...warnings].join(' ')};
}
module.exports={searchTrial};
