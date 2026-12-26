---
'proxy-agent': patch
---

Pass the real request URL to `getProxyForUrl()` when the request path starts with `//`. The URL was built by resolving `req.path` as a relative URL against the `Host` header, so a path like `//other.host/x` produced `http://other.host/x`, and the proxy (or `NO_PROXY`) decision was made for the wrong host. An origin-form path is now appended to the origin verbatim, the same way Node.js sends it.
