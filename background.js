// Background service worker - runs API calls and tool execution regardless of popup
importScripts('providers.js', 'prompts.js', 'tools.js', 'storage.js');

const PROVIDER_STORAGE_KEY = 'elpis_provider';
const MODEL_STORAGE_KEY = 'elpis_model';
const API_KEYS_STORAGE_KEY = 'elpis_api_keys'; // { providerId: apiKey }
async function processMessage(text) {
  const stored = await chrome.storage.local.get([
    PROVIDER_STORAGE_KEY,
    MODEL_STORAGE_KEY,
    API_KEYS_STORAGE_KEY,
    CHAT_SESSIONS_KEY,
    CURRENT_CHAT_ID_KEY,
    CHAT_STORAGE_KEY,
  ]);
  const { sessions: sessionsAfterMigrate, currentId: currentChatId } = await migrateToChatSessions(stored);
  const provider = stored[PROVIDER_STORAGE_KEY] || 'xai';
  const model = stored[MODEL_STORAGE_KEY] || (PROVIDERS[provider]?.defaultModel || 'grok-4-1-fast-reasoning');
  const apiKeys = stored[API_KEYS_STORAGE_KEY] || {};
  const apiKey = apiKeys[provider];
  const sessions = Object.assign({}, sessionsAfterMigrate || stored[CHAT_SESSIONS_KEY] || {});
  let chatId = currentChatId || Object.keys(sessions)[0];
  if (!chatId) {
    chatId = 'c_' + Date.now();
    sessions[chatId] = { title: 'New chat', messages: [], createdAt: Date.now() };
    await chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions, [CURRENT_CHAT_ID_KEY]: chatId });
  }
  let msgs = (sessions[chatId]?.messages || []).slice();

  if (!apiKey) {
    msgs.push({ role: 'error', content: `Please enter your ${PROVIDERS[provider]?.name || provider} API key in the popup.` });
    await saveChatMessages(chatId, msgs);
    return;
  }

  msgs.push({ role: 'user', content: text });
  msgs.push({ role: 'assistant', content: '', _loading: true });
  await saveChatMessages(chatId, msgs);

  const input = msgs
    .filter((m) => !m._loading)
    .map((m) => (m.role === 'user' || m.role === 'assistant' ? { role: m.role, content: m.content } : null))
    .filter(Boolean);
  if (input[0]?.role !== 'system') input.unshift({ role: 'system', content: SYSTEM_PROMPT });

  const providerName = PROVIDERS[provider]?.name || provider;

  function formatResponseStatus(res) {
    const parts = [];
    if (res._httpStatus) parts.push(`HTTP ${res._httpStatus}`);
    if (res.usage) {
      const inTok = res.usage.input_tokens ?? res.usage.prompt_tokens ?? 0;
      const outTok = res.usage.output_tokens ?? res.usage.completion_tokens ?? 0;
      if (inTok || outTok) parts.push(`${inTok} in / ${outTok} out tokens`);
    }
    return parts.length ? ` (${parts.join(', ')})` : '';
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
      default: return `Running ${name}`;
    }
  }

  const tools = getDedupedTools();
  let apiMessages = [...input];

  try {
    await updateLoadingProgress(msgs, `→ Sending to ${providerName}…`, chatId);
    let response = await providerRequest(provider, apiKey, model, input, tools, {});
    let responseId = response.responseId;
    const executedActions = [];
    let toolRounds = 0;
    const maxToolRounds = 100;

    const functionCallsFirst = response.functionCalls || [];
    if (functionCallsFirst.length > 0) {
      const thought = response.thought;
      if (thought) {
        await updateLoadingProgress(msgs, `  💭 Thought: ${thought.slice(0, 500)}`, chatId);
      } else {
        const fc = functionCallsFirst[0];
        const reason = synthesizeToolReason(fc.name, fc.args);
        if (reason) await updateLoadingProgress(msgs, `  💭 ${reason}`, chatId);
      }
      const names = functionCallsFirst.map((fc) => fc.name).filter(Boolean);
      await updateLoadingProgress(msgs, `  ${providerName} requested: ${names.join(', ')}${formatResponseStatus(response)}`, chatId);
    } else if (response.text) {
      if (response.thought) await updateLoadingProgress(msgs, `  💭 Thought: ${response.thought.slice(0, 400)}`, chatId);
      await updateLoadingProgress(msgs, `  ${providerName} responded with text${formatResponseStatus(response)}`, chatId);
    }

    while (toolRounds < maxToolRounds) {
      toolRounds++;
      const functionCalls = response.functionCalls || [];
      if (functionCalls.length === 0) break;

      const toolOutputs = [];
      for (const fc of functionCalls) {
        const name = fc.name;
        const args = fc.args || {};
        const callId = fc.callId;
        const argsShort = JSON.stringify(args).slice(0, 60) + (JSON.stringify(args).length > 60 ? '…' : '');
        await updateLoadingProgress(msgs, `→ ${name}(${argsShort})`, chatId);
        const result = await executeTool(name, args);
        const resultLine = result.success
          ? `  ✓ ${result.message || 'done'}`
          : `  ✗ ${result.error || 'failed'}`;
        await updateLoadingProgress(msgs, resultLine, chatId);
        toolOutputs.push({ call_id: callId, callId, output: JSON.stringify(result) });
        if (result.success && result.message) executedActions.push(result.message);
      }

      if (provider === 'xai') {
        const xaiToolOutputs = toolOutputs.map((t) => ({
          type: 'function_call_output',
          call_id: t.call_id ?? t.callId,
          output: t.output,
        }));
        await updateLoadingProgress(msgs, `→ Sending tool results to ${providerName} (round ${toolRounds})…`, chatId);
        response = await providerRequest(provider, apiKey, model, null, tools, {
          toolOutputs: xaiToolOutputs,
          previousResponseId: responseId,
        });
        responseId = response.responseId;
      } else {
        apiMessages = [
          ...apiMessages,
          toOpenAAssistantMessage(response.text, response.functionCalls),
          ...toOpenAIToolResults(toolOutputs),
        ];
        await updateLoadingProgress(msgs, `→ Sending tool results to ${providerName} (round ${toolRounds})…`, chatId);
        response = await providerRequest(provider, apiKey, model, apiMessages, tools, {});
      }

      const nextCalls = response.functionCalls || [];
      if (nextCalls.length > 0) {
        if (response.thought) {
          await updateLoadingProgress(msgs, `  💭 Thought: ${response.thought.slice(0, 500)}`, chatId);
        } else {
          const fc = nextCalls[0];
          const reason = synthesizeToolReason(fc.name, fc.args);
          if (reason) await updateLoadingProgress(msgs, `  💭 ${reason}`, chatId);
        }
        const names = nextCalls.map((fc) => fc.name).filter(Boolean);
        await updateLoadingProgress(msgs, `  ${providerName} requested: ${names.join(', ')}${formatResponseStatus(response)}`, chatId);
      } else if (response.text) {
        if (response.thought) await updateLoadingProgress(msgs, `  💭 Thought: ${response.thought.slice(0, 400)}`, chatId);
        await updateLoadingProgress(msgs, `  ${providerName} responded with final answer${formatResponseStatus(response)}`, chatId);
      }
    }

    const stepsContent = msgs.find((m) => m._loading)?.content || '';
    const hasSteps = /→|✓|✗/.test(stepsContent);
    msgs = msgs.filter((m) => !m._loading);

    const replyText = (response.text || '').trim() || 'Done.';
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
  await saveChatMessages(chatId, msgs);
}

async function updateLoadingProgress(msgs, line, chatId) {
  const loadMsg = msgs.find((m) => m._loading);
  if (!loadMsg) return;
  const sep = loadMsg.content ? '\n' : '';
  loadMsg.content = loadMsg.content + sep + line;
  await saveChatMessages(chatId, msgs);
}


chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'processMessage') {
    processMessage(msg.text).then(() => sendResponse({ ok: true })).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});
