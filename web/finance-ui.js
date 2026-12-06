'use strict';
const financeNumber = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const financeMoney = cents => '¥'+financeNumber.format(cents/100);
const financeTopics=[
  ['这个月实际卖了多少钱？','先选要核算的门店和月份。把现金、扫码和平台订单放在同一口径下核对。'],
  ['为了卖出这些商品，花了多少钱？','多商品店可汇总各商品实际成本。只有代表商品资料时，也可以先估算。'],
  ['这个月，开着这家店要花多少钱？','按本月应分摊的金额填写。按季或按年支付的费用先换算到本月。'],
  ['把你自己的时间算进去，这家店还赚钱吗？','请用你自己认可的工资或时薪衡量在店里付出的劳动。'],
  ['装修和设备，每个月用掉多少价值？','店里还在使用的装修、货架、机器，可以按预计使用月份分摊。'],
  ['开这家店，当初一共投了多少钱？','下面用于分析回本。已算出的月度盈亏可以随时查看。'],
  ['开店以来，每个月实际留下多少现金？','这一步选填。使用从开业首月起连续的经营净现金流，才能判断何时收回开店投入。']
];
function interviewContext(){
  const root=db.financeInterview ||= {cases:{}};
  const d=new Date(),last=new Date(d.getFullYear(),d.getMonth()-1,1);
  const month=root.month||last.toLocaleDateString('sv-SE').slice(0,7),store=root.store||'';
  const key=JSON.stringify([month,store]);
  const entry=root.cases[key] ||= {step:0,answers:{}};
  return {root,key,month,store,entry,a:entry.answers,book:Finance.ledger(db,month,store)};
}
function interviewFields(c){
  const a=c.a;
  switch(c.entry.step){
    case 0:return a.revenueMode==='ledger'?[]:['revenue'];
    case 1:return a.costMode==='unit'?Finance.representative:a.costMode==='ledger'?['unbooked']:Finance.monthly;
    case 2:return Finance.fixed;
    case 3:return a.ownerMode==='monthly'?['ownerMonth','paid']:a.ownerMode==='hourly'?['hours','days','wage','paid']:[];
    case 4:return a.assetMode==='monthly'?['dep']:a.assetMode==='items'?Finance.assets.flatMap(([k])=>[k+'Cost',k+'Residual',k+'Life']):[];
    case 5:return [...Finance.capital,'lease','depositBack','terminal'];
    default:return [];
  }
}
function interviewField(c,k){
  const f=Finance.fields[k], whole=['days','months','duration'].includes(f.kind);
  const max={days:31,hours:24,rate:99.99,months:1200,duration:1200}[f.kind]||1e10;
  return `<label class="fi-field"><span>${esc(f.label)}</span><small>${esc(f.hint)}</small>${c.entry.sources?.[k]?`<small class="fi-source">来自 ${esc(c.entry.sources[k].file)} · ${esc(c.entry.sources[k].detail)}</small>`:''}<span class="fi-number"><input type="number" name="${k}" value="${esc(c.a[k]??'')}" min="${f.kind==='signed'?-1e10:f.kind==='months'?1:0}" max="${max}" step="${whole?'1':'0.01'}" placeholder="待填写" aria-label="${esc(f.label)}"><em>${f.unit}</em></span></label>`;
}
function interviewChoice(name,label,value,opts){
  return `<label class="fi-choice">${label}<select name="${name}">${opts.map(([v,s])=>`<option value="${v}" ${v===value?'selected':''}>${s}</option>`).join('')}</select></label>`;
}
function interviewValue(n){return n==null?'待补资料':financeMoney(n);}
function interviewResult(c){
  const r=Finance.calculate(c.a,c.book);
  const amount=(n,id)=>`<strong id="${id}" class="${n<0?'fi-negative':n>0?'fi-positive':''}">${n==null?'待补资料':(n===0?'持平':n>0?'盈利 ':'亏损 ')+(n===0?'':financeMoney(Math.abs(n)))}</strong>`;
  const missing=[];
  if(r.revenue==null)missing.push([0,'核对销售额']);
  if(r.contribution==null)missing.push([1,'补商品成本']);
  if(r.overhead==null)missing.push([2,'补固定开支']);
  if(r.labor==null)missing.push([3,'核对劳动投入']);
  if(r.dep==null)missing.push([4,'核对资产折旧']);
  const basis=c.a.costMode==='unit'?'按代表商品的贡献率推算全店':'按所选门店、月份及已确认成本核算';
  return `<p class="fi-io">输出 · 自动测算</p><h2>本月盈亏</h2><p>${esc(c.month)} · ${esc(c.store||'全部门店合计')}</p>
    <div class="fi-total"><span>经营结余（现金成本口径）</span>${amount(r.cash,'fi-cash')}<small>销售贡献减固定经营开支</small></div>
    <div class="fi-total"><span>计入老板劳动和折旧后</span>${amount(r.economic,'fi-economic')}<small>${c.a.ownerMode==='exclude'?'已选择暂不计老板劳动，仅扣折旧':'扣除尚未计入的老板劳动和本月折旧'}</small></div>
    <p class="fi-basis">${basis}。经营结余与银行账户余额可能不同。</p>
    ${missing.length?`<div class="fi-needed">${missing.map(([s,l])=>`<button type="button" data-act="fi-step" data-step="${s}">${l} →</button>`).join('')}</div>`:''}
    <details><summary>查看计算依据和保本线</summary><dl>${[['净销售额',r.revenue],['减去变动成本后的贡献',r.contribution],['固定经营开支',r.overhead],['老板劳动补计',r.labor],['本月折旧',r.dep],['现金成本口径保本销售额',r.cashFloor],['经济成本口径保本销售额',r.economicFloor]].map(([k,n])=>`<div><dt>${k}</dt><dd>${interviewValue(n)}</dd></div>`).join('')}</dl>
    <p>销售安全边际（当前销售额高出保本线的比例）：现金口径 ${r.cashSafety==null?'待核对':financeNumber.format(100*r.cashSafety)+'%'}，经济口径 ${r.economicSafety==null?'待核对':financeNumber.format(100*r.economicSafety)+'%'}。</p>
    ${r.cashUnits!=null?`<p>代表商品保本销量：现金口径至少 ${r.cashUnits} 份，经济口径 ${r.economicUnits==null?'待核对':'至少 '+r.economicUnits+' 份'}。</p>`:''}
    ${r.recoveryTarget!=null?`<p>按剩余租期收回净开店投入，每月销售额需达 ${financeMoney(r.recoveryTarget)}（计老板劳动，投资额中已有的资产不再重复扣折旧）。</p>`:''}
    <p>${r.margin!=null&&r.margin<=0?'当前销售贡献率不为正，增加销售额无法覆盖额外的固定开支。':'保本销售额按本月贡献率和费用结构测算。'}</p></details>
    <a href="#overview">查看账本经营总览 →</a>`;
}
function interviewModes(c){
  const {entry,a,book}=c;
  if(entry.step===0){
    const excel=c.a.revenueMode!=='ledger'&&c.entry.sources?.revenue;
    const summary=excel?'已从 Excel 填入本月净销售额 '+interviewValue(Finance.numeric('revenue',c.a.revenue))+'。':book.count?`账本中有 ${book.count} 条销售记录，净销售额 ${financeMoney(book.net)}。`:'账本里没有这个月、这个范围的销售记录。';
    return `<div class="fi-ledger"><b>${summary}</b>${book.count?`<p>${excel?'商品账本另有 '+book.count+' 条记录，净销售额 '+financeMoney(book.net)+'。':''}请核对是否包含该范围内全部商品、渠道和退款。</p><button type="button" class="secondary" data-act="fi-ledger">确认覆盖完整，采用账本金额</button>`:''}</div>
      ${a.revenueMode==='ledger'?`<p>${a.ledgerStamp===book.stamp?'已确认使用账本':'账本已变化，请重新确认'}。 <button type="button" class="text" data-act="fi-manual">改为手填全店净销售额</button></p>`:''}`;
  }
  if(entry.step===1){
    const options=[['actual','按全店本月已售商品的实际总成本'],['unit','按一款代表商品估算全店']];
    if((a.revenueMode==='ledger' && a.ledgerStamp===book.stamp && book.count && !book.missing)||a.costMode==='ledger')options.unshift(['ledger','使用已确认范围的账本成本']);
    return interviewChoice('costMode','你的商品成本用哪种口径？',a.costMode||'actual',options)+
      (a.costMode==='ledger'?`<p>账本所记成本（含已知报损）${book.missing?'有 '+book.missing+' 条待补':financeMoney(book.cost)}。若销售范围或金额发生变化，先回到销售额重新核对。</p>`:'');
  }
  if(entry.step===3)return interviewChoice('ownerMode','你希望怎样核算自己的劳动？',a.ownerMode||'',[['','请选择'],['monthly','直接填写每月替代工资'],['hourly','按每天工时、工作天数和时薪估算'],['exclude','我确认这次暂不计自己的劳动成本']]);
  if(entry.step===4)return interviewChoice('assetMode','这家店的折旧怎样核算？',a.assetMode||'',[['','请选择'],['items','按装修和设备分别估算'],['monthly','我有本月的折旧金额'],['none','确认本月没有应计折旧']]);
  return '';
}
function interviewRecovery(c){
  const r=Finance.calculate(c.a,c.book);
  const months=Finance.flows(c.a.flows)?.length;
  return `<label class="fi-field"><span>从开业第一个月起，每月净现金流分别是多少元？</span><small>按时间顺序填，用逗号或换行分隔。净流出写负数，确实为零写 0。已包含进货付款、工资、税费等日常收支，开店投入单列。</small><textarea name="flows" rows="3" maxlength="6000">${esc(c.a.flows||'')}</textarea></label>
    <div class="fi-recovery"><b>开店投入 ${interviewValue(r.initial)}</b><p>${c.a.flows?.trim()&&!months?'请检查每个月的金额，保留两位以内小数。':r.balance==null?'补齐开店投入与连续现金流后，可判断截至记录末月的回收情况。':`截至第 ${months} 个月，累计收支扣除开店投入为 ${financeMoney(r.balance)}。首次回本：${r.payback==null?'尚未达到':'约 '+financeNumber.format(r.payback)+' 个月'}。`}</p><p>租约期末预计可回收 ${interviewValue(r.recovery)}；在实际收到前单列。</p></div>`;
}

