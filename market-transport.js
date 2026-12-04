'use strict';
const https = require('https');
const endpoint = 'https://mcp.exa.ai/mcp';
module.exports = function exchange(body, session, version) {
  const bytes = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
  return new Promise((resolve, reject) => {
    const req = https.request(
      endpoint,
      {
        method: body ? 'POST' : 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Content-Length': bytes.length,
          ...(session && { 'Mcp-Session-Id': session }),
          ...(version && { 'MCP-Protocol-Version': version }),
        },
      },
      (res) => {
        const chunks = [];
        let length = 0;
        res.on('error', reject);
        res.on('data', (b) => {
          length += b.length;
          if (length > 2 * 1024 * 1024) req.destroy(Error('无法连接报价搜索服务。'));
          else chunks.push(b);
        });
        res.on('end', () => resolve({
          status: res.statusCode,
          type: res.headers['content-type'] || '',
          session: res.headers['mcp-session-id'] || '',
          raw: Buffer.concat(chunks).toString('utf8'),
        }));
      },
    );
    const deadline = setTimeout(() => req.destroy(Error('无法连接报价搜索服务。')), 16000);
    req.on('close', () => clearTimeout(deadline));
    req.on('error', reject);
    req.end(bytes);
  });
};
