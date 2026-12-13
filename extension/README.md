# Airlock browser extension

For claude.ai and chatgpt.com, in Chrome, Edge, Brave or any Chromium browser.

- **Paste guard.** Paste something with an API key, password or hidden "smuggled" text into the chat box and Airlock holds it: *Paste redacted* (values become `[GITHUB_TOKEN_1]`-style placeholders), *Paste anyway*, or *Cancel*.
- **Send guard.** Press Enter with a secret in the message box and Airlock asks first, with a one-click *Redact*.
- **History scan.** Click the Airlock icon → *Scan my history*. It reads your conversations from the site you're on, using your existing sign-in, and opens a Footprint report: every secret to rotate, personal identifiers, sensitive topics, and links to the chats to delete. No export, no email, no zip.

## Privacy

- Guards run entirely in the page; nothing is sent anywhere.
- The scan calls only the site you're already on (claude.ai or chatgpt.com), the same way its web app does. The extension pages have a `connect-src 'none'` policy. The report is kept in the extension's local storage until you delete it.
- Permissions: `storage` (settings and the last report), plus access to claude.ai and chatgpt.com for the content script.

## Limits

- The scan uses the sites' internal web-app endpoints. They aren't documented and can change; if one does, the scan stops with a clear message (the guards keep working). Large histories take a while: requests are spaced out to stay polite.
- ChatGPT archived chats and Claude projects aren't scanned yet. For those, use the official export with the [Footprint page](https://shafin2954.github.io/airlock/footprint/).
- The send guard watches the Enter key; clicking the send button isn't intercepted.

## Build and install (developer mode)

```bash
node extension/build.mjs        # → dist/airlock-extension
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `dist/airlock-extension`.

Tests: `npm run e2e:extension` runs the extension against fake claude.ai / chatgpt.com pages and APIs (needs Playwright). It uses Playwright's Chromium; to use your installed Chrome instead, set `CHROME_PATH` to its `chrome.exe` / `Google Chrome` binary (the extension is then loaded over DevTools, because branded Chrome ignores `--load-extension`).
