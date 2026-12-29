---
'pac-resolver': patch
---

Pass an IPv6 address to `FindProxyForURL()` as `host` without the surrounding brackets, so that checks such as `host == "::1"` match
