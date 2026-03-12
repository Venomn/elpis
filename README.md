# Elpis

Chrome extension that uses AI to control your browser via natural language. Ask models like Grok, GPT, Claude, or Gemini to open sites, navigate, click, type, and more—e.g. "open youtube", "search for cheap flights to Paris", or "go to google.com".

## Features

- **Multiple AI providers** – OpenAI (GPT), Anthropic (Claude), Google (Gemini), xAI (Grok)
- **Multi-chat** – Keep multiple conversations; switch, rename, or delete sessions
- **Background processing** – Tasks run in the background; close the popup and reopen anytime to see updates
- **Rich tool set** – Tabs, navigation, page interaction, screenshots, and more

## Browser tools

The AI can perform these actions via function calling:

| Tool | Description |
|------|-------------|
| `open_tab` | Open a new tab with a URL |
| `switch_to_tab` | Focus a tab by ID |
| `navigate_tab` | Navigate a tab to a URL |
| `wait_for_tab` | Wait for a page to finish loading |
| `run_page_action` | Click elements or type text (selector + action) |
| `get_page_text` | Extract visible text from a page |
| `get_page_snapshot` | Capture a screenshot of the tab |
| `scroll_page` | Scroll up or down |
| `list_tabs` | List open tabs with IDs and URLs |
| `close_tab` / `close_current_tab` | Close tabs |
| `reload_tab` | Refresh a tab |
| `go_back` / `go_forward` | Navigate history |
| `duplicate_tab` | Duplicate a tab |
| `open_new_window` | Open URL in a new window |

## Setup

1. **Choose a provider** – xAI (Grok), OpenAI, Anthropic, or Google Gemini.
2. **Get an API key** – From the provider's console (e.g. [console.x.ai](https://console.x.ai), [platform.openai.com](https://platform.openai.com)).
3. **Enter the key** – Click "Set API key" in the popup. Keys are stored only in your browser's local storage on this device.

## Load the extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top right)
3. Click **Load unpacked**
4. Select the `elpis` folder

## Project structure

```
elpis/
├── manifest.json     # Extension config (Manifest V3)
├── background.js     # Service worker – message handling, orchestration
├── providers.js      # Provider adapters (OpenAI, Anthropic, Gemini, xAI)
├── tools.js          # Browser tool definitions and execution
├── prompts.js        # System prompt for the agent
├── storage.js        # Chat session storage and migration
├── popup.html        # Popup UI
├── popup.js          # Popup logic, chat rendering, settings
├── icons/            # Extension icons (16, 48, 128px)
└── README.md
```

## Example workflows

- *"Open YouTube, search for cooking tutorials, and click the first result"*
- *"Find cheap flights to Tokyo for next month"*
- *"Go to Gmail and draft an email"*
- *"Compare laptops on Amazon under $500"*

The AI breaks tasks into steps, uses the tools, and reports progress. You can expand the "Steps" section on assistant messages to see details.
