---
'data-uri-to-buffer': patch
---

Ignore whitespace and missing `=` padding in base64 data in the browser build, as the Node.js build and `fetch()` already do. Before, a space, tab or newline (including percent-encoded ones like `%20`) produced garbage bytes, and unpadded data like `aGVsbG8` got extra zero bytes at the end.
