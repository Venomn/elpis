# Elpis Chrome Extension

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
