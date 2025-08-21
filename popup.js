document.addEventListener('DOMContentLoaded', function () {
  const btn = document.getElementById('toggleBtn');
  const exportBtn = document.getElementById('export');
  const refreshBtn = document.getElementById('refresh');
  const spinner = document.getElementById('loading-spinner');
  const resultsDiv = document.getElementById('results');
  let lastCodes = [];
  let currentTabId = null;

  function showSpinner() {
    if (spinner) spinner.style.display = 'flex';
    if (refreshBtn) refreshBtn.classList.add('hidden');
  }
  function hideSpinner() {
    if (spinner) spinner.style.display = 'none';
    if (refreshBtn) refreshBtn.classList.remove('hidden');
  }
  function showError(msg) {
    if (resultsDiv) resultsDiv.innerHTML = `<div style="color:red;">${msg}</div>`;
  }

  // NEW: Show prompt to display codes
  function showDisplayCodesPrompt(codes) {
    if (resultsDiv) {
      resultsDiv.innerHTML = `<div class="display-codes-prompt" style="background:#f0f7ff;padding:8px 12px;border-radius:6px;cursor:pointer;margin-bottom:8px;color:#336699;box-shadow:0 1px 4px rgba(51,102,153,0.07);text-align:center;font-weight:500;">
        Display codes in popup
      </div>`;
      const prompt = resultsDiv.querySelector('.display-codes-prompt');
      if (prompt) {
        prompt.addEventListener('click', function () {
          showResults(codes);
          expandPopupHeight();
        });
      }
    }
  }

  // UPDATED: Only shows codes, does not expand height automatically
  function showResults(codes) {
    lastCodes = codes || [];
    if (resultsDiv) {
      resultsDiv.innerHTML = codes.length
        ? codes.map(pair => `<div>${pair[0]}&rarr; ${pair[1]}</div>`).join('')
        : "No product codes found.";
    }
  }

  // NEW: Expand popup height to fit all codes (up to max 600px)
  function expandPopupHeight() {
    setTimeout(() => {
      const contentHeight = document.body.scrollHeight;
      const newHeight = Math.min(contentHeight, 600);
      document.body.style.height = newHeight + "px";
    }, 50); // small delay to ensure DOM is updated before measuring
  }

  // Only enable extension on slingsby.com matching pages
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    const tab = tabs[0];
    if (!tab || !/^https:\/\/(www|release)\.slingsby\.com\//.test(tab.url)) {
      if (btn) btn.disabled = true;
      if (refreshBtn) refreshBtn.disabled = true;
      if (exportBtn) exportBtn.disabled = true;
      showError('This extension only works on www.slingsby.com and release.slingsby.com product listing pages.');
      return;
    }

    currentTabId = tab.id;

    // --- Display Codes on PLP toggle ---
    if (btn) {
      chrome.tabs.sendMessage(tab.id, { action: "getCodesState" }, function (response) {
        if (chrome.runtime.lastError || !response) {
          btn.disabled = true;
          showError('This extension has updated. Please refresh the page to view and export codes.');
          return;
        }
        const isActive = response && response.visible;
        btn.textContent = isActive ? "Hide" : "Show";
        btn.classList.toggle('active', isActive);
        btn.dataset.active = isActive ? "true" : "false";
      });

      btn.addEventListener('click', function () {
        const newState = btn.dataset.active === "true" ? false : true;
        chrome.storage.sync.set({ showCodes: newState });
        chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
          const tab = tabs[0];
          chrome.tabs.sendMessage(tab.id, { action: "toggleCodes", show: newState }, () => {
            // Optionally update UI here if needed
          });
        });
        btn.textContent = newState ? "Hide" : "Show";
        btn.classList.toggle('active', newState);
        btn.dataset.active = newState ? "true" : "false";
      });
    }

    // --- Product Code Extractor ---
    function refreshExtractorStatus(tabId) {
  chrome.storage.local.get([`slingsbyExtractor_${tabId}`], (data) => {
    const ext = data[`slingsbyExtractor_${tabId}`] || {};
    if (ext.status === 'in_progress') {
      showSpinner();
      lastCodes = []; // clear just in case
      showResults([]);
    } else if (ext.status === 'done') {
      hideSpinner();
      lastCodes = ext.codes || []; // <-- always keep the codes here!
      showDisplayCodesPrompt(lastCodes);
    } else if (ext.status === 'error') {
      hideSpinner();
      lastCodes = [];
      showError('Failed to extract product codes. ' + (ext.error || ''));
    } else {
      hideSpinner();
      lastCodes = [];
      showResults([]);
    }
  });
}

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.extractorUpdate && currentTabId !== null) {
        refreshExtractorStatus(currentTabId);
      }
    });

    refreshExtractorStatus(currentTabId);

    if (refreshBtn) refreshBtn.addEventListener('click', function () {
      if (currentTabId !== null) {
        showSpinner();
        chrome.tabs.sendMessage(currentTabId, { action: "extractor_refresh" });
      }
    });

    if (exportBtn) exportBtn.addEventListener('click', () => {
	  if (!lastCodes.length) {
		alert("No product codes to export. Please wait for extraction to finish!");
		return;
	  }
	  showSpinner();
	  setTimeout(() => {
		const csvContent = lastCodes.map(pair => `"${pair[0]}","${pair[1] || ''}"`).join('\n');
		const blob = new Blob([csvContent], { type: 'text/csv' });
		const url = URL.createObjectURL(blob);

		const a = document.createElement('a');
		a.href = url;
		a.download = 'product-codes.csv';
		a.click();
		URL.revokeObjectURL(url);
		hideSpinner();
	  }, 100);
	});
  });
});

