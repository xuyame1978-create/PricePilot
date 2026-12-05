'use strict';
let overviewStore = '', overviewPeriod = 'all';
function storeOverviewData() {
  const products = [...db.products, ...(db.trash || [])];
  const groups = products.map(p => ({p, rows:(p.records || []).filter(r => !r.demo)}));
  const stores = [...new Set(groups.flatMap(g => g.rows.map(r => r.store)))].sort();
  if (!stores.includes(overviewStore)) overviewStore = '';
  const end = today(), start = new Date();
  start.setDate(start.getDate() - (Number(overviewPeriod) || 1) + 1);
  const from = start.toLocaleDateString('sv-SE');
  function summarize(rows) {
    return rows.reduce((s,r) => {
      s.units += r.units; s.net += r.net; s.count++;
      if (r.cost == null) s.missing++;
      else s.contribution += r.net - r.cost;
      return s;
    },{count:0,units:0,net:0,contribution:0,missing:0});
  }
  const shown = groups.map(({p,rows}) => ({p,rows:rows.filter(r => (!overviewStore || overviewStore === r.store) &&
    (overviewPeriod === 'all' || r.date >= from && r.date <= end))})).filter(g => g.rows.length);
  const totals = summarize(shown.flatMap(g=>g.rows));
  const money = v => '¥' + cash(v);
  const contrib = s => s.missing ? '待补成本' : money(s.contribution);
  const metrics = [
    ['实收金额',totals.count ? money(totals.net) : '—','商品净销售额'],
    ['售出件数',totals.count ? totals.units + ' 件' : '—','按收银记录的售出件数'],
    ['销售贡献',totals.count ? contrib(totals) : '—',totals.missing ? `${totals.missing} 条记录缺少成本` : '实收减已售变动成本'],
    ['有记录的商品',totals.count ? shown.length + ' 款' : '—',`${totals.count} 条实际销售记录`]
  ];
  const stats = shown.map(g => ({p:g.p,s:summarize(g.rows)})).sort((a,b)=>b.s.net-a.s.net);
  const active = new Set(db.products.map(p=>p.id));
  const items = stats.map(({p,s}) => ({id:p.id,name:p.name,units:String(s.units),net:money(s.net),
    average:s.units ? money(s.net/s.units) : '—',contribution:contrib(s),archived:!active.has(p.id)}));
  const hasSales = groups.some(g=>g.rows.length);
  return {stores,store:overviewStore,period:overviewPeriod,metrics,items,hasProducts:db.products.length>0,
    emptyTitle:hasSales?'当前筛选范围内没有销售记录':'还没有实际销售记录',
    emptyHint:hasSales?'可切换门店或统计时间查看。':'从试卖记录手动记一笔，或导入本店收银表。',
    note:'统计本机账本的实际销售，含已删除定价保留的销售记录。销售贡献尚未扣除报损和固定开支。'};
}
function storeOverview(data = storeOverviewData()) {
  const {stores, metrics, items} = data;
  const measures = metrics.map(([label,value,note]) => `<div class="store-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`).join('');
  const rows = items.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.units)}</td><td>${esc(r.net)}</td><td>${esc(r.average)}</td><td>${esc(r.contribution)}</td><td>${!r.archived ? `<button class="text" data-act="overview-records" data-id="${esc(r.id)}">看记录</button>` : '定价已删除'}</td></tr>`).join('');
  return `<section class="store-page"><div class="store-head"><div><h1>店铺经营总览</h1><p>查看各商品的实际销售与贡献。</p></div><div class="store-links"><a class="secondary link-btn" href="#home">新品定价</a><a class="primary link-btn" href="#price-compare">商品比价 →</a></div></div>
    <div class="store-filters"><label>门店 <select id="overview-store"><option value="">全部门店</option>${stores.map(s=>`<option ${s===overviewStore?'selected':''}>${esc(s)}</option>`).join('')}</select></label>
    <label>统计时间 <select id="overview-period">${[['all','全部日期'],['7','近 7 天'],['30','近 30 天']].map(([val,name])=>`<option value="${val}" ${val===overviewPeriod?'selected':''}>${name}</option>`).join('')}</select></label></div>
    <div class="store-metrics">${measures}</div><section class="store-sheet"><h2>商品经营明细</h2>
    ${rows ? `<div class="table-wrap"><table><thead><tr><th>商品</th><th>售出件数</th><th>实收金额</th><th>实收均价</th><th>销售贡献</th><th>记录</th></tr></thead><tbody>${rows}</tbody></table></div>` :
    `<div class="store-empty"><strong>${esc(data.emptyTitle)}</strong><p>${esc(data.emptyHint)}</p><a href="${data.hasProducts ? '#review' : '#home'}">${data.hasProducts ? '去记录试卖' : '录入第一件商品'} →</a></div>`}
    <p class="footnote">${esc(data.note)}</p></section></section>`;
}

const compareState = {settings:null, terms:['',''], channel:'auto', groups:[], busy:false};
let comparisonView = 0;
async function comparisonCall(action, body = {}) {
  const res = await workbenchFetch('/api/comparison/' + action, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result = await res.json();
  if (!res.ok) throw Error(result.error || '无法使用比价接口。');
  return result;
}
async function loadComparisonPage(dest) {
  const version = ++comparisonView;
  try {
    const settings = await comparisonCall('settings');
    if (version !== comparisonView || page !== dest) return;
    compareState.settings = settings;
    main.innerHTML = dest === 'price-api' ? apiSettingsPage(settings) : comparisonPage();
    if (dest === 'price-api') updateAuthFields($('#price-api-form'));
  } catch (e) {
    if (version === comparisonView && page === dest) main.innerHTML = `<p role="alert">${esc(e.message)}</p><button data-act="reload">重新载入</button>`;
  }
}
function apiSettingsPage(s) {
  const input = (name,label,required=false) => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(s[name])}" maxlength="160" ${required?'required':''}></label>`;
  const select = (name,label,options) => `<label class="field"><span>${label}</span><select name="${name}">${options.map(([v,n])=>`<option value="${v}" ${v===s[name]?'selected':''}>${n}</option>`).join('')}</select></label>`;
  return `<section class="store-page api-page"><a href="#price-compare">← 商品比价</a><div class="store-head"><div><h1>比价数据来源</h1><p>商品比价和新品定价共用这里的数据来源。</p></div></div>
    <form id="haina-api-form" class="store-sheet"><h2>海纳 · 商品与好价检索</h2>
    <p>${s.haina?.configured?'已连接：'+[s.haina.product?'商品检索 Pro':'',s.haina.discount?'好价检索 Pro':''].filter(Boolean).join('、')+'。':'粘贴海纳控制台签发的单个 API Key。'} <a href="https://ai.zhidemai.com/haina-platform/keys" target="_blank" rel="noopener noreferrer">海纳密钥管理</a></p>
    <label class="field"><span>海纳 API Key</span><input name="key" type="password" autocomplete="new-password" maxlength="2048" placeholder="${s.haina?.configured?'留空沿用已保存的密钥':'在这台设备上输入密钥'}"></label>
    <div class="store-links"><label><input type="checkbox" name="product" ${!s.haina?.configured||s.haina.product?'checked':''}> 商品检索 Pro · 页面价</label>
    <label><input type="checkbox" name="discount" ${!s.haina?.configured||s.haina.discount?'checked':''}> 好价检索 Pro · 优惠与门槛</label></div>
    <label class="field"><span>试查商品</span><input name="probe" maxlength="120" placeholder="输入品名和规格，例如三双装通勤棉袜"></label>
    ${errLine}<div class="store-links"><button class="primary" value="test">连接并试查</button>${s.haina?.configured?'<button class="text" value="remove">移除海纳密钥</button>':''}</div><p role="status" aria-live="polite"></p></form>
    <section class="store-sheet"><h2>现制饮品菜单</h2><p>可直接查询「咖啡奶茶喝什么」收录的多品牌菜单。每条附商品页、杯量和参考价，具体门店活动需到店核实。</p><a href="#price-compare">查饮品报价 →</a></section>
    <form id="retail-api-form" class="store-sheet"><h2>电商跨平台比价 · 值得买</h2><p>${s.retail.configured?'已保存凭据，可试查权限。':'需向值得买申请「比价商品检索」权限。'} <a href="https://openapi.zhidemai.com/pages/rookie/1.新手指南.html" target="_blank" rel="noopener noreferrer">官方申请说明</a></p>
    <div class="api-grid"><label class="field"><span>App Key</span><input name="appKey" value="${esc(s.retail.appKey)}" maxlength="200" autocomplete="off"></label>
    <label class="field"><span>App Secret</span><input name="key" type="password" maxlength="512" autocomplete="new-password" placeholder="${s.retail.configured?'同一 App Key 可留空沿用':'填写值得买分配的密钥'}"></label></div>
    <label class="field"><span>试查商品</span><input name="probe" maxlength="120" placeholder="填写商品名和包装规格"></label>
    ${errLine}<div class="store-links"><button class="primary" value="test">保存并试查</button><button class="secondary" value="save">保存凭据</button>${s.retail.configured?'<button class="text" value="remove">移除凭据</button>':''}</div><p role="status"></p></form>
    <form id="price-api-form" class="store-sheet"><h2>自有报价接口</h2><p>拥有其他商品或门店菜单查询接口时，可按提供方的说明填写。</p>
    <label class="field"><span>接口地址</span><input type="url" name="endpoint" value="${esc(s.endpoint)}" required maxlength="2000" autocomplete="off" placeholder="https://…"></label>
    <div class="api-grid">${select('method','请求方式',[['GET','GET · 查询参数'],['POST','POST · JSON 请求体']])}${input('parameter','商品关键词参数名',true)}</div>
    <h2>接口认证</h2><div class="api-grid">${select('auth','认证方式',[['bearer','Bearer Token'],['header','自定义请求头'],['query','密钥查询参数'],['none','无需密钥']])}${input('header','密钥请求头或参数名称')}</div>
    <label class="field"><span>比价 API 密钥</span><input name="key" type="password" autocomplete="new-password" maxlength="4096" placeholder="${s.hasKey?'已保存；原接口可留空沿用':'输入这个比价服务的密钥'}"></label>
    <details class="api-mapping"><summary>报价字段与价格单位</summary><p>按服务商返回的 JSON 填写。嵌套字段用点号分隔，如 data.items。若最外层就是数组，清空列表路径。</p>
    <div class="api-grid">${input('list','报价列表路径')}${input('title','商品名称字段',true)}${input('price','报价字段',true)}${select('scale','返回价格单位',[['major','主币单位（人民币为元）'],['hundredth','百分之一主币单位（人民币为分）']])}${input('shop','店铺字段')}${input('spec','规格字段')}${input('terms','优惠或会员条件字段')}${input('link','商品链接字段')}${input('currency','币种字段')}${input('defaultCurrency','未返回币种时使用',true)}</div></details>
    <label class="field"><span>试查商品（可选）</span><input name="probe" maxlength="120" placeholder="输入你要核对的真实商品名称"></label>
    ${errLine}<div class="store-links"><button class="primary" value="save">保存接口</button><button class="secondary" value="test">保存并试查</button></div></form></section>`;
}
async function saveHainaForm(form,values,action) {
  const remove=action==='remove';
  if(!remove && !values.probe.trim())throw Error('请填写要试查的商品名称。');
  if(!remove && !values.product && !values.discount)throw Error('请至少选择一项海纳检索。');
  const status=form.querySelector('[role=status]'),buttons=[...form.querySelectorAll('button')];
  buttons.forEach(b=>b.disabled=true);
  form.querySelector('.error').textContent='';
  status.textContent=remove?'正在移除…':'正在验证所选权限并查询报价…';
  try {
    const saved=await comparisonCall('save-haina',{remove,key:values.key,probeQuery:values.probe,product:!!values.product,discount:!!values.discount});
    form.elements.key.value='';
    compareState.settings=saved.settings;
    ++searchSequence;compareState.busy=false;compareState.groups=[];
    if(!form.isConnected || page!=='price-api')return;
    if(remove){
      compareState.channel='auto';notify('已移除海纳密钥');await loadComparisonPage('price-api');return;
    }
    compareState.groups=[saved.probe];compareState.terms=[saved.probe.query,''];compareState.channel='haina';
    notify('已连接'+saved.probe.source+'，收到 '+saved.probe.total+' 条结果');go('price-compare');
  } finally {status.textContent='';buttons.forEach(b=>b.disabled=false);}
}
async function saveRetail(form,values,action) {
  const query=values.probe.trim();
  if(action==='test' && !query)throw Error('请填写要试查的商品。');
  const buttons=[...form.querySelectorAll('button')];
  buttons.forEach(b=>b.disabled=true);
  const status=form.querySelector('[role=status]');
  form.querySelector('.error').textContent='';
  status.textContent=action==='test'?'正在向值得买验证查询权限…':'';
  try {
    const saved=await comparisonCall('save-retail',{appKey:values.appKey,key:values.key,remove:action==='remove',
      ...(action==='test'?{probeQuery:query}:{})});
    compareState.settings=action==='test'?saved.settings:saved;
    form.elements.key.value='';
    compareState.groups=[];compareState.busy=false;++searchSequence;
    if(action==='test'){
      const found=saved.probe;
      if(page!=='price-api' || !form.isConnected)return;
      compareState.groups=[found];compareState.terms=[query,''];compareState.channel='retail';
      notify('值得买已响应，返回 '+found.total+' 条报价');
      go('price-compare');return;
    }
    if(page==='price-api' && form.isConnected){notify(action==='remove'?'已移除值得买凭据':'凭据已保存，查询权限尚未验证');await loadComparisonPage('price-api');}
  } catch(e) {status.textContent='';throw e;} finally {buttons.forEach(b=>b.disabled=false);}
}
function updateAuthFields(form) {
  const auth = form.elements.auth.value;
  for (const [key,visible] of [['header',auth==='header' || auth==='query'],['key',auth!=='none']]) {
    const el = form.elements[key];
    el.disabled = !visible;
    el.closest('label').hidden = !visible;
  }
}
async function saveComparison(form, values, test) {
  const probe = values.probe.trim();
  if (test && !probe) throw Error('请先输入一个试查商品名称。');
  const buttons = [...form.querySelectorAll('button')];
  buttons.forEach(b=>b.disabled=true);
  form.querySelector('.error').textContent = '';
  try {
    compareState.settings = await comparisonCall('save', values);
    ++searchSequence;
    compareState.busy = false;
    compareState.groups = [];
    compareState.terms = ['',''];
    if (page !== 'price-api' || !form.isConnected) return;
    notify('比价接口设置已保存');
    go('price-compare');
    if (test) await runComparison(probe,'','custom');
  } finally { buttons.forEach(b=>b.disabled=false); }
}
function comparisonPage() {
  const queryInput = (name,label,value,optional) => `<label class="field"><span>${label}</span><input name="${name}" list="store-products" value="${esc(value)}" maxlength="120" ${optional?'':'required'} placeholder="输入品名和规格，或选择账本商品"></label>`;
  return `<section class="store-page"><div class="store-head"><div><h1>商品比价</h1><p>按商品核对品牌、平台、规格和购买条件。</p></div><a class="secondary link-btn" href="#price-api">管理比价接口</a></div>
    <section class="store-sheet"><form id="compare-search"><label class="field"><span>查询范围</span><select name="channel">${[['auto','按商品自动选择'],['menu','现制饮品菜单'],['retail','电商平台报价'],...(compareState.settings.haina?.configured?[['haina','仅查海纳']]:[]),...(compareState.settings.configured?[['custom','仅查自有接口']]:[])].map(([v,l])=>'<option value="'+v+'" '+(v===compareState.channel?'selected':'')+'>'+l+'</option>').join('')}</select></label><div class="api-grid">${queryInput('first','查询商品',compareState.terms[0],false)}${queryInput('second','对比商品（可选）',compareState.terms[1],true)}</div>
    <datalist id="store-products">${db.products.map(p=>`<option value="${esc(p.name)}"></option>`).join('')}</datalist>
    ${errLine}<button class="primary" ${compareState.busy?'disabled':''}>${compareState.busy?'正在查询…':'查询报价'}</button></form></section>
    <div id="comparison-output" aria-live="polite">${compareResults()}</div></section>`;
}
let searchSequence = 0;
async function runComparison(first,second,channel='auto') {
  const terms = [first.trim(), second.trim()];
  if (!terms[0]) throw Error('请输入要查询的商品。');
  if (terms[0] === terms[1]) throw Error('两个查询内容相同。可以换一个商品或规格，也可以只查第一项。');
  const seq = ++searchSequence;
  compareState.terms = terms;
  compareState.channel = channel;
  compareState.groups = [];
  compareState.busy = true;
  if (page === 'price-compare') main.innerHTML = comparisonPage();
  const result = await Promise.all(terms.filter(Boolean).map(async query => {
    try { return await comparisonCall(channel==='custom'?'search':channel==='haina'?'haina':'lookup',{query,channel,publicFallback:true}); }
    catch(e) { return {query,error:e.message}; }
  }));
  if (seq !== searchSequence) return;
  compareState.groups = result;
  compareState.busy = false;
  if (page === 'price-compare') {
    const form = $('#compare-search');
    if (form) {
      form.querySelector('button').disabled = false;
      form.querySelector('button').textContent = '查询报价';
      $('#comparison-output').innerHTML = compareResults();
    }
  }
}
function unitReference(offer) {
  const match = new RegExp('^(\\d+(?:\\.\\d+)?)\\s*(' + PP.measureUnits + ')$', 'i').exec(offer.spec.normalize('NFKC').trim());
  if (!match) return '';
  const size = PP.measurement(match[1],match[2]);
  if (!(size.amount > 0)) return '';
  return '<small>约 ' + esc(offer.currency) + ' ' + (offer.price*100/size.amount).toFixed(2) + ' / 100' + size.unit + '</small>';
}
function compareResults() {
  if (!compareState.groups.length) return '';
  return compareState.groups.map(g => `<section class="store-sheet"><h2>${esc(g.query)}</h2>${g.error ? `<p class="error" role="alert">${esc(g.error)}</p><a href="#price-api">检查接口设置</a>` :
    `${g.warning?`<p role="status">${esc(g.warning)} <a href="#price-api">查看比价接口</a></p>`:''}<p class="footnote">${esc(g.source)} · ${esc(new Date(g.time).toLocaleString('zh-CN'))} 查询 · 返回 ${g.total} 条${g.skipped ? `，${g.skipped} 条字段不完整` : ''}</p>
    ${g.offers.length ? `<div class="table-wrap"><table><thead><tr><th>商品 / 品牌或商家</th><th>规格</th><th>报价</th><th>购买条件</th><th>来源</th></tr></thead><tbody>${g.offers.map(o=>`<tr><td><b>${esc(o.title)}</b><small>${esc(o.shop || '商家未提供')}</small></td><td>${esc(o.spec || '待核对')}<small>${esc(o.relation || '')}</small></td><td>${esc(o.currency)} ${esc(o.price.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:6}))}${unitReference(o)}</td><td>${esc(o.terms || '条件未提供')}</td><td>${esc(o.source || g.source)}<small>${o.link ? `<a href="${esc(o.link)}" target="_blank" rel="noopener noreferrer">查看商品页</a>` : '未提供链接'}</small></td></tr>`).join('')}</tbody></table></div><p class="footnote">查询时间为本机读取时间。成交金额以实际收银记录为准。</p>` :
    (g.warning?'':'<p class="store-empty">未返回这个商品的报价。可以换一个品名或规格再查。</p>')}`}</section>`).join('');
}
