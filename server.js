'use strict';
const http = require('http');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const Garment = require('./web/garment');
const {photoCommit,mime}=require('./photo-store');
const port = Number(process.env.PRICEPILOT_PORT || 8320);
const base = `http://127.0.0.1:${port}`;
const directory = process.env.PRICEPILOT_DATA_DIR || path.join(__dirname, 'private', 'workbench');
const stateFile = path.join(directory, 'workspace.json');
let knownRevision;
const shared=require('./shared-ledger')(directory,port,readState,writeState);
const comparison = require('./comparison-store')(directory);
const modelService = require('./ai')(directory,comparison,()=>readState().data?.products||[]);
const routes = {
  '/': 'web/index.html',
  '/pricepilot.svg': 'web/pricepilot.svg',
  '/app.js': 'web/app.js',
  '/sheetjs.js':'web/sheetjs.js',
  '/workbook.js':'web/workbook.js',
  '/workbook-worker.js':'web/workbook-worker.js',
  '/workbook-ui.js':'web/workbook-ui.js',
  '/finance.js': 'web/finance.js',
  '/finance-ui.js': 'web/finance-ui.js',
  '/decision-ui.js': 'web/decision-ui.js',
  '/shared-ui.js': 'web/shared-ui.js',
  '/qrcode.js':'web/qrcode.js',
  '/store-ui.js': 'web/store-ui.js',
  '/hcmp.js': 'web/hcmp.js',
  '/demand.js': 'web/demand.js',
  '/advisor-ui.js':'web/advisor-ui.js',
  '/ai-ui.js': 'web/ai-ui.js',
  '/report-ui.js': 'web/report-ui.js',
  '/photo.js':'web/photo.js',
  '/photo-ui.js':'web/photo-ui.js',
  '/garment.js': 'web/garment.js',
  '/garment-ui.js': 'web/garment-ui.js',
  '/model.js': 'web/model.js',
  '/market-basis.js': 'web/market-basis.js',
  '/style.css': 'web/style.css',
};
const types = {
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
function readState() {
  try {
    const state=JSON.parse(fs.readFileSync(stateFile, 'utf8'));knownRevision=state.rev;return state;
  } catch (err) {
    if (err.code === 'ENOENT') return { rev: 0, data: null };
    throw err;
  }
}
function writeState(next) {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(stateFile + '.tmp', JSON.stringify(next), 'utf8');
  fs.renameSync(stateFile + '.tmp', stateFile);
  knownRevision=next.rev;
}
function openBrowser() {
  if (process.argv.includes('--open')) execFile('rundll32.exe', ['url.dll,FileProtocolHandler', base]);
}
const server = http.createServer(async (req, res) => {
  const send = (status, data, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };
  try {
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`)
      return send(403, { error: '请使用本机入口。' });
    if (req.method === 'GET' && req.url === '/api/health')
      return send(200, { app: 'PricePilot', version: 1 });
    if(req.url==='/api/sync/revision'&&req.method==='GET')return send(200,{rev:knownRevision??readState().rev});
    if(req.url.startsWith('/api/sync/')){
      if(req.method!=='POST'||![base, 'http://localhost:'+port].includes(req.headers.origin)||req.headers['content-type']!=='application/json')return send(403,{error:'请从本机工作台管理共享。'});
      const op=req.url.slice('/api/sync/'.length);
      if(!['start','stop','status'].includes(op))return send(404,{error:'无此共享操作。'});
      try{return send(200,await shared[op]());}catch{return send(400,{error:'共享端口或证书暂不可用，请关闭其他共享实例后重试。'});}
    }
    const image=/^\/api\/photos\/([a-f0-9]{64}\.(jpg|png|webp))$/.exec(req.url);
    if (req.method==='GET' && image) {
      const file=path.join(directory,'photos',image[1]);
      if (!fs.existsSync(file)) return send(404,{error:'未找到这张原图。'});
      res.setHeader('Cross-Origin-Resource-Policy','same-origin');
      return send(200,fs.readFileSync(file),mime[image[2]]);
    }
    const confirmPhoto=req.url==='/api/photo-commit';
    const compareApi = req.url.startsWith('/api/comparison/');
    if (req.url.startsWith('/api/ai/') || confirmPhoto || compareApi) {
      if (
        req.method !== 'POST' ||
        ![base, `http://localhost:${port}`].includes(req.headers.origin) ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403, { error: '请从本机工作台发起请求。' });
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > (confirmPhoto ? 18*1024*1024 : req.url==='/api/ai/garment-photo' ? 4*1024*1024+1024 : ['/api/ai/report','/api/ai/advisor'].includes(req.url) ? 73728 : 16384))
          return send(413, { error: '请求过大。' });
        chunks.push(chunk);
      }
      try {
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (confirmPhoto) return send(200,photoCommit(directory,input,readState(),writeState));
        if (compareApi) return send(200,await comparison(req.url.slice('/api/comparison/'.length),input));
        return send(200, await modelService(req.url.slice('/api/ai/'.length), input));
      } catch (err) {
        return send(400, { error: err.message });
      }
    }
    if (req.method === 'GET' && req.url.startsWith('/api/garment-export?')) {
      const params = new URL(req.url, base).searchParams;
      const state = readState();
      if (params.get('revision') !== String(state.rev)) return send(409, { error: '账本刚有更改。请刷新后重新导出。' });
      const product = state.data?.products.find(p => p.id === params.get('product'));
      if (!product?.garment) return send(404, { error: '找不到这份服装档案。' });
      const filename = 'PricePilot-' + product.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.json';
      const data = JSON.stringify(Garment.exportData(product, new Date().toISOString()), null, 2);
      res.setHeader('Content-Disposition', "attachment; filename=PricePilot.json; filename*=UTF-8''" + encodeURIComponent(filename).replace(/'/g,'%27'));
      return send(200, data);
    }
    if (req.url === '/api/workspace') {
      if (req.method === 'GET') return send(200, readState());
      if (
        req.method !== 'PUT' ||
        ![base, `http://localhost:${port}`].includes(req.headers.origin) ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403, { error: '请从本机页面保存。' });
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16 * 1024 * 1024) return send(413, { error: '本机记录已达到容量上限。' });
        chunks.push(chunk);
      }
      let input;
      try {
        input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return send(400, { error: '记录格式有误。' });
      }
      if (!input || !Array.isArray(input.data?.products) || !input.data.profile)
        return send(400, { error: '工作台数据不完整。' });
      const current = readState();
      if (input.rev !== current.rev)
        return send(409, { error: '其他窗口已保存新内容。请刷新后重新操作。' });
      const next = { rev: current.rev + 1, data: input.data };
      writeState(next);
      return send(200, { rev: next.rev });
    }
    if (req.method === 'GET' && Object.hasOwnProperty.call(routes, req.url)) {
      const file = routes[req.url];
      return send(200, fs.readFileSync(path.join(__dirname, file)), types[path.extname(file)]);
    }
    send(404, { error: '未找到页面。' });
  } catch (err) {
    console.error(err.message);
    send(500, { error: '无法读写本机文件，请检查磁盘和目录权限。' });
  }
});
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }
  http
    .get(base + '/api/health', (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          if (JSON.parse(body).app === 'PricePilot') {
            openBrowser();
            return;
          }
        } catch {}
        console.error('Port already in use: ' + port);
        process.exitCode = 1;
      });
    })
    .on('error', (e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
});
server.listen(port, '127.0.0.1', () => {
  shared.restore();
  console.log('PricePilot  ' + base);
  openBrowser();
});
