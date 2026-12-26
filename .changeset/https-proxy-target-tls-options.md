---
'https-proxy-agent': patch
---

Apply the TLS options given to the constructor, like `rejectUnauthorized`, `ca`, `cert`, `key`, `secureOptions`, `ciphers` or `minVersion`, to the TLS connection to an `https:` target server too. Before, they only reached the connection to the proxy server, so for example `new HttpsProxyAgent(proxy, { secureOptions })` had no effect on the target, and they had to be passed again with every request. Options passed to the request still take precedence, `servername` still only applies to the proxy server, and proxy-only options like `headers` are not passed to the target connection.
