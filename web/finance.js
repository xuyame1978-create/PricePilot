'use strict';
// Monthly shop interview. Money is in yuan at the boundary and integer cents in calculations.
const Finance=(()=>{
  const sections=['销售额','商品成本','固定开支','老板工时','装修设备','开店投入','历史现金流'];
  const fields={};
  function group(items){
    return items.map(([key,label,hint,unit='元',kind='money'])=>{
      fields[key]={label,hint,unit,kind};return key;
    });
  }
  group([['revenue','这个月全店实际卖了多少钱？','填扣除折扣和退款后的净销售额。合并现金、扫码和平台订单，剔除充值、借款和押金。','元','signed']]);
  const monthly=group([
    ['goods','这个月卖掉的商品，进货或原料共花多少钱？','按已售数量结转成本。还在仓库的货留到卖出时计入。'],
    ['packing','为这些订单用了多少包装费？','含袋、盒、杯和打包耗材。'],
    ['freight','实际承担的运费、配送费是多少？','只填店里承担且未计入进货成本的部分。'],
    ['fees','平台佣金和支付手续费实际扣了多少？','可从收款或平台结算单读取。销售额填扣费前、退款后的数。'],
    ['loss','清仓、报损和退货额外损失是多少？','已经在实收中体现的折价和退款免于再扣。填报废货品成本、退货处理费等未计金额。'],
    ['other','还有多少随订单发生的成本？','例如按单提成。只填上面尚未计入的部分。']
  ]);
  const representative=group([
    ['avg','这款代表商品平均实际卖多少钱一份？','以同一件、盒或杯为单位，用折后成交均价。'],
    ['buy','每份商品的进货或原料成本是多少？','饮品可按一杯实际用料核算。'],
    ['pack','每份包装花多少钱？','按同一个销售单位分摊袋、盒或杯。'],
    ['ship','每份由本店承担的物流成本是多少？','剔除已经计入进货价的运费。'],
    ['markdown','每卖一份要摊多少滞销或清仓损失？','填尚未体现在平均成交价中的预计损失。'],
    ['returns','每份要摊多少无法收回的退货损失？','例如退货运费、无法二次销售的损耗，避免与退款重复。'],
    ['extra','每份还有哪些其他变动支出？合计多少？','含其他随销量发生的费用。'],
    ['rate','每收 100 元，平台和支付渠道扣多少钱？','例如费率 2% 填 2。','%','rate']
  ]);
  group([['unbooked','账本成本之外，还有多少钱需要补计？','核对账本未含的手续费、报损、包装和退货处理费。已记金额免于再扣，全部齐全请填 0。']]);
  const fixed=group([
    ['rent','这个月应分摊多少房租？','按月分摊，押金另记。'],
    ['staff','员工工资、社保和福利一共多少？','含本月已计入经营开支的老板薪酬；之后只补未计部分。'],
    ['utilities','水电和物业的固定部分是多少？','已算进商品成本的按量用电免于再填。'],
    ['marketing','这个月的固定推广费是多少？','填广告、门店活动等尚未计入单笔订单的费用。'],
    ['repairs','维修和日常维护花了多少？','大件设备购置在装修设备环节登记。'],
    ['misc','还有哪些固定经营支出？合计多少？','例如软件订阅、保险、经营税费和其他月度杂费。']
  ]);
  group([
    ['ownerMonth','你估计自己的这份劳动每月值多少钱？','如果去别处上班，或请人替你做同样的工作，你认可的月薪是多少？'],
    ['hours','你典型的一天实际为这家店工作几小时？','开门营业、备货、采购和打烊都算。','小时/天','hours'],
    ['days','这个月你实际工作了几天？','按本月实际出勤填写。','天','days'],
    ['wage','请人替你做这份工作，合理时薪是多少？','按你自己认可的替代工资填写。','元/小时'],
    ['paid','其中已经记入本月固定开支的老板薪酬是多少？','没有记入请填 0。经济口径只补足尚未覆盖的劳动价值。'],
    ['dep','这个月应计的装修、设备折旧一共多少？','有现成折旧表时直接填写本月金额。']
  ]);
  const assets=[['fit','装修'],['equip','家具、货架和设备']];
  for(const [key,name] of assets)group([
    [key+'Cost',name+'投入多少钱？','填本月仍在折旧期的投入原值。没有这一类请填 0。'],
    [key+'Residual',name+'预计到期还能收回多少钱？','填预计残值。预计无残值请填 0。'],
    [key+'Life',name+'计划分多少个月使用？','填总使用月数。年限不同或只使用部分月份可选直接填写月折旧。','月','months']
  ]);
  const capital=group([
    ['initialAssets','开业时装修、家具和设备实际付了多少？','只填开店时的购置支出，后续添置的另行核对。'],
    ['transfer','不可收回的转让费是多少？','转让费中预计可回收的部分请另列。'],
    ['refTransfer','可回收的转让投入当初付了多少？','如果已经含在资产购置款里，不再重复填写。'],
    ['deposit','开业时交了多少可退押金？','例如租赁保证金。'],
    ['opening','还有多少一次性开办支出？','如开业筹备和证照。'],
    ['initialStock','第一批库存实际付了多少钱？','这是开店占用的现金，售出部分才进入经营成本。']
  ]);
  group([
    ['lease','租约还剩几个月？','用于核对期末回收的时间。','月','duration'],
    ['depositBack','预计租约结束实际能退回多少押金？','按预计可收回金额填写。'],
    ['terminal','期末预计还能收回多少库存、设备和转让款？','填处置费用扣除后的净额，剔除已单列的押金。']
  ]);
  function numeric(key,value){
    if(value==null || String(value).trim()==='')return null;
    const n=Number(value),kind=fields[key]?.kind;
    if(!Number.isFinite(n)||Math.abs(n)>1e10 || (kind!=='signed'&&n<0))return null;
    if(kind==='rate'&&n>=100 || kind==='hours'&&n>24 || kind==='days'&&(!Number.isInteger(n)||n>31))return null;
    if((kind==='months'||kind==='duration')&&(!Number.isInteger(n)||n>1200||(kind==='months'&&n<1)))return null;
    if(!/^-?\d+(\.\d{1,2})?$/.test(String(value).trim()))return null;
    return ['hours','days','months','duration','rate'].includes(kind)?n:Math.round(n*100);
  }
  function ledger(db,month,store){
    const rows=[...(db.products||[]),...(db.trash||[])].flatMap(p=>p.records||[]).filter(r=>!r.demo && r.date?.slice(0,7)===month && (!store||store===r.store));
    let net=0,cost=0,missing=0;
    for(const r of rows){
      net+=r.net;
      const wasted=r.period?.wasted||0;
      if(!Number.isSafeInteger(r.cost)||(wasted&&!Number.isSafeInteger(r.unitCost)))missing++;
      else cost+=r.cost+wasted*(r.unitCost||0);
    }
    return {count:rows.length,net,cost,missing,stamp:[rows.length,net,cost,missing].join('/')};
  }
  function flows(text){
    if(!String(text||'').trim())return null;
    const values=text.trim().split(/[,，、;；\s]+/).map(s=>numeric('revenue',s));
    return values.every(n=>n!=null)?values:null;
  }
  function calculate(a,book){
    const get=k=>numeric(k,a[k]);
    const sum=keys=>{const vals=keys.map(get);return vals.every(v=>v!=null)?vals.reduce((s,v)=>s+v,0):null;};
    const confirmed=book.count>0 && a.ledgerStamp===book.stamp;
    const revenue=a.revenueMode==='ledger'?(confirmed?book.net:null):get('revenue');
    let contribution=null,margin=null;
    if(a.costMode==='ledger' && confirmed && a.revenueMode==='ledger' && !book.missing && get('unbooked')!=null)
      contribution=revenue-book.cost-get('unbooked');
    if((a.costMode||'actual')==='actual' && revenue!=null && sum(monthly)!=null)contribution=revenue-sum(monthly);
    if(a.costMode==='unit' && get('avg')>0 && get('rate')!=null){
      const costs=sum(['buy','pack','ship','markdown','returns','extra']);
      if(costs!=null){
        margin=1-get('rate')/100-costs/get('avg');
        if(revenue!=null && revenue>=0)contribution=Math.round(revenue*margin);
      }
    }
    if(margin==null && revenue>0 && contribution!=null)margin=contribution/revenue;
    const overhead=sum(fixed);
    let labor=null,dep=null;
    if(a.ownerMode==='exclude')labor=0;
    if(a.ownerMode==='monthly' && get('ownerMonth')!=null && get('paid')!=null)labor=Math.max(0,get('ownerMonth')-get('paid'));
    if(a.ownerMode==='hourly' && ['hours','days','wage','paid'].every(k=>get(k)!=null))labor=Math.max(0,Math.round(get('hours')*get('days')*get('wage'))-get('paid'));
    if(a.assetMode==='none')dep=0;
    if(a.assetMode==='monthly')dep=get('dep');
    if(a.assetMode==='items'){
      const parts=assets.map(([key])=>{
        const cost=get(key+'Cost'),res=get(key+'Residual'),life=get(key+'Life');
        return cost===0?0:cost!=null && res!=null && res<=cost && life>0?(cost-res)/life:null;
      });
      if(parts.every(v=>v!=null))dep=Math.round(parts[0]+parts[1]);
    }
    const cash=contribution!=null && overhead!=null?contribution-overhead:null;
    const economic=cash!=null && labor!=null && dep!=null?cash-labor-dep:null;
    const initial=sum(capital),history=flows(a.flows);
    let balance=null,payback=null;
    if(initial!=null && history){
      balance=-initial;
      if(initial===0)payback=0;
      history.forEach((flow,index)=>{
        const previous=balance;balance+=flow;
        if(payback==null && previous<0 && balance>=0)payback=index-previous/flow;
      });
    }
    const recovery=sum(['depositBack','terminal']),lease=get('lease');
    const cashTarget=margin>0 && overhead!=null?overhead/margin:null;
    const economicTarget=cashTarget!=null && labor!=null && dep!=null?(overhead+labor+dep)/margin:null;
    const unitMargin=a.costMode==='unit' && margin>0?get('avg')*margin:null;
    return {revenue,contribution,overhead,margin,labor,dep,cash,economic,initial,balance,payback,recovery,
      cashFloor:cashTarget==null?null:Math.ceil(cashTarget-1e-8),
      economicFloor:economicTarget==null?null:Math.ceil(economicTarget-1e-8),
      cashSafety:cashTarget!=null && revenue>0?1-cashTarget/revenue:null,
      economicSafety:economicTarget!=null && revenue>0?1-economicTarget/revenue:null,
      cashUnits:unitMargin && cashTarget!=null?Math.ceil(overhead/unitMargin-1e-10):null,
      economicUnits:unitMargin && economicTarget!=null?Math.ceil((overhead+labor+dep)/unitMargin-1e-10):null,
      recoveryTarget:cashTarget!=null && labor!=null && initial!=null && recovery!=null && recovery<=initial && lease>0
        ?Math.ceil((overhead+labor+(initial-recovery)/lease)/margin-1e-8):null};
  }
  return {sections,fields,monthly,representative,fixed,assets,capital,numeric,ledger,flows,calculate};
})();
if(typeof module==='object' && module.exports)module.exports=Finance;
