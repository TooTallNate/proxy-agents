# https-proxy-agent

## 5.0.2

### Patch Changes

- fd31787: Use the correct ALPN protocol identifier `http/1.1` instead of `http 1.1` when connecting to an HTTPS proxy server, so that proxy servers which validate the identifier, like Node.js v20 and newer, accept the connection.
- fd31787: Emit an `error` on the request when the proxy answers the CONNECT request for an `https:` target with a status that is neither 200 nor an error. Before, such a response, like a redirect, a 201, or a 1xx followed by a second response, was handed to the HTTP client as if it came from the target server, even though no TLS connection to the server was made. Error responses such as 407 or 502 are still passed on to the HTTP client as before.
