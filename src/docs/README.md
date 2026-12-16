# Runtime model

This blog is a fully static Next.js Pages Router site (`output: "export"`). There is no Node.js server at runtime: data collection and page pre-rendering run in Node.js during the build, then the static HTML is hydrated and interactive browser-only modules load in the browser. Terms used here are defined in the root `GLOSSARY.md`.

## How a page is built

- `yarn build` first runs `prebuild` (`scripts/init-cache.ts`). It collects content, runs the indexing pipeline and writes `.cache/resource-pool.json`. This is a performance optimization of the same **Node-only** resource collection and indexing used by `getStaticPaths` and `getStaticProps`; it is not a separate runtime contract. Keep that code reusable from both.
- `next build` pre-renders pages in Node.js. `getStaticPaths`, `getStaticProps` and their exclusive imports are static build data and are removed from browser bundles.
- The pre-rendered page is then hydrated in the browser. Modules loaded through `dynamicLoading` (the project wrapper around `next/dynamic` with `ssr: false`) are fetched and executed only in the browser after hydration.

## Runtime contracts

### Node-only

Node-only code runs only during the build, in Node.js, and is never sent to the browser. It may use Node.js APIs, the file system and git metadata. Static data collection belongs here, including `getStaticPaths`, `getStaticProps`, the indexing pipeline and MDX compilation with its remark/rehype plugins and Shiki highlighting.

`src/core/parsing/` modules must not be imported by rendering code, except for their types; its own README records this rule.

### Isomorphic

Isomorphic code must execute both during Node.js pre-rendering and during browser hydration. It cannot depend on Node-only APIs or Node-only modules. Browser APIs may be used only on paths that execute in the browser: effects, layout effects and event handlers. Accessing `window`, `document` or another browser API in module scope or during render violates the Isomorphic contract: move it to a browser execution path, or isolate the component as Browser-only when it genuinely cannot pre-render.

A browser execution path inside an Isomorphic module does not make the module Browser-only. Keep the module Isomorphic and make sure the path never runs during Node.js pre-rendering.

### Browser-only

A module is Browser-only when directly importing and evaluating it in the Node.js pre-render environment fails on an API that exists only in a browser. The classification is about what happens when the module enters the Node.js import graph, not about whether the source mentions a browser API.

A Browser-only module must not be statically imported from any module reachable during pre-rendering. The boundary is the point where an Isomorphic page or component first reaches the Browser-only subtree:

- keep the Browser-only implementation and its wrapper together, with the implementation under a `clientComponent/` directory;
- make the wrapper an Isomorphic module that calls `dynamicLoading`, so pre-rendering renders the loading fallback and the implementation loads only in the browser;
- inside the Browser-only subtree, ordinary static imports between Browser-only modules are fine; each file does not need its own `dynamic` wrapper.

`dynamicLoading` is the project's loading mechanism, not a fourth runtime contract. `"use client"` is an App Router directive and is not a runtime boundary in this Pages Router project; do not use it.

### Type-only

Types are erased at compile time and have no runtime contract. Rendering code may import types from Node-only modules with type-only imports, but must not import their runtime values.

## First paint and browser APIs

Effects run after hydration. Using `useEffect` to read browser state and then change initial layout, size or theme renders a first frame from the server value and then changes it, causing layout shift or a flash.

Prefer, in order:

- CSS media queries, container queries and CSS variables for responsive layout and initial visual state;
- an inline script or `next/script` (`beforeInteractive`) in the document head to set theme attributes before first paint;
- a Browser-only component with a stable placeholder that reserves the final space; the placeholder is an intentional loading state, not a late correction of incorrect server markup.

`useLayoutEffect` does not remove the server-to-client mismatch. Keep effect bodies scoped to component-owned behavior (listeners, third-party scripts, analytics) and clean them up; avoid global `document` mutations that affect other components.

## Directory organization

Directories are grouped primarily by feature kinship; runtime is a property of modules, not an exclusive property of a directory. Within large or clearly separated areas, keep runtime contracts clear. Mixed directories are allowed when their files are tightly coupled.

| Path | Runtime contract |
| --- | --- |
| `scripts/` | Node-only |
| `src/core/indexing/`, `src/core/parsing/` | Node-only |
| `src/core/page-template/` | Mixed by kinship: `*-static.ts` Node-only, `*-page.tsx` Isomorphic, `*-type.ts` Type-only |
| `src/core/types/`, `types.ts` files | Type-only |
| `src/pages/**` | Mixed by Next.js convention: `getStaticPaths` / `getStaticProps` Node-only, page components and `_app.tsx` Isomorphic, `_document.tsx` Node-only |
| `src/components-parsing/` | Isomorphic |
| `src/layouts/`, `src/hooks/` | Isomorphic |
| `src/utils/`, `src/grammars/` | Isomorphic |
| `src/components/` most directories | Isomorphic |
| `src/components/CodeBlock/`, `ExcalidrawScene/`, `JXGBoard/`, `antd/` | Mixed by kinship: Isomorphic wrapper next to `clientComponent/` Browser-only implementation |
| `src/components/*/clientComponent/` | Browser-only |
| `src/styles/` | Stylesheets; not a JavaScript runtime contract |

Browser-only implementations are loaded through their adjacent wrapper, for example `CodeBlock/index.tsx` dynamically imports `CodeBlock/clientComponent/CodeBlockImpl.tsx`, and `antd/Anchor.tsx` dynamically imports `antd/clientComponent/Anchor.tsx`.

## Testing

The Jest environment follows the code under test, not the whole repository:

- Node-only and Isomorphic logic or server-render tests use Jest's `node` environment, which is the default in `jest.config.js`.
- Tests that genuinely need DOM events or hydration opt in per file with `/** @jest-environment jsdom */` (or a future separate Jest project). jsdom is neither Node.js nor a real browser; polyfill or mock its missing web APIs in the test, not in production code.
- Tests that depend on canvas, WebGL, real WASM or other real browser behavior use a real browser such as Playwright rather than jsdom.
