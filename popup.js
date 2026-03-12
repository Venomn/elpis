// Popup - thin UI client, delegates to background for processing

const PROVIDER_STORAGE_KEY = 'elpis_provider';
const MODEL_STORAGE_KEY = 'elpis_model';
const API_KEYS_STORAGE_KEY = 'elpis_api_keys';
const CHAT_STORAGE_KEY = 'chat_messages';
const CHAT_SESSIONS_KEY = 'elpis_chat_sessions';
const CURRENT_CHAT_ID_KEY = 'elpis_current_chat_id';
const PROMPT_DRAFT_KEY = 'elpis_prompt_draft';
const POPUP_SIZE_KEY = 'elpis_popup_size';
const SETTINGS_COLLAPSED_KEY = 'elpis_settings_collapsed';

let messages = [];
let currentChatId = null;

async function migrateToChatSessionsIfNeeded(result) {
  const sessions = result[CHAT_SESSIONS_KEY] || {};
  const legacyMsgs = result[CHAT_STORAGE_KEY];
  const hasLegacy = Array.isArray(legacyMsgs) && legacyMsgs.length > 0;
  if (Object.keys(sessions).length > 0 || !hasLegacy) return result;
  const id = 'c_' + Date.now();
  const newSessions = { ...sessions, [id]: { title: 'Chat', messages: legacyMsgs, createdAt: Date.now() } };
  await new Promise((resolve) => {
    chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: newSessions, [CURRENT_CHAT_ID_KEY]: id }, resolve);
  });
  await new Promise((resolve) => chrome.storage.local.remove(CHAT_STORAGE_KEY, resolve));
  return { ...result, [CHAT_SESSIONS_KEY]: newSessions, [CURRENT_CHAT_ID_KEY]: id };
}

function loadAndRender() {
  chrome.storage.local.get([CHAT_SESSIONS_KEY, CURRENT_CHAT_ID_KEY, CHAT_STORAGE_KEY], async (result) => {
    const migrated = await migrateToChatSessionsIfNeeded(result);
    const sessions = migrated[CHAT_SESSIONS_KEY] || {};
    currentChatId = migrated[CURRENT_CHAT_ID_KEY] || Object.keys(sessions)[0];
    messages = (sessions[currentChatId]?.messages || []).slice();
    renderChatSelector(sessions, currentChatId);
    renderChat();
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[CHAT_SESSIONS_KEY] || changes[CURRENT_CHAT_ID_KEY])) {
    loadAndRender();
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'chatUpdate') loadAndRender();
});

// Popup size: load saved dimensions and persist on resize
function applyPopupSize(w, h) {
  if (w && h) {
    document.body.style.width = Math.min(800, Math.max(320, w)) + 'px';
    document.body.style.height = Math.min(600, Math.max(300, h)) + 'px';
  }
}
chrome.storage.local.get([POPUP_SIZE_KEY], (r) => {
  const s = r[POPUP_SIZE_KEY];
  if (s?.width && s?.height) applyPopupSize(s.width, s.height);
});
let resizeDebounce;
const ro = new ResizeObserver(() => {
  clearTimeout(resizeDebounce);
  resizeDebounce = setTimeout(() => {
    const w = document.body.offsetWidth;
    const h = document.body.offsetHeight;
    chrome.storage.local.set({ [POPUP_SIZE_KEY]: { width: w, height: h } });
  }, 200);
});
ro.observe(document.body);

function populateProviderDropdown(select, selected) {
  select.innerHTML = '';
  const providers = typeof PROVIDERS !== 'undefined' ? PROVIDERS : {};
  for (const id of Object.keys(providers)) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = providers[id].name;
    if (id === selected) opt.selected = true;
    select.appendChild(opt);
  }
}

function populateModelDropdown(select, providerId, selectedModel) {
  select.innerHTML = '';
  const providers = typeof PROVIDERS !== 'undefined' ? PROVIDERS : {};
  const provider = providers[providerId];
  const models = provider?.models || [];
  for (const m of models) {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m;
    if (m === selectedModel) opt.selected = true;
    select.appendChild(opt);
  }
}

function loadSettings() {
  chrome.storage.local.get(
    [PROVIDER_STORAGE_KEY, MODEL_STORAGE_KEY, API_KEYS_STORAGE_KEY, CHAT_SESSIONS_KEY, CURRENT_CHAT_ID_KEY, CHAT_STORAGE_KEY, PROMPT_DRAFT_KEY, SETTINGS_COLLAPSED_KEY],
    async (result) => {
      const migrated = await migrateToChatSessionsIfNeeded(result);
      const sessions = migrated[CHAT_SESSIONS_KEY] || {};
      currentChatId = migrated[CURRENT_CHAT_ID_KEY] || Object.keys(sessions)[0];
      messages = (sessions[currentChatId]?.messages || []).slice();

      const provider = result[PROVIDER_STORAGE_KEY] || 'xai';
      const apiKeys = result[API_KEYS_STORAGE_KEY] || {};
      const providers = typeof PROVIDERS !== 'undefined' ? PROVIDERS : {};
      const defaultModel = providers[provider]?.defaultModel;
      const model = result[MODEL_STORAGE_KEY] || defaultModel;

      const providerSelect = document.getElementById('provider');
      const modelSelect = document.getElementById('model');
      const apiKeyInput = document.getElementById('api-key');
      const promptEl = document.getElementById('prompt');

      populateProviderDropdown(providerSelect, provider);
      populateModelDropdown(modelSelect, provider, model);
      apiKeyInput.value = apiKeys[provider] || '';
      promptEl.value = result[PROMPT_DRAFT_KEY] || '';
      renderChatSelector(sessions, currentChatId);
      renderChat();
      const section = document.getElementById('settings-section');
      const collapsed = result[SETTINGS_COLLAPSED_KEY] !== false;
      if (section) section.classList.toggle('collapsed', collapsed);
    }
  );
}

document.getElementById('settings-toggle')?.addEventListener('click', () => {
  const section = document.getElementById('settings-section');
  if (!section) return;
  const collapsed = section.classList.toggle('collapsed');
  chrome.storage.local.set({ [SETTINGS_COLLAPSED_KEY]: collapsed });
});

document.getElementById('chat-select')?.addEventListener('change', (e) => {
  const id = e.target.value;
  if (!id) return;
  currentChatId = id;
  messages = [];
  chrome.storage.local.set({ [CURRENT_CHAT_ID_KEY]: id }, () => {
    chrome.storage.local.get([CHAT_SESSIONS_KEY], (r) => {
      const sessions = r[CHAT_SESSIONS_KEY] || {};
      messages = (sessions[id]?.messages || []).slice();
      renderChat();
    });
  });
});

function renderChatSelector(sessions, selectedId) {
  const sel = document.getElementById('chat-select');
  const editBtn = document.getElementById('edit-chat-name');
  const deleteBtn = document.getElementById('delete-chat');
  if (!sel) return;
  const ids = Object.keys(sessions).sort((a, b) => (sessions[a].createdAt || 0) - (sessions[b].createdAt || 0));
  sel.innerHTML = '';
  const hasChats = ids.length > 0;
  sel.style.display = ids.length <= 1 ? 'none' : '';
  if (editBtn) editBtn.style.display = hasChats ? '' : 'none';
  if (deleteBtn) deleteBtn.style.display = hasChats ? '' : 'none';
  ids.forEach((id) => {
    const opt = document.createElement('option');
    opt.value = id;
    const title = sessions[id]?.title || 'New chat';
    const firstUser = (sessions[id]?.messages || []).find((m) => m.role === 'user');
    opt.textContent = title !== 'New chat' ? title : (firstUser ? firstUser.content.slice(0, 40) + (firstUser.content.length > 40 ? '…' : '') : title);
    if (id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.value = selectedId || '';
}

document.getElementById('chat-select').addEventListener('change', (e) => {
  const id = e.target.value;
  if (!id) return;
  chrome.storage.local.set({ [CURRENT_CHAT_ID_KEY]: id }, () => loadAndRender());
});

function saveCurrentChatMessages(chatId, msgs) {
  return new Promise((resolve) => {
    chrome.storage.local.get([CHAT_SESSIONS_KEY], (r) => {
      const sessions = r[CHAT_SESSIONS_KEY] || {};
      if (!chatId || !sessions[chatId]) {
        resolve();
        return;
      }
      sessions[chatId] = { ...sessions[chatId], messages: msgs };
      chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions }, resolve);
    });
  });
}

async function saveSessionTitle(chatId, title) {
  if (!chatId || !title?.trim()) return;
  const r = await new Promise((resolve) => chrome.storage.local.get([CHAT_SESSIONS_KEY], resolve));
  const sessions = r[CHAT_SESSIONS_KEY] || {};
  if (!sessions[chatId]) return;
  sessions[chatId] = { ...sessions[chatId], title: title.trim() };
  await new Promise((resolve) => chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions }, resolve));
  loadAndRender();
}

document.getElementById('edit-chat-name')?.addEventListener('click', async () => {
  if (!currentChatId) return;
  const r = await new Promise((resolve) => chrome.storage.local.get([CHAT_SESSIONS_KEY], resolve));
  const session = r[CHAT_SESSIONS_KEY]?.[currentChatId];
  if (!session) return;
  const currentTitle = session.title || 'New chat';
  const firstUser = (session.messages || []).find((m) => m.role === 'user');
  const defaultName = currentTitle !== 'New chat' ? currentTitle : (firstUser ? firstUser.content.slice(0, 50) + (firstUser.content.length > 50 ? '…' : '') : 'New chat');
  const newTitle = window.prompt('Rename chat', defaultName);
  if (newTitle != null && newTitle.trim()) await saveSessionTitle(currentChatId, newTitle);
});

document.getElementById('delete-chat')?.addEventListener('click', async () => {
  if (!currentChatId) return;
  if (!window.confirm('Delete this chat?')) return;
  const r = await new Promise((resolve) => chrome.storage.local.get([CHAT_SESSIONS_KEY, CURRENT_CHAT_ID_KEY], resolve));
  const sessions = r[CHAT_SESSIONS_KEY] || {};
  if (!sessions[currentChatId]) return;
  delete sessions[currentChatId];
  const ids = Object.keys(sessions).sort((a, b) => (sessions[a].createdAt || 0) - (sessions[b].createdAt || 0));
  let nextChatId = ids[0];
  if (!nextChatId) {
    nextChatId = 'c_' + Date.now();
    sessions[nextChatId] = { title: 'New chat', messages: [], createdAt: Date.now() };
  }
  await new Promise((resolve) =>
    chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions, [CURRENT_CHAT_ID_KEY]: nextChatId, [PROMPT_DRAFT_KEY]: '' }, resolve)
  );
  currentChatId = nextChatId;
  messages = (sessions[nextChatId]?.messages || []).slice();
  loadAndRender();
});

document.getElementById('provider').addEventListener('change', (e) => {
  const provider = e.target.value;
  const modelSelect = document.getElementById('model');
  const apiKeyInput = document.getElementById('api-key');
  const providers = typeof PROVIDERS !== 'undefined' ? PROVIDERS : {};
  const defaultModel = providers[provider]?.defaultModel;

  chrome.storage.local.get([API_KEYS_STORAGE_KEY], (r) => {
    const apiKeys = r[API_KEYS_STORAGE_KEY] || {};
    apiKeyInput.value = apiKeys[provider] || '';
  });
  populateModelDropdown(modelSelect, provider, defaultModel);
  chrome.storage.local.set({
    [PROVIDER_STORAGE_KEY]: provider,
    [MODEL_STORAGE_KEY]: defaultModel,
  });
});

document.getElementById('model').addEventListener('change', (e) => {
  chrome.storage.local.set({ [MODEL_STORAGE_KEY]: e.target.value });
});

document.getElementById('api-key').addEventListener('blur', (e) => {
  const key = e.target.value.trim();
  const provider = document.getElementById('provider').value;
  chrome.storage.local.get([API_KEYS_STORAGE_KEY], (r) => {
    const apiKeys = r[API_KEYS_STORAGE_KEY] || {};
    if (key) apiKeys[provider] = key;
    else delete apiKeys[provider];
    chrome.storage.local.set({ [API_KEYS_STORAGE_KEY]: apiKeys });
  });
});

document.getElementById('new-chat').addEventListener('click', async () => {
  const id = 'c_' + Date.now();
  const newSession = { title: 'New chat', messages: [], createdAt: Date.now() };
  const r = await new Promise((resolve) => chrome.storage.local.get([CHAT_SESSIONS_KEY], resolve));
  const sessions = { ...(r[CHAT_SESSIONS_KEY] || {}), [id]: newSession };
  await new Promise((resolve) =>
    chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions, [CURRENT_CHAT_ID_KEY]: id, [PROMPT_DRAFT_KEY]: '' }, resolve)
  );
  currentChatId = id;
  messages = [];
  renderChatSelector(sessions, id);
  renderChat();
  document.getElementById('prompt').value = '';
  document.getElementById('prompt').focus();
});

function renderChat() {
  const chatEl = document.getElementById('chat');
  chatEl.innerHTML = '';

  const provider = document.getElementById('provider')?.value || 'xai';
  const providers = typeof PROVIDERS !== 'undefined' ? PROVIDERS : {};
  const providerName = providers[provider]?.name || 'the assistant';

  if (messages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = `Ready to go! Ask ${providerName} to: "Find cheap flights to Paris", "Search for the best pizza near me", "Open Gmail and write an email", "Compare laptops on Amazon", or "Plan my dream vacation". I run in the background—close this popup anytime!`;
    chatEl.appendChild(empty);
    return;
  }

  messages.forEach((msg) => {
    const div = document.createElement('div');
    div.className = `msg ${msg.role}${msg._loading ? ' loading' : ''}`;

    if (msg.steps) {
      const stepCount = msg.steps.split('\n').filter((s) => s.trim()).length;
      const stepsWrap = document.createElement('div');
      stepsWrap.className = 'msg-steps';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'msg-steps-toggle';
      toggle.textContent = `Steps (${stepCount})`;
      const stepsContent = document.createElement('pre');
      stepsContent.className = 'msg-steps-content';
      stepsContent.textContent = msg.steps;
      toggle.addEventListener('click', () => {
        stepsWrap.classList.toggle('expanded');
      });
      stepsWrap.appendChild(toggle);
      stepsWrap.appendChild(stepsContent);
      div.appendChild(stepsWrap);
    }

    if (msg.action) {
      const actionSpan = document.createElement('span');
      actionSpan.className = 'msg-action';
      actionSpan.textContent = msg.action;
      div.appendChild(actionSpan);
      div.appendChild(document.createTextNode('\n' + msg.content));
    } else if (!msg.steps) {
      div.appendChild(document.createTextNode(msg.content));
    } else {
      div.appendChild(document.createTextNode(msg.content || ''));
    }
    chatEl.appendChild(div);
  });

  chatEl.scrollTop = chatEl.scrollHeight;
}

let promptDraftDebounce;
document.getElementById('prompt').addEventListener('input', () => {
  clearTimeout(promptDraftDebounce);
  promptDraftDebounce = setTimeout(() => {
    chrome.storage.local.set({ [PROMPT_DRAFT_KEY]: document.getElementById('prompt').value });
  }, 300);
});

document.getElementById('send').addEventListener('click', sendMessage);
document.getElementById('prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

async function sendMessage() {
  const provider = document.getElementById('provider').value;
  const model = document.getElementById('model').value;
  const apiKey = document.getElementById('api-key').value.trim();
  const promptEl = document.getElementById('prompt');
  const text = promptEl.value.trim();
  const sendBtn = document.getElementById('send');
  const providers = typeof PROVIDERS !== 'undefined' ? PROVIDERS : {};
  const providerName = providers[provider]?.name || provider;

  if (!apiKey) {
    const err = { role: 'error', content: `Please enter your ${providerName} API key.` };
    messages.push(err);
    await saveCurrentChatMessages(currentChatId, messages);
    renderChat();
    return;
  }

  if (!text) return;

  promptEl.value = '';
  chrome.storage.local.set({ [PROMPT_DRAFT_KEY]: '' });
  sendBtn.disabled = true;
  chrome.storage.local.get([API_KEYS_STORAGE_KEY], (r) => {
    const apiKeys = r[API_KEYS_STORAGE_KEY] || {};
    apiKeys[provider] = apiKey;
    chrome.storage.local.set(
      {
        [API_KEYS_STORAGE_KEY]: apiKeys,
        [PROVIDER_STORAGE_KEY]: provider,
        [MODEL_STORAGE_KEY]: model,
      },
      () => {
        chrome.runtime.sendMessage({ type: 'processMessage', text }, (response) => {
          sendBtn.disabled = false;
          if (chrome.runtime.lastError) loadAndRender();
        });
      }
    );
  });
}

// Load on open (after providers.js has run)
loadSettings();