const UPDATE_KEY = 'showUpdateNotice';
const UPDATE_TIMESTAMP_KEY = 'updateNoticeTimestamp';
const UPDATE_DISMISSED_KEY = 'updateNoticeDismissed';
const UPDATE_DURATION = 3 * 60 * 60 * 1000; // 3 hours in ms

document.addEventListener('DOMContentLoaded', function() {
  chrome.storage.local.get(
    [UPDATE_KEY, UPDATE_TIMESTAMP_KEY, UPDATE_DISMISSED_KEY],
    function(data) {
      const now = Date.now();
      const noticeSet = data[UPDATE_KEY];
      const timestamp = data[UPDATE_TIMESTAMP_KEY];
      const dismissed = data[UPDATE_DISMISSED_KEY];

      if (dismissed) {
        // User closed the banner, don't show again
        return;
      }

      if (noticeSet || (timestamp && now - timestamp < UPDATE_DURATION)) {
        showUpdateBanner();

        // If first show, set timestamp and clear update flag
        if (!timestamp) {
          chrome.storage.local.set({ 
            [UPDATE_TIMESTAMP_KEY]: now, 
            [UPDATE_KEY]: false 
          });
        }
      } else {
        // Clean up after 3 hours
        chrome.storage.local.remove([UPDATE_KEY, UPDATE_TIMESTAMP_KEY, UPDATE_DISMISSED_KEY]);
      }
    }
  );
});

function showUpdateBanner() {
  const banner = document.createElement('div');
  banner.style.background = '#fffbe6';
  banner.style.color = '#333';
  banner.style.padding = '8px';
  banner.style.marginBottom = '10px';
  banner.style.border = '1px solid #ffe58f';
  banner.style.borderRadius = '5px';
  banner.style.fontSize = '14px';
  banner.style.position = 'relative';

  banner.innerHTML = `
    <b>I've been updated!</b> 
    <a href="changelog.txt" target="_blank" style="margin-left:8px;">What’s new?</a>
    <span style="position:absolute; right:8px; top:4px; cursor:pointer; font-size:16px;" id="closeUpdateBanner">&times;</span>
	<small><br>Got an idea? let me know!</small>
  `;
  document.body.prepend(banner);

  // Manual dismiss handler
  banner.querySelector('#closeUpdateBanner').onclick = function() {
    banner.remove();
    chrome.storage.local.set({ [UPDATE_DISMISSED_KEY]: true });
  };
}