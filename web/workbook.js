'use strict';
// Local workbook intake. Only confirmed period totals are written to an interview.
const OperatingWorkbook=(()=>{
  const xlsx=typeof module==='object'&&module.exports?require('./sheetjs'):globalThis.XLSX;
  const names={
    date:['月份','日期','销售日期','营业日期','交易日期','业务日期','记账日期','所属月份','付款日期','统计月份','时间','交易时间'],
    store:['门店','门店名称','店铺','店名','分店','店铺名称'],
    product:['商品','商品名称','产品名称','品名'],spec:['规格','商品规格','规格型号'],unit:['销售单位','计量单位','单位'],
    item:['项目','费用项目','科目','类别','费用类别','费用类型','收支项目','收支类别','科目名称','项目名称'],
    amount:['金额','发生金额','支出金额','本期金额','本月金额'],
    revenue:['净销售额','实际销售额','实收金额','销售实收','净收入','净营业额','实收','销售收入','销售额','营业额'],
    gross:['折前销售额','原销售额','应收金额','销售原额','销售总额'],
    discount:['优惠金额','折扣额','折扣金额','优惠'],refund:['退款金额','退款额','退款'],
    qty:['销量','数量','销售数量','售出件数','成交数量'],price:['实际成交单价','成交单价','实收单价','折后单价'],
    unitCost:['进货单价','单位进货成本','单位原料成本','单件进货成本'],
    goods:['已售进货成本','商品成本','已售商品成本','主营业务成本','销售成本','已售原料成本'],
    packing:['包装费','包装成本','包装耗材'],freight:['运费','物流费','配送费','运费支出'],fees:['手续费','平台佣金','支付手续费','平台手续费'],
    loss:['报损','报损金额','额外退货损失','清仓损失','退货处理费','报损成本'],other:['其他变动成本','其他订单成本'],
    rent:['房租','租金','门店租金'],staff:['员工工资','工资及福利','工资','员工工资及福利','工资社保'],utilities:['水电物业','水电费','物业费','固定水电物业'],
    marketing:['营销费','广告费','推广费'],repairs:['维修费','维护费','维修维护'],misc:['其他固定开支','其他固定费用','其他固定支出'],
    paid:['已计入固定开支的老板薪酬','已计老板工资'],ownerMonth:['老板月劳动价值','老板月机会成本'],
    dep:['月折旧','本月折旧','折旧费'],initialAssets:['开业资产投入','开业设备装修投入'],transfer:['不可回收转让费'],refTransfer:['可回收转让投入'],
    deposit:['开业押金','可退押金'],opening:['一次性开办费'],initialStock:['首批库存投入','初始库存投入'],depositBack:['期末可退押金'],terminal:['期末资产库存净回收']
  };
  const special=['date','store','product','spec','unit','item','amount','gross','discount','refund','qty','price','unitCost'];
  const targets=Object.keys(names).filter(k=>!special.includes(k));
  const labels={date:'日期或月份',store:'门店',item:'收支科目',amount:'科目对应金额',revenue:'净销售额（已扣优惠和退款）',gross:'折前销售额（须扣优惠和退款）',qty:'成交数量',price:'实际成交单价',unitCost:'已售商品单位进货成本',goods:'已售商品进货成本',other:'其他变动成本',misc:'其他固定开支',paid:'已计老板工资',ownerMonth:'老板整月劳动价值'};
  const label=k=>labels[k]||names[k]?.[0]||'忽略';
  const clean=v=>String(v??'').normalize('NFKC').trim();
  const token=v=>clean(v).replace(/\s+/g,'').replace(/\((?:人民币|人民币元|元|件|盒|双|杯|元\/[件盒双杯])\)$|[/／]元$|元$/g,'').toLowerCase();
  const byName=new Map(Object.entries(names).flatMap(([key,list])=>list.map(n=>[token(n),key])));
  function guess(v){
    const text=clean(v);
    if(/元\s*[/／]\s*(件|盒|杯|双|个)/.test(text)){
      if(/进货|原料|商品成本/.test(text))return 'unitCost';
      if(/成交|折后|实收/.test(text))return 'price';
      return '';
    }
    return byName.get(token(text))||'';
  }
  const columns=Object.keys(names);
  function read(raw){
    const b=new Uint8Array(raw);
    if(b.length>16*1024*1024)throw Error('文件超过 16 MB，请按年份或门店拆分后导入。');
    if(!((b[0]===80&&b[1]===75)||(b[0]===208&&b[1]===207)))throw Error('请选择真正的 .xlsx 或 .xls 工作簿。');
    let wb;
    try{wb=xlsx.read(b,{type:'array',cellFormula:true,cellText:true,sheetStubs:true,sheetRows:30002});}
    catch{throw Error('无法读取工作簿。请在 Excel 中解除密码保护并重新保存。');}
    const sheets=[];
    for(const [i,name] of wb.SheetNames.entries()){
      const ws=wb.Sheets[name];if(!ws||!ws['!ref'])continue;
      const range=xlsx.utils.decode_range(ws['!fullref']||ws['!ref']);
      if(range.e.r>=30000 || range.e.c>=200)throw Error('工作表「'+name+'」的使用范围超过 3 万行或 200 列，请移除空白格式或拆表。');
      const rows=[];
      for(const [addr,cell] of Object.entries(ws)){
        if(addr[0]==='!'||(!cell.f && (cell.v==null||cell.t==='z')))continue;
        const {r,c}=xlsx.utils.decode_cell(addr);
        const row=rows[r]||=[];
        if(typeof cell.f==='string'&&/^(?:_xlfn\.)?(SUBTOTAL|AGGREGATE)\(/i.test(cell.f))row.subtotal=true;
        row[c]=cell.t==='e'||(cell.f && (cell.t==='z'||cell.v==null))?NaN:cell.v;
      }
      if(!rows.length)continue;
      const candidates=rows.slice(0,40).map((row,n)=>({n,score:row.reduce((v,cell)=>v+(guess(cell)?1:0),0)})).filter(Boolean);
      const start=candidates.sort((a,b)=>b.score-a.score||a.n-b.n)[0]?.n??0;
      const s={name,rows,header:start,enabled:!wb.Workbook?.Sheets?.[i]?.Hidden,
        date1904:!!wb.Workbook?.WBProps?.date1904,reverse:false,categoryMap:new Map()};
      if(wb.SheetNames.length>1 && /汇总|总览|透视/.test(name))s.enabled=false;
      mapHeader(s,start);sheets.push(s);
    }
    if(!sheets.length)throw Error('工作簿没有可读的数据。');
    return sheets;
  }
  function mapHeader(s,n){
    if(!Number.isInteger(n)||n<0||n>=s.rows.length||!s.rows[n])throw Error('这行没有表头，请选择有列名的一行。');
    s.header=n;s.headers=Array.from(s.rows[n],v=>clean(v));s.map=s.headers.map(guess);s.categoryMap.clear();
    if(s.map.includes('discount')||s.map.includes('refund')){
      s.headers.forEach((h,i)=>{if(['销售额','营业额','销售收入'].includes(token(h)))s.map[i]='clarify';});
    }
  }
  function monthOf(v,is1904){
    const str=clean(v);
    const iso=/^(\d{4})[-/.年]([01]?\d)(?:月|$|[-/. T日])/.exec(str)||/^(\d{4})(\d{2})(?:\d{2})?$/.exec(str);
    if(iso&&+iso[2]>=1&&+iso[2]<=12)return iso[1]+'-'+iso[2].padStart(2,'0');
    if(typeof v==='number'&&v>=1&&v<=2958465){
      const d=xlsx.SSF.parse_date_code(v,{date1904:is1904});if(d)return String(d.y)+'-'+String(d.m).padStart(2,'0');
    }
    return '';
  }
  function decimal(v){
    if(typeof v==='number')return Number.isFinite(v)?v:null;
    let s=clean(v).replace(/^[¥￥]\s*|元$/g,'').trim();
    if(/^\([\d,.]+\)$/.test(s))s='-'+s.slice(1,-1);
    if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s))return null;
    return Number(s.replace(/,/g,''));
  }
  const present=v=>v!=null && v!=='';
  const totalRow=row=>row.some(v=>typeof v==='string' && /^(?:本[月日页]|全[店部]|本期)?(?:小计|合计|总计|汇总)(?:[:：])?$/.test(clean(v)));
  function productHighlights(items){
    if(!items.length)return null;
    let leader=null,best=null,weak=null,missing=0,rows=0;
    for(const item of items){
      rows+=item.rows;
      if(!leader || item.net>leader.net)leader=item;
      if(item.cost==null){missing++;continue;}
      const gross=item.net-item.cost;
      if(!best || gross>best.net-best.cost)best=item;
      if(!weak || gross<weak.net-weak.cost)weak=item;
    }
    return {count:items.length,rows,missing,leader,best,weak};
  }
  function summarize(sheets,scope){
    const results=new Map(),notes=[],months=new Set(),stores=new Set(),problems=[],products=new Map();
    for(const s of sheets){
      if(!s.enabled)continue;
      const pos=k=>s.map.indexOf(k),date=pos('date'),store=pos('store'),category=pos('item'),amount=pos('amount');
      if(s.map.includes('clarify')){problems.push(s.name+' 同时有销售额及优惠或退款，请在字段对应中确认销售额是折前总额还是扣除后的净额。');}
      const duplicate=s.map.find((k,i)=>k && k!=='clarify' && pos(k)!==i);
      if(duplicate){problems.push(s.name+' 有两列都映射到「'+label(duplicate)+'」，请保留一列或拆开核对。');continue;}
      if((category>=0)!==(amount>=0)){problems.push(s.name+' 的科目与金额列须成对选择。');continue;}
      const long=category>=0;
      if(long && s.map.some(k=>targets.includes(k)||['gross','discount','refund','qty','price','unitCost'].includes(k))){
        problems.push(s.name+' 同时选择了科目流水和独立金额列，请仅保留一种布局。');continue;
      }
      const hasNet=pos('revenue')>=0, hasGross=pos('gross')>=0;
      if(!long && pos('qty')<0 && ((!hasNet&&!hasGross&&pos('price')>=0)||(pos('goods')<0&&pos('unitCost')>=0))){
        problems.push(s.name+' 的单价需要对应的成交数量列。');continue;
      }
      const stat={name:s.name,total:0,used:0,other:0,summary:0,badDate:0,missingStore:0,unmapped:0,noDate:date<0,noStore:store<0,categories:new Set(),ignored:s.headers.filter((h,i)=>h&&!s.map[i])};
      notes.push(stat);
      let line=null;
      const add=(key,cents,index)=>{
        if(!key)return;
        if(line && (key==='revenue'||key==='goods'))line[key]=Number.isSafeInteger(cents)?cents:null;
        if(!results.has(key))results.set(key,{key,cents:0,count:0,invalid:0,sources:new Map(),examples:[],bad:[]});
        const t=results.get(key);
        if(!Number.isSafeInteger(cents)){
          t.invalid++;if(t.bad.length<4)t.bad.push(s.name+' 第 '+(index+1)+' 行');return;
        }
        t.cents+=cents;t.count++;
        t.sources.set(s.name,(t.sources.get(s.name)||0)+1);
        if(t.examples.length<4)t.examples.push({sheet:s.name,row:index+1,cents});
      };
      s.rows.forEach((row,i)=>{
        if(i<=s.header||!row.some(present))return;
        if(row.subtotal||totalRow(row)||s.headers.every((h,c)=>!h||clean(row[c])===h)){stat.summary++;return;}
        const rowMonth=date>=0?monthOf(row[date],s.date1904):scope.month,shop=store>=0?clean(row[store]):scope.store;
        if(date>=0&&rowMonth)months.add(rowMonth);if(store>=0&&shop)stores.add(shop);
        if(long&&present(row[category]))stat.categories.add(clean(row[category]));
        stat.total++;
        if(!rowMonth){stat.badDate++;return;}
        if(scope.store && store>=0 && !shop){stat.missingStore++;return;}
        if(rowMonth!==scope.month||(scope.store&&shop!==scope.store)){stat.other++;return;}
        stat.used++;
        line=null;
        const num=k=>decimal(row[pos(k)]);
        const money=(n,k)=>n==null||Math.abs(n)>1e10?null:Math.round(n*(s.reverse&&k!=='revenue'?-100:100));
        if(long){
          const name=clean(row[category]),key=s.categoryMap.has(name)?s.categoryMap.get(name):guess(name);
          if(!targets.includes(key)){stat.unmapped++;return;}
          add(key,money(decimal(row[amount]),key),i);return;
        }
        if(pos('product')>=0 && present(row[pos('product')]))line={};
        for(const k of targets){
          if(pos(k)>=0)add(k,money(num(k),k),i);
        }
        if(!hasNet && (hasGross || (pos('qty')>=0&&pos('price')>=0))){
          const q=num('qty'),p=num('price'),base=hasGross?num('gross'):q==null||p==null?null:q*p;
          const debit=k=>pos(k)<0 || (s.blankDeductions&&!present(row[pos(k)]))?0:num(k);
          const discount=hasGross?debit('discount'):0,refund=debit('refund');
          add('revenue',money([base,discount,refund].every(v=>v!=null)&&discount>=0&&refund>=0?base-discount-refund:null,'revenue'),i);
        }
        if(pos('goods')<0 && pos('unitCost')>=0 && pos('qty')>=0){
          const u=num('unitCost'),q=num('qty');add('goods',money(u==null||q==null?null:u*q,'goods'),i);
        }
        if(line && Number.isSafeInteger(line.revenue)){
          const name=clean(row[pos('product')]),spec=clean(row[pos('spec')]),unit=clean(row[pos('unit')]);
          const key=JSON.stringify([name,spec,unit]);
          const item=products.get(key)||{name,spec,unit,net:0,cost:0,quantity:0,rows:0};
          item.rows++;item.net+=line.revenue;
          const qty=num('qty');
          item.quantity=item.quantity==null||qty==null?null:item.quantity+qty;
          item.cost=item.cost==null||line.goods==null?null:item.cost+line.goods;
          products.set(key,item);
        }
      });
    }
    for(const t of results.values())t.usable=t.count>0&&!t.invalid&&Number.isSafeInteger(t.cents)&&Math.abs(t.cents)<=1e12&&(t.key==='revenue'||t.cents>=0);
    return {results:[...results.values()],products:productHighlights([...products.values()]),notes,months:[...months].sort(),stores:[...stores].sort(),problems};
  }
  return {read,mapHeader,summarize,productHighlights,targets,columns,label,guess,decimal,monthOf};
})();
if(typeof module==='object'&&module.exports)module.exports=OperatingWorkbook;
