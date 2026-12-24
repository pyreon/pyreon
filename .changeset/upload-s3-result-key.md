---
'@pyreon/upload': minor
---

**Breaking:** after `s3Transport`, `file.result()` is `{ key, size }` (`S3Result`) for a small file and for a big one. Before, a small file gave `{ url, size }` and a big one whatever `complete` answered.

- **`presign` answers the `key`** next to the `url`: `{ url, key }`. Without a key the file fails before anything is sent. The server example in our guide before 0.60 answered no `key` for small files: add it to the answer of `sign`. The type check does not find this when your request helper is generic, as `api` in the guide is. Deploy the server first: an older browser bundle ignores the extra field.
- **`multipart.complete` answers `{ key, size }`**, and more fields if you like. In development a warning says when the key is missing; the file still counts as done, because it is stored.
- **The small file's `url` is gone.** It was the object's address without the signature, which only a public bucket serves. If your app shows that address, for example for an avatar, build it from the key, on your server or in the browser:

  ```ts
  const src = `https://files.example.com/${(file.result() as S3Result).key}`
  ```

  The old address was percent-encoded and the key is not: encode it when your keys hold spaces or other special characters.

- **Check the key on your server.** It returns through the browser, so accept only a key that belongs to the signed-in user.
