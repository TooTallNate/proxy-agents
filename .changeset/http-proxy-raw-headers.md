---
'http-proxy-agent': patch
---

Send request headers given as a raw array, like `http.request(url, { agent, headers: ['Host', 'example.com', 'X-A', '1'] })`. Node.js doesn't store raw array headers for `getHeader()`, so they were all dropped when the agent rebuilt the request head, and without the `Host` header the request went to `http://localhost/`. The raw headers are now kept, and when there's no `Host` header at all, the request URL uses the host and port the request was made to.
