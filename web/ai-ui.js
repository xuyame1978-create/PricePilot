'use strict';
async function aiCall(action, input = {}) {
  const response = await fetch('/api/ai/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw Error('请重新启动本机服务后再打开模型设置。');
  }
  if (!response.ok) throw Error(result.error || '模型请求失败。');
  return result;
}
async function modelSettings() {
  const state = await aiCall('status');
  dialog(
    '模型接入',
    `<p class="muted">${state.model ? '当前使用 ' + esc(state.model) : '尚未配置模型'}。模型用于提取商品字段，定价由程序计算。</p>
    <form id="model-form"><label class="field"><span>模型服务</span><select name="provider"><option value="ollama">Ollama · 本机模型</option><option value="openai">OpenAI · GPT-5.6 及以上</option></select></label>
    <div id="cloud-options" hidden><label class="field"><span>OpenAI API 密钥</span><input type="password" name="key" autocomplete="off" placeholder="${state.hasKey ? '已配置，可留空' : '输入 API 密钥'}"></label>
    <p class="footnote">密钥仅在服务运行期间保留，长期使用可设置 OPENAI_API_KEY。识别时会将本次输入的描述或报道正文发给 OpenAI。</p></div>
    <p id="local-address" class="footnote">连接本机 Ollama · 127.0.0.1:11434</p>
    <label class="field"><span>可用模型</span><select name="model"></select></label>${button('list-models', '刷新可用模型', 'secondary')}
    <p id="model-progress" role="status"></p>${errLine}<button class="primary wide">测试并启用</button></form>`,
  );
  const form = $('#model-form');
  form.provider.value = state.provider || 'ollama';
  const update = async () => {
    const provider = form.provider.value;
    $('#cloud-options').hidden = provider !== 'openai';
    $('#local-address').hidden = provider !== 'ollama';
    form.model.replaceChildren();
    if (provider === 'ollama' || state.hasKey) await refreshModels(form, state.model);
    else $('#model-progress').textContent = '输入密钥后，点击「刷新可用模型」。';
  };
  form.provider.onchange = () => update().catch(issue);
  form.querySelector('[data-act=list-models]').onclick = () =>
    refreshModels(form, form.model.value).catch(issue);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const submit = form.querySelector('[type=submit]') || form.querySelector('.primary');
    if (submit.disabled) return;
    submit.disabled = true;
    form.querySelector('.error').textContent = '';
    form.querySelector('#model-progress').textContent = '正在用笔袋示例测试识别…';
    try {
      const result = await aiCall('connect', Object.fromEntries(new FormData(form)));
      if (form.isConnected) {
        modal.close();
        notify('已启用 ' + result.model);
      }
    } catch (e) {
      if (form.isConnected) {
        form.querySelector('#model-progress').textContent = '';
        issue(e);
      }
    } finally {
      submit.disabled = false;
    }
  };
  await update();
}
async function refreshModels(form, preferred) {
  const provider = form.provider.value;
  const progress = form.querySelector('#model-progress');
  progress.textContent = '正在读取模型列表…';
  form.querySelector('.error').textContent = '';
  form.model.replaceChildren();
  try {
    const { models } = await aiCall('models', { provider, key: form.key.value.trim() });
    if (!form.isConnected || provider !== form.provider.value) return;
    for (const name of models) form.model.add(new Option(name, name));
    if (models.includes(preferred)) form.model.value = preferred;
    progress.textContent = models.length
      ? `可选择 ${models.length} 个模型。测试会发送笔袋示例。`
      : '当前服务没有返回符合条件的模型。';
  } catch (e) {
    if (form.isConnected && provider === form.provider.value) {
      progress.textContent = '';
      issue(e);
    }
  }
}
async function recognizeDescription() {
  if (!draft.trim()) {
    notify('请先描述商品，或填入笔袋示例。');
    $('#description').focus();
    return;
  }
  const input = draft;
  const state = await aiCall('status');
  if (!state.model || (state.provider === 'openai' && !state.hasKey)) {
    dialog(
      '配置商品识别模型',
      `<p class="muted">连接本机 Ollama 或 OpenAI 后，即可用模型识别商品描述。</p>${button('model-settings', '去配置', 'primary')} ${button('example-extract', '先体验示例', 'secondary')}${errLine}`,
    );
    return;
  }
  dialog('识别商品描述', `<p class="muted">正在使用 ${esc(state.model)} 提取字段…</p>${errLine}`);
  const pending = content.querySelector('.muted');
  try {
    const result = await aiCall('extract', { text: input });
    if (modal.open && pending.isConnected) editProduct('ai', result);
  } catch (e) {
    if (modal.open && pending.isConnected)
      dialog(
        '识别未完成',
        `<p>${esc(e.message)}</p>${button('model-settings', '去配置', 'secondary')} ${button('rule-extract', '用本地规则填写', 'secondary')}${errLine}`,
      );
  }
}
