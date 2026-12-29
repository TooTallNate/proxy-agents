---
'https-proxy-agent': patch
---

Use the correct ALPN protocol identifier `http/1.1` instead of `http 1.1` when connecting to an HTTPS proxy server, so that proxy servers which validate the identifier, like Node.js v20 and newer, accept the connection.
