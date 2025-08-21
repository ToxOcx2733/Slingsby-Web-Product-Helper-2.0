// --- Product Code Extractor (automatic, per-tab) ---
(function() {
  // Prevent double-run in the same context
  if (window.hasSlingsbyExtractionRun) return;
  window.hasSlingsbyExtractionRun = true;

  // Helper: get this tab's ID
  function getTabId(cb) {
    try {
      chrome.runtime.sendMessage({ getTabId: true }, (resp) => {
        cb(resp && resp.tabId);
      });
    } catch (e) {
      cb(null);
    }
  }

  // Store state for this tab only
  function setExtractionState(tabId, state) {
    if (!tabId) return;
    chrome.storage.local.set({ [`slingsbyExtractor_${tabId}`]: state });
    chrome.runtime.sendMessage({ extractorUpdate: true });
  }

  // MAIN extraction function
  function startExtraction(tabId) {
    if (!tabId) return;
    setExtractionState(tabId, { status: "in_progress", codes: [], error: null });

    (async function extractProductCodes() {
  try {
    // --- Helper to extract simple codes from fetched HTML (for config/base products) ---
    const extractSimpleCodesFromHtml = (html) => {
      const channelSkuRegex = /"channel":"website","salesChannelCode":"base","sku":(\{[^}]+\})/g;
      let codes = [];
      let match;
      while ((match = channelSkuRegex.exec(html)) !== null) {
        try {
          const mapping = JSON.parse(match[1]);
          codes.push(...Object.values(mapping));
        } catch (e) {}
      }
      return codes;
    };

    // --- Helper to remove single-appearance pairs for certain codes ---
    const removeSingleAppearancePairs = (pairs, codesToRemove) => {
      const codeCounts = {};
      pairs.forEach(([simple, base]) => {
        codeCounts[simple] = (codeCounts[simple] || 0) + 1;
      });
      return pairs.filter(([simple, base]) => !(codesToRemove.includes(simple) && codeCounts[simple] === 1));
    };

    // --- Helper: fetch a product page and extract related product codes from .block.related ---
    async function getRelatedCodesFromProductPage(productUrl) {
      try {
        const resp = await fetch(productUrl);
        const html = await resp.text();
        // Parse HTML
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");
        // Find related product links
        const relatedLinks = Array.from(
          doc.querySelectorAll('.block.related li.item.product a[href$=".html"]')
        );
        // Extract codes from URLs
        const relatedCodes = relatedLinks.map(link => {
          const match = link.href.match(/-(\d{6})\.html$/);
          return match ? match[1] : null;
        }).filter(Boolean);
        return relatedCodes;
      } catch (e) {
        // If anything fails, just return empty array
        return [];
      }
    }

    // --- Exclusion lists, as before ---
    const baseCodesToExclude = [
      "base118034", 
      "base116998",
      "base110195"
    ];
    const codesToRemove = [
      "base118034", 
      "base116998", 
      "base110195", 
      "421932", 
      "403004",
      "399495"
    ];

    // 1. Extract Simple product codes from listing (non-base links)
    const plpSimples = Array.from(document.querySelectorAll('a[href$=".html"]'))
      .map(link => link.href)
      .filter(href =>
        /-\d{6}\.html$/.test(href) && !/base\d{6}\.html$/.test(href)
      )
      .map(href => {
        const match = href.match(/-(\d{6})\.html$/);
        return match ? match[1] : null;
      })
      .filter(Boolean);

    let allPairs = plpSimples.map(code => [code, ""]);

    // 2. Config product links (baseNNNNNN.html)
    let configLinks = Array.from(document.querySelectorAll('a[href*="base"]'))
      .map(link => link.href)
      .filter(href => /base\d+\.html$/.test(href))
      .filter((value, index, self) => self.indexOf(value) === index);

    configLinks = configLinks.filter(url => {
      const match = url.match(/(base\d+)\.html$/);
      return !match || !baseCodesToExclude.includes(match[1]);
    });

    for (const url of configLinks) {
      const baseMatch = url.match(/(base\d+)\.html$/);
      const baseCode = baseMatch ? baseMatch[1] : '';
      try {
        const resp = await fetch(url);
        const html = await resp.text();
        const codes = extractSimpleCodesFromHtml(html);
        allPairs.push(...codes.map(code => [code, baseCode]));
      } catch (e) {}
    }

    // --- Deduplicate and filter as before ---
    const unique = new Map();
    for (const [simple, base] of allPairs) {
      if (!unique.has(simple) || (unique.get(simple) === "" && base !== "")) {
        unique.set(simple, base);
      }
    }
    const uniquePairs = Array.from(unique.entries()).map(([simple, base]) => [simple, base]);
    const filteredPairs = removeSingleAppearancePairs(uniquePairs, codesToRemove);

    // --- NEW: For each simple code, fetch its product page and get related codes ---
    // You may want to limit concurrency if there are many products! (not done here for simplicity)
    const allRows = [];
    let maxRelated = 0;

    for (const [simple, base] of filteredPairs) {
      // Build the product page URL
      // (If your actual URL is different, change this line!)
      const productUrl = `https://www.slingsby.com/-${simple}.html`;
      const relatedCodes = await getRelatedCodesFromProductPage(productUrl);
      if (relatedCodes.length > maxRelated) maxRelated = relatedCodes.length;
      allRows.push([simple, base, ...relatedCodes]);
    }

    // --- Pad rows so they all have the same number of columns ---
    const paddedRows = allRows.map(row => {
      while (row.length < 2 + maxRelated) row.push("");
      return row;
    });

    // --- Build header with dynamic related columns ---
    const header = ["SimpleCode", "BaseCode"];
    for (let i = 1; i <= maxRelated; i++) header.push(`Related${i}`);
    paddedRows.unshift(header);

    // --- Output the final result as before ---
    setExtractionState(tabId, { status: "done", codes: paddedRows, error: null });

  } catch (e) {
    setExtractionState(tabId, { status: "error", codes: [], error: (e && e.message) || "Unknown error" });
  }
})();
  }

  // On load: get tab ID and start extraction
  getTabId(function(tabId) {
    if (tabId) startExtraction(tabId);
  });

  // Listen for refresh requests from popup
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.action === "extractor_refresh") {
      getTabId(function(tabId) {
        if (tabId) startExtraction(tabId);
      });
    }
  });

  // Support: respond with tab ID if requested (for content script context)
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.getTabId) {
      // sender.tab.id is only available in background, not content
      // So, fallback: use chrome.tabs API if possible
      if (chrome.tabs && chrome.tabs.getCurrent) {
        chrome.tabs.getCurrent(tab => {
          sendResponse({ tabId: tab && tab.id });
        });
      } else {
        // Try to get from sender
        sendResponse({ tabId: sender.tab && sender.tab.id });
      }
      return true; // async response
    }
  });
})();

