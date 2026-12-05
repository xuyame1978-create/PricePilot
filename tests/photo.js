'use strict';
const assert=require('assert').strict,fs=require('fs'),os=require('os'),path=require('path');
const Photo=require('../web/photo'), {photoCommit}=require('../photo-store'), Garment=require('../web/garment');
const createService=require('../pricing-service');
const receipt={kind:'invoice',rows:[
  {line:1,evidence:'1 卫衣 10 78.00 780.00',fields:{name:'卫衣',quantity:'10',purchase:'78',amount:'780'}},
  {line:2,evidence:'2 T恤 20 39.00 780.00',fields:{name:'T恤',quantity:'20',purchase:'39',amount:'780'}}
]};
const read=Photo.normalize(receipt);
const jpLabel={kind:'label',language:'ja',rows:[{line:1,evidence:'ソラノ 長袖シャツ SN-402 M 綿 80% ポリエステル 20%',
  fields:{brand:'ソラノ',style:'SN-402',spec:'M',name:'長袖シャツ',attributes:'綿 80% ポリエステル 20%'},
  translation:{text:'ソラノ 长袖衬衫 SN-402 M 棉 80% 聚酯纤维 20%',fields:{name:'长袖衬衫',brand:'天空',style:'SN-999',spec:'XL',attributes:'棉 80% 聚酯纤维 20%'}}}]};
const jp=Photo.normalize(jpLabel).rows[0];
assert.equal(jp.values.name,'長袖シャツ');
assert.deepEqual(jp.translation.fields,{name:'长袖衬衫',attributes:'棉 80% 聚酯纤维 20%'});
assert(jp.translation.text.includes('SN-402 M'));
assert.equal(Photo.translationFor({text:'中文 SN-999 L',fields:{attributes:'棉 100%'}},jp.evidence,jp.values),null);
assert.equal(Photo.translationFor({text:'ソラノ 长袖衬衫 SN-402 L 棉 80% 聚酯纤维 20%'},jp.evidence,jp.values),null);
const blurred=Photo.normalize({...jpLabel,rows:[{...jpLabel.rows[0],uncertain:['attributes']}]}).rows[0];
assert.equal(blurred.translation.fields.attributes,undefined);
const foreign=Photo.normalize({kind:'invoice',currency:'JPY',currencyEvidence:'通貨 日本円',rows:[{evidence:'シャツ 10 1,200 12,000',
  fields:{name:'シャツ',quantity:'10',purchase:'1200',amount:'12000'},translation:{text:'衬衫 10 1,200人民币 12,000人民币',fields:{name:'衬衫'}}}]}).rows[0];
assert.deepEqual([foreign.currency,foreign.values.quantity,foreign.values.purchase,foreign.values.amount],['JPY','10','','']);
assert.equal(foreign.translation.text,'');
assert.equal(foreign.translation.fields.name,'衬衫');
assert.equal(Photo.normalize({kind:'invoice',currency:'CNY',rows:[{evidence:'単価 ¥1,200',fields:{purchase:'1200'}}]}).rows[0].values.purchase,'');
assert.equal(read.rows[0].values.purchase,'78');
assert.equal(Photo.normalize({kind:'label',rows:[{evidence:'款号 ABX、品牌甲',fields:{style:'ABX',brand:'乙',purchase:108},uncertain:['style']}]}).rows[0].values.brand,'');
assert.deepEqual(Photo.checkLine({quantity:'10',purchase:'7.88',amount:'78.80'}),{qty:10,price:788,amount:7880,expected:7880,mismatch:false});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'PricePilot-photo-test-'));
const input={kind:'invoice',model:'vision',filename:'采购.jpg',original:Buffer.from([255,216,255,224,0,0,255,217]).toString('base64'),rev:0,
  rows:read.rows.map(r=>({...r,readValues:r.values}))};
let state={rev:0,data:null};
const write=next=>{state=next;};
assert.throws(()=>photoCommit(dir,{...input,rows:[input.rows[0],{...input.rows[1],values:{...input.rows[1].values,amount:'781'}}]},state,write),/第 2 行/);
assert.equal(state.rev,0);
assert.throws(()=>photoCommit(dir,input,state,()=>{throw Error('disk');}),/disk/);
assert.deepEqual(fs.readdirSync(path.join(dir,'photos')),[]);
const confirmed=photoCommit(dir,input,state,write);
assert.equal(confirmed.saved.length,2);assert.equal(state.rev,1);
assert.equal(state.data.products[0].garment.purchase,7800);
assert.equal(state.data.products[1].garment.purchase,3900);
assert.deepEqual(photoCommit(dir,{...input,rev:1},state,write).duplicates,[1,2]);assert.equal(state.rev,1);
assert.throws(()=>photoCommit(dir,input,state,write),/刷新/);
const p=state.data.products[0];
const g=p.garment;g.extra=2000;g.feeBps=200;p.cost=9800;
const tag={line:1,values:{brand:'禾',spec:'L'},target:p.id};
photoCommit(dir,{...input,rev:1,original:Buffer.from([255,216,255,1,1,255,217]).toString('base64'),kind:'label',rows:[tag]},state,write);
const updated=state.data.products[0];
assert.equal(updated.name,'卫衣');assert.equal(updated.garment.purchase,7800);
assert.equal(updated.garment.spec,'L');assert.equal(updated.cost,9800);
assert.equal(Garment.terms(updated.garment).floor,10000);
assert.equal(Garment.exportData(updated,'now').Product.photo_sources[0].confirmed.purchase,'78');
const bilingual=photoCommit(dir,{...input,kind:'label',rows:[{...jp,readValues:jp.values,values:{...jp.values,...jp.translation.fields,name:'店主修订的品名'}}],
  original:Buffer.from([255,216,255,2,2,255,217]).toString('base64'),rev:state.rev},state,write);
const proof=Garment.exportData(bilingual.data.products.find(row=>row.id===bilingual.saved[0]),'now').Product.photo_sources[0];
assert.equal(proof.read_values.name,'長袖シャツ');
assert.equal(proof.translation.fields.name,'长袖衬衫');
assert.equal(proof.confirmed.name,'店主修订的品名');
assert.equal(proof.confirmed.style,'SN-402');
async function providers(){
  const image='data:image/jpeg;base64,/9j/4AA=';
  for(const provider of ['openai','ollama']){
    const handle=createService({read:()=>({provider,model:'vision'}),fallbackKey:()=>provider==='openai'?'test':'',
      cloud:async(action,key,body)=>{
        assert.equal(action,'responses');assert.equal(body.input[0].content[1].image_url,image);assert.equal(body.store,false);
        return {output:[{content:[{type:'output_text',text:JSON.stringify(receipt)}]}]};
      },request:async(url,body)=>{
        assert.equal(body.messages[1].images[0],image.slice(23));
        return {message:{content:JSON.stringify(receipt)}};
      }});
    const out=await handle('garment-photo',{image});assert.equal(out.rows.length,2);
    await assert.rejects(()=>handle('garment-photo',{image:'bad'}),/图片/);
  }
}
providers().then(()=>console.log('通过图片字段、金额、逐行确认、整批回滚、去重、原图与云端/本机视觉适配测试。')).catch(err=>{console.error(err);process.exitCode=1;});
