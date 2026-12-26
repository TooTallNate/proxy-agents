---
'degenerator': patch
'pac-resolver': patch
'pac-proxy-agent': patch
---

Require `quickjs-wasi` 3.11.0 or newer (was 3.0.0). The 3.x releases since then fix bugs these packages can hit while running PAC files: values like `false` and `null` passed into the VM could be corrupted (3.0.1), disposing a host-callback argument could double-free and corrupt the heap (3.3.1), deep recursion in a PAC file could overflow the WebAssembly stack instead of throwing (3.6.2), and the unused resolver of every promise returned from `dnsResolve()` or `isResolvable()` stayed alive until the VM was disposed (3.6.3).
