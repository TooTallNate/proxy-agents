---
'socks-proxy-agent': patch
---

Check an HTTPS server's certificate against the right host when the request URL uses an IP address, like `https://127.0.0.1/`. The `host` option was dropped before the TLS upgrade, and since no `servername` is set for IP addresses, Node.js checked the certificate against `localhost` instead, failing with `ERR_TLS_CERT_ALTNAME_INVALID` for a certificate issued to the IP. The host is now passed through, the same way Node.js's own `https.Agent` does it.
