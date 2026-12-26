---
'pac-proxy-agent': patch
'degenerator': patch
---

Stop a PAC file that never finishes, like one with an endless loop, from blocking the event loop forever. `PacProxyAgent` now interrupts the PAC file's code once it has run for 10 seconds without a break (time spent waiting on async functions like `dnsResolve()` doesn't count), and the request fails with a "PAC file evaluation was interrupted" error. degenerator now rejects a compiled function call when the QuickJS jobs continuing it throw, as an interrupted job does, instead of leaving the call pending forever with an unhandled rejection.
