---
'pac-proxy-agent': patch
---

Include a non-default port in the URL passed to `FindProxyForURL()`. The check that was meant to add the port was always false, so a request to `http://example.com:8080/` reached the PAC script as `http://example.com/`. The port is now in the URL unless it's the default for the protocol, so PAC scripts that match on the port in `url` may now pick a different proxy for those requests.
