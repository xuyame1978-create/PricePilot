'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),https=require('https'),crypto=require('crypto');
const execFile=require('util').promisify(require('child_process').execFile);
const PP=require('./web/model');
const limit=16*1024*1024;
function send(res,status,data){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
async function body(req,max){
  const chunks=[];let n=0;
  for await(const buf of req){n+=buf.length;if(n>max)throw Error('资料超过容量上限。');chunks.push(buf);}
  return JSON.parse(Buffer.concat(chunks).toString());
}
module.exports=function sharedLedger(directory,port,read,write){
  const configFile=path.join(directory,'shared-ledger.json'),sharingPort=port+1;
  let config=null,listener=null,starting=null,lastError='';
  function status(){
    const addresses=Object.values(os.networkInterfaces()).flat().filter(a=>a?.family==='IPv4'&&!a.internal&&/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)/.test(a.address)).map(a=>a.address);
    return {enabled:!!listener?.listening,error:lastError,links:listener?.listening?[...new Set(addresses)].map(ip=>`https://${ip}:${sharingPort}/#${config.pin}.${config.token}`):[]};
  }
  function append(state,input){
    const p=state.data?.products.find(x=>x.id===input.productId);
    if(!p)throw Error('该商品档案已变更，请重新选择。');
    const row=input.record;
    if(!row || typeof row.id!=='string'||!/^[a-f0-9-]{36}$/i.test(row.id)||row.kind!=='manual'||row.demo!==false||
       typeof row.store!=='string'||!row.store.trim()||row.store.length>100)throw Error('试卖记录无效。');
    PP.dateCheck(row.date);
    const old=p.records.find(x=>x.id===row.id);
    if(old){
      if(old.store!==row.store||old.date!==row.date||old.units!==row.units||old.price!==row.price||old.discount!==row.discount||
        ['label','trialPrice','wasted','availability'].some(k=>old.period?.[k]!==row.period?.[k]))throw Error('记录编号已使用，请核对账本。');
      return state;
    }
    const qty=PP.quantity(row.units),term=row.period;
    if(qty && (!Number.isSafeInteger(row.price)||row.price<0||row.price>1e8) || !qty && (row.price!==null||!term||row.discount!==0) ||
       !Number.isSafeInteger(row.discount)||row.discount<0 || row.net!==(row.price||0)*qty || row.refund!==0)throw Error('请核对件数、成交价及优惠。');
    if(term){
      if(typeof term.label!=='string'||!term.label.trim()||term.label.length>120||!Number.isSafeInteger(term.trialPrice)||term.trialPrice<=0||term.trialPrice>1e8||
        !['full','stockout','unknown'].includes(term.availability))throw Error('请核对时段、挂牌价与供货状态。');
      PP.quantity(term.wasted);
      if(p.records.some(x=>!x.demo&&x.store===row.store&&x.date===row.date&&x.period?.label===term.label))throw Error('同店、同款、同日的这个时段已有记录，请核对。');
    }
    const feeBps=p.garment?.feeBps??p.report?.advisor?.decision?.fee??p.report?.feeBps;
    const fee=feeBps==null?null:Math.round(row.net*feeBps/10000);
    p.records.push({id:row.id,kind:'manual',demo:false,date:row.date,store:row.store,units:qty,net:row.net,price:row.price,discount:row.discount,refund:0,
      unitCost:p.cost??null,cost:p.cost==null||(p.garment&&fee==null)?null:p.cost*qty+(fee||0),...(feeBps!=null?{feeBps,fee}:{}),
      ...(term?{period:{label:term.label,trialPrice:term.trialPrice,wasted:term.wasted,availability:term.availability}}:{}),at:new Date().toISOString(),source:'手机补录 · 共享账本'});
    const next={rev:state.rev+1,data:state.data};
    if(Buffer.byteLength(JSON.stringify(next))>limit)throw Error('账本已达到容量上限。');
    write(next);return next;
  }
  async function start(){
    if(listener?.listening)return status();
    if(starting)return starting;
    starting=(async()=>{
      if(!config){
        const {stdout}=await execFile('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'desktop','sharing-cert.ps1')],{windowsHide:true});
        config={...JSON.parse(stdout.trim()),token:crypto.randomBytes(18).toString('base64url')};
      }
      const active=config,expected=Buffer.from('Bearer '+active.token);
      const srv=https.createServer({pfx:Buffer.from(active.pfx,'base64'),passphrase:'',minVersion:'TLSv1.2'},async(req,res)=>{
        try{
          const token=Buffer.from(req.headers.authorization||'');
          if(config!==active||req.headers.origin||token.length!==expected.length||!crypto.timingSafeEqual(token,expected))return send(res,403,{error:'配对信息无效，请在电脑重新连接。'});
          if(req.method==='GET'&&req.url==='/revision')return send(res,200,{rev:read().rev});
          if(req.method==='GET'&&req.url==='/ledger')return send(res,200,read());
          if(req.headers['content-type']!=='application/json')return send(res,400,{error:'请求格式有误。'});
          if(req.method==='POST'&&req.url==='/sale'){
            const input=await body(req,16384);if(config!==active)return send(res,403,{error:'共享已关闭。'});
            return send(res,200,append(read(),input));
          }
          if(req.method==='PUT'&&req.url==='/ledger'){
            const input=await body(req,limit);
            if(config!==active)return send(res,403,{error:'共享已关闭。'});
            const state=read();
            if(input.rev!==state.rev)return send(res,409,{error:'账本已有新内容，请重新载入后再操作。'});
            if(!input.data?.profile||!Array.isArray(input.data.products))throw Error('账本不完整。');
            write({rev:state.rev+1,data:input.data});return send(res,200,{rev:state.rev+1});
          }
          send(res,404,{error:'未找到共享入口。'});
        }catch(e){send(res,400,{error:e.message});}
      });
      await new Promise((resolve,reject)=>{srv.once('error',reject);srv.listen(sharingPort,'0.0.0.0',resolve);});
      listener=srv;
      try{fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(configFile+'.tmp',JSON.stringify(config));fs.renameSync(configFile+'.tmp',configFile);}
      catch(e){srv.close();listener=null;throw e;}
      lastError='';return status();
    })();
    try{return await starting;}finally{starting=null;}
  }
  async function stop(){
    if(starting)await starting;
    if(fs.existsSync(configFile))fs.unlinkSync(configFile);
    config=null;if(listener){listener.close();listener.closeAllConnections?.();listener=null;}
    lastError='';return status();
  }
  function restore(){
    if(fs.existsSync(configFile)){
      try{config=JSON.parse(fs.readFileSync(configFile,'utf8'));start().catch(()=>{lastError='上次共享未能启动，请检查共享端口并重新开启。';});}
      catch{lastError='请关闭并重新开启共享，生成新的配对信息。';}
    }
  }
  return {start,stop,status,restore};
};
