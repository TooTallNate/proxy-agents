---
'https-proxy-agent': patch
---

Stop the proxy's response to `CONNECT` from costing quadratic time and unbounded memory. Before, every chunk received made all the data so far get copied and searched again for the end of the headers, so a proxy sending its response a few bytes at a time could block the event loop for seconds, and headers that never ended were buffered forever. Now only the new data is searched and the response is copied once, and the request emits an "error" and the connection to the proxy is closed when the response headers are larger than 64 KiB (or Node.js' `--max-http-header-size`, if that is larger).
