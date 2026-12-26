---
'proxy': patch
---

Don't crash the proxy server on a request it can't forward. An invalid request URL like `http://[` or more than one `Host` header now gets a `400` response, a `Trailer` request header is no longer forwarded (it's hop-by-hop), and an upstream response that Node.js refuses to send on, like a status below 100, becomes a `502`. Before, each of these threw inside the async `request` listener or a response listener, and the unhandled error ended the process.
