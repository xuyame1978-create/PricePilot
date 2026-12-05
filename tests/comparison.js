'use strict';
const assert = require('assert').strict;
const comparison = require('../comparison-service');
(async()=>{
  let settings = {}, reply, sent;
  const service = comparison({read:()=>settings, write:s=>{settings=s;}, protect:async key=>'protected:'+key,
    request:async r=>{sent=r;return {status:200,raw:JSON.stringify(reply)};}});
  assert.equal((await service('settings')).configured,false);
  await assert.rejects(service('search',{query:'产品'}),/先接入/);
  const base = {endpoint:'https://store.example/search',parameter:'product',list:'data.offers',title:'item.name',
    price:'prices.amount',scale:'hundredth',currency:'prices.unit',key:'QA-only'};
  const result = await service('save',base);
  assert(result.hasKey && !('secret' in result) && !('key' in result));
  reply = {data:{offers:[{item:{name:'茶'},prices:{amount:'1299',unit:'CNY'},conditions:'会员',url:'javascript:void(0)'},{price:null}]}};
  let out = await service('search',{query:'茶 700毫升'});
  assert.equal(new URL(sent.url).searchParams.get('product'),'茶 700毫升');
  assert.equal(sent.body,null);
  assert.deepEqual([out.offers[0].price,out.skipped,out.offers[0].link,out.offers[0].terms],[12.99,1,'','会员']);
  await assert.rejects(service('save',{...base,key:'',endpoint:'https://other.example/'}),/密钥/);
  assert.equal(settings.endpoint,base.endpoint);
  await service('save',{...base,key:'',method:'POST'});
  await service('search',{query:'产品'});
  assert.equal(sent.body,JSON.stringify({product:'产品'}));
  assert.equal(settings.secret,'protected:QA-only');
  await service('save',{endpoint:base.endpoint,auth:'none',list:''});
  reply = [];
  out = await service('search',{query:'空'});
  assert.equal(out.total,0);
  assert.equal(settings.secret,'');
  reply = [{}];
  await assert.rejects(service('search',{query:'错字段'}),/字段映射/);
  reply = {};
  await assert.rejects(service('search',{query:'错列表'}),/列表路径/);
  await assert.rejects(service('save',{endpoint:'http://example.com',auth:'none'}),/HTTPS/);
  console.log('Comparison settings, key binding, GET/POST, mappings, units and empty/error results passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
