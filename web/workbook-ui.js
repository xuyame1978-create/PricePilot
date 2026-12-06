'use strict';
let workbookDraft=null;
const opBook=OperatingWorkbook;
function excelScopeDraft(){
  const c=interviewContext();
  return {sheets:[],file:'',month:c.month,store:c.store,idx:0,busy:false,pending:false,request:0,choices:new Map()};
}
function workbookDiscard(){
  workbookDraft?.worker?.terminate();
  workbookDraft=null;
}
function workbookPage(){
  const d=workbookDraft ||= excelScopeDraft();
  return `<section class="wb-page"><div class="row"><h1>导入经营 Excel</h1><a href="#interview">返回经营访谈</a></div>
    <div class="store-sheet wb-start"><label class="primary file"><span id="wb-pick-label">${d.file?'选择另一份 Excel':'选择本机 Excel 文件'}</span><input type="file" id="wb-file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"></label>
    <p class="footnote">支持 .xlsx 和 .xls，最大 16 MB。确认前可切到其他栏目，本次打开应用期间可回来继续核对。</p>
    <details><summary>表格需要哪些列？</summary><p>销售明细可含日期、门店、净销售额和已售商品成本，也可用实际成交单价和数量换算。费用流水可用日期、项目和金额。全店月报可把各项开支分别放在各列，自定义表头可在核对时调整。</p></details>
    <p id="wb-loading" role="status"></p><p id="wb-error" class="error" role="alert"></p></div>
    <div class="store-sheet wb-preview" id="wb-preview" hidden><h2 id="wb-filename"></h2><div class="wb-scope"><label>核算月份<input id="wb-month" type="month" list="wb-months"></label><datalist id="wb-months"></datalist>
    <label>门店（留空合计全部）<input id="wb-store" list="wb-stores" maxlength="100"></label><datalist id="wb-stores"></datalist></div>
    <div id="wb-summary"></div></div>
    <div class="store-links"><button type="button" data-act="wb-apply" class="primary" hidden>确认范围与金额，填入访谈</button>
    <button type="button" data-act="wb-discard" class="secondary">取消本次导入</button></div></section>`;
}
function workbookDraw(){
  const d=workbookDraft;
  if(!d||page!=='workbook')return;
  $('#wb-pick-label').textContent=d.file?'选择另一份 Excel':'选择本机 Excel 文件';
  $('#wb-file').disabled=d.busy;
  $('#wb-loading').textContent=d.busy?'正在保存到经营访谈…':!d.pending?'':d.out?'正在更新汇总…':'正在本机读取 '+d.file+'…';
  $('#wb-error').textContent=d.error||'';
  $('#wb-preview').hidden=!d.out;
  $('#wb-preview').inert=d.busy;
  $('#wb-summary').inert=d.pending;
  const apply=$('[data-act=wb-apply]');
  apply.hidden=!d.out;
  apply.disabled=d.pending||d.busy||!d.out||d.out.problems.length>0||!d.out.results.some(t=>t.usable);
  $('[data-act=wb-discard]').disabled=d.busy;
  if(!d.out)return;
  $('#wb-filename').textContent='核对 '+d.file;
  for(const key of ['month','store']){
    const input=$('#wb-'+key);
    if(input!==document.activeElement)input.value=d[key];
    $('#wb-'+key+'s').innerHTML=d.out[key+'s'].map(v=>'<option value="'+esc(v)+'">').join('');
  }
  if(d.pending||d.busy)return;
  $('#wb-summary').innerHTML=workbookPreview(d);
  const map=$('#wb-map');
  map.addEventListener('toggle',()=>{
    if(!map.isConnected||map.open===!!d.mapOpen)return;
    d.mapOpen=map.open;
    map.querySelector('.wb-map-fields').innerHTML=map.open?workbookMapping(d):'';
  });
}
function wbOption(v,t,choice){return '<option value="'+esc(v)+'" '+(v===choice?'selected':'')+'>'+esc(t)+'</option>';}
function sourceSummary(t){return [...t.sources].map(([s,n])=>s+'（'+n+' 行）').join('、');}
function wbValues(d){
  const entry=interviewContext().root.cases[JSON.stringify([d.month,d.store])];
  return entry?.answers||{};
}
function wbPrior(a,k,book){
  if(k==='revenue'&&a.revenueMode==='ledger')return a.ledgerStamp===book.stamp?financeMoney(book.net)+'（账本）':'账本待确认';
  const cents=Finance.numeric(k,a[k]);return cents==null?'未填':financeMoney(cents);
}
function workbookMapping(d){
  const s=d.sheets[d.idx],out=d.out;
  const choose=(all,v)=>(v==='clarify'?wbOption('clarify','请确认收入口径',v):'')+wbOption('','忽略',v)+all.map(k=>wbOption(k,opBook.label(k),v)).join('');
  const stat=out.notes.find(x=>x.name===s.name);
  const categories=[...(stat?.categories||[])];
  const catPage=Math.max(0,Math.min(d.catPage||0,Math.ceil(categories.length/30)-1));
  const pageNames=categories.slice(catPage*30,catPage*30+30);
  const headerRows=s.rows.slice(0,Math.max(50,s.header+1)).map((v,i)=>v?wbOption(String(i),'第 '+(i+1)+' 行 · '+v.filter(x=>x!=null).slice(0,3).join(' / ').slice(0,64),String(s.header)):'').join('');
  return '<label>哪一行是列名？<select id="wb-header">'+headerRows+'</select></label><div class="wb-mapping">'+s.headers.map((h,i)=>'<label>'+esc(h||'第 '+(i+1)+' 列')+'<select data-wb-col="'+i+'">'+choose(opBook.columns,s.map[i])+'</select></label>').join('')+'</div>'+
    ([...categories].length?'<p>科目流水里的项目分别算作什么？</p>'+(categories.length>30?'<label>科目分页<select id="wb-cat-page">'+Array.from({length:Math.ceil(categories.length/30)},(_,i)=>wbOption(String(i),'第 '+(i+1)+' 页',String(catPage))).join('')+'</select></label>':'')+'<div class="wb-mapping">'+pageNames.map(name=>'<label>'+esc(name)+'<select data-wb-category="'+esc(name)+'">'+choose(opBook.targets,s.categoryMap.has(name)?s.categoryMap.get(name):opBook.guess(name))+'</select></label>').join('')+'</div>':'')+
    '<label><input type="checkbox" id="wb-reverse" '+(s.reverse?'checked':'')+'> 这张表的费用以负数记账，换算成正成本</label><label><input type="checkbox" id="wb-empty-deductions" '+(s.blankDeductions?'checked':'')+'> 已核对，空白优惠或退款金额代表 0</label>';
}
function workbookPreview(d){
  const s=d.sheets[d.idx],out=d.out,old=wbValues(d),book=Finance.ledger(db,d.month,d.store);
  const fill=out.results.map(t=>{
    const incomplete=out.notes.some(n=>(n.badDate||n.missingStore)&&t.sources.has(n.name));
    const effective=t.key==='revenue'&&old.revenueMode==='ledger' || Finance.numeric(t.key,old[t.key])!=null;
    const checked=t.usable && (d.choices.get(t.key)??(!incomplete && t.sources.size===1 && !(t.key==='revenue'&&old.revenueMode==='ledger') && (!effective || Finance.numeric(t.key,old[t.key])===t.cents)));
    return '<tr><td><input type="checkbox" name="take" value="'+t.key+'" aria-label="采用'+esc(opBook.label(t.key))+'" '+(checked?'checked ':'')+(t.usable?'':'disabled')+'></td><td>'+esc(opBook.label(t.key))+'</td><td>'+esc(wbPrior(old,t.key,book))+'</td><td>'+(t.usable?financeMoney(t.cents):'待修正')+'</td><td><details><summary>'+esc(sourceSummary(t)||'查看行号')+'</summary>'+t.examples.map(v=>'<p>'+esc(v.sheet)+' 第 '+v.row+' 行 · '+financeMoney(v.cents)+'</p>').join('')+(t.invalid?'<p>'+t.invalid+' 行有空白、错误或无缓存金额：'+esc(t.bad.join('、'))+'</p>':'')+(!t.usable&&!t.invalid?'<p>请核对收支正负号或金额范围。</p>':'')+'</details></td></tr>';
  }).join('');
  const warnings=out.notes.map(n=>'<li><b>'+esc(n.name)+'</b> · 范围内 '+n.used+' 行'+(n.other?'，其他范围 '+n.other+' 行':'')+(n.summary?'，跳过合计或重复表头 '+n.summary+' 行':'')+(n.badDate?'，日期无效 '+n.badDate+' 行':'')+(n.missingStore?'，缺门店 '+n.missingStore+' 行':'')+(n.unmapped?'，未采用科目 '+n.unmapped+' 行':'')+(n.noDate?'；无日期列，按所选月份归属':'')+(n.noStore?'；无门店列，按所选门店范围归属':'')+(n.ignored.length?'。忽略列：'+esc(n.ignored.join('、')):'')+'</li>').join('');
  const options=d.sheets.map((v,i)=>wbOption(String(i),(v.enabled?'✓ ':'')+v.name,String(d.idx))).join('');

  return '<div class="wb-scope"><label>核对工作表<select id="wb-sheet">'+options+'</select></label><label class="wb-check"><input id="wb-enable" type="checkbox" '+(s.enabled?'checked':'')+'>采用这张表</label></div>'+
    '<details id="wb-map" '+(d.mapOpen?'open':'')+'><summary>调整表头、对应字段与收支科目</summary><div class="wb-map-fields">'+(d.mapOpen?workbookMapping(d):'')+'</div></details>'+
    '<p>金额按人民币元，分、万元或外币请先换算。同一笔钱只选一个来源。净销售额按退款及优惠后的金额采用；折前销售额会减去映射的优惠和退款。单价换算须使用实际成交单价。</p><details><summary>纳入和跳过了哪些行？</summary><ul>'+warnings+'</ul></details>'+
    '<h3>将写入本月访谈的金额</h3><p>勾选要采用的项目。已有不同金额的项目默认保留原值。来自多张表的同一科目，请先排除重叠后再勾选。日期或门店缺失导致漏行时，先核对跳过的行。重新导入按月替换所选项目。</p>'+
    (out.products?'<p>识别到 '+out.products.count+' 款商品。采用净销售额会更新决策看板的商品比较；同时采用已售进货成本可查看各款毛利。</p>':'')+
    (fill?'<div class="wb-table"><table><thead><tr><th>采用</th><th>项目</th><th>原值</th><th>Excel 汇总</th><th>来源</th></tr></thead><tbody>'+fill+'</tbody></table></div>':'<p>当前没有可用金额。请核对月份、门店、工作表和字段对应。</p>')+
    (out.problems.length?'<p class="error">'+esc(out.problems.join(' '))+'</p>':'')+
    '<p class="footnote">采用成本明细会切换到“全店月度实际成本”。未勾选的金额保留。</p>';
}
function workbookFailure(d,message){
  if(workbookDraft!==d)return;
  d.worker?.terminate();d.worker=null;d.pending=false;d.out=null;d.error=message;
  workbookDraw();
}
function workbookRequest(d,file){
  const id=++d.request;
  const settings=file?undefined:d.sheets.map(({rows,name,date1904,...config})=>config);
  d.pending=true;d.error='';
  workbookDraw();
  d.worker.postMessage({id,file,settings,scope:{month:d.month,store:d.store}},file?[file]:[]);
}
async function workbookLoad(input){
  const file=input.files?.[0];
  if(!file||workbookDraft?.busy)return;
  input.value='';
  if(!/\.(xlsx|xls)$/i.test(file.name)||file.size>16*1024*1024){
    workbookDraft.error='请选择 16 MB 以内的 .xls 或 .xlsx 文件。';workbookDraw();return;
  }
  workbookDiscard();
  const d=workbookDraft=excelScopeDraft();
  d.file=file.name;d.pending=true;workbookDraw();
  try{
    const bytes=await file.arrayBuffer();
    if(workbookDraft!==d)return;
    d.worker=new Worker('/workbook-worker.js');
    d.worker.onerror=e=>workbookFailure(d,e.message||'未能在本机读取工作簿，请重新选择文件。');
    d.worker.onmessage=({data})=>{
      if(workbookDraft!==d||data.id!==d.request)return;
      if(data.error){workbookFailure(d,data.error);return;}
      if(data.preview){d.sheets=data.preview;Object.assign(d,data.scope);}
      d.out=data.totals;d.pending=false;workbookDraw();
    };
    workbookRequest(d,bytes);
  }catch(e){workbookFailure(d,e.message);}
}
function workbookChange(el){
  const d=workbookDraft;if(!d||!d.sheets.length)return;
  const s=d.sheets[d.idx];d.mapOpen=$('#wb-map')?.open??d.mapOpen;
  if(el.name==='take'){d.choices.set(el.value,el.checked);return;}
  if(el.id==='wb-sheet'){d.idx=Number(el.value);d.catPage=0;workbookDraw();return;}
  else if(el.id==='wb-cat-page'){d.catPage=Number(el.value);workbookDraw();return;}
  else if(el.id==='wb-empty-deductions')s.blankDeductions=el.checked;
  else if(el.id==='wb-enable')s.enabled=el.checked;
  else if(el.id==='wb-header')opBook.mapHeader(s,Number(el.value));
  else if(el.id==='wb-reverse')s.reverse=el.checked;
  else if(el.id==='wb-month'){if(!/^\d{4}-(0[1-9]|1[012])$/.test(el.value)){el.value=d.month;return;}d.month=el.value;d.choices.clear();}
  else if(el.id==='wb-store'){d.store=el.value.trim();d.choices.clear();}
  else if(el.hasAttribute('data-wb-col'))s.map[Number(el.dataset.wbCol)]=el.value;
  else if(el.hasAttribute('data-wb-category'))s.categoryMap.set(el.dataset.wbCategory,el.value);
  else return;
  workbookRequest(d);
}
async function workbookApply(){
  const d=workbookDraft;if(!d||d.busy||d.pending||!d.out||d.out.problems.length)return;
  const selected=new Set([...main.querySelectorAll('[name=take]:checked')].map(el=>el.value));
  const totals=d.out.results.filter(t=>t.usable&&selected.has(t.key));
  if(!totals.length){d.error='请先勾选要采用的项目。';workbookDraw();return;}
  const root=interviewContext().root,key=JSON.stringify([d.month,d.store]),previous=root.cases[key];
  const oldScope={month:root.month,store:root.store};
  const entry={...previous,step:0,answers:{...previous?.answers},sources:{...previous?.sources}};
  for(const t of totals){
    const value=(t.cents/100).toFixed(2);
    entry.answers[t.key]=value;
    entry.sources[t.key]={file:d.file,detail:sourceSummary(t),value,rows:t.count};
  }
  if(selected.has('revenue')){
    entry.answers.revenueMode='manual';
    const ranked=d.out.products;
    if(ranked){
      const costs=selected.has('goods');
      entry.productEvidence={...ranked,file:d.file,costs,sourceRows:totals.find(t=>t.key==='revenue').count};
      if(!costs)Object.assign(entry.productEvidence,{leader:{...ranked.leader,cost:null},best:null,weak:null,missing:ranked.count});
    }else delete entry.productEvidence;
  }
  if(Finance.monthly.some(k=>selected.has(k)))entry.answers.costMode='actual';
  if(selected.has('ownerMonth'))entry.answers.ownerMode='monthly';
  if(selected.has('dep'))entry.answers.assetMode='monthly';
  d.busy=true;workbookDraw();
  root.cases[key]=entry;root.month=d.month;root.store=d.store;
  try{await persist();}catch(e){if(previous)root.cases[key]=previous;else delete root.cases[key];if(root.month===d.month&&root.store===d.store)Object.assign(root,oldScope);d.busy=false;d.error=e.message;workbookDraw();return;}
  workbookDiscard();
  if(page==='workbook')go('interview');
  else if(page==='interview')$('[data-act=wb-start]').textContent='导入经营 Excel';
  notify('已填入 '+totals.length+' 个项目，未提供的资料可继续补录。');
}
