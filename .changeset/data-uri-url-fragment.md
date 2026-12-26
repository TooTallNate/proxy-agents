---
'data-uri-to-buffer': patch
---

Drop the fragment when a `URL` object is passed, so `new URL('data:text/plain,hi#top')` decodes to `hi`, as `fetch()` does. Before, the fragment was included in the decoded data. A string is still decoded as-is, since hand-written data URIs often contain an unescaped `#`, like the colors in an SVG.
