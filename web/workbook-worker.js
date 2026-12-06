'use strict';
importScripts('sheetjs.js', 'workbook.js');

// Keep full worksheets off the UI thread. The preview only needs sample headers and totals.
let sheets;
self.onmessage = ({data}) => {
  const {id, file, settings, scope} = data;
  try {
    let preview;
    if (file) {
      sheets = OperatingWorkbook.read(file);
      preview = sheets.map(({rows, ...sheet}) => ({...sheet, rows:rows.slice(0, 50)}));
    } else {
      settings.forEach((values, i) => Object.assign(sheets[i], values));
    }
    let totals = OperatingWorkbook.summarize(sheets, scope);
    if (file) {
      const month = totals.months.length === 1 ? totals.months[0] : scope.month;
      const stores = totals.stores;
      const store = stores.length === 1 ? stores[0] :
        stores.length && !stores.includes(scope.store) ? '' : scope.store;
      if (month !== scope.month || store !== scope.store) {
        Object.assign(scope, {month, store});
        totals = OperatingWorkbook.summarize(sheets, scope);
      }
    }
    self.postMessage({id, preview, totals, scope});
  } catch (error) {
    self.postMessage({id, error:error.message});
  }
};
