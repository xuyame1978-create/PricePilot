'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const {windows} = require('./openai');
const comparisonService = require('./comparison-service');
async function request({url, body, header, auth, secret, format, timeout=20000}) {
  const headers = {Accept:format==='html'?'text/html':'application/json'};
  const target = new URL(url);
  if (secret) {
    const key = await windows('unprotect', {secret});
    if (auth === 'query') target.searchParams.set(header,key);
    else headers[header] = (auth === 'bearer' ? 'Bearer ' : '') + key;
  }
  if (body !== null) headers['Content-Type'] = format==='form'?'application/x-www-form-urlencoded':'application/json';
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.request(target, {method: body === null ? 'GET' : 'POST', headers}, res => {
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 2*1024*1024) req.destroy(Error('too-large'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve({status:res.statusCode, raw:Buffer.concat(chunks).toString('utf8')}));
      res.on('error', () => reject(Error('比价接口的响应未完整收到或超过 2 MB。')));
    });
    const deadline = setTimeout(() => req.destroy(Error('timeout')), timeout);
    req.on('close', () => clearTimeout(deadline));
    req.on('error', err => reject(Error(err.message === 'timeout' ? '比价接口在 '+(timeout/1000)+' 秒内没有响应。' :
      err.message === 'too-large' ? '比价接口响应超过 2 MB。' : '无法连接比价接口，请检查地址与网络。')));
    req.end(body);
  });
}
module.exports = function createComparison(directory) {
  const file = path.join(directory, 'comparison-api.json');
  return comparisonService({request, sign:async (secret,text)=>{
    const key=await windows('unprotect',{secret});
    return require('crypto').createHash('md5').update(key+text+key,'utf8').digest('hex').toUpperCase();
  }, protect:key => windows('protect', {key}), read:() => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') return {}; throw Error('无法读取本机比价设置。'); }
  }, write:settings => {
    fs.mkdirSync(directory, {recursive:true});
    fs.writeFileSync(file + '.tmp', JSON.stringify(settings), {mode:0o600});
    fs.renameSync(file + '.tmp', file);
  }});
};