function interviewPage(){
  const c=interviewContext(),s=c.entry.step,keys=interviewFields(c);
  const heading=s===0 && c.month===new Date(new Date().getFullYear(),new Date().getMonth()-1,1).toLocaleDateString('sv-SE').slice(0,7)?'上个月，你的店实际卖了多少钱？':financeTopics[s][0];
  return `<section class="fi-page"><header class="fi-heading"><div><p>门店经营访谈</p><h1>${heading}</h1></div><button class="secondary" data-act="fi-scope">${esc(c.month)} · ${esc(c.store||'全部门店')} ▾</button></header>
    <section class="fi-guide" aria-label="首次使用指引"><h2>算清这家店一个月赚多少，以及销售额要达到多少才能保本</h2>
    <ol><li><b>1　准备经营数据</b><span>有销售或费用表，直接导入；没有表也能继续访谈。</span><button type="button" class="primary" data-act="wb-start">${workbookDraft?.file?'继续核对 Excel':'导入经营 Excel'}</button></li>
    <li><b>2　核对并补充</b><span>确认月份、门店和各项成本，只补表里缺少的数字。</span><button type="button" class="text" data-act="fi-next-missing">进入七步访谈 →</button></li>
    <li><b>3　查看盈亏</b><span>对照经营结余、计入老板工时后的收益和保本线。</span><button type="button" class="text" data-act="fi-result">查看测算结果 →</button></li></ol></section>
    <nav class="fi-steps" aria-label="经营访谈问题">${Finance.sections.map((label,i)=>`<button data-act="fi-step" data-step="${i}" ${s===i?'aria-current="step"':''}>${i+1}. ${label}</button>`).join('')}</nav>
    <div class="fi-layout"><section class="fi-card"><p class="fi-io">输入 · ${Finance.sections[s]}</p><p class="fi-intro">${financeTopics[s][1]}</p>
    <p id="fi-feedback" class="error" role="status"></p><div id="fi-answers">${interviewModes(c)}<div class="fi-grid">${keys.map(k=>interviewField(c,k)).join('')}</div>${s===6?interviewRecovery(c):''}</div>
    ${(s===1&&c.a.costMode!=='unit'&&c.a.costMode!=='ledger'||s===2||s===5)?'<button class="text fi-zero" data-act="fi-zero">确认本组其余未填金额均为 0</button>':''}
    ${keys.length?`<details class="fi-ai"><summary>用自己的话回答，让 AI 帮我填</summary><p>只把下面这段回答和本组问题发给已配置的模型。识别后由你核对。</p><textarea id="fi-speech" maxlength="2400" rows="3" aria-label="本组问题的文字回答">${esc(c.entry.notes?.[s]||'')}</textarea><button class="secondary" data-act="fi-read">识别这段回答</button><p id="fi-ai-status" role="status"></p></details>`:''}
    <div class="fi-actions">${s?'<button class="secondary" data-act="fi-step" data-step="'+(s-1)+'">上一组</button>':''}
    ${s<6?'<button class="primary" data-act="fi-step" data-step="'+(s+1)+'">下一组 · '+Finance.sections[s+1]+' →</button>':'<button class="primary" data-act="fi-result">查看本月诊断</button>'}<small>答案随填写保存，未知可留空。</small></div></section>
    <aside class="fi-aside" id="fi-result" tabindex="-1">${interviewResult(c)}</aside></div></section>`;
}
function financeRefresh(c){
  const result=$('#fi-result');
  if(result){
    const open=result.querySelector('details')?.open;
    result.innerHTML=interviewResult(c);
    if(open)result.querySelector('details').open=true;
  }
  const feedback=$('#fi-feedback');
  if(feedback){
    const invalid=interviewFields(c).filter(k=>c.a[k]!==''&&c.a[k]!=null&&Finance.numeric(k,c.a[k])==null);
    let message=invalid.length?'请检查「'+Finance.fields[invalid[0]].label+'」的数值、单位或小数位。':'';
    if(c.entry.step===4 && c.a.assetMode==='items' && Finance.assets.some(([key])=>
      Finance.numeric(key+'Cost',c.a[key+'Cost'])>0 && Number(c.a[key+'Residual'])>Number(c.a[key+'Cost'])))
      message='预计残值不能高于对应的资产投入。';
    feedback.textContent=message;
  }
  if(c.entry.step===6){
    const box=$('.fi-recovery'),tmp=document.createElement('div');
    if(box){tmp.innerHTML=interviewRecovery(c);box.replaceWith(tmp.querySelector('.fi-recovery'));}
  }
}
let financePending=false,financeSaving=false;
async function saveInterviewInput(){
  financePending=true;
  if(financeSaving)return;
  financeSaving=true;
  try{
    while(financePending){financePending=false;await persist();}
  }catch(e){issue(e);}finally{financeSaving=false;}
}
function financeInput(el){
  const c=interviewContext(),key=el.name;
  if(el.id==='fi-speech'){
    (c.entry.notes ||= {})[c.entry.step]=el.value;
    saveInterviewInput();return;
  }
  if(!(Object.hasOwn(Finance.fields,key)||key==='flows'))return;
  c.a[key]=el.value;
  if(c.entry.sources)delete c.entry.sources[key];
  el.closest('.fi-field')?.querySelector('.fi-source')?.remove();
  financeRefresh(c);
  saveInterviewInput();
}
async function financeChange(el){
  const c=interviewContext();
  if(['costMode','ownerMode','assetMode'].includes(el.name)){
    c.a[el.name]=el.value;render('interview');await persist();
  }
}
async function financeAction(action,el){
  const c=interviewContext();
  if(action==='fi-next-missing'){
    const r=Finance.calculate(c.a,c.book);
    const next=[r.revenue,r.contribution,r.overhead,r.labor,r.dep].findIndex(v=>v==null);
    c.entry.step=next<0?0:next;render('interview');$('.fi-card').scrollIntoView({block:'start'});await persist();return;
  }
  if(action==='fi-scope'){
    const stores=new Set([...db.products,...(db.trash||[])].flatMap(p=>(p.records||[]).filter(r=>!r.demo).map(r=>r.store)));
    Object.keys(c.root.cases).forEach(key=>stores.add(JSON.parse(key)[1]));
    dialog('选择诊断月份和门店',`<form id="fi-scope"><label class="field">核算月份<input type="month" required name="month" value="${esc(c.month)}"></label><label class="field">门店名称（留空合计全部门店）<input name="store" list="fi-stores" maxlength="100" value="${esc(c.store)}"></label><datalist id="fi-stores">${[...stores].filter(Boolean).map(s=>`<option value="${esc(s)}"></option>`).join('')}</datalist><p>每个门店、每个月分别保存进度。</p>${errLine}<button class="primary">打开这份访谈</button></form>`);return;
  }
  if(action==='fi-result'){$('#fi-result').focus();$('#fi-result').scrollIntoView({block:'center'});return;}
  if(action==='fi-read'){await financeRead(c,el);return;}
  if(action==='fi-step'){
    const step=Number(el.dataset.step);if(!Number.isInteger(step)||step<0||step>=Finance.sections.length)return;
    c.entry.step=step;
  }else if(action==='fi-zero'){
    for(const k of interviewFields(c))if(Finance.fields[k].kind==='money' && (c.a[k]==null||c.a[k]===''))c.a[k]='0';
  }else if(action==='fi-ledger' && c.book.count){
    c.a.revenueMode='ledger';c.a.ledgerStamp=c.book.stamp;
    const hasMonthlyAnswers=Finance.monthly.some(k=>c.a[k]!=null && c.a[k]!=='');
    if(!c.book.missing&&!c.a.costMode&&!hasMonthlyAnswers)c.a.costMode='ledger';
  }else if(action==='fi-manual'){
    c.a.revenueMode='manual';if(c.a.costMode==='ledger')c.a.costMode='actual';
  }
  render('interview');if(action==='fi-step')window.scrollTo(0,0);await persist();
}
async function financeRead(c,el){
  const speech=$('#fi-speech').value.trim(),status=$('#fi-ai-status');
  if(!speech){status.textContent='请先写下本组问题的回答。';return;}
  el.disabled=true;status.textContent='正在识别…';
  try{
    const res=await aiCall('finance-intake',{text:speech,keys:interviewFields(c)});
    if(!el.isConnected)return;
    if(!res.rows.length){status.textContent='没有找到可以核对的明确数值。可补充金额和对应项目，或直接填写。';return;}
    status.textContent='';
    dialog('核对 AI 识别的回答',`<form id="fi-confirm" data-key="${esc(c.key)}" data-step="${c.entry.step}">${res.rows.map(r=>`<label class="fi-check"><input type="checkbox" name="${esc(r.key)}" value="${esc(r.value)}" checked><span>${esc(Finance.fields[r.key].label)} <b>${esc(r.value)} ${Finance.fields[r.key].unit}</b><small>原话「${esc(r.quote)}」</small></span></label>`).join('')}${errLine}<button class="primary">把勾选的回答填入本组</button></form>`);
  }catch(e){status.textContent=e.message+' 可直接填写或打开模型接入。';if(el.isConnected)status.insertAdjacentHTML('beforeend',button('model-settings','模型接入','text'));}
  finally{el.disabled=false;}
}
async function financeSubmit(form,v){
  const c=interviewContext();
  if(form.id==='fi-scope'){
    if(!/^\d{4}-(0[1-9]|1[012])$/.test(v.month))throw Error('请填写有效的月份。');
    c.root.month=v.month;c.root.store=v.store.trim();
  }else{
    if(c.key!==form.dataset.key||c.entry.step!==Number(form.dataset.step))throw Error('访谈已切换，请重新识别。');
    for(const k of interviewFields(c))if(Object.hasOwn(v,k)&&Finance.numeric(k,v[k])!=null){c.a[k]=v[k];if(c.entry.sources)delete c.entry.sources[k];}
  }
  render('interview');await persist();
}
