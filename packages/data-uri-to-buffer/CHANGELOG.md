# data-uri-to-buffer

## 8.0.2

### Patch Changes

- 7ac4cb8: Parse the `charset` parameter of a data URI like `fetch()` does: the parameter name is case-insensitive and may follow whitespace, a quoted value is unquoted, and the first `charset` parameter wins. Before, a parameter like `CHARSET=utf-8` was ignored, and for a data URI without a MIME type the US-ASCII default was appended.

## 8.0.1

### Patch Changes

- a1f9a9f: Recognize the `base64` marker regardless of letter case and surrounding spaces, like `data:text/plain;BASE64,aGVsbG8=` or `data:text/plain; base64,aGVsbG8=`, as `fetch()` does. Before, only a lowercase `base64` was recognized, so these returned the base64 text instead of the decoded data.
- 6ca6add: Ignore whitespace and missing `=` padding in base64 data in the browser build, as the Node.js build and `fetch()` already do. Before, a space, tab or newline (including percent-encoded ones like `%20`) produced garbage bytes, and unpadded data like `aGVsbG8` got extra zero bytes at the end.
- 6ca6add: Drop the fragment when a `URL` object is passed, so `new URL('data:text/plain,hi#top')` decodes to `hi`, as `fetch()` does. Before, the fragment was included in the decoded data. A string is still decoded as-is, since hand-written data URIs often contain an unescaped `#`, like the colors in an SVG.
- 90c2279: Preserve UTF-8 bytes in unescaped data and decode only two-digit percent escapes.

## 8.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

## 7.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

## 6.0.2

### Patch Changes

- c881a18: Use native Buffer decoding in Node.js

## 6.0.1

### Patch Changes

- 1d146e8: Ensure `<reference types="node" />` is not present in generated types

## 6.0.0

### Major Changes

- 52b458f: Refactor to return an `ArrayBuffer` instead of a Node.js `Buffer`.

  This change is being made to make the package platform-agnostic, and work in web browsers or other non-Node.js environments without polyfills.

  For Node.js users of this package, you can get a Node.js `Buffer` instance from an `ArrayBuffer` like so:

  ```typescript
  const uri = 'data:,Hello%2C%20World!';
  const parsed = dataUriToBuffer(uri);
  const buffer = Buffer.from(parsed.buffer);
  // `buffer` is a Node.js Buffer
  ```

## 5.0.1

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45

## 5.0.0

### Major Changes

- d99a7c8: Major version bump for all packages

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
