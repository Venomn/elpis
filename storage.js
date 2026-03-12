const CHAT_STORAGE_KEY = 'chat_messages'; // legacy, migrated to sessions
const CHAT_SESSIONS_KEY = 'elpis_chat_sessions'; // { [id]: { title, messages, createdAt } }
const CURRENT_CHAT_ID_KEY = 'elpis_current_chat_id';

async function migrateToChatSessions(stored) {
  const sessions = stored[CHAT_SESSIONS_KEY] || {};
  const legacyMsgs = stored[CHAT_STORAGE_KEY];
  if (Object.keys(sessions).length > 0 || !legacyMsgs?.length) return { sessions, currentId: stored[CURRENT_CHAT_ID_KEY] };
  const id = 'c_' + Date.now();
  sessions[id] = { title: 'Chat', messages: legacyMsgs, createdAt: Date.now() };
  await chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions, [CURRENT_CHAT_ID_KEY]: id });
  await chrome.storage.local.remove(CHAT_STORAGE_KEY);
  return { sessions, currentId: id };
}

async function saveChatMessages(chatId, msgs) {
  if (!chatId) return;
  const stored = await chrome.storage.local.get([CHAT_SESSIONS_KEY]);
  const sessions = stored[CHAT_SESSIONS_KEY] || {};
  const session = sessions[chatId];
  if (!session) return;
  sessions[chatId] = { ...session, messages: msgs };
  await chrome.storage.local.set({ [CHAT_SESSIONS_KEY]: sessions });
  notifyPopup();
}

function notifyPopup() {
  chrome.runtime.sendMessage({ type: 'chatUpdate' }).catch(() => {});
}
