'use strict';
(() => {
  if (self !== top || location.origin !== 'http://127.0.0.1:8320') return;
  const host = window.chrome.webview;
  let state;
  function send() {
    if (state) host.postMessage({...state, dialog:modal.open});
  }
  window.pricePilotDesktop = {
    showPage(page,nav,overview) {
      if (!state) {
        document.documentElement.classList.add('windows-workbench');
        new MutationObserver(send).observe(modal,{attributes:true,attributeFilter:['open']});
      }
      state = {page,nav,overview};
      send();
    },
  };
  host.addEventListener('message', async ({data}) => {
    if (!state || modal.open) return;
    try {
      switch (data.command) {
        case 'navigate':
          if (['interview','overview','scenarios','price-compare','home','products','review','price-api'].includes(data.value) && page !== data.value) go(data.value);
          break;
        case 'settings':
          if (['settings','model-settings'].includes(data.value)) await act(data.value);
          break;
        case 'filters':
          if (page !== 'overview' || !['all','7','30'].includes(data.period)) return;
          overviewStore = data.store;
          overviewPeriod = data.period;
          render('overview');
          break;
        case 'records':
          if (page === 'overview' && db.products.some(p=>p.id === data.value))
            await act('overview-records',{dataset:{id:data.value}});
          break;
      }
    } catch (e) { issue(e); }
  });
})();
