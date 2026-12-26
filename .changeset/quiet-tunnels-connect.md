---
'proxy': patch
---

Don't crash on `CONNECT` requests that are followed by data. Data sent before the `200` response is now forwarded to the target.
