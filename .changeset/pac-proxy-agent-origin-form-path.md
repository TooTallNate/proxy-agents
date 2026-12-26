---
'pac-proxy-agent': patch
---

Pass the real target host to `FindProxyForURL()` when the request path starts with `//`. The URL was built by resolving `req.path` as a relative URL, so a path like `//other.host/x` made the PAC script see `other.host` as both the URL host and the `host` argument, and pick a proxy for the wrong host. An origin-form path is now appended to the target origin as-is.
