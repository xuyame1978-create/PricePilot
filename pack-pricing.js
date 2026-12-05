'use strict';
const PP=require('./web/model');
const normalize=text=>String(text||'').normalize('NFKC').replace(/\*\*|\\/g,'');
const bounded=n=>Number.isSafeInteger(n) && n>0 && n<=100000;

function readBrief(text, prior, serving) {
  const s=normalize(text), own=PP.ownerDescription(s);
  const pack=PP.countPack(own)||PP.countPack(serving)||prior?.pack;
  if(!pack || !bounded(pack.count) || !/^[盒包袋组套]$/.test(pack.sale) || !/^[双件只片支条个瓶]$/.test(pack.piece))return null;
  const spec={sale:pack.sale,piece:pack.piece,count:pack.count};
  const period=/(\d+)\s*天\s*(?:为|的)?试卖(?:周期|期)/.exec(s);
  const trade=new RegExp('(?:如果卖|若卖|售价)\\s*(\\d+(?:\\.\\d{1,2})?)\\s*元(?:\\s*/\\s*'+spec.sale+')?[^。\\n]{0,14}?(\\d+)\\s*'+spec.sale+'[,，]?\\s*(?:降到|降至|改卖|改为)\\s*(\\d+(?:\\.\\d{1,2})?)\\s*元').exec(s);
  const quoteLines=s.split(/\r?\n/).map(line=>line.trim()).filter(line=>/^[-•*]?\s*(?:竞品)?\s*[A-H]\s*款?\s*(?:售价|报价|标价)/i.test(line));
  const offers=(quoteLines.length?quoteLines:Array.isArray(prior?.offers)?prior.offers:[]).filter(line=>typeof line==='string').slice(0,12).map(line=>line.slice(0,480));
  const profile=own.split(/[。\n]/).filter(line=>/适穿|标签标注|筒袜|检测报告|自有款号|填充|面料/.test(line)).join('。').slice(0,600);
  const old=prior?.comparison;
  const previous=old && bounded(old.units) && [old.from,old.to].every(n=>Number.isSafeInteger(n)&&n>0&&n<=100000000)?old:null;
  return {pack:spec,offers,profile:profile||String(prior?.profile||'').slice(0,600),
    demo:/演示数据|模拟数据/.test(s)||!!prior?.demo,
    days:period && bounded(+period[1])?+period[1]:bounded(prior?.days)?prior.days:null,
    comparison:trade && bounded(+trade[2])?{from:PP.money(trade[1]),units:+trade[2],to:PP.money(trade[3])}:previous};
}

function offerRows(brief) {
  const rows=[],{sale,piece,count}=brief.pack;
  for(const raw of brief.offers){
    const m=/^[-•*]?\s*(?:竞品)?\s*([A-H])\s*款?\s*(?:售价|报价|标价)\s*[:为]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元\s*\/\s*([盒包袋组套双件只片支条个瓶])/i.exec(raw);
    if(!m)continue;
    const [,label,amount,unit]=m, spec=PP.countPack(raw);
    const pieces=unit===piece?1:spec && spec.sale===unit && spec.piece===piece?spec.count:null;
    const total=PP.money(amount);
    const promoAt=raw.search(/(?:购买|买|满|购)\s*(?:\d+|[两二三四五六七八九十]+)\s*[盒包袋组套]/);
    const ordinary=promoAt<0?raw:raw.slice(0,promoAt);
    const restricted=/会员|起购|起订|领券|券后|用券|满减/.test(ordinary);
    rows.push({label,unit,total,pieces,packs:1,raw,conditional:restricted,
      comparable:!restricted && pieces===count,condition:restricted?'购买条件待核实':'普通购买'});
    if(promoAt<0 || !pieces)continue;
    const clause=raw.slice(promoAt);
    const coupon=new RegExp('^(?:购买|买|满|购)\\s*('+PP.countDigits+')\\s*'+unit+'[^。;\\n]{0,28}?(?:合计实付|实付|总价|合计|共付)\\s*[¥￥]?\\s*(\\d+(?:\\.\\d{1,2})?)\\s*元').exec(clause);
    if(coupon && /券|优惠|折扣/.test(coupon[0])){
      const packs=PP.pieceCount(coupon[1]);
      if(bounded(packs) && packs>=2)rows.push({label,unit,packs,pieces:pieces*packs,total:PP.money(coupon[2]),
        comparable:false,conditional:true,condition:coupon[0],raw});
    }
  }
  return rows;
}

function analyze(decision,brief,stock) {
  const {pack}=brief, offers=offerRows(brief), options=decision.options||[];
  // Use one ordinary purchase at the same piece count as a positioning reference.
  // Different purchase commitments and promotional thresholds stay visible separately.
  const anchors=offers.filter(o=>o.comparable).map(o=>o.total).sort((a,b)=>a-b);
  const viable=options.filter(o=>o.contribution>0 && o.price>=decision.target);
  if(anchors.length && (!options.length || viable.length)){
    const mid=Math.floor(anchors.length/2);
    const anchor=anchors.length%2?anchors[mid]:(anchors[mid-1]+anchors[mid])/2;
    const chosen=viable.length?viable.reduce((best,o)=>Math.abs(o.price-anchor)<Math.abs(best.price-anchor)?o:best).price:
      Math.max(Math.ceil(anchor),decision.target??0);
    decision.price=chosen;decision.contribution=decision.cost==null?null:chosen-decision.cost-Math.round(chosen*decision.fee/10000);
    decision.basis='同数量普通报价与成本试算';
    decision.packAnchor=anchor;
  }
  decision.unit=pack.sale;
  const trade=brief.comparison;
  let equivalence=null;
  if(trade && decision.cost!=null){
    const contribution=p=>p-decision.cost-Math.round(p*decision.fee/10000);
    const goal=contribution(trade.from)*trade.units, per=contribution(trade.to);
    const needed=goal>0 && per>0?Math.ceil(goal/per):null;
    equivalence={...trade,goal,per,needed,extra:needed==null?null:needed-trade.units,within:stock==null?null:needed!=null && needed<=stock};
  }
  return {...brief,offers,equivalence};
}
module.exports={readBrief,analyze};
