'use strict';
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const os = require('os');
const transport = require('../openai');
const { reviewMarket } = require('../market');

async function testConnection() {
  const key = 'test-only-credential', directory = fs.mkdtempSync(path.join(os.tmpdir(), 'PricePilot-ai-'));
  const calls = [];
  // Simulate an account with older models, a newer model, and a non-text model.
  transport.callOpenAI = async (action, actualKey, body) => {
    if (actualKey !== key) throw transport.apiError(401, '{}');
    calls.push(action);
    if (action === 'models') return { data: ['gpt-5.6', 'gpt-4.1-mini', 'gpt-realtime'].map(id => ({ id })) };
    assert.equal(body.model, 'gpt-4.1-mini');
    assert.equal(body.store, false);
    return { output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }] };
  };
  const service = require('../ai');
  const api = service(directory);
  const config = { provider: 'openai', key, model: 'gpt-4.1-mini', remember: process.platform === 'win32' };
  try {
    assert.deepEqual((await api('models', config)).models, ['gpt-5.6', 'gpt-4.1-mini']);
    await api('connect', config);
    assert.deepEqual(calls, ['models', 'responses']);
    const prior = await api('status', {});
    assert(!('secret' in prior));
    assert(!JSON.stringify(prior).includes(key));
    assert(!fs.readFileSync(path.join(directory, 'model-settings.json'), 'utf8').includes(key));
    assert.equal(prior.remembered, config.remember);
    await assert.rejects(api('connect', { ...config, key: 'wrong' }), /401/);
    assert.deepEqual(await api('status', {}), prior);
    if (config.remember) {
      const restarted = service(directory);
      assert.equal((await restarted('status', {})).hasKey, true);
      await restarted('connect', { ...config, key: '', remember: false });
      assert.equal((await restarted('status', {})).remembered, false);
    }
    assert.match(transport.apiError(429, '{"error":{"code":"insufficient_quota"}}').message, /额度/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
async function testMarketDecisions() {
  const row = { quote: '盐面包 8 元/个', cents: 800, url: 'https://example.com/menu', needsConfirmation: true };
  const searches = [];
  const search = async (_, focus) => {
    searches.push(focus);
    return { rows: focus ? [row] : [], sources: [] };
  };
  const decide = async (_, json) => JSON.parse(json).canSearchAgain ? '{"action":"menu"}' : '{"action":"select","index":0,"price":999}';
  const result = await reviewMarket('盐面包', decide, search);
  assert.deepEqual(searches, [undefined, 'menu']);
  assert.equal(result.rows[result.decision.index].cents, 800);
  assert.match(result.decision.steps.join(' '), /需店主确认/);
  const twice = await reviewMarket('盐面包', async () => '{"action":"store"}', search);
  assert.equal(twice.decision.index, null);
  assert.equal(searches.length, 4);
  const invalid = await reviewMarket('盐面包', async () => '{"action":"select","index":97}', search);
  assert(invalid.reviewError);
  const rules = await reviewMarket('盐面包', null, search);
  assert(!rules.decision && !rules.reviewError);
  searches.length = 0;
  const bySize = await reviewMarket('苹果干 500g', null, search);
  assert.deepEqual(searches, [undefined, 'weight']);
  assert.equal(bySize.rows.length, 1);
  searches.length = 0;
  await reviewMarket('柠檬茶 0.7L', null, search);
  assert.deepEqual(searches, [undefined, 'volume']);
}
Promise.all([testConnection(), testMarketDecisions()]).then(() => console.log('Passed model connection, credential handling and quote review tests.')).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
