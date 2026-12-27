---
'proxy': minor
---

Stop `server.authenticate = 'negotiate'` from letting anyone use the proxy. It accepted any `Proxy-Authorization` header starting with `Negotiate ` without checking the token, so a client could send `Negotiate x` and get through. The proxy can't verify Negotiate tokens itself, so that setting is now deprecated and rejects every request, with a one-time warning. To use Negotiate authentication, set the new `server.proxyAuthenticate` option to `'Negotiate'`, which is sent as the `Proxy-Authenticate` challenge in 407 responses, and verify the token in a `server.authenticate()` function.
