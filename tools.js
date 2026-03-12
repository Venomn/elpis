const BROWSER_TOOLS = [
  {
    type: 'function',
    name: 'open_tab',
    description: 'Open a new browser tab with the given URL. Returns tabId for use in later steps. Use when the user wants to open, visit, or go to a website.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Full URL to open (e.g. https://www.youtube.com, https://google.com). Always include https:// if the user does not specify.',
        },
      },
      required: ['url'],
    },
  },
  {
    type: 'function',
    name: 'switch_to_tab',
    description: 'Switch focus to a tab by its ID. Use after open_tab to focus the tab so the user can see it, or before run_page_action if you need to interact with a specific tab. The tabId comes from open_tab or a previous tool result.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'integer',
          description: 'The tab ID (from open_tab result) to switch to.',
        },
      },
      required: ['tabId'],
    },
  },
  {
    type: 'function',
    name: 'navigate_tab',
    description: 'Navigate a tab to a new URL. Use tabId to target a specific tab (e.g. one you opened). For YouTube search, use url: https://www.youtube.com/results?search_query=YOUR_QUERY',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL to navigate to. Include https://.' },
        tabId: { type: 'integer', description: 'Optional. Tab ID to navigate. If omitted, navigates the currently active tab.' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function',
    name: 'run_page_action',
    description: 'Execute an action on a webpage: click an element or type text into an input. The tab must be loaded. Use after open_tab + switch_to_tab or after waiting for navigation. For YouTube: search bar is often "input#search" or "input[name=\'search_query\']", buttons can be "button" or "ytd-button-renderer a".',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to run the action in.' },
        action: { type: 'string', enum: ['click', 'type'], description: 'Either "click" to click an element, or "type" to type text into an input/textarea.' },
        selector: { type: 'string', description: 'CSS selector for the element (e.g. "input#search", "button.submit").' },
        text: { type: 'string', description: 'Required for action "type". The text to type into the element.' },
      },
      required: ['tabId', 'action', 'selector'],
    },
  },
  {
    type: 'function',
    name: 'wait_for_tab',
    description: 'Wait for a tab to finish loading. Use after open_tab or navigate_tab before run_page_action.',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to wait for.' },
        timeoutSeconds: { type: 'integer', description: 'Max seconds to wait. Default 15.' },
      },
      required: ['tabId'],
    },
  },
  {
    type: 'function',
    name: 'close_current_tab',
    description: 'Close the currently active tab.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'close_tab',
    description: 'Close a specific tab by its ID. Use when you need to close a tab other than the active one.',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to close (from open_tab, list_tabs, or previous tool result).' },
      },
      required: ['tabId'],
    },
  },
  {
    type: 'function',
    name: 'reload_tab',
    description: 'Reload (refresh) a tab. Use when a page needs to be refreshed or after an error.',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to reload. If omitted, reloads the currently active tab.' },
      },
    },
  },
  {
    type: 'function',
    name: 'go_back',
    description: 'Navigate back in the tab\'s history (like clicking the back button).',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID. If omitted, uses the currently active tab.' },
      },
    },
  },
  {
    type: 'function',
    name: 'go_forward',
    description: 'Navigate forward in the tab\'s history (like clicking the forward button).',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID. If omitted, uses the currently active tab.' },
      },
    },
  },
  {
    type: 'function',
    name: 'duplicate_tab',
    description: 'Duplicate a tab. Creates a copy of the tab with the same URL. Returns the new tabId.',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to duplicate. If omitted, duplicates the currently active tab.' },
      },
    },
  },
  {
    type: 'function',
    name: 'list_tabs',
    description: 'List open tabs. Returns tab IDs, titles, and URLs. Use to find a specific tab or see what is open.',
    parameters: {
      type: 'object',
      properties: {
        windowId: {
          type: 'integer',
          description: 'Optional. Only list tabs in this window. If omitted, lists tabs in the current/last-focused window.',
        },
        urlPattern: {
          type: 'string',
          description: 'Optional. Filter tabs by URL pattern (e.g. "*youtube.com*" or "*google.com*").',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'get_page_text',
    description: 'Extract the visible text content from a page. Use to understand what the user sees, find selectors, or verify page content without interacting. Returns title, URL, and text preview (max ~3000 chars).',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to read. If omitted, uses the currently active tab.' },
        maxChars: { type: 'integer', description: 'Optional. Max characters to extract. Default 3000.' },
      },
    },
  },
  {
    type: 'function',
    name: 'get_page_snapshot',
    description: "Capture a screenshot of a tab using Chrome's native API. Use to see what the page looks like visually. Returns title, url, and imageDataUrl (base64 PNG). Requires the tab to be visible.",
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to capture. If omitted, uses the currently active tab.' },
      },
    },
  },
  {
    type: 'function',
    name: 'scroll_page',
    description: 'Scroll the page up or down. Use when content is below the fold or to load lazy content.',
    parameters: {
      type: 'object',
      properties: {
        tabId: { type: 'integer', description: 'Tab ID to scroll. If omitted, scrolls the currently active tab.' },
        direction: { type: 'string', enum: ['up', 'down'], description: 'Scroll direction.' },
        amount: {
          type: 'integer',
          description: 'Optional. Pixels to scroll. Default 500. Use larger values (e.g. 1000) for big scrolls.',
        },
      },
      required: ['direction'],
    },
  },
  {
    type: 'function',
    name: 'open_new_window',
    description: 'Open a URL in a new browser window (separate from the current window). Use when the user wants a new window.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL to open. Include https://.' },
        incognito: { type: 'boolean', description: 'Optional. Open in incognito/private window. Default false.' },
      },
      required: ['url'],
    },
  },
];

function normalizeUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return 'https://' + trimmed;
  return trimmed;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForTabLoad(tabId, timeoutSec = 15) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return { success: true };
  } catch (_) {
    return { success: false, error: 'Tab not found' };
  }
return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve({ success: false, error: 'Tab did not finish loading in time' });
    }, timeoutSec * 1000);
    const listener = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve({ success: true });
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function executeTool(name, args) {
  switch (name) {
    case 'open_tab': {
      const url = normalizeUrl(args?.url);
      if (!url) return { success: false, error: 'Missing or invalid url' };
      const tab = await chrome.tabs.create({ url, active: true });
      return { success: true, message: `Opened ${url}`, tabId: tab.id };
    }
    case 'switch_to_tab': {
      const tabId = args?.tabId;
      if (tabId == null) return { success: false, error: 'Missing tabId' };
      try {
        await chrome.tabs.update(tabId, { active: true });
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.windowId) await chrome.windows.update(tab.windowId, { focused: true });
        return { success: true, message: `Switched to tab ${tabId}`, tabId };
      } catch (e) {
        return { success: false, error: e.message || 'Tab not found' };
      }
    }
    case 'navigate_tab': {
      const url = normalizeUrl(args?.url);
      if (!url) return { success: false, error: 'Missing or invalid url' };
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      try {
        await chrome.tabs.update(tabId, { url });
        return { success: true, message: `Navigated to ${url}`, tabId };
      } catch (e) {
        return { success: false, error: e.message || 'Tab not found' };
      }
    }
    case 'wait_for_tab': {
      const tabId = args?.tabId;
      if (tabId == null) return { success: false, error: 'Missing tabId' };
      const timeout = args?.timeoutSeconds ?? 15;
      const result = await waitForTabLoad(tabId, timeout);
      return result.success ? { success: true, message: `Tab ${tabId} loaded`, tabId } : result;
    }
    case 'run_page_action': {
      const { tabId, action, selector, text } = args || {};
      if (tabId == null) return { success: false, error: 'Missing tabId' };
      if (!action || !selector) return { success: false, error: 'Missing action or selector' };
      if (action === 'type' && text == null) return { success: false, error: 'Missing text for type action' };

      const loadResult = await waitForTabLoad(tabId, 5);
      if (!loadResult.success) return loadResult;

      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          func: (action, selector, text) => {
            const el = document.querySelector(selector);
            if (!el) return { success: false, error: `Element not found: ${selector}` };
            try {
              if (action === 'click') {
                el.click();
                return { success: true, message: `Clicked ${selector}` };
              }
              if (action === 'type') {
                el.focus();
                el.value = text;
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                return { success: true, message: `Typed into ${selector}` };
              }
              return { success: false, error: `Unknown action: ${action}` };
            } catch (err) {
              return { success: false, error: String(err.message) };
            }
          },
          args: [action, selector, text ?? ''],
        });
        const result = results?.[0]?.result;
        return result || { success: false, error: 'Script returned no result' };
      } catch (e) {
        return { success: false, error: e.message || 'Script injection failed' };
      }
    }
    case 'close_current_tab': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return { success: false, error: 'No active tab found' };
      await chrome.tabs.remove(tab.id);
      return { success: true, message: 'Closed the tab' };
    }
    case 'close_tab': {
      const tabId = args?.tabId;
      if (tabId == null) return { success: false, error: 'Missing tabId' };
      try {
        await chrome.tabs.remove(tabId);
        return { success: true, message: `Closed tab ${tabId}` };
      } catch (e) {
        return { success: false, error: e.message || 'Tab not found' };
      }
    }
    case 'reload_tab': {
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      try {
        await chrome.tabs.reload(tabId);
        return { success: true, message: `Reloaded tab ${tabId}`, tabId };
      } catch (e) {
        return { success: false, error: e.message || 'Tab not found' };
      }
    }
    case 'go_back': {
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      try {
        await chrome.tabs.goBack(tabId);
        return { success: true, message: `Went back in tab ${tabId}`, tabId };
      } catch (e) {
        return { success: false, error: e.message || 'Cannot go back' };
      }
    }
    case 'go_forward': {
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      try {
        await chrome.tabs.goForward(tabId);
        return { success: true, message: `Went forward in tab ${tabId}`, tabId };
      } catch (e) {
        return { success: false, error: e.message || 'Cannot go forward' };
      }
    }
    case 'duplicate_tab': {
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      try {
        const tab = await chrome.tabs.duplicate(tabId);
        return { success: true, message: `Duplicated tab ${tabId}`, tabId: tab.id };
      } catch (e) {
        return { success: false, error: e.message || 'Tab not found' };
      }
    }
    case 'list_tabs': {
      try {
        const query = {};
        if (args?.windowId != null) query.windowId = args.windowId;
        if (args?.urlPattern) query.url = args.urlPattern;
        const tabs = await chrome.tabs.query(query);
        const list = tabs.map((t) => ({ tabId: t.id, title: t.title || '(no title)', url: t.url || '' }));
        return { success: true, message: `Found ${list.length} tab(s)`, tabs: list, tabCount: list.length };
      } catch (e) {
        return { success: false, error: e.message || 'Failed to list tabs' };
      }
    }
    case 'get_page_text': {
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      const maxChars = args?.maxChars ?? 3000;
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          func: (maxLen) => {
            const title = document.title || '';
            const url = window.location.href || '';
            const body = document.body;
            let text = '';
            if (body) {
              const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null, false);
              const parts = [];
              let len = 0;
              let node;
              while ((node = walker.nextNode()) && len < maxLen) {
                const t = node.textContent?.trim() || '';
                if (t.length > 0) {
                  parts.push(t);
                  len += t.length + 1;
                }
              }
              text = parts.join(' ').replace(/\s+/g, ' ').slice(0, maxLen).trim();
            }
            return { title, url, text };
          },
          args: [maxChars],
        });
        const data = results?.[0]?.result;
        return data
          ? { success: true, message: 'Extracted page text', ...data, tabId }
          : { success: false, error: 'Failed to extract page content' };
      } catch (e) {
        return { success: false, error: e.message || 'Script injection failed' };
      }
    }
    case 'get_page_snapshot': {
      let tabId = args?.tabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      try {
        const tab = await chrome.tabs.get(tabId);
        if (tab.windowId == null) return { success: false, error: 'Tab has no window' };
        if (tab.url?.startsWith('chrome://') || tab.url?.startsWith('chrome-extension://')) {
          return { success: false, error: 'Cannot capture Chrome internal pages' };
        }
        await chrome.tabs.update(tabId, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        await chrome.scripting.executeScript({
          target: { tabId },
          func: () =>
            new Promise((r) => {
              requestAnimationFrame(() => requestAnimationFrame(r));
            }),
        }).catch(() => {}); // Ignore errors on restricted pages
        const imageDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        const [activeTab] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
        return {
          success: true,
          message: 'Screenshot captured',
          title: activeTab?.title || tab.title || '',
          url: activeTab?.url || tab.url || '',
          imageDataUrl,
          tabId,
        };
      } catch (e) {
        return { success: false, error: e.message || 'captureVisibleTab failed' };
      }
    }
    case 'scroll_page': {
      const { tabId: argTabId, direction, amount = 500 } = args || {};
      let tabId = argTabId;
      if (tabId == null) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return { success: false, error: 'No active tab found' };
        tabId = tab.id;
      }
      if (!direction || !['up', 'down'].includes(direction)) {
        return { success: false, error: 'Missing or invalid direction (use "up" or "down")' };
      }
      const delta = direction === 'down' ? amount : -amount;
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          func: (d) => window.scrollBy({ top: d, behavior: 'smooth' }),
          args: [delta],
        });
        return { success: true, message: `Scrolled ${direction}`, tabId };
      } catch (e) {
        return { success: false, error: e.message || 'Script injection failed' };
      }
    }
    case 'open_new_window': {
      const url = normalizeUrl(args?.url);
      if (!url) return { success: false, error: 'Missing or invalid url' };
      try {
        const win = await chrome.windows.create({ url, focused: true, incognito: !!args?.incognito });
        const firstTab = win?.tabs?.[0];
        return {
          success: true,
          message: `Opened ${url} in new window`,
          windowId: win?.id,
          tabId: firstTab?.id,
        };
      } catch (e) {
        return { success: false, error: e.message || 'Failed to create window' };
      }
    }
    default:
      return { success: false, error: `Unknown tool: ${name}` };
  }
}


function sanitizeForLog(obj, maxStrLen = 500) {
  if (obj == null) return obj;
  if (typeof obj === 'string') {
    if (obj.startsWith('data:')) return `[data URL, ${obj.length} chars]`;
    return obj.length > maxStrLen ? obj.slice(0, maxStrLen) + '…' : obj;
  }
  if (Array.isArray(obj)) return obj.map((v) => sanitizeForLog(v, maxStrLen));
  if (typeof obj === 'object') {
    const out = {};
    for (const k of Object.keys(obj)) {
      if (k === 'tools') out[k] = `[${obj[k]?.length ?? 0} tools]`;
      else if (k === 'Authorization' || k === 'apiKey') out[k] = '[redacted]';
      else out[k] = sanitizeForLog(obj[k], maxStrLen);
    }
    return out;
  }
  return obj;
}

function getDedupedTools() {
  const seen = new Set();
  return BROWSER_TOOLS.filter((t) => {
    if (seen.has(t.name)) return false;
    seen.add(t.name);
    return true;
  });
}

