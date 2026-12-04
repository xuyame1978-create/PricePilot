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
function apiError(status, body) {
  let code;
  try { code = JSON.parse(body).error?.code; } catch {}
  let hint = '服务暂时不可用，请稍后重试。';
  if (status === 401) hint = '密钥未通过认证，请核对 OpenAI 项目的 API Key。';
  else if (code === 'unsupported_country_region_territory') hint = 'OpenAI 不支持当前连接所在的地区。';
  else if (status === 403) hint = '请求被拒绝，请检查项目、密钥的端点权限及服务可用地区。';
  else if (status === 404 || code === 'model_not_found') hint = '该模型不存在或此项目无权调用，请更换模型。';
  else if (status === 429) hint = code === 'insufficient_quota' ? '项目可用额度不足，请检查 API 账单与额度。' : '请求受到限流，请稍后重试并检查项目限额。';
  else if (status === 400) hint = '此模型未接受文本 Responses 请求，请选择其他文本模型。';
  else if (status === 407) hint = '系统代理要求认证，请检查 Windows 网络设置。';
  return Error(`OpenAI HTTP ${status} · ${hint}`);
}
async function callOpenAI(action, key, data, direct) {
  if (process.platform !== 'win32') return direct('https://api.openai.com/v1/' + action, data, key);
  const raw = await windows(action, { key, body: data && JSON.stringify(data) });
  const end = raw.indexOf('\n'), status = Number(raw.slice(0, end).trim()), body = raw.slice(end + 1);
  if (status < 200 || status >= 300) throw apiError(status, body);
  try { return JSON.parse(body); } catch { throw Error('OpenAI 返回了无法读取的响应，请检查网络连接。'); }
}
module.exports = { callOpenAI, apiError, windows };
