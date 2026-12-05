'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { callOpenAI, apiError, windows } = require('./openai');
const createService = require('./pricing-service');
function request(url, data, key) {
  return new Promise((resolve, reject) => {
    const remote = url.startsWith('https:');
    const body = data ? JSON.stringify(data) : null;
    const req = (remote ? https : http).request(
      url,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          ...(key ? { Authorization: 'Bearer ' + key } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (b) => {
          size += b.length;
          if (size > 4 * 1024 * 1024) req.destroy(new Error('模型响应过大'));
          else chunks.push(b);
        });
        res.on('error', reject);
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300)
            return reject(remote ? apiError(res.statusCode, Buffer.concat(chunks).toString('utf8'))
              : Error('Ollama 返回 HTTP ' + res.statusCode + '。请检查本机模型和服务状态。'));
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(Error('模型服务响应格式有误。'));
          }
        });
      },
    );
    const timer = setTimeout(
      () => req.destroy(Error('模型请求超时，请检查服务后重试。')),
      data ? 120000 : 15000,
    );
    req.on('close', () => clearTimeout(timer));
    req.on('error', (e) =>
      reject(Error(remote ? '未能连接 OpenAI，请检查网络。' : e.code === 'ECONNREFUSED' ? '无法连接本机 Ollama，请确认服务已启动。' : e.message)),
    );
    req.end(body);
  });
}
module.exports = function modelService(directory, comparison, readProducts) {
  const file = path.join(directory, 'model-settings.json');
  function read() {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return { provider: '', model: '' };
      throw e;
    }
  }
  return createService({
    comparison,
    readProducts,
    request,
    cloud: (action, key, body) => callOpenAI(action, key, body, request),
    read,
    write(settings) {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(settings), 'utf8');
      fs.renameSync(file + '.tmp', file);
    },
    secretAction: windows,
    fallbackKey: () => process.env.OPENAI_API_KEY || '',
    canRemember: process.platform === 'win32',
  });
};
