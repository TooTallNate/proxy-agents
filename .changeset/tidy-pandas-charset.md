---
'data-uri-to-buffer': patch
---

Parse the `charset` parameter of a data URI like `fetch()` does: the parameter name is case-insensitive and may follow whitespace, a quoted value is unquoted, and the first `charset` parameter wins. Before, a parameter like `CHARSET=utf-8` was ignored, and for a data URI without a MIME type the US-ASCII default was appended.
