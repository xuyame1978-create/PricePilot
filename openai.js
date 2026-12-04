'use strict';
const path = require('path');
const { execFile } = require('child_process');

function windows(action, payload) {
  return new Promise((resolve, reject) => {
    const network = ['models', 'responses'].includes(action);
    const exe = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const child = execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'desktop/openai.ps1'), action], {
      windowsHide: true, timeout: action === 'responses' ? 100000 : 25000, maxBuffer: 4 * 1024 * 1024,
    }, (err, out) => {
      if (!err) return resolve(out);
      reject(Error(network ? '未能通过 Windows 网络连接 OpenAI。请检查系统代理、网络或稍后重试。'
        : 'Windows 无法读取或保护此密钥。请重新输入，或取消勾选记住密钥。'));
    });
    child.stdin.on('error', () => {}); // execFile reports startup and timeout failures.
    child.stdin.end(JSON.stringify(payload), 'utf8');
  });
}
const apiError = require('./openai-errors');
async function callOpenAI(action, key, data, direct) {
  if (process.platform !== 'win32') return direct('https://api.openai.com/v1/' + action, data, key);
  const raw = await windows(action, { key, body: data && JSON.stringify(data) });
  const end = raw.indexOf('\n'), status = Number(raw.slice(0, end).trim()), body = raw.slice(end + 1);
  if (status < 200 || status >= 300) throw apiError(status, body);
  try { return JSON.parse(body); } catch { throw Error('OpenAI 返回了无法读取的响应，请检查网络连接。'); }
}
module.exports = { callOpenAI, apiError, windows };
