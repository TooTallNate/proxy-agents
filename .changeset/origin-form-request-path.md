---
'http-proxy-agent': patch
---

Send an origin-form request path to the proxy as-is. The absolute URL in the request line was built by resolving `req.path` as a relative URL against the `Host` header, so a path starting with `//` like `//other.host/x` replaced the target host, and `..` segments were normalized away. When the path starts with `/` it is now appended to the origin verbatim, the same way Node.js sends it without an agent. The `Host` header is still used for the origin.
