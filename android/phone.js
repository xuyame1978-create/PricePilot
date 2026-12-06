'use strict';
const { nativeCall } = require('./native');
const apiError = require('./openai-errors');
const createService = require('./pricing-service');
async function modelResponse(action, input) {
  const res = await nativeCall(action, input);
  if (res.status < 200 || res.status >= 300) throw action === 'openai' ? apiError(res.status, res.raw) :
    Error('Ollama 返回 HTTP ' + res.status + '，请检查手机上的模型服务。');
  try { return JSON.parse(res.raw); } catch { throw Error('模型服务响应格式有误。'); }
}
const comparison = require('./comparison-service')({
  read: () => nativeCall('readComparison'), write: settings => nativeCall('writeComparison', settings),
  protect: key => nativeCall('protect', {key}), request: params => nativeCall('comparisonRequest', params),
  sign: (secret,text) => nativeCall('signRetail',{secret,text}),
});
const service = createService({
  comparison,
  readProducts:async()=>(await nativeCall('readWorkspace')).data?.products||[],
  request: (url, body) => modelResponse('ollama', { url, body }),
  cloud: (route, key, body) => modelResponse('openai', { route, key, body }),
  read: () => nativeCall('readModel'),
  write: settings => nativeCall('writeModel', settings),
  canRemember: true,
  fallbackKey: () => '',
  secretAction: nativeCall,
});
window.pricePilotRequest = async (route, options = {}) => {
  try {
    const input = options.body ? JSON.parse(options.body) : {};
    let value;
    if (route === '/api/workspace') {
      value = await nativeCall(options.method === 'PUT' ? 'saveWorkspace' : 'readWorkspace', input);
      window.pricePilotPaired=!!value.paired;
    } else if (route.startsWith('/api/sync/')) {
      const op=route.slice('/api/sync/'.length);
      if(!['revision','status','join','leave','sale'].includes(op))throw Error('手机没有这个共享操作。');
      value=await nativeCall('shared-'+op,input);
    } else if (route.startsWith('/api/comparison/')) {
      value = await comparison(route.slice('/api/comparison/'.length),input);
    } else if (route.startsWith('/api/ai/')) {
      value = await service(route.slice('/api/ai/'.length), input);
    } else throw Error('手机工作台没有这个入口。');
    return { ok: true, json: async () => value };
  } catch (error) {
    return { ok: false, json: async () => ({ error: error.message }) };
  }
};