// --- Display Codes on PLP Feature ---
let codesAreVisible = false;

function showCodes() {
  hideCodes(); // Remove any previously injected codes
  document.querySelectorAll('.product-item-info').forEach(card => {
    // Find the main product link
    const link = card.querySelector('a.product-item-photo[href*=".html"]');
    if (!link) return;

    // Extract the product code from the product link
    const match = link.href.match(/(base\d+|\d+)\.html$/);
    if (!match) return;
    const code = match[1];

    // Find the lead time element
    const leadTime = card.querySelector('.lead-time.time');
    if (!leadTime) return;

    // Prevent duplicating the code if already present
    if (
      leadTime.nextElementSibling &&
      leadTime.nextElementSibling.classList.contains('slingsby-product-code_printed')
    ) return;

    // Create the product code element
    const codeDiv = document.createElement('div');
    codeDiv.textContent = `Sku: ${code}`;
    codeDiv.className = 'slingsby-product-code_printed';
    codeDiv.style.fontSize = '1.0em';
    codeDiv.style.color = '#336699';
    codeDiv.style.margin = '6px 0 0 0';

    // Insert after the lead time
    leadTime.parentNode.insertBefore(codeDiv, leadTime.nextSibling);
  });

  codesAreVisible = true;
}

function hideCodes() {
  document.querySelectorAll('.slingsby-product-code_printed').forEach(el => el.remove());
  codesAreVisible = false;
}

// Listen for messages from popup to show/hide codes, or ask for state
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "toggleCodes") {
    if (msg.show) showCodes();
    else hideCodes();
  }
  if (msg.action === "getCodesState") {
    sendResponse({ visible: codesAreVisible });
  }
});

// On content load, set state from storage for code display
chrome.storage.sync.get(['showCodes'], function(result) {
  if (result.showCodes) showCodes();
  else hideCodes();
});