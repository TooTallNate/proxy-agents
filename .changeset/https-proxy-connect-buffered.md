---
'https-proxy-agent': patch
---

Keep data from the target server that arrives in the same packet as the proxy's `200` response to `CONNECT`. Before, any bytes after the end of the response headers were thrown away, so the start of the target's response (for example a server that speaks first, or a TLS handshake message) was lost and the request could hang. They're now put back on the socket, the same way Node.js passes them as `head` to the `'connect'` event.
