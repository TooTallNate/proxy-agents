---
'get-uri': patch
---

Don't modify the options object passed to `getUri()` when following a redirect, which made a later request with the same object fail after an `http:` to `https:` redirect
