# Shared chrome — single source (design-lint T2, conv-409)

`header.html` and `footer.html` are the one header/footer of every page under `site/`;
their styles live in `site/chrome.css`. Static hosting has no includes, so pages carry
stamped copies. Change a fragment here, then run `node tools/chrome.js` to re-stamp every
page. `node tools/chrome.js --check` (run by `tests/seams.test.js`) fails on any drift.
Page-specific header text (the `hall` label) comes from each page's i18n strings.
Same pattern as dawnstudio.app's `chrome/` (check_chrome.py).
