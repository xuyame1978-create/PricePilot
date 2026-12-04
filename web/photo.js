'use strict';
const PhotoIntake = (() => {
  const model = typeof module === 'object' && module.exports ? require('./model') : PP;
  const kinds = { label:'吊牌 / 洗水标', invoice:'采购单' };
  const labels = {name:'品名',brand:'品牌',style:'厂家款号',spec:'尺码 / 规格',attributes:'面料成分及比例',quantity:'进货件数',purchase:'单件进货价（元）',amount:'原单行金额（元）'};
  const keysFor = kind => Object.keys(labels).filter(k => kind==='invoice' || !['quantity','purchase','amount'].includes(k));
  const clean = (value,max=450) => typeof value==='string' || typeof value==='number' ? String(value).trim().slice(0,max) : '';
  const flatten = s => String(s).normalize('NFKC').replace(/\s/g,'').toLowerCase();
  function normalize(raw) {
    if(!Object.hasOwnProperty.call(kinds,raw?.kind) || !Array.isArray(raw.rows)) throw Error('无法判断资料类型，请重拍或手动核对。');
    if(raw.rows.length>100)throw Error('单张图片的明细超过 100 行，请分段拍摄。');
    const seen=new Set();
    const rows=raw.rows.map((r,i)=>{
      if(!r || typeof r!=='object')throw Error('模型返回了无法核对的行。');
      const line=Number(r.line??(i+1));
      if(!Number.isInteger(line)||line<1||line>9999||seen.has(line))throw Error('识别出的行号有冲突，请重新识别或手动分行。');
      seen.add(line);
      const evidence=clean(r.evidence,1500);
      const values={},uncertain=[];
      for(const key of keysFor(raw.kind)){
        const value=clean(r.fields?.[key]);
        const numeric=['quantity','purchase','amount'].includes(key);
        const text=evidence.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1');
        const witnessed=numeric ? (text.match(/\d+(?:\.\d+)?/g)||[]).some(n=>Number(n)===Number(value)) : flatten(text).includes(flatten(value));
        const valid=!!value && !/待确认|无法识别|看不清|未知/.test(value) && witnessed &&
          (!numeric || /^\d+(?:\.\d{1,2})?$/.test(value)) && !(Array.isArray(r.uncertain) && r.uncertain.includes(key));
        if(!valid)uncertain.push(key);
        values[key]=valid?value:'';
      }
      const b=r.box;
      const box=Array.isArray(b)&&b.length===4&&b.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)&&b[2]>b[0]&&b[3]>b[1]?b:null;
      return {line,evidence,box,values,uncertain};
    });
    return {kind:raw.kind,rows,warning:clean(raw.warning,400)};
  }
  function moneyField(v,label) {return v==null || String(v).trim()==='' ? null : model.money(v,label, label===labels.amount?1e11:1e6);}
  function checkLine(v) {
    const qty=v.quantity==null || v.quantity===''?null:model.quantity(v.quantity,false);
    const price=moneyField(v.purchase,labels.purchase),amount=moneyField(v.amount,labels.amount);
    const expected=qty==null || price==null ? null : qty*price;
    return {qty,price,amount,expected,mismatch:amount!=null && expected!=null && expected!==amount};
  }
  function makeProduct(name,newId) {
    return {id:newId,name,prices:[],base:0,qty:0,cost:null,records:[],plans:[],garment:{
      ...Object.fromEntries(['description','brand','style','spec','attributes','proof','sku','supplier'].map(k=>[k,''])),
      quantity:null,purchase:null,extra:null,feeBps:null,quotes:[],trial:{price:null,units:null,referenceUnits:null}
    }};
  }
  function apply(data,doc,rows,createId,time) {
    const next=JSON.parse(JSON.stringify(data)),saved=[],duplicates=[];
    const usedTargets=new Set(),seenLines=new Set();
    for(const row of rows){
      const {line,values:v}=row;
      if(!Number.isInteger(line)||line<1||line>9999||seenLines.has(line))throw Error('同一张单据的行号不能重复。');
      seenLines.add(line);
      const same=[...next.products,...(next.trash||[])].find(p=>p.garment?.photos?.some(s=>s.image===doc.image && s.line===line));
      if(same){duplicates.push(line);continue;}
      const name=clean(v.name,120);
      let p=row.target ? next.products.find(p=>p.id===row.target && p.garment) : null;
      if(row.target&&!p)throw Error('目标服装档案已变更，请重新选择。');
      if(!p && !name)throw Error('第 '+line+' 行请补品名，或选择已有的服装档案。');
      if(p && usedTargets.has(p.id))throw Error('采购单上不同行应分别存档，请核对要更新的档案。');
      const check=checkLine(doc.kind==='invoice'?v:{});
      if(check.mismatch)throw Error('第 '+line+' 行的数量 × 单价与原单金额不同，请对照原图修正。');
      const written={};
      for(const key of keysFor(doc.kind)){
        if(clean(v[key]))written[key]=clean(v[key]);
      }
      if(!Object.keys(written).length)throw Error('第 '+line+' 行至少要确认一个字段。');
      if(!p){p=makeProduct(name,createId());next.products.push(p);}
      usedTargets.add(p.id);
      const g=p.garment;
      if(written.name)p.name=name;
      for(const k of ['brand','style','spec','attributes'])if(written[k])g[k]=written[k];
      if(check.price!=null)g.purchase=check.price;
      if(check.qty!=null)g.quantity=check.qty;
      p.cost=g.purchase==null||g.extra==null?null:g.purchase+g.extra;
      if(!g.photos)g.photos=[];
      g.photos.push({...doc,line,box:row.box,evidence:row.evidence,read_values:row.readValues,confirmed:written,
        pending:keysFor(doc.kind).filter(k=>!written[k]),line_total_yuan:check.amount==null?null:check.amount/100,
        calculated_total_yuan:check.expected==null?null:check.expected/100,confirmed_at:time});
      g.updatedAt=time;
      saved.push(p.id);
    }
    if(saved.length)next.current=saved[0];
    return {next,saved,duplicates};
  }
  return {kinds,labels,keysFor,normalize,checkLine,apply};
})();
if(typeof module!=='undefined' && module.exports)module.exports=PhotoIntake;
