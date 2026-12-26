---
'socks-proxy-agent': patch
---

Connect to a SOCKS proxy given by an IPv6 address, like `socks5://[::1]:1080`. The brackets from the URL were passed on as part of the host name, so the connection failed with `getaddrinfo ENOTFOUND [::1]`. They're now removed before connecting.
