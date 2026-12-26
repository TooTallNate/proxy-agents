---
'https-proxy-agent': patch
---

Honor the `timeout` option. Before, it was only passed to the socket connecting to the proxy, where nothing listened for its "timeout" event, so a proxy that never answered the CONNECT request left the request hanging, and the timeout was also lost once the tunnel was up. Now the socket is destroyed and the request emits an "error" when the proxy doesn't answer in time, and after the tunnel is established the request emits "timeout" when the socket is idle, like with a regular `http.Agent`.
