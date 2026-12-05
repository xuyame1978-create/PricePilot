'use strict';
const fs=require('node:fs');
const path=require('node:path');

// Run with the bundled Node runtime during a Windows upgrade. Rename atomically
// so retrying a failed copy cannot mistake a partial ledger for a complete one.
function migrateWorkspace(previousRoot, nextRoot) {
  const source=path.join(previousRoot,'private','workbench');
  const parent=path.join(nextRoot,'private');
  const target=path.join(parent,'workbench');
  if(fs.existsSync(target) || !fs.existsSync(source) ||
      !fs.existsSync(path.join(previousRoot,'build','desktop','PricePilot.exe')) ||
      !fs.existsSync(path.join(previousRoot,'web','garment.js')))return;
  fs.mkdirSync(parent,{recursive:true});
  const stage=fs.mkdtempSync(path.join(parent,'workbench-upgrade-'));
  try {
    const copy=path.join(stage,'workbench');
    fs.cpSync(source,copy,{recursive:true,errorOnExist:true,force:false});
    fs.renameSync(copy,target);
  } finally {
    if(fs.existsSync(stage) && path.dirname(stage)===parent)fs.rmSync(stage,{recursive:true});
  }
}
if(require.main===module)migrateWorkspace(process.argv[2],process.argv[3]);
module.exports=migrateWorkspace;
