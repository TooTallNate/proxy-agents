---
'data-uri-to-buffer': patch
---

Recognize the `base64` marker regardless of letter case and surrounding spaces, like `data:text/plain;BASE64,aGVsbG8=` or `data:text/plain; base64,aGVsbG8=`, as `fetch()` does. Before, only a lowercase `base64` was recognized, so these returned the base64 text instead of the decoded data.
