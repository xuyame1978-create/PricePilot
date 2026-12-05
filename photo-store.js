'use strict';
const fs=require('fs'), path=require('path'), crypto=require('crypto');
const Photo=require('./web/photo');
const maxBytes=12*1024*1024;
const mime={jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
function photoCommit(directory, input, current, write){
  if(!Number.isInteger(input.rev)||input.rev!==current.rev)throw Error('另一个窗口已保存更改，请刷新后重新核对。');
  if(typeof input.original!=='string'||input.original.length>Math.ceil(maxBytes/3)*4)throw Error('原图超过 12 MB。');
  const bytes=Buffer.from(input.original,'base64');
  const ext=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpg':
    bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'png':
    bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':'';
  if(!ext||bytes.length>maxBytes)throw Error('请选择 JPG、PNG 或 WebP 格式的服装照片。');
  if(!Object.hasOwnProperty.call(Photo.kinds,input.kind)||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>100)throw Error('请核对资料类型，并选择 1 至 100 行商品。');
  const image=crypto.createHash('sha256').update(bytes).digest('hex')+'.'+ext;
  const clean=(v,max)=>typeof v==='string'?v.slice(0,max):'';
  const rows=input.rows.map(row=>{
    if(!row?.values||typeof row.values!=='object')throw Error('单据行为空。');
    const box=row.box;
    const currency=clean(row.currency,12),currencyEvidence=clean(row.currencyEvidence,100);
    if(input.kind==='invoice' && currency && currency!=='CNY' && (row.values.purchase || row.values.amount))
      throw Error('第 '+row.line+' 行不是已确认的人民币报价，请在商品档案另填人民币进货成本。');
    const readValues=Object.fromEntries(Photo.keysFor(input.kind).map(key=>[key,clean(row.readValues?.[key],450)]));
    const evidence=clean(row.evidence,1500);
    return {line:row.line,target:clean(row.target,100),evidence,currency,currencyEvidence,
      translation:Photo.translationFor(row.translation,evidence,readValues,currency),
      box:Array.isArray(box)&&box.length===4&&box.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)&&box[0]<box[2]&&box[1]<box[3]?box:null,
      readValues,
      values:Object.fromEntries(Photo.keysFor(input.kind).map(key=>[key,clean(row.values[key],450)]))};
  });
  const doc={image,kind:input.kind,filename:clean(input.filename,160),model:clean(input.model,160)};
  const base=current.data||{profile:{stage:'',channel:'',skipped:false},products:[],current:null};
  const {next,saved,duplicates}=Photo.apply(base,doc,rows,()=>crypto.randomUUID(),new Date().toISOString());
  if(!saved.length)return {...current,saved,duplicates};
  const state={rev:current.rev+1,data:next};
  if(Buffer.byteLength(JSON.stringify(state))>16*1024*1024)throw Error('商品账本达到容量上限。');
  const dir=path.join(directory,'photos'), file=path.join(dir,image);
  fs.mkdirSync(dir,{recursive:true});
  const created=!fs.existsSync(file);
  if(created){
    const tmp=file+'.tmp';
    fs.writeFileSync(tmp,bytes);
    fs.renameSync(tmp,file);
  }
  try{write(state);}
  catch(err){
    if(created)fs.unlinkSync(file);
    throw err;
  }
  return {...state,saved,duplicates};
}
module.exports={photoCommit,mime};
