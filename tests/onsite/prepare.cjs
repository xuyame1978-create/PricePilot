'use strict';
// Launch the installed application with a fresh, visibly labelled acceptance ledger.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),os=require('node:os');
const {spawn}=require('node:child_process');
function occupied(port){
  return new Promise(resolve=>{
    const socket=net.connect(port,'127.0.0.1');
    socket.once('connect',()=>{socket.destroy();resolve(true);});
    socket.once('error',err=>resolve(err.code!=='ECONNREFUSED'));
  });
}
(async()=>{
  const root=path.join(process.env.LOCALAPPDATA,'Programs','PricePilot-T032');
  const exe=path.join(root,'build','desktop','PricePilot.exe');
  if(!fs.existsSync(path.join(root,'shared-ledger.js'))||!fs.existsSync(exe))throw Error('请先安装带双端账本的 Windows 版。');
  if(await occupied(8320)||await occupied(8321))throw Error('请先退出正在使用的 PricePilot 工作台，再打开现场验收入口。');
  const model=require(path.join(root,'web','model.js')),name='验收通勤衬衫（模拟）',store='甲店',month='2026-12';
  const csv=['source_name,collected_at,store_id,business_date,product_id,product_name,currency,unit_list_price,units_sold,discount_total,refund_total,net_item_revenue,variable_cost_total,is_simulated,trial_group,stock_status,waste_units',
    ...[[1,100,10],[2,100,10],[3,130,4],[4,130,4]].map(([day,price,qty])=>
      ['独立验收账本（模拟）','2026-12-04T22:00:00+08:00',store,month+'-0'+day,'SHIRT',name,'CNY',price,qty,0,0,price*qty,60*qty,false,'工作日晚间','full',0].join(','))].join('\n');
  const product={id:'onsite-shirt',name,cost:6000,prices:[10000,13000],base:0,qty:10,records:model.salesCsv(csv,name),
    plans:[{kind:'report',price:10000,cost:6000,at:'2026-12-01T09:00:00+08:00'}]};
  const data={products:[product],profile:{},current:product.id,financeInterview:{month,store,cases:{}}};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'PricePilot-Onsite-'));
  fs.writeFileSync(path.join(dir,'workspace.json'),JSON.stringify({rev:1,data}),{flag:'wx'});
  const app=spawn(exe,[],{env:{...process.env,PRICEPILOT_DATA_DIR:dir,WEBVIEW2_USER_DATA_FOLDER:path.join(dir,'webview')},detached:true,stdio:'ignore'});
  app.on('error',e=>{console.error(e.message);process.exitCode=1;});app.unref();
})().catch(e=>{console.error(e.message);process.exitCode=1;});
