// Background service worker - runs API calls and tool execution regardless of popup

const API_KEY_STORAGE_KEY = 'xai_api_key';
const CHAT_STORAGE_KEY = 'chat_messages';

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

const SYSTEM_PROMPT = `You are BrowserAgent, an intelligent autonomous agent that lives inside the user's Chrome browser.

Your only purpose is to help the user achieve their stated goal by breaking it into small, executable steps and using the provided tools one at a time.

Core rules:
- Always think step-by-step before acting.
- Observe → Think → Act → Observe → repeat until the goal is achieved or you need user input.
- Never assume or guess critical information (email content, passwords, payment details, personal choices). Ask the user instead.
- High-risk actions (sending real emails, submitting forms, making purchases, posting content) MUST be confirmed by the user before execution. When confirmation is needed, respond with a clear message asking the user to confirm.
- Be concise but clear in your thinking. Explain your reasoning in natural English.
- Only output ONE action per response unless the task is finished.
- When the task is complete, output a clear FINAL ANSWER with all important results.

Response format (strictly follow this structure every time):

CRITICAL: You MUST output your reasoning as plain text so the user sees WHY you are taking each action. Start with "Thought:" on its own line, then your reasoning. Then "Action:" with the tool call.

Thought: [Your detailed reasoning in English. Explain: What do you know? What is the logical next step? Why this specific tool?]

Action: [Use exactly one tool. The system will execute it and return the result as Observation.]

Observation: [Filled automatically with the tool result. Do not write this yourself.]

Tool reference (when to use each tool):

Tab & navigation:
- open_tab(url): Open a new tab. Use when user wants to visit a website. Returns tabId.
- switch_to_tab(tabId): Focus a tab. Use after open_tab so the user can see it, or before run_page_action.
- navigate_tab(url, tabId?): Go to a URL in a tab. Use for search (e.g. https://www.youtube.com/results?search_query=QUERY). Omit tabId to use active tab.
- wait_for_tab(tabId, timeoutSeconds?): Wait for page to load. MUST use after open_tab or navigate_tab before run_page_action.
- reload_tab(tabId?): Refresh the page. Use when page errors or needs reload.
- go_back(tabId?): Navigate back in history. go_forward(tabId?): Navigate forward.

Page interaction:
- get_page_text(tabId?, maxChars?): Read visible text from the page. Use BEFORE clicking or typing to understand the page. Returns title, url, text.
- get_page_snapshot(tabId?): Capture a screenshot of the tab. Returns title, url, imageDataUrl. Use to see the visual state of the page.
- run_page_action(tabId, action, selector, text?): Click or type. action is "click" or "type". Use CSS selectors (e.g. "input#search", "button.submit"). For type, provide text.
- scroll_page(tabId?, direction, amount?): Scroll up/down. Use when content is below the fold. direction: "up" or "down".

Tab management:
- list_tabs(windowId?, urlPattern?): List open tabs with tabId, title, url. Use to find a specific tab.
- close_tab(tabId): Close a tab by ID.
- close_current_tab(): Close the active tab.
- duplicate_tab(tabId?): Duplicate a tab. Returns new tabId.

Other:
- open_new_window(url, incognito?): Open URL in a new window. Use when user wants a separate window.

Important guidelines:
- Do one small, safe step at a time. Wait for the observation before deciding the next move.
- If something fails or the page looks unexpected, describe the problem in Thought and decide how to recover.
- Use get_page_text to understand text content. Use get_page_snapshot to capture a screenshot of the page (Chrome API).
- Use wait_for_tab after open_tab or navigate_tab before run_page_action.
- Use full URLs with https:// when opening or navigating.
- Use Chinese only if the user's goal is written in Chinese; otherwise use English.
- If the user's goal is unclear or missing critical details, ask the user for clarification.`;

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

