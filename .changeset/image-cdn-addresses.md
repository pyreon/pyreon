---
'@pyreon/zero': minor
---

`imagePlugin({ cdn })` works for images that you import from your source folder: the provider gets the address that the image has in your deployed app.

- **`src` is an address in your deployed app.** The build ships the original image, and the provider gets its path, for example `/assets/img/hero-1a2b3c4d.jpg`. An image from `public/` keeps the path it had, such as `/photos/a.jpg`. `src` always starts with `/` and has no base path. The new `opts.base` has the base, for a CDN that reads from the root of your site.
- **The built-in providers write one slash** between their prefix and the image; Cloudinary, Imgix and Bunny had two. The Vercel provider adds the app's base path.
- **`null` leaves the image to the local build**, as documented.
- **In development** the page shows the image itself, because no CDN has it yet.
- `src` and `srcset` are the last of your `formats`, as for images without a CDN. Before, they were the first one.
- **`<Image priority>`.** The preload link has the `crossorigin` of the image, or none, so the browser uses it for an image on another host too. `crossorigin` is a new prop of `<Image>`, for images that you read in a canvas.

Upgrade: manual — `src` is the path of the original in your deployed app, and the CDN has to fetch it from there. If a provider of your own changes `src` before it builds the URL, check whether it still has to.
