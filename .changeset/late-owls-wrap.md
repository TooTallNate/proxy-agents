---
'pac-resolver': patch
---

Fix `timeRange()` always returning `false` for a range that crosses midnight, such as `timeRange(22, 0, 6, 0)`
