---
'degenerator': patch
---

Fix a QuickJS memory leak in functions returned by `compile()`. The value handles created for the call arguments, for values returned from sandbox functions, and for the values that async sandbox functions (like `dnsResolve()` in a PAC file) resolve or reject with were never disposed, so QuickJS memory grew with every call. When an async sandbox function was used, that included a promise object per call. These handles are now released, and memory use stays flat over repeated calls.
