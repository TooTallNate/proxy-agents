---
'get-uri': patch
---

Don't send credentials to a different origin when following an HTTP redirect. Before, the `headers` and `auth` options were passed unchanged to every `Location` target, so an `Authorization`, `Cookie` or `Proxy-Authorization` header given for one host was also sent to whatever host it redirected to. On a redirect to a different origin, these headers, the `Host` header and the `auth` option are now left out, the same as `fetch()` does. Same-origin redirects still keep them.
