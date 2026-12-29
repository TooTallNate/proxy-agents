---
'data-uri-to-buffer': patch
---

Recognize the `charset` parameter of a data URI case-insensitively (and with a quoted value), matching `fetch()`, instead of reporting an empty charset or appending the US-ASCII default.
