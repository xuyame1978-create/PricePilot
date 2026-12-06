'use strict';
const fs = require('fs');
const path = require('path');
const dest = process.argv[2];
const root = path.dirname(__dirname);
fs.mkdirSync(dest, { recursive: true });
for (const file of ['pricepilot.svg','sheetjs.js','SheetJS-LICENSE.txt','workbook.js','workbook-worker.js','workbook-ui.js','finance.js','finance-ui.js','decision-ui.js','shared-ui.js','qrcode.js','model.js', 'market-basis.js', 'demand.js','hcmp.js','photo.js', 'photo-ui.js', 'garment.js', 'garment-ui.js', 'ai-ui.js', 'advisor-ui.js', 'report-ui.js', 'store-ui.js', 'app.js', 'style.css'])
  fs.copyFileSync(path.join(root, 'web', file), path.join(dest, file));
const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8')
  .replace('<script src="/ai-ui.js"', '<link rel="stylesheet" href="/phone.css" />\n    <script src="/phone.js" defer></script>\n    <script src="/ai-ui.js"');
fs.writeFileSync(path.join(dest, 'index.html'), html);
fs.copyFileSync(path.join(__dirname, 'phone.css'), path.join(dest, 'phone.css'));

// Only the platform adapters differ. Both apps execute the same pricing modules.
const modules = ['report', 'package-quotes', 'pack-pricing', 'drink-menu', 'advisor', 'market', 'openai-errors', 'pricing-service','comparison-service','quote-providers','haina','haina-trial'];
const bundle = [...modules.map(name => [name, path.join(root, name + '.js')]),
  ['native', path.join(__dirname, 'native.js')], ['phone', path.join(__dirname, 'phone.js')]]
  .map(([name, file]) => JSON.stringify('./' + name) + ': function(module, require) {\n' +
    fs.readFileSync(file, 'utf8') + '\n}').join(',\n');
fs.writeFileSync(path.join(dest, 'phone.js'), `(() => {
  const modules = {${bundle}};
  const loaded = { './web/finance': Finance, './web/model': PP, './web/market-basis': MarketBasis, './web/demand': Demand };
  function require(name) {
    if (name === './web/garment') return Garment;
    if (name === './market-transport') return require('./native').exchange;
    if (!(name in loaded)) {
      const module = { exports: {} };
      modules[name](module, require);
      loaded[name] = module.exports;
    }
    return loaded[name];
  }
  require('./phone');
})();\n`);
for (const [,file] of html.matchAll(/<script src="\/([^"]+)"/g)) {
  if (!fs.existsSync(path.join(dest,file))) throw Error('Missing Android script: '+file);
}
