---
'proxy': patch
---

Forward the `Transfer-Encoding` header of a request with a chunked body, so the body stays chunked on the way to the server. It was dropped as a hop-by-hop header, and Node.js only adds the chunking by itself for some methods. For a GET, HEAD, DELETE, OPTIONS or TRACE request, the server read the body as a separate request on the upstream connection, which is reused for other clients. A `Content-Length` next to `Transfer-Encoding` is no longer forwarded, and with `insecureHTTPParser`, a request whose last transfer coding isn't `chunked` gets a 400 response.
