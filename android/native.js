'use strict';
const pending = new Map();
let next = 0;
function nativeCall(action, input = {}) {
  return new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    try {
      PricePilotNative.post(id, action, JSON.stringify(input));
    } catch (e) {
      pending.delete(id);
      reject(e);
    }
  });
}
window.pricePilotReply = (id, error, value) => {
  const task = pending.get(id);
  if (!task) return;
  pending.delete(id);
  if (error) task.reject(Error(error));
  else task.resolve(value);
};
module.exports = {
  nativeCall,
  exchange: (body, session, version) => nativeCall('search', { body, session, version }),
};
