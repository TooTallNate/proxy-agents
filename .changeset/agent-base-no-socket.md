---
'agent-base': patch
---

Emit an `error` event on the request when `connect()` resolves without a socket. Before, resolving to `undefined` or `null` threw a `TypeError` inside the internal promise chain, so the request never got a socket or an error and the process got an unhandled rejection. Any other error thrown while handing the returned socket to the request is now passed to the request as well.
