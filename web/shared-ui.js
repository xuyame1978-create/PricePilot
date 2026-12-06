'use strict';
let trialPick=null,trialEntry=null,peerPolling=false;
async function peerCall(op,input={}){
  const opts=op==='revision'?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)};
  const res=await workbenchFetch('/api/sync/'+op,opts),data=await res.json();
  if(!res.ok)throw Error(data.error||'连接未完成。');return data;
}
async function peerDialog(){
  const phone=!!window.pricePilotRequest,status=await peerCall('status');
  let body;
  if(phone){
    body=status.paired?`<p>当前读写电脑的共享账本。手机补录的试卖直接存入电脑。</p><p>${esc(status.address)}</p><button data-act="peer-leave" class="secondary">切回手机本机账本</button>`:
      `<p>手机和电脑连同一 Wi-Fi。在电脑的「决策看板 → 双端账本」开启共享，将完整配对地址粘贴到这里。</p><form id="peer-join"><label class="field">电脑配对地址<input name="link" required autocomplete="off" spellcheck="false"></label>${errLine}<button class="primary">连接并打开电脑账本</button></form>`;
  }else{
    body=status.enabled?`<p>在同一局域网的安卓 PricePilot 中打开「双端账本」，粘贴电脑所在 Wi-Fi 的配对地址。持有此地址的设备可以读写账本。</p>${status.links.map(url=>`<label class="field">${esc(new URL(url).hostname)}<input readonly value="${esc(url)}"></label><button class="secondary" data-act="peer-copy" data-link="${esc(url)}">复制配对地址</button>`).join('')||'<p>暂未发现局域网 IPv4 地址，请连接 Wi-Fi 后重新打开此窗口。</p>'}<p>连接失败时请核对同一局域网，并允许 PricePilot 的本机服务通过 Windows 专用网络防火墙。</p><button class="secondary" data-act="peer-stop">关闭共享并撤销配对地址</button>`:
      `<p>开启后，这台电脑作为主账本。已配对手机可以读取商品、写入试卖；电脑开着看板时会自动更新判断。</p>${status.error?'<p>'+esc(status.error)+'</p>':''}<button class="primary" data-act="peer-start">开启局域网共享</button>`;
  }
  dialog('双端账本',body+'<p class="footnote">独立模式各存本机。连接后使用电脑账本，手机原账本单独保留，已有记录不会自动合并。模型密钥、比价设置和原始照片保留在录入设备。断线后可重连或切回本机。</p>');
  if(!phone&&status.enabled){
    for(const b of content.querySelectorAll('[data-act=peer-copy]')){
      const qr=qrcode(0,'M');qr.addData(b.dataset.link);qr.make();
      b.insertAdjacentHTML('afterend','<details><summary>扫码复制这个配对地址</summary>'+qr.createSvgTag(4,16)+'</details>');
    }
  }
}
async function peerAction(action,el){
  if(action==='peer-dialog')return peerDialog();
  if(action==='peer-copy'){await navigator.clipboard.writeText(el.dataset.link);notify('配对地址已复制');return;}
  if(action==='peer-leave'){await writeQueue;await peerCall('leave');location.reload();return;}
  el.disabled=true;
  try{await peerCall(action==='peer-start'?'start':'stop');await peerDialog();}finally{if(el.isConnected)el.disabled=false;}
}
function trialMatch(item) {
  if(item.id)return db.products.find(p=>p.id===item.id);
  const matches=db.products.filter(p=>{
    const f=p.report?.advisor?.facts;
    const name=f?.product||p.name,spec=f?.serving||p.garment?.spec||p.report?.spec||'';
    const sameUnit=!item.unit||!p.report?.unit||item.unit===p.report.unit;
    return name===item.name && sameUnit && ((!spec&&!item.spec)||spec===(item.spec||item.unit));
  });
  return matches.length===1?matches[0]:null;
}
function trialPickButton(p,text,unmatched=''){
  return `<button class="text" data-act="trial-pick" data-id="${esc(p?.id||'')}" data-name="${esc(unmatched)}">${esc(text)}</button>`;
}
function trialBoard(c) {
  const pick=trialPick?.key===c.key?trialPick:null;
  const p=pick&&db.products.find(x=>x.id===pick.id);
  const menu=db.products.map(item=>trialPickButton(item,item.name)).join(' ');
  let detail='';
  if(p){
    const inMonth=(p.records||[]).filter(r=>!r.demo&&r.date?.slice(0,7)<=c.month);
    const stores=[...new Set(inMonth.map(r=>r.store).filter(Boolean))].sort();
    const store=c.store||pick.store||(stores.length===1?stores[0]:'');
    const select=!c.store&&stores.length>1?`<label class="field">比较哪家店<select id="trial-store"><option value="">选择门店</option>${stores.map(s=>`<option ${store===s?'selected':''}>${esc(s)}</option>`).join('')}</select></label>`:'';
    let inner='';
    if(store){
      const records=inMonth.filter(r=>r.store===store);
      const scoped={...p,records};
      const {study,unit,fee,cost,candidates}=productStudy(scoped,store,true);
      const currentPrice=p.plans?.at(-1)?.price??null;
      const choice=!study.price||!currentPrice?'继续收数据':study.price===currentPrice?'维持现价':'改价复试';
      const ids=new Set(study.groups.flatMap(g=>g.levels.flatMap(l=>l.recordIds)));
      const entered=r=>Date.parse(r.at||r.collected||r.date)||0;
      const included=records.filter(r=>ids.has(r.id)).reverse().sort((a,b)=>entered(b)-entered(a));
      const last=included[0];
      let reason='';
      if(last){
        const before=productStudy({...p,records:records.filter(r=>r.id!==last.id)},store).study;
        const fmt=v=>v?fullPrice(v):'继续收数据';
        reason=`<div class="dc-saved"><b>${before.price!==study.price?'这笔记录改变了判断':'最近纳入的试卖记录'}</b><span>${esc(last.date)} · ${esc(store)} · ${esc(last.period.label)} · 挂牌 ${fullPrice(last.period.trialPrice)} · 售出 ${last.units} ${esc(unit)} · 实收 ${fullPrice(last.net)}</span><span>暂去掉这笔：${fmt(before.price)}；计入后：${fmt(study.price)}。${last.units===0?'此时段全程有货，零成交计作一次完整观察。':''}</span><small>${esc(last.source||'店主记录')} · 记录编号 ${esc(last.id)}</small></div>`;
      }
      inner=`<p class="trial-verdict"><b>${choice}</b> ${study.price?'建议复试 '+fullPrice(study.price)+' / '+esc(unit):'需要更多同条件试卖'}</p><p>${esc(store)} · 截至 ${esc(c.month)} 月末 · 最近已保存试卖价 ${currentPrice?fullPrice(currentPrice):'待确认'}</p>${reason}
        <details class="trial-proof"><summary>查看每个价位的依据和记录</summary>${demandPanel(study,unit,currentPrice,fee,cost,candidates)}
        ${included.map(r=>`<p>${esc(r.date)} · ${esc(r.period.label)} · 挂牌 ${fullPrice(r.period.trialPrice)} · 售 ${r.units} · 实收 ${fullPrice(r.net)} · ${esc(r.source||'试卖记录')}</p>`).join('')}</details>`;
    }else inner='<p><b>继续收数据</b> · 先指定一家门店，再比较同款商品的完整试卖时段。</p>';
    detail=`<article class="trial-choice"><h3>${esc(p.name)}</h3>${select}${inner}<div class="dc-actions"><button class="secondary" data-act="trial-zero" data-id="${esc(p.id)}" data-store="${esc(store)}">补记零成交时段</button><button class="text" data-act="trial-record" data-id="${esc(p.id)}" data-store="${esc(store)}">记其他试卖</button></div></article>`;
  }else if(pick)detail=`<article class="trial-choice"><h3>${esc(pick.name)}</h3><b>继续收数据</b><p>这项月度汇总还没有唯一匹配的同款试卖档案。请先核对品名和规格，在商品账本选择相应档案。</p><a href="#products">打开商品账本</a></article>`;
  return `<section id="trial-board" class="dc-panel"><h2>商品该维持现价，还是改价？</h2>${menu?`<div class="trial-menu">${menu}</div>`:'<p>有商品档案后，可在这里查看本店的实际试卖依据。</p>'}${detail}</section>`;
}
function trialPickProduct(el){
  const c=interviewContext();trialPick={key:c.key,id:el.dataset.id,name:el.dataset.name,store:''};
  $('#trial-board').outerHTML=trialBoard(c);$('#trial-board').scrollIntoView({block:'nearest'});
}
function fillTrialEntry(p){
  if(!trialEntry||trialEntry.id!==p?.id)return;
  const entry=trialEntry;trialEntry=null;
  const f=$('#sale-form');if(!f)return;
  f.elements.store.value=entry.store;
  if(entry.zero){
    f.elements.units.value='0';f.elements.price.value='';
    f.querySelector('.period-fields').open=true;
    const labels=new Set(p.records.filter(r=>!r.demo&&r.store===entry.store&&r.date?.slice(0,7)<=entry.month).map(r=>r.period?.label).filter(Boolean));
    if(labels.size===1)f.elements.periodLabel.value=[...labels][0];
    if(f.elements.date.value.slice(0,7)!==entry.month)f.elements.date.value='';
    f.elements.wasted.value='';
    f.scrollIntoView({block:'center'});
  }
}
async function refreshSharedBoard(){
  if(peerPolling||page!=='decisions'||modal.open||writeError||writesInFlight||document.hidden||window.pricePilotRequest&&!window.pricePilotPaired)return;
  peerPolling=true;
  try{
    const rev=revision,queued=writeQueue;
    const remote=await peerCall('revision');
    if(remote.rev===rev){const status=$('#peer-live');if(status)status.textContent='';return;}
    const state=await (await workbenchFetch('/api/workspace')).json();
    if(page!=='decisions'||modal.open||revision!==rev||queued!==writeQueue||writesInFlight||!state.data)return;
    const previous=interviewContext(),x=window.scrollX,y=window.scrollY;
    const drafts=[...main.querySelectorAll('.dc-simulator input,.dc-simulator select')].map(e=>[e.id,e.value]);
    const opened=[...main.querySelectorAll('details[open]')].map(e=>e.className);
    const focus=document.activeElement?.id;
    db=state.data;revision=state.rev;
    if(db.financeInterview){db.financeInterview.month=previous.month;db.financeInterview.store=previous.store;}
    render('decisions');
    for(const [id,v] of drafts){const e=document.getElementById(id);if(e){e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));}}
    for(const d of main.querySelectorAll('details'))if(d.className&&opened.includes(d.className))d.open=true;
    if(focus)document.getElementById(focus)?.focus({preventScroll:true});
    window.scrollTo(x,y);notify('已更新共享账本的试卖依据');
  }catch{const status=$('#peer-live');if(status)status.textContent='连接暂不可用，正在重试';}
  finally{peerPolling=false;}
}
setInterval(refreshSharedBoard,1800);
