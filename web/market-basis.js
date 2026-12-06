'use strict';
// Shared by new recommendations and by a desktop/phone reopening an older quote.
const MarketBasis = (() => {
  const pp = typeof module === 'object' && module.exports ? require('./model') : PP;
  const normalized = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const cupType = /保温(?:水|咖啡|茶)?杯|真空(?:水|保温)?杯/;
  const accessory = /杯套|杯刷|杯盖配件|替换杯盖|密封圈|保护套|配件|杯垫/;
  const isCup = name => cupType.test(name) && !accessory.test(name);
  function capacity(text) {
    const t = normalized(text);
    if (/\d\s*[-~至到/、]\s*\d+(?:\.\d+)?(?:毫升|ml|升|l)/i.test(t)) return null;
    const amounts = new Set(Array.from(t.matchAll(/(\d+(?:\.\d+)?)(毫升|公升|升|ml|l)(?![a-z])/gi),
      m => pp.measurement(m[1], m[2]).amount));
    return amounts.size === 1 ? [...amounts][0] : null;
  }
  function material(text) {
    const t = String(text||'').normalize('NFKC').toLowerCase().replace(/(?:外壁|外壳|外层|杯身外侧)\s*(?:材质|采用|为|是|[:：])*\s*(?:sus)?(?:316l?|304)(?:不锈钢)?/g,'');
    const grades = new Set(Array.from(t.matchAll(/(?:^|[^\da-z-]|sus)(316l?|304)(?!\d|ml|毫升|克|g)|纯钛|陶瓷内胆/g),m=>m[1]||m[0]));
    return grades.size === 1 ? [...grades][0] : '';
  }
  function modelCode(text) {
    const t = String(text).normalize('NFKC').toLowerCase();
    return t.match(/(?:型号|款号)\s*[:：]?\s*([a-z0-9]+(?:[-_][a-z0-9]+)*)/i)?.[1] ||
      t.match(/\b([a-z]{1,8}-[a-z]*\d+[a-z0-9-]*)\b/i)?.[1] || '';
  }
  function cupMatch(own, title) {
    const t = normalized(title), mine = normalized(own);
    if (!cupType.test(t) || accessory.test(t) || /杯盖(?:替换|单卖)|多规格|随机|任选|买一送一|套装|对杯|[两二三四五2-9](?:只|个|件|支)装|[×x*]\d/.test(t))
      return {reason:'商品类型、配件或销售数量不匹配'};
    if (/券后|领券|会员价|会员专享|限时|起购|起批|拼团|定金/.test(t))return {reason:'有优惠资格或购买门槛'};
    const volume = capacity(own);
    if (!volume) return {reason:'本店单只容量待核对'};
    if (volume !== capacity(t)) return {reason:'对方容量不同、未注明或含多个规格'};
    for (const feature of [/儿童|宝宝|婴童/, /智能|显温|测温/, /联名|限定/, /礼盒/, /焖烧/, /吸管/, /纯钛/]) {
      if (feature.test(t) !== feature.test(mine)) return {reason:'用途、功能或包装定位不同'};
    }
    const ownGrade = material(own), theirGrade = material(title);
    if (ownGrade && theirGrade && ownGrade !== theirGrade) return {reason:'标明的材质不同'};
    const code = modelCode(own), peerCode = modelCode(title);
    const modelTokens = String(title).toLowerCase().normalize('NFKC').match(/[a-z0-9]+(?:[-_][a-z0-9]+)*/g) || [];
    if (code && modelTokens.includes(code)) return {tier:0,reason:'型号和单只容量相符，品牌与渠道仍需核对'};
    if (!ownGrade || ownGrade !== theirGrade) return {reason:!ownGrade?'本店内胆材质或型号待核对':'对方内胆材质或型号待核对'};
    return {tier:1,reason:'容量和标注材质相符的相似款，'+(code && peerCode && code!==peerCode?'型号不同':'品牌、型号仍需核对')};
  }
  function seller(row) {
    if (row.trialShop) return normalized(row.trialShop.split(/\s+·\s+/).pop());
    if (row.brand) return normalized(row.brand);
    try {return new URL(row.url).hostname.toLowerCase().replace(/^(?:www|m)\./,'');} catch {return '';}
  }
  function hold(row, reason) {
    return {...row, label:'仅作市场线索', context:[row.context || row.quote || row.source,reason].filter(Boolean).join(' · ')};
  }
  // Accept a similar-cup price band only when a unique majority agrees.
  // One price per seller; syndicated copies of the same page count once.
  function assessCup(facts, options) {
    const held = [], candidates = [], own = facts.product+' '+(facts.serving || '');
    for (const o of options) {
      const row = o.row;
      const title = row.offerTitle || [row.source,row.context].filter(Boolean).join(' ');
      const fit = cupMatch(own,title);
      if (fit.tier == null || row.kind !== 'piece' || !seller(row) || !row.url) {
        held.push(hold(row,fit.reason || '单只口径或来源待核对'));continue;
      }
      candidates.push({...o,tier:fit.tier,row:{...row,unit:'只',relation:fit.reason}});
    }
    const noBand = reason => ({unit:'只',accepted:[],held,reason});
    if (!candidates.length) {
      const missing = [!capacity(own) && '容量',!material(own) && !modelCode(own) && '内胆材质或型号'].filter(Boolean);
      return noBand(missing.length?'请核对这只杯子的'+missing.join('、')+'，现有报价只作线索。':'尚未找到容量、材质或型号可核对的单只普通报价。');
    }
    const best = Math.min(...candidates.map(o=>o.tier)), stores = new Map(), urls = new Set();
    for (const o of candidates.sort((a,b)=>a.price-b.price)) {
      const key = seller(o.row);
      if (o.tier!==best || urls.has(o.row.url) || stores.has(key)) {
        held.push(hold(o.row,o.tier!==best?'已有型号更接近的报价':'同店或同一商品页只计一次'));continue;
      }
      stores.set(key,o);urls.add(o.row.url);
    }
    const offers = [...stores.values()];
    const bands = offers.map((o,i)=>offers.slice(i).filter(p=>p.price*4<=o.price*5));
    const largest = Math.max(...bands.map(b=>b.length));
    const winners = bands.filter(b=>b.length===largest);
    if (largest<2 || largest*2<=offers.length || winners.length!==1) {
      const reason = offers.length<2?'只有一个独立报价来源':'报价分散，未形成一致的参考价带';
      held.push(...offers.map(o=>hold(o.row,reason)));
      return noBand(reason+'，这些标价仅供核对。');
    }
    const accepted=winners[0];
    if(best!==0){
      const designs=new Set(accepted.map(o=>{
        const title=o.row.offerTitle || o.row.source || o.row.context;
        return modelCode(title) || normalized(title).replace(/\d+(?:\.\d+)?(?:毫升|公升|升|ml|l)(?![a-z])/g,'');
      }));
      if(designs.size<2){
        const reason='几家店报的仍是同一款相似杯，缺少其他款式交叉核对';
        held.push(...offers.map(o=>hold(o.row,reason)));
        return noBand(reason+'。');
      }
    }
    held.push(...offers.filter(o=>!accepted.includes(o)).map(o=>hold(o.row,'偏离多数商家的价带')));
    const n=accepted.length, median=Math.round((accepted[(n-1)>>1].price+accepted[n>>1].price)/2);
    return {unit:'只',accepted,held,anchor:median,reason:n+' 个独立来源的普通单只标价在 '+pp.cash(accepted[0].price)+'～'+pp.cash(accepted[n-1].price)+' 元，取中位数 '+pp.cash(median)+' 元作试卖参照。'};
  }
  function assess(facts,options,cohort) {
    if (isCup(facts.product)) return assessCup(facts,options);
    const first=cohort[0]?.row;
    if (!first || first.menuSize || !(first.needsConfirmation || first.haina)) return null;
    const stores = new Set(cohort.map(o=>seller(o.row)).filter(Boolean));
    if (stores.size>=2) return null;
    const reason='待核对的报价只有一个独立来源，本次仅作市场线索。';
    return {accepted:[],held:cohort.map(o=>hold(o.row,reason)),reason};
  }
  function terms(cost,fee,marginText,anchor) {
    const floor=cost==null?null:pp.breakEvenPrice(cost,fee);
    const assumed=cost!=null && !marginText && (!anchor || anchor<=floor) && fee<8000;
    const margin=pp.money(marginText || (assumed?'20':'0'));
    if(cost!=null && fee+margin>=10000) throw Error('手续费率与目标贡献率之和须小于 100%。');
    const target=cost==null?null:Math.ceil(cost*10000/(10000-fee-margin));
    return {floor,assumed,margin,target,price:Math.max(anchor||0,target||0)||null};
  }
  return {isCup,capacity,material,cupMatch,seller,assess,terms};
})();
if (typeof module==='object' && module.exports) module.exports=MarketBasis;
