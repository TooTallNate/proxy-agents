---
'proxy-agent-negotiate': patch
---

Include the MIT `LICENSE` file in the published package. The package was already MIT licensed in `package.json`, but `packages/negotiate` was the only package in the repo without a `LICENSE` file, so the npm tarball didn't contain the license text.
