'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert').strict;
const migrate=require('../desktop/migrate-workspace');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pricepilot-upgrade-'));
const previous=path.join(temp,'legacy'), next=path.join(temp,'T032');
try {
  const ledger='private/workbench/workspace.json';
  function write(base,relative,value){
    const file=path.join(base,relative);
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,value);
  }
  write(previous,ledger,'original');
  migrate(previous,next);assert(!fs.existsSync(path.join(next,ledger)));
  write(previous,'web/garment.js','');write(previous,'build/desktop/PricePilot.exe','');
  write(previous,'private/workbench/photos/receipt','photo');
  write(previous,'private/workbench/model-settings.json','test');
  migrate(previous,next);
  for(const name of [ledger,'private/workbench/photos/receipt','private/workbench/model-settings.json']){
    assert.deepEqual(fs.readFileSync(path.join(next,name)),fs.readFileSync(path.join(previous,name)));
  }
  write(next,ledger,'newer ledger');migrate(previous,next);
  assert.equal(fs.readFileSync(path.join(next,ledger),'utf8'),'newer ledger');
  assert.equal(fs.readFileSync(path.join(previous,ledger),'utf8'),'original');
  console.log('Verified first-install migration, photos, settings and preservation of newer workspace.');
} finally {if(path.dirname(temp)===os.tmpdir())fs.rmSync(temp,{recursive:true});}
