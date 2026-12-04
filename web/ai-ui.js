'use strict';
const workbenchFetch = window.pricePilotRequest || window.fetch.bind(window);
async function aiCall(action, input = {}) {
  const response = await workbenchFetch('/api/ai/' + action, {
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
  const active = () => state.model
    ? state.provider === 'openai' && !state.hasKey ? state.model + ' · 需重新输入密钥' : '已启用 ' + state.model
    : '尚未启用模型';
  dialog('模型接入', `<p id="active-model" class="muted">${esc(active())}</p>
    <form id="model-form"><label class="field"><span>模型服务</span><select name="provider"><option value="openai">OpenAI · GPT（官方 API）</option><option value="ollama">Ollama · 本机模型</option></select></label>
    <div id="cloud-options"><label class="field"><span>OpenAI API 密钥</span><input type="password" name="key" autocomplete="off" spellcheck="false" placeholder="${state.hasKey ? '已有密钥，可留空' : '粘贴 OpenAI 项目的 API Key'}"></label>
    ${state.canRemember ? `<label><input type="checkbox" name="remember" ${state.remembered ? 'checked' : ''}> ${window.pricePilotRequest ? '在这台手机记住密钥（Android 密钥库加密）' : '在这台电脑记住密钥（Windows 当前用户加密）'}</label>` : ''}
    <p class="footnote">粘贴后会向 api.openai.com 获取账号可见的文本模型。启用后，产品名和待分析的报价资料会发给所选模型。</p></div>
    <p id="local-address" class="footnote">${window.pricePilotRequest ? '此选项连接运行在这台手机上的 Ollama' : '连接本机 Ollama'} · 127.0.0.1:11434</p>
    <label class="field"><span>可用模型</span><select name="model"></select></label>${button('list-models', '刷新可用模型', 'secondary')}
    <details id="manual-model"><summary>手动填写模型 ID</summary><label class="field"><span>OpenAI 模型 ID</span><input name="modelId" maxlength="160" placeholder="可在没有列举模型权限时直接测试"></label></details>
    <p id="model-progress" role="status"></p>${errLine}<button type="submit" class="primary wide">测试并启用</button></form>`);
  const form = $('#model-form'), f = form.elements, submit = form.querySelector('[type=submit]');
  const progress = $('#model-progress'), error = form.querySelector('.error'), refresh = form.querySelector('[data-act=list-models]');
  let version = 0, loading, pasteTimer;
  const visible = () => modal.open && form.isConnected;
  async function list() {
    clearTimeout(pasteTimer);
    const ticket = ++version, provider = f.provider.value, preferred = f.model.value || (provider === state.provider ? state.model : '');
    error.textContent = '';
    f.model.replaceChildren();
    progress.textContent = '正在读取' + (provider === 'openai' ? ' OpenAI 账号的' : '本机') + '模型列表…';
    try {
      const { models } = await aiCall('models', { provider, key: provider === 'openai' ? f.key.value.trim() : '' });
      if (!visible() || ticket !== version) return;
      for (const name of models) f.model.add(new Option(name, name));
      if (models.includes(preferred)) f.model.value = preferred;
      progress.textContent = models.length ? `已读取 ${models.length} 个模型。选好后点击「测试并启用」。` :
        provider === 'openai' ? '账号列表中没有可识别的文本模型。可手动填写模型 ID 后测试。' : '本机未发现已安装模型。';
    } catch (e) {
      if (!visible() || ticket !== version) return;
      progress.textContent = '读取模型列表失败。';
      error.textContent = e.message;
    } finally {
      if (ticket === version) loading = null;
    }
  }
  function reset() {
    ++version;
    clearTimeout(pasteTimer);
    loading = null;
    f.model.replaceChildren();
    f.modelId.value = '';
    error.textContent = '';
    const cloud = f.provider.value === 'openai';
    $('#cloud-options').hidden = !cloud;
    $('#local-address').hidden = cloud;
    $('#manual-model').hidden = !cloud;
    if (!cloud || state.hasKey || f.key.value.trim()) loading = list();
    else progress.textContent = '粘贴密钥即可获取模型，也可点击「测试并启用」。';
  }
  f.provider.value = state.provider || 'openai';
  f.provider.onchange = reset;
  f.key.oninput = e => {
    clearTimeout(pasteTimer);
    ++version;
    loading = null;
    f.model.replaceChildren();
    error.textContent = '';
    progress.textContent = '点击「刷新可用模型」或「测试并启用」。';
    if (f.key.value.trim().length >= 16 || e.inputType === 'insertFromPaste') pasteTimer = setTimeout(() => {
      if (visible() && !submit.disabled && f.provider.value === 'openai') loading = list();
    }, e.inputType === 'insertFromPaste' ? 100 : 800);
  };
  refresh.onclick = () => { loading = list(); };
  f.model.onchange = () => { f.modelId.value = ''; };
  form.onsubmit = async e => {
    e.preventDefault();
    e.stopPropagation();
    if (submit.disabled) return;
    clearTimeout(pasteTimer);
    const provider = f.provider.value, cloud = provider === 'openai';
    submit.disabled = refresh.disabled = f.provider.disabled = f.key.disabled = f.model.disabled = f.modelId.disabled = true;
    error.textContent = '';
    try {
      let model = cloud ? f.modelId.value.trim() : '';
      if (!model && !f.model.value) await (loading || list());
      if (!visible()) return;
      model = model || f.model.value;
      if (!model) throw Error(error.textContent || '请先选择模型，或填写模型 ID。');
      ++version;
      loading = null;
      error.textContent = '';
      progress.textContent = '正在发送测试请求，等待 ' + model + ' 返回结果…';
      const remember = cloud && !!f.remember?.checked;
      const result = await aiCall('connect', { provider, model, key: cloud ? f.key.value.trim() : '', remember });
      if (!visible()) return;
      Object.assign(state, result);
      if (cloud) {
        state.hasKey = true;
        state.remembered = remember;
        f.key.value = '';
        f.key.placeholder = '已有密钥，可留空';
      }
      $('#active-model').textContent = active();
      progress.textContent = '连接成功，' + model + ' 已返回有效结果。现在可以关闭窗口查价。';
    } catch (e) {
      if (visible()) {
        progress.textContent = '尚未启用所选配置。';
        error.textContent = e.message;
      }
    } finally {
      submit.disabled = refresh.disabled = f.provider.disabled = f.key.disabled = f.model.disabled = f.modelId.disabled = false;
    }
  };
  reset();
}
