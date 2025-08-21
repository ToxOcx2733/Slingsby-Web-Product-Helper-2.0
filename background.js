chrome.runtime.onInstalled.addListener(function(details) {
  if (details.reason === "update") {
    chrome.storage.local.set({ showUpdateNotice: true });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.getTabId) {
    // sender.tab is available in background script!
    sendResponse({ tabId: sender.tab && sender.tab.id });
  }
});