// Popup - thin UI client, delegates to background for processing

const API_KEY_STORAGE_KEY = 'xai_api_key';
const CHAT_STORAGE_KEY = 'chat_messages';
const POPUP_SIZE_KEY = 'elpis_popup_size';

let messages = [];

function loadAndRender() {
  chrome.storage.local.get([CHAT_STORAGE_KEY], (result) => {
    messages = result[CHAT_STORAGE_KEY] || [];
    renderChat();
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[CHAT_STORAGE_KEY]) {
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

// Load on open
chrome.storage.local.get([API_KEY_STORAGE_KEY, CHAT_STORAGE_KEY], (result) => {
  const input = document.getElementById('api-key');
  if (result[API_KEY_STORAGE_KEY]) input.value = result[API_KEY_STORAGE_KEY];
  messages = result[CHAT_STORAGE_KEY] || [];
  renderChat();
});

document.getElementById('api-key').addEventListener('blur', (e) => {
  const key = e.target.value.trim();
  chrome.storage.local.set({ [API_KEY_STORAGE_KEY]: key || null });
});

document.getElementById('open-youtube').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.youtube.com' });
});

document.getElementById('new-chat').addEventListener('click', () => {
  messages = [];
  chrome.storage.local.set({ [CHAT_STORAGE_KEY]: [] });
  renderChat();
  document.getElementById('prompt').value = '';
  document.getElementById('prompt').focus();
});

function renderChat() {
  const chatEl = document.getElementById('chat');
  chatEl.innerHTML = '';

  if (messages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Ask Grok to do something—e.g. "open youtube" or "go to google.com". Tasks run in the background; you can close this popup.';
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

document.getElementById('send').addEventListener('click', sendMessage);
document.getElementById('prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

async function sendMessage() {
  const apiKey = document.getElementById('api-key').value.trim();
  const promptEl = document.getElementById('prompt');
  const text = promptEl.value.trim();
  const sendBtn = document.getElementById('send');

  if (!apiKey) {
    const err = { role: 'error', content: 'Please enter your xAI API key.' };
    messages.push(err);
    chrome.storage.local.set({ [CHAT_STORAGE_KEY]: messages });
    renderChat();
    return;
  }

  if (!text) return;

  promptEl.value = '';
  sendBtn.disabled = true;
  chrome.storage.local.set({ [API_KEY_STORAGE_KEY]: apiKey });

  chrome.runtime.sendMessage(
    { type: 'processMessage', text },
    (response) => {
      sendBtn.disabled = false;
      if (chrome.runtime.lastError) {
        loadAndRender();
      }
    }
  );
}
