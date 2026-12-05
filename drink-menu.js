'use strict';
const {measurement} = require('./web/model');
const flavors = ['百香果','柠檬','杨枝甘露','芒果','草莓','葡萄','椰子','西瓜','茉莉','乌龙','咖啡'];
function drinkFamily(name){
  return flavors.find(s=>name.includes(s)) || '';
}
// A standalone price belongs to the product heading on a single-item menu page.
function menuQuote(doc,spec,related=false){
  const lines=doc.body.normalize('NFKC').split('\n').map(s=>s.trim()).filter(Boolean);
  const names=lines.filter(s=>/^#\s+/.test(s)).map(s=>s.replace(/^#\s+/,'').trim());
  if(names.length!==1 || !doc.source.includes(names[0]))return [];
  const name=names[0],same=name===spec.name, family=drinkFamily(spec.name);
  if(!same && !(related && family && name.includes(family)))return [];
  if(/礼盒|套餐|果酱|原浆|浓缩|冲调|粉|批发|套装/.test(name))return [];
  const section=lines.slice(lines.findIndex(s=>/^#\s+/.test(s))+1).join('\n').split(/(?:^|\n)(?:#{1,4}\s*)?(?:相关推荐|相关商品|推荐饮品|其他商品|猜你喜欢)(?:\n|$)/)[0];
  if(/会员专享|仅限会员|券后|优惠券|团购价|折后价|HKD|港币|新台币|日元|USD|美元/i.test(section))return [];
  const prices=[...section.matchAll(/^(?:价格|门店价|零售价|售价)[ \t]*[:：]?[ \t]*[¥￥][ \t]*(\d+(?:\.\d{1,2})?)[ \t]*(?:元)?$/gm)];
  if(!prices.length || new Set(prices.map(m=>Number(m[1]))).size!==1)return [];
  if(!/杯型|每杯|单杯|中杯|大杯|小杯/.test(section))return [];
  const sizes=[...section.matchAll(/(\d+(?:\.\d+)?)\s*(毫升|公升|升|ml|l)(?![a-z])/ig)].map(m=>measurement(m[1],m[2]).amount);
  if(!sizes.length || new Set(sizes).size!==1 || sizes[0]<=0 || spec.size?.kind==='weight')return [];
  const size=sizes[0],sizeMatches=!spec.size || spec.size.amount===size;
  if((!same||!sizeMatches) && !related)return [];
  const cents=Math.round(Number(prices[0][1])*100);
  if(cents<=0||cents>100000000)return [];
  const relation=same&&sizeMatches?(spec.size?'同名同容量':'同名，杯量待核对'):(same?'同名不同杯量':'同口味相似饮品');
  return [{kind:'piece',product:same&&sizeMatches?spec.query:name,cents,unit:'杯',menuSize:size,relation,
    needsConfirmation:!same||!spec.size||!sizeMatches,context:[name,prices[0][0],size+' 毫升/杯'].join(' · '),
    quote:prices[0][0],source:doc.source,url:doc.url,published:doc.published,label:relation+' · 菜单挂牌价'}];
}
module.exports={menuQuote,drinkFamily};
