'use strict';
const PP = (() => {
  function money(value, label = '金额', max = 1000000) {
    const s = String(value).trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(s) || Number(s) > max)
      throw Error(`${label}须为 0 至 ${max} 元，最多两位小数。`);
    const [yuan, fraction = ''] = s.split('.');
    return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
  }
  function quantity(value, allowZero = true) {
    if (!/^\d+$/.test(String(value)) || +value > 100000 || (!allowZero && +value === 0))
      throw Error(`件数须为 ${allowZero ? 0 : 1} 至 100000 的整数。`);
    return Number(value);
  }
  function dateCheck(value) {
    const dt = new Date(value + 'T12:00:00Z');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(+dt) ||
      dt.toISOString().slice(0, 10) !== value
    )
      throw Error('请输入有效的营业日期。');
    return value;
  }
  const cash = (cents) => (cents / 100).toFixed(2);
  const compact = (cents) => cash(cents).replace(/\.00$/, '');
  const breakEvenPrice = (cost, feeBps) => Math.ceil(cost * 10000 / (10000 - feeBps));
  const priceContribution = (price, cost, feeBps) => price - cost - Math.round(price * feeBps / 10000);
  const salesAssumptions = [{label:'保守',percent:30},{label:'中性',percent:60},{label:'乐观',percent:90}];
  function salesScenarios(stock, options) {
    return salesAssumptions.flatMap(({label,percent}) => {
      const units=Math.round(stock*percent/100);
      return options.map(({price,contribution})=>({label,price,units,revenue:price*units,
        contribution:contribution*units,remaining:stock-units}));
    });
  }
  const costLabels = {purchase:'进货价', material:'原料', logistics:'包装运输', packaging:'包装', transport:'运输', labor:'计件人工', extra:'其他变动成本', total:'单件变动成本合计'};
  const itemUnit='(?:每|单)(?:一)?(?:件|份|杯|个|瓶|盒|袋|套|条|双)';
  function ownerDescription(value) {
    return String(value||'').normalize('NFKC').replace(/\*\*|\\/g,'')
      .replace(/(?:以下|上述|本题|下列)[^。\n]{0,60}(?:均为|都是|均系)(?:演示|模拟)(?:数据|资料)/g,'')
      .split(/(?:^|\n)\s*(?:[-*•]\s*)?(?:竞品\s*)?[A-H]\s*款?\s*(?:售价|标价|报价)|(?:店员记录了|目前观察到|竞品如下|市场上有|请你作为)/i)[0];
  }
  function readStock(value,pack) {
    const text=ownerDescription(value);
    const own=text.split(/竞品|同行|对手|市场上|相似商品/)[0];
    const match=/(?:库存(?:数量)?|备货(?:量)?|进货(?:数量|量)?|进了|拿货|到货|采购(?:数量)?|这批|数量)\s*(?:调整为|改为|改成|更新为|一共|共计|一批|了|有|为|是|共|:)?\s*(\d+)\s*(件|份|杯|个|瓶|盒|包|组|袋|套|条|双|只|片|支)/.exec(own);
    if(!match || +match[1]<=0 || +match[1]>100000)return null;
    const qty=+match[1];
    if(!pack)return qty;
    if(match[2]===pack.piece){
      if(qty%pack.count)throw Error('库存折合后有不足一'+pack.sale+'的零数，请确认可整'+pack.sale+'销售的数量。');
      return qty/pack.count;
    }
    if(match[2]!==pack.sale)return null;
    const total=new RegExp('(?:一共|合计|共)\\s*(\\d+)\\s*'+pack.piece).exec(own);
    if(total && +total[1]!==qty*pack.count)throw Error('进货数量乘每'+pack.sale+'数量，与给出的总'+pack.piece+'数不符，请核对。');
    return qty;
  }
  function readUnitCosts(value,pack) {
    const text = String(value || '').normalize('NFKC').replace(/\\|\*\*/g,'')
      .replace(/\(\s*(?:人民币)?元\s*\/\s*[件份杯个瓶盒袋套条双]\s*\)/g,'')
      .replace(/\(\s*((?:单|每)[件份杯个瓶盒袋套条双])\s*\)/g,' $1 ')
      .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?(?=\s*(?:元|块|\/))/g,s=>s.replace(/,/g,''))
      .replace(/([^\n])\s*\|\s*(?=[¥￥]?\d)/g,'$1 ');
    const parts = {};
    const tokens = [
      ['purchase','(?:进货|拿货|采购|购入|购进)(?:的)?(?:单价|价格|价|成本)|进价|货品成本|商品进价|拿货|'+itemUnit+'(?:进货|采购)'],
      ['material','(?:原料|原材料|食材|材料)(?:费用|成本|费)'],
      ['logistics','包装(?:费)?(?:和|及|与|、|加)?(?:运输|物流|运费)(?:费用|成本|费)?'],
      ['packaging','(?:包装|包材)(?:费用|成本|费)?'],['transport','(?:运输|物流|快递)(?:费用|成本|费)|运费'],
      ['labor','(?:计件人工|加工|人工)(?:费用|成本|费)'],
      ['extra','(?:其他|其它|额外)(?:每件|单件|单位)?(?:变动|可变)?(?:费用|成本|开销|费)|杂费'],
      ['total','(?:'+itemUnit+'|单位)?(?:总)?(?:变动|可变)?成本(?:合计|总计)?']
    ];
    const amount='[¥￥]?\\s*\\d+(?:\\.\\d{1,2})?(?:\\s*(?:元|块))?';
    const prefixAmount='\\s*(?:一起|一共|合计|总计|共计|共)?\\s*(?:大约|约为|改为|改成|调整为|更新为|按照|按|为|是|要|:|=)?\\s*(?:'+itemUnit+'\\s*)?(?:[:=为是]\\s*)?';
    let competitor=false;
    let afterPurchase=false;
    for (const raw of text.split(/[。；;，,\n]/)) {
      // Also read an amount spoken before its label, such as “另有 3 元运费”.
      let clause=raw.replace(/(?:^|\s|另有|另加|还有)(\s*\d+(?:\.\d{1,2})?\s*(?:元|块))\s*(?:的|是)?\s*(运费|包装费|包材费|杂费|加工费)(?=\s*$)/, ' $2 $1');
      const purchaseCount=/(?:进货|进了|拿货|采购)\s*(?:了)?\d+\s*[件份杯个瓶盒袋套条双]/.test(clause);
      if((afterPurchase && /^\s*(?:每|单)[件份杯个瓶盒袋套条双]/.test(clause)) ||
        (purchaseCount && !/售价|卖|标价|报价|成本|费用|运费/.test(clause))){
        clause=clause.replace(/((?:每|单)[件份杯个瓶盒袋套条双])\s*(\d+(?:\.\d{1,2})?\s*(?:元|块))(?=\s*(?:进的|拿的|$))/, '$1进货价$2');
      }
      afterPurchase=purchaseCount;
      if (/(?:均为|都是|均系)(?:演示|模拟)(?:数据|资料)/.test(clause)){competitor=false;continue;}
      if (/竞品|同行|对手|别家|隔壁|^\s*[-•]?\s*[A-H]\s*(?:款)?\s*(?:售价|报价|标价)/i.test(clause)) competitor=true;
      if (/本店|我(?:的|们|家|进货)|本款|自家|本商品/.test(clause))competitor=false;
      if (competitor) continue;
      if (/竞品|同行|对手|别家|隔壁|整批|全批|每批|这批(?:的)?(?:总|共)|合计货款|采购总|总进货|总拿货|预计|假如|假设/.test(clause)) continue;
      for (const [key,aliases] of tokens) {
        const pattern = new RegExp('(?:'+aliases+')'+prefixAmount+'('+amount+'(?:\\s*[+加]\\s*'+amount+')*)','gi');
        for(const match of clause.matchAll(pattern)){
          const rest=clause.slice(match.index+match[0].length).trimStart();
          if (/^(?:[.\d%×*÷件份杯个瓶盒袋套条双]|\/\s*(?:批|箱|斤|公斤|千克|克|升|毫升|天|月|kg|g|ml|\d)|[-+]\s*\d|至\s*\d|到\s*\d)/i.test(rest))continue;
          const prefix=clause.slice(0,match.index);
          if (/不是|并非|不能按|例如|举例/.test(prefix) || /(?:已含|含有|包括|包含|其中|固定)\s*$/.test(prefix)) continue;
          if (key==='total' && /固定|房租|进货|拿货|采购|其他|其它|额外|包装|运输|物流|材料|原料|食材|人工|加工|报损|总批/.test(prefix.slice(-6))) continue;
          if (key==='transport' && /包装(?:费)?(?:和|及|与|、|加)?$/.test(prefix))continue;
          const values=match[1].match(/\d+(?:\.\d+)?/g);
          const denomination=pack && (/^\/\s*([双件只片支条个瓶盒包袋组套])/.exec(rest)?.[1] ||
            /每\s*([双件只片支条个瓶盒包袋组套])/.exec(prefix.slice(-4)+match[0])?.[1]);
          if(denomination && denomination!==pack.sale && denomination!==pack.piece)
            throw Error('请核对这笔费用的计价单位，本次按每'+pack.sale+'或每'+pack.piece+'录入。');
          parts[key]=values.reduce((s,n)=>s+money(n),0)*(denomination && denomination===pack.piece?pack.count:1);
        }
      }
    }
    return parts;
  }
  function costSummary(parts) {
    const entries=Object.entries(parts || {}).filter(([k,v])=>Object.hasOwnProperty.call(costLabels,k) && Number.isSafeInteger(v) && v>=0);
    const costs=Object.fromEntries(entries);
    const additions=['extra','labor','material',...(costs.logistics==null?['packaging','transport']:['logistics'])].filter(k=>costs[k]!=null);
    const extra=additions.length?additions.reduce((s,k)=>s+costs[k],0):null;
    const subtotal=costs.purchase==null && costs.material==null?null:(costs.purchase||0)+(extra||0);
    const total=costs.total??subtotal;
    const detail=entries.filter(([k])=>k!=='total' && (costs.logistics==null || !['packaging','transport'].includes(k)))
      .map(([k,v])=>costLabels[k]+' '+compact(v)+' 元').join(' + ');
    return {total,extra,purchase:costs.purchase??null,detail,explicit:costs.total!=null,
      conflict:costs.total!=null && subtotal!=null && costs.total<subtotal};
  }
  function pricingOptions(value) {
    const text=String(value||'').normalize('NFKC').replace(/\*\*|\\/g,'');
    const list=/(\d+(?:\.\d{1,2})?\s*(?:元)?(?:\s*(?:、|,|，|和|或|及|与|\/)\s*\d+(?:\.\d{1,2})?\s*(?:元)?){1,7})/g;
    const prices=[];
    for(const m of text.matchAll(list)) {
      const before=text.slice(Math.max(0,m.index-24),m.index), after=text.slice(m.index+m[0].length,m.index+m[0].length+18);
      if(!/(?:比较(?:本店)?|候选(?:售价|价位|价)|备选(?:售价|价格)|试卖价)\s*[:为是]?\s*$/.test(before) && !/^\s*(?:[两三四五六七八\d]+个)?候选(?:售价|价位|价格|[盒包袋组]价)/.test(after))continue;
      for(const n of m[0].match(/\d+(?:\.\d{1,2})?/g)||[])if(+n>0 && +n<=1000000)prices.push(money(n));
    }
    if(!prices.length){
      const single=/(?:候选(?:售价|价位|价)|备选售价)\s*[:为是]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元/.exec(text);
      if(single && +single[1]>0 && +single[1]<=1000000)prices.push(money(single[1]));
    }
    const peers=[];
    const peer=/(?:^|[。;；:\n])\s*(?:竞品|商品|对照款)?\s*([A-H])\s*(?:款)?\s*(?:售价|报价|标价)\s*[:为]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元([^。;\n]{0,120})/gi;
    for(const m of text.matchAll(peer))peers.push({label:m[1].toUpperCase(),price:money(m[2]),excerpt:m[0].replace(/^[。;；:\s]+/,'').trim()});
    return {prices:[...new Set(prices)].sort((a,b)=>a-b),peers:peers.slice(0,8),simulate:/情景|模拟.{0,12}销量|销量假设/.test(text)};
  }
  const countDigits='(?:\\d+|[一二两三四五六七八九十]+)';
  function pieceCount(text) {
    if(/^\d+$/.test(text))return Number(text);
    const digit=s=>'零一二三四五六七八九'.indexOf(s.replace('两','二'));
    const halves=text.split('十');
    if(halves.length===1)return digit(text);
    if(halves.length===2)return (halves[0]?digit(halves[0]):1)*10+(halves[1]?digit(halves[1]):0);
    return NaN;
  }
  function countPack(value) {
    const s=String(value||'').normalize('NFKC');
    const forward=new RegExp('每\\s*([盒包袋组套])\\s*(?:装|含|有)?\\s*('+countDigits+')\\s*([双件只片支条个瓶])').exec(s);
    const reverse=new RegExp('('+countDigits+')\\s*([双件只片支条个瓶])\\s*[/／]\\s*([盒包袋组套])').exec(s);
    if(!forward && !reverse)return null;
    const count=pieceCount(forward?forward[2]:reverse[1]);
    if(!(count>0 && count<=100000))return null;
    return {sale:forward?forward[1]:reverse[3],piece:forward?forward[3]:reverse[2],count};
  }
  const measureUnits = '公斤|千克|毫升|公升|克|斤|升|kg|ml|g|l';
  function measurement(amount, unit) {
    const key = unit.toLowerCase();
    const factor = { g: 1, 克: 1, kg: 1000, 公斤: 1000, 千克: 1000, 斤: 500,
      ml: 1, 毫升: 1, l: 1000, 升: 1000, 公升: 1000 }[key];
    const volume = ['ml', '毫升', 'l', '升', '公升'].includes(key);
    return { kind: volume ? 'volume' : 'weight', unit: volume ? '毫升' : '克',
      amount: Math.round(Number(amount) * factor * 100) / 100 };
  }
  function gramsOf(amount, unit) {
    const size = measurement(amount, unit);
    return size.kind === 'weight' ? size.amount : NaN;
  }
  const embeddedSize = new RegExp('[\\s,;(]*(?:(?:然后)?(?:单份重量|单份容量|净含量|净重|规格|重量|容量|体积)\\s*(?:为|是|:)?\\s*)?(\\d+(?:\\.\\d+)?)\\s*(' + measureUnits + ')\\s*(?:装|/(?:杯|瓶|罐|袋|份))?\\)?$', 'i');
  const explicitSize = new RegExp('^(\\d+(?:\\.\\d+)?)\\s*(' + measureUnits + ')?$', 'i');
  function productSpec(value, serving = '', descriptive = false) {
    const input = String(value || '').normalize('NFKC').trim();
    const match = embeddedSize.exec(input);
    const extra = String(serving).normalize('NFKC').trim();
    const portion=descriptive && /^(?:每[杯瓶包袋盒罐份]\s*)?(\d+(?:\.\d+)?\s*(?:毫升|ml|升|l|公斤|千克|kg|克|g|斤))(?:\s*[/／一][杯瓶包袋盒罐份])?$/i.exec(extra);
    const explicit = explicitSize.exec(portion ? portion[1] : extra);
    if(descriptive && /^\d+(?:\.\d+)?$/.test(extra))throw Error('请在规格里写明单位，例如 3 双/盒、180 克白鸭绒或 700 毫升/杯。');
    const description=extra && !explicit && (descriptive || countPack(extra) || /^(?:[一二两三四五六七八九十\d]+\s*[双件只片支条个瓶]装|(?:鞋码|尺码)?\s*\d+\s*(?:[-~—–至到]\s*\d+)?\s*码|[XSML]{1,4}码?|均码)$/i.test(extra))?extra:'';
    if (extra && !explicit && !description) throw Error('请填写销售规格，例如每盒3双、39—44码，或单份700毫升、500克。');
    const embedded = match ? measurement(match[1], match[2]) : null;
    const size = explicit ? measurement(explicit[1], explicit[2] || embedded?.unit || '克') : embedded;
    if (size && (size.amount <= 0 || size.amount > 1000000)) throw Error('单份规格须大于零且不超过 100 万' + size.unit + '。');
    if (embedded && (embedded.unit !== size.unit || embedded.amount !== size.amount))
      throw Error('品名和规格栏里的规格不同，请核对数值和单位。');
    const name = (match ? input.slice(0, match.index) : input).trim();
    if (!name) throw Error('请填写产品名称。');
    const query = [name,size?size.amount+size.unit:'',description].filter(Boolean).join(' ');
    if (query.length > 120) throw Error('产品名称和规格合计最多 120 字。');
    return { name, size, description, grams: size?.kind === 'weight' ? size.amount : null, query };
  }
  function rateSize(row) {
    if (row.kind === 'weight') return { amount: row.grams, unit: '克' };
    if (row.kind === 'volume') return { amount: row.milliliters, unit: '毫升' };
    return null;
  }
  function referencePrice(row, amount) {
    if (row.kind === 'piece') return row.cents;
    const rate = rateSize(row);
    if (!rate || !(rate.amount > 0) || !/^\d+(?:\.\d{1,2})?$/.test(String(amount)) || +amount <= 0 || +amount > 1000000) return null;
    const cents = Math.round(row.cents * Number(amount) / rate.amount);
    return cents > 0 && cents <= 100000000 ? cents : null;
  }
  function productMatch(row, product) {
    const normalize = (text) =>
      String(text || '')
        .normalize('NFKC')
        .replace(/\s+/g, '')
        .toLowerCase();
    const target = normalize(product),
      found = normalize(row.product),
      quote = normalize(row.quote);
    if (!target) return 'different';
    if (found) {
      if (target === found) return 'exact';
      return target.includes(found) || found.includes(target) ? 'confirm' : 'different';
    }
    if (quote.includes(target)) return 'exact';
    if (
      normalize(row.context).includes(target) ||
      /^(?:挂牌价|零售价|售价|单价|标价|每|按|称重|单买|\d)/.test(quote)
    )
      return 'confirm';
    return 'different';
  }
  function usableQuote(r) {
    const rate = rateSize(r);
    return (
      (r.kind === 'piece' || (rate && Number.isFinite(rate.amount) && rate.amount > 0)) &&
      Number.isSafeInteger(r.cents) &&
      r.cents > 0 &&
      r.cents <= 100000000
    );
  }
  function recommendQuote(result, product) {
    const choices = result.rows
      .map((r, i) => ({ r, i, match: productMatch(r, product) }))
      .filter(({ r, match }) => usableQuote(r) && match !== 'different');
    const selected = choices.find(o => o.i === result.decision?.index);
    if (selected) {
      return {
        index: selected.i,
        confirm: selected.r.needsConfirmation || selected.match !== 'exact',
        reason: '模型从公开报价中选中了这条原文。',
      };
    }
    const exact = choices.filter(o => o.match === 'exact' && !o.r.needsConfirmation);
    const first = exact.find(o => o.r.kind === 'piece') || exact[0];
    if (!first) {
      const candidate = choices.find(o => o.r.product || o.r.context?.includes(product));
      return candidate ? { index: candidate.i, confirm: true, reason: '这条原文的品名或销售规格还需核对。' } : null;
    }
    const confirm = !!result.decision; // The model explicitly requested a spec check.
    if (!result.online && first.r.kind === 'piece') {
      const spec = r => JSON.stringify([
        r.unit, r.area || '', r.date || '',
        (r.quote.normalize('NFKC').match(new RegExp('\\d+(?:\\.\\d+)?\\s*(?:' + measureUnits + ')(?![a-z])', 'gi')) || [])
          .map(token => { const m = explicitSize.exec(token); return measurement(m[1], m[2]); }),
      ]);
      const group = exact.filter(o => o.r.kind === 'piece' && spec(o.r) === spec(first.r));
      const byPrice = [...new Map(group.map(o => [o.r.cents, o])).values()].sort((a, b) => a.r.cents - b.r.cents);
      if (byPrice.length > 1) return {
        index: byPrice[Math.floor((byPrice.length - 1) / 2)].i,
        confirm,
        reason: '采用同品、同计价口径的中间一档原文报价，偶数档取较低一档。',
      };
    }
    return { index: first.i, confirm, reason: first.r.kind === 'piece' ? '采用与品名匹配、销售单位明确的一条零售报价。' :
      first.r.kind === 'volume' ? '按原文的容量单价换算本店单份价格。' : '按原文称重报价换算本店单件价格。' };
  }
  function trial(p) {
    const unit = p.prices.map((price) => price - p.cost);
    const i = p.base,
      j = 1 - i,
      target = p.qty * unit[i];
    const needed = target <= 0 ? 0 : unit[j] > 0 ? Math.ceil(target / unit[j]) : null;
    return { unit, target, needed, total: needed === null ? null : needed * unit[j] };
  }
  function csvRows(text) {
    const rows = [];
    let row = [],
      field = '',
      quoted = false,
      closed = false;
    function finishRow() {
      row.push(field);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      field = '';
      closed = false;
    }
    const s = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') {
          field += '"';
          i++;
        } else if (c === '"') {
          quoted = false;
          closed = true;
        } else field += c;
      } else if (c === ',') {
        row.push(field);
        field = '';
        closed = false;
      } else if (c === '\n' || c === '\r') {
        finishRow();
        if (c === '\r' && s[i + 1] === '\n') i++;
      } else if (c === '"' && !field && !closed) quoted = true;
      else if (closed || c === '"') throw Error('CSV 的引号格式有误。');
      else field += c;
    }
    if (quoted) throw Error('CSV 引号未闭合。');
    finishRow();
    return rows;
  }
  function salesCsv(text, product) {
    const [header, ...rows] = csvRows(text);
    if (header?.includes('listed_price')) throw Error('这是挂牌观察表，只能说明开价。请使用门店收银汇总表。');
    const keys =
      'source_name,collected_at,store_id,business_date,product_id,product_name,currency,unit_list_price,units_sold,discount_total,refund_total,net_item_revenue,variable_cost_total,is_simulated'.split(
        ',',
      );
    if (!header || new Set(header).size !== header.length || !keys.every((k) => header.includes(k)))
      throw Error('收银表缺少字段或表头重复。请参考 store_sales.csv 的表头。');
    if (!rows.length) throw Error('表内没有销售记录。');
    const result = new Map();
    rows.forEach((row, index) => {
      try {
        if (row.length !== header.length) throw Error('列数与表头不符。');
        const r = Object.fromEntries(header.map((h, i) => [h, row[i].trim()]));
        if (keys.some((k) => r[k] === '')) throw Error('必填字段为空，未知值请先核实。');
        if (r.product_name !== product)
          throw Error(`商品“${r.product_name}”与当前商品不符。请按商品拆表后导入。`);
        if (r.currency !== 'CNY') throw Error('目前仅支持人民币 CNY。');
        const date = dateCheck(r.business_date);
        if (!/(Z|[+-]\d\d:\d\d)$/.test(r.collected_at) || !Number.isFinite(Date.parse(r.collected_at)))
          throw Error('采集时间须包含时区。');
        if (!/^(?:true|false)$/.test(r.is_simulated)) throw Error('模拟标记须为 true 或 false。');
        if (r.is_simulated === 'true') throw Error('此行标记为模拟记录，请仅导入实际成交数据。');
        const list = money(r.unit_list_price),
          units = quantity(r.units_sold);
        const discount = money(r.discount_total, '优惠', 1e11),
          refund = money(r.refund_total, '退款', 1e11);
        const net = money(r.net_item_revenue, '净销售额', 1e11),
          cost = money(r.variable_cost_total, '变动成本', 1e11);
        if (list * units - discount - refund !== net)
          throw Error('标价 × 件数 − 优惠 − 退款与净销售额不符。');
        const id = JSON.stringify([false, r.store_id, date, r.product_id, r.currency, list]);
        let period;
        if(r.trial_group || r.stock_status || r.waste_units){
          if(!r.trial_group || r.trial_group.length>120 || !['full','stockout','unknown'].includes(r.stock_status) || !r.waste_units || !list)
            throw Error('完整营业日的试卖组、供货状态（full/stockout/unknown）、报损件数和正标价须一起填写。');
          period={label:r.trial_group,trialPrice:list,wasted:quantity(r.waste_units),availability:r.stock_status};
        }
        if (result.has(id)) throw Error('表内有重复汇总项，请保留一个版本。');
        result.set(id, {
          id,
          kind: 'csv',
          ...(period?{period}:{}),
          demo: false,
          date,
          store: r.store_id,
          sku: r.product_id,
          list,
          units,
          discount,
          refund,
          net,
          cost,
          source: r.source_name,
          collected: r.collected_at,
        });
      } catch (e) {
        throw Error(`第 ${index + 2} 行：${e.message}`);
      }
    });
    return [...result.values()];
  }
  return { money, quantity, dateCheck, cash, compact, breakEvenPrice, priceContribution, productSpec, gramsOf, measureUnits, measurement,
    salesAssumptions, salesScenarios, ownerDescription, countPack, pieceCount, countDigits, readStock, readUnitCosts, costLabels, costSummary, pricingOptions, rateSize, referencePrice, productMatch, usableQuote, recommendQuote, trial, salesCsv };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PP;
