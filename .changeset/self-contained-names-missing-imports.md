---
'@pyreon/zero': patch
---

Vercel: the build names an import that an npm package makes with an `import` statement and that is not installed, with the file that needs it. The function fails where it loads that file. A package may do this on purpose, in an adapter that your app never loads, so the build goes on. A static import of `sharp`, in a package or in your app, is named too: the function never holds a native package. An optional package that is tried with `import()` or `require` is not reported.
