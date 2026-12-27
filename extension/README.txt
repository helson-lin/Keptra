Keptra Saver Setup & Usage
==========================

Keptra Saver adds a Liquid K button to the action bar (reply / repost / like /
bookmark / share row) of every post on X / Twitter. Click it once to queue the
post in your Keptra download queue without copying links or opening the popup.

Language & Theme
----------------

- The popup automatically follows your system Light or Dark theme.
- Language initializes from your browser locale and can be switched anytime
  via the "EN | 中" toggle in the popup header — open X tabs and the
  right-click context menu update immediately.

Installation
------------

1. Download and extract the ZIP from Keptra Settings -> Browser Extension (or
   use the repository's `extension/` directory directly).
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Enable "Developer mode", click "Load unpacked", and select the extracted
   extension folder.
4. Click the Keptra Saver icon in the toolbar, enter your Keptra URL and API
   Token (copied from Settings -> Browser Extension), then click "Save" or
   "Test Connection".
5. Refresh any already-open X tabs once after first installation. Subsequent
   URL or Token updates apply immediately without refreshing X.

Usage
-----

- Click the Liquid K icon at the end of any post's action bar across timelines,
  search results, and post detail pages.
- While viewing an X post page, you can also open the popup and click the
  contextual "Save post" bar directly.
- Right-click any post page or post link and choose "Save to Keptra".

Icon States
-----------

- Neutral Liquid K: ready to save (adapts to X Default / Dim / Lights Out)
- Ring spinner: submitting to Keptra
- Green check: added to download queue (persists across scrolling in the
  current session; click again to re-queue)
- Red alert: failed; click the icon or the Toast action button to retry or
  update settings

Troubleshooting
---------------

- Icon not visible: confirm the extension is enabled and refresh open X tabs
  once after installing or reloading the extension.
- Invalid token error: if you rotated the token in Keptra Settings, click
  "Update" on the Toast or open the popup to update it.
- Self-signed HTTPS certificate: open your Keptra URL directly in the browser
  once (using the open-dashboard icon in the URL input) and trust the
  certificate.

Security Notes
--------------

- Your API Token grants write access; do not share it with untrusted parties.
- If a token is exposed, rotate it in Keptra Settings to invalidate the old one
  immediately.
