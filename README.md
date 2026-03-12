# Elpis Chrome Extension

Chrome extension that communicates with the xAI Grok language model. You can ask Grok to control your browser in natural language—e.g. "open youtube" or "go to google.com"—and it will use browser tools to do it.

## Browser control

Grok can perform these actions via function calling:

- **Open a tab** – "open youtube", "take me to reddit"
- **Switch to tab** – focus a tab by ID (from a previous open_tab)
- **Navigate tab** – go to a URL, optionally in a specific tab
- **Run page actions** – click elements or type text in a page (e.g. search boxes, buttons)
- **Wait for tab** – wait for a page to finish loading before interacting
- **Close tab** – close the current tab

### Multi-step workflows

Example: *"Open YouTube, search for piano tutorials, and click the first result"*

1. `open_tab` → get tabId
2. `wait_for_tab` → wait for the page to load
3. `switch_to_tab` → focus the tab (optional)
4. `navigate_tab` to `youtube.com/results?search_query=...` for search
5. `wait_for_tab` → wait for results
6. `run_page_action` with `click` and a selector for the first result

**Note:** Reload the extension after adding `host_permissions` – Chrome may ask to approve new permissions.

### Background processing

All API calls and tool execution run in a **background service worker**. You can close the popup immediately after sending a message—tasks continue in the background. Reopen the popup anytime to see the updated conversation.

## Setup

1. Create an account at [accounts.x.ai](https://accounts.x.ai) and add credits.
2. Generate an API key at [console.x.ai](https://console.x.ai/team/default/api-keys).
3. Enter the API key in the extension popup (it’s stored locally).

## Load the extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top right)
3. Click **Load unpacked**
4. Select the `elpis` folder

## Project structure

```
elpis/
├── manifest.json   # Extension config (Manifest V3)
├── popup.html      # Popup UI
├── popup.js        # Popup logic
└── README.md
```

## Optional: add background scripts, content scripts, etc.

Edit `manifest.json` to add:

- **Background service worker**: `"background": { "service_worker": "background.js" }`
- **Content scripts**: `"content_scripts": [{ "matches": ["<all_urls>"], "js": ["content.js"] }]`
- **Permissions**: `"permissions": ["storage", "tabs"]`
