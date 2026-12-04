'use strict';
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
module.exports = apiError;