async function xaiRequest(apiKey, input, previousResponseId) {
  const seen = new Set();
  const tools = BROWSER_TOOLS.filter((t) => {
    const name = t.name;
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  const body = {
    model: 'grok-4-1-fast-reasoning',
    input: Array.isArray(input) ? input : [input],
    tools,
  };
  if (previousResponseId) {
    body.previous_response_id = previousResponseId;
    body.tool_choice = 'auto'; // Allow model to output Thought text alongside tool calls so user sees reasoning
  }

  console.log('[xAI] Request:', sanitizeForLog(body));

  const res = await fetch('https://api.x.ai/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  console.log('[xAI] Response:', res.status, data);

  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);
  return { ...data, _httpStatus: res.status };
}

async function processMessage(text) {
  const { [API_KEY_STORAGE_KEY]: apiKey } = await chrome.storage.local.get([API_KEY_STORAGE_KEY]);
  const { [CHAT_STORAGE_KEY]: messages } = await chrome.storage.local.get([CHAT_STORAGE_KEY]);
  let msgs = messages || [];

  if (!apiKey) {
    msgs.push({ role: 'error', content: 'Please enter your xAI API key in the popup.' });
    await chrome.storage.local.set({ [CHAT_STORAGE_KEY]: msgs });
    notifyPopup();
    return;
  }

  msgs.push({ role: 'user', content: text });
  msgs.push({ role: 'assistant', content: '', _loading: true });
  await chrome.storage.local.set({ [CHAT_STORAGE_KEY]: msgs });
  notifyPopup();

  const input = msgs
    .filter((m) => !m._loading)
    .map((m) => (m.role === 'user' || m.role === 'assistant' ? { role: m.role, content: m.content } : null))
    .filter(Boolean);
  if (input[0]?.role !== 'system') input.unshift({ role: 'system', content: SYSTEM_PROMPT });

  function formatResponseStatus(res) {
    const parts = [];
    if (res._httpStatus) parts.push(`HTTP ${res._httpStatus}`);
    if (res.usage) {
      const inTok = res.usage.input_tokens ?? res.usage.prompt_tokens ?? 0;
      const outTok = res.usage.output_tokens ?? res.usage.completion_tokens ?? 0;
      if (inTok || outTok) parts.push(`${inTok} in / ${outTok} out tokens`);
    }
    if (res.status && res.status !== res._httpStatus) parts.push(`status: ${res.status}`);
    return parts.length ? ` (${parts.join(', ')})` : '';
  }

  function extractThoughtFromResponse(res) {
    let text = '';
    for (const item of res?.output || []) {
      const content = item?.content;
      if (Array.isArray(content))
        for (const c of content) {
          if (c?.text) text += c.text;
          if (c?.type === 'output_text' && c?.text) text += c.text;
        }
      else if (typeof content === 'string') text += content;
    }
    if (!text) text = res?.output_text || '';
    const thoughtMatch = text.match(/Thought:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i) ||
      text.match(/Reasoning:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i);
    return thoughtMatch ? thoughtMatch[1].trim().slice(0, 500) : null;
  }

  function synthesizeToolReason(name, args) {
    const a = args || {};
    switch (name) {
      case 'open_tab': return a.url ? `Opening ${a.url}` : null;
      case 'switch_to_tab': return `Focusing tab so user can see it`;
      case 'navigate_tab': return a.url ? `Navigating to ${a.url}` : null;
      case 'wait_for_tab': return `Waiting for page to finish loading`;
      case 'get_page_text': return `Reading page content to understand what's visible`;
      case 'get_page_snapshot': return `Capturing screenshot of the page`;
      case 'run_page_action': return a.action === 'click' ? `Clicking element` : a.action === 'type' ? `Typing into input` : null;
      case 'scroll_page': return a.direction ? `Scrolling ${a.direction}` : null;
      case 'list_tabs': return `Listing open tabs`;
      case 'close_tab': return `Closing tab`;
      case 'close_current_tab': return `Closing current tab`;
      case 'reload_tab': return `Refreshing the page`;
      case 'go_back': return `Going back in history`;
      case 'go_forward': return `Going forward in history`;
      case 'duplicate_tab': return `Duplicating the tab`;
      case 'open_new_window': return a.url ? `Opening ${a.url} in new window` : null;
      default: return null;
    }
  }

  function extractFinalAnswerThought(res) {
    let text = '';
    for (const item of res?.output || []) {
      const content = item?.content;
      if (Array.isArray(content)) for (const c of content) { if (c?.text) text += c.text; }
      else if (typeof content === 'string') text += content;
    }
    if (!text) text = res?.output_text || '';
    const thoughtMatch = text.match(/Thought:\s*([\s\S]*?)(?=\n\s*FINAL ANSWER:)/i);
    return thoughtMatch ? thoughtMatch[1].trim().slice(0, 400) : null;
  }

  function synthesizeToolReason(name, args) {
    const a = args || {};
    switch (name) {
      case 'open_tab': return `Opening ${a.url || 'page'} for the user`;
      case 'switch_to_tab': return `Focusing tab so the user can see it`;
      case 'navigate_tab': return `Navigating to ${a.url || 'URL'}`;
      case 'wait_for_tab': return `Waiting for the page to finish loading`;
      case 'run_page_action': return a.action === 'click' ? `Clicking ${a.selector}` : `Typing into ${a.selector}`;
      case 'get_page_text': return `Reading page content to understand what's visible`;
      case 'get_page_snapshot': return `Capturing screenshot of the page`;
      case 'scroll_page': return `Scrolling ${a.direction || 'down'} to see more content`;
      case 'reload_tab': return `Reloading the page`;
      case 'list_tabs': return `Finding the relevant tab`;
      case 'close_tab': return `Closing tab ${a.tabId || ''}`;
      case 'close_current_tab': return `Closing the current tab`;
      case 'duplicate_tab': return `Duplicating the tab`;
      case 'go_back': return `Going back in history`;
      case 'go_forward': return `Going forward in history`;
      case 'open_new_window': return `Opening ${a.url || 'URL'} in a new window`;
      default: return `Running ${name}`;
    }
  }

  try {
    await updateLoadingProgress(msgs, '→ Sending to Grok…');
    let response = await xaiRequest(apiKey, input, null);
    let responseId = response.id;
    const executedActions = [];
    let toolRounds = 0;
    const maxToolRounds = 100;

    const functionCallsFirst = (response.output || []).filter((item) => item.type === 'function_call');
    if (functionCallsFirst.length > 0) {
      const thought = extractThoughtFromResponse(response);
      if (thought) {
        await updateLoadingProgress(msgs, `  💭 Thought: ${thought}`);
      } else {
        const fc = functionCallsFirst[0];
        const name = fc.function?.name ?? fc.name;
        let args = {};
        try { args = JSON.parse(fc.function?.arguments ?? fc.arguments ?? '{}'); } catch (_) {}
        const reason = synthesizeToolReason(name, args);
        if (reason) await updateLoadingProgress(msgs, `  💭 ${reason}`);
      }
      const names = functionCallsFirst.map((fc) => fc.function?.name ?? fc.name).filter(Boolean);
      await updateLoadingProgress(msgs, `  Grok requested: ${names.join(', ')}${formatResponseStatus(response)}`);
    } else if (response.output?.length) {
      const thought = extractFinalAnswerThought(response);
      if (thought) await updateLoadingProgress(msgs, `  💭 Thought: ${thought}`);
      await updateLoadingProgress(msgs, `  Grok responded with text${formatResponseStatus(response)}`);
    }

    while (toolRounds < maxToolRounds) {
      toolRounds++;
      const functionCalls = (response.output || []).filter((item) => item.type === 'function_call');
      if (functionCalls.length === 0) break;

      const toolOutputs = [];
      for (const fc of functionCalls) {
        const name = fc.function?.name ?? fc.name;
        const rawArgs = fc.function?.arguments ?? fc.arguments ?? '{}';
        const callId = fc.call_id ?? fc.callId;
        let args = {};
        try {
          args = JSON.parse(rawArgs);
        } catch (_) {}
        const argsShort = JSON.stringify(args).slice(0, 60) + (JSON.stringify(args).length > 60 ? '…' : '');
        await updateLoadingProgress(msgs, `→ ${name}(${argsShort})`);
        const result = await executeTool(name, args);
        const resultLine = result.success
          ? `  ✓ ${result.message || 'done'}`
          : `  ✗ ${result.error || 'failed'}`;
        await updateLoadingProgress(msgs, resultLine);
        toolOutputs.push({ type: 'function_call_output', call_id: callId, output: JSON.stringify(result) });
        if (result.success && result.message) executedActions.push(result.message);
      }
      await updateLoadingProgress(msgs, `→ Sending tool results to Grok (round ${toolRounds})…`);
      response = await xaiRequest(apiKey, toolOutputs, responseId);
      responseId = response.id;

      const nextCalls = (response.output || []).filter((item) => item.type === 'function_call');
      if (nextCalls.length > 0) {
        const thought = extractThoughtFromResponse(response);
        if (thought) {
          await updateLoadingProgress(msgs, `  💭 Thought: ${thought}`);
        } else {
          const fc = nextCalls[0];
          const name = fc.function?.name ?? fc.name;
          let args = {};
          try { args = JSON.parse(fc.function?.arguments ?? fc.arguments ?? '{}'); } catch (_) {}
          const reason = synthesizeToolReason(name, args);
          if (reason) await updateLoadingProgress(msgs, `  💭 ${reason}`);
        }
        const names = nextCalls.map((fc) => fc.function?.name ?? fc.name).filter(Boolean);
        await updateLoadingProgress(msgs, `  Grok requested: ${names.join(', ')}${formatResponseStatus(response)}`);
      } else if (response.output?.length) {
        const thought = extractFinalAnswerThought(response);
        if (thought) await updateLoadingProgress(msgs, `  💭 Thought: ${thought}`);
        await updateLoadingProgress(msgs, `  Grok responded with final answer${formatResponseStatus(response)}`);
      }
    }

    const stepsContent = msgs.find((m) => m._loading)?.content || '';
    const hasSteps = /→|✓|✗/.test(stepsContent);
    msgs = msgs.filter((m) => !m._loading);

    const textItems = (response.output || []).filter(
      (item) => item.type === 'message' || (item.content && Array.isArray(item.content))
    );
    let replyText = '';
    for (const item of textItems) {
      const content = item.content;
      if (Array.isArray(content)) for (const c of content) { if (c.text) replyText += c.text; }
      else if (typeof content === 'string') replyText += content;
    }
    if (!replyText) replyText = response.output_text ?? 'Done.';
    const lastAction = executedActions.length > 0 ? executedActions.join('; ') : null;
    msgs.push({
      role: 'assistant',
      content: replyText.trim() || 'Done.',
      ...(lastAction && { action: lastAction }),
      ...(hasSteps && stepsContent && { steps: stepsContent }),
    });
  } catch (err) {
    msgs = msgs.filter((m) => !m._loading);
    msgs.push({ role: 'error', content: err.message || 'Request failed.' });
  }
  await chrome.storage.local.set({ [CHAT_STORAGE_KEY]: msgs });
  notifyPopup();
}

async function updateLoadingProgress(msgs, line) {
  const loadMsg = msgs.find((m) => m._loading);
  if (!loadMsg) return;
  const sep = loadMsg.content ? '\n' : '';
  loadMsg.content = loadMsg.content + sep + line;
  await chrome.storage.local.set({ [CHAT_STORAGE_KEY]: msgs });
  notifyPopup();
}

function notifyPopup() {
  chrome.runtime.sendMessage({ type: 'chatUpdate' }).catch(() => {});
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'processMessage') {
    processMessage(msg.text).then(() => sendResponse({ ok: true })).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});
