# Runtime contracts and directory organization

This project exports a fully static Next.js Pages Router site: static data functions and page pre-rendering run in Node.js, then the page hydrates in the browser. We use three runtime contracts—Node-only, Browser-only and Isomorphic—and define Browser-only by whether directly importing a module in the Node pre-render environment fails on a browser-only API. Browser-only modules are isolated from the pre-render import graph at the boundary where Isomorphic code first reaches them, using the existing `dynamicLoading` (`next/dynamic` with `ssr: false`) wrapper. `prebuild` is a performance optimization of the same Node-only content indexing flow used by `getStaticPaths` and `getStaticProps`, not a separate runtime category. Directories stay grouped by feature kinship; large or clearly separated parts remain runtime-clear, while closely coupled mixed directories such as `core/page-template` and a dynamic wrapper with its `clientComponent/` implementation remain together.

## Considered Options

- **A separate prebuild runtime category.** Rejected because prebuild and `getStaticPaths` / `getStaticProps` share the same Node-only resource collection and indexing code; the split exists only to avoid repeating that work in Next.js build workers.
- **A runtime-first directory layout.** Rejected because it separates tightly coupled files such as `post-page.tsx`, `post-static.ts` and `post-type.ts`, so adding a component to a page would require changes across several directories.

## Consequences

- Runtime is a property of a module, not an exclusive property of a directory.
- `"use client"` is not a runtime boundary in the Pages Router; only `dynamic(..., { ssr: false })` keeps a module out of pre-rendering.
- Browser API use inside `useEffect`, `useLayoutEffect` or event handlers stays Isomorphic; use in module scope or during render violates the Isomorphic contract and must be fixed or isolated as Browser-only.
