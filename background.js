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
];

const SYSTEM_PROMPT = `You are Grok, a helpful AI assistant with the ability to control the user's browser.

For single actions: use open_tab, navigate_tab, or close_current_tab as needed.

For multi-step workflows (e.g. "open YouTube, search for X, click the first video"):
1. open_tab(url) - get the tabId from the result
2. wait_for_tab(tabId) - wait for the page to load before interacting
3. switch_to_tab(tabId) - focus the tab (optional, helps user see the page)
4. For searching: use navigate_tab with the search URL (e.g. YouTube: https://www.youtube.com/results?search_query=QUERY)
5. wait_for_tab(tabId) - wait for search results to load
6. run_page_action(tabId, "click", selector) or run_page_action(tabId, "type", selector, text) - to click buttons or type in inputs

Always pass tabId between steps when working with a specific tab. Use the full URL with https:// when opening or navigating.`;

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
  const start = Date.now();
  while ((Date.now() - start) / 1000 < timeoutSec) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === 'complete') return { success: true };
    } catch (_) {}
    await sleep(500);
  }
  return { success: false, error: 'Tab did not finish loading in time' };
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
    default:
      return { success: false, error: `Unknown tool: ${name}` };
  }
}

function logPrompts(input, isToolContinuation = false) {
  if (isToolContinuation) {
    console.log('[xAI] 📤 PROMPT (tool results):', input);
  } else {
    console.log('[xAI] 📤 PROMPT (messages):');
    for (const msg of input) {
      const role = msg.role || msg.type || '?';
      const content = msg.content ?? msg.output ?? JSON.stringify(msg);
      const preview = typeof content === 'string' ? content : JSON.stringify(content);
      const short = preview.length > 200 ? preview.slice(0, 200) + '…' : preview;
      console.log(`  ${role}: ${short}`);
    }
  }
}

function logOutput(data) {
  const output = data.output || [];
  const textParts = [];
  const toolCalls = [];
  for (const item of output) {
    if (item.type === 'function_call') {
      const name = item.function?.name ?? item.name;
      const args = item.function?.arguments ?? item.arguments ?? '{}';
      toolCalls.push({ name, args });
    } else if (item.type === 'message' || item.content) {
      const content = item.content;
      if (Array.isArray(content)) {
        for (const c of content) if (c?.text) textParts.push(c.text);
      } else if (typeof content === 'string') textParts.push(content);
    }
  }
  if (data.output_text) textParts.push(data.output_text);

  if (textParts.length) {
    const text = textParts.join('');
    const preview = text.length > 300 ? text.slice(0, 300) + '…' : text;
    console.log('[xAI] 📥 OUTPUT:', preview);
  }
  if (toolCalls.length) {
    console.log('[xAI] 🔧 TOOL CALLS:');
    for (const tc of toolCalls) {
      console.log(`  → ${tc.name}(${tc.args})`);
    }
  }
}

async function xaiRequest(apiKey, input, previousResponseId) {
  const body = {
    model: 'grok-4-1-fast-reasoning',
    input: Array.isArray(input) ? input : [input],
    tools: BROWSER_TOOLS,
  };
  if (previousResponseId) body.previous_response_id = previousResponseId;

  logPrompts(body.input, !!previousResponseId);

  const res = await fetch('https://api.x.ai/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  console.log('[xAI] HTTP', res.status);
  logOutput(data);

  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);
  return data;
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
  msgs.push({ role: 'assistant', content: 'Thinking…', _loading: true });
  await chrome.storage.local.set({ [CHAT_STORAGE_KEY]: msgs });
  notifyPopup();

  const input = msgs
    .filter((m) => !m._loading)
    .map((m) => (m.role === 'user' || m.role === 'assistant' ? { role: m.role, content: m.content } : null))
    .filter(Boolean);
  if (input[0]?.role !== 'system') input.unshift({ role: 'system', content: SYSTEM_PROMPT });

  try {
    let response = await xaiRequest(apiKey, input, null);
    let responseId = response.id;
    const executedActions = [];
    let toolRounds = 0;
    const maxToolRounds = 10;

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
      await updateLoadingProgress(msgs, '→ Waiting for AI…');
      response = await xaiRequest(apiKey, toolOutputs, responseId);
      responseId = response.id;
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
