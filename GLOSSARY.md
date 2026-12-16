# Blog runtime vocabulary

This glossary defines the canonical runtime terms for this repository. It defines concepts, not rules; the design explanation lives in `src/docs/README.md`.

## Runtime contracts

**Node-only**:
Code that executes only on the Node.js side of the build and is never loaded by the browser.
_Avoid_: Static runtime, server-only, build runtime

**Browser-only**:
Code that cannot be loaded in the Node.js pre-render environment because evaluating it fails on an API that exists only in a browser. It executes only in the browser.
_Avoid_: Client-only, dynamic, SSR-false code

**Isomorphic**:
Code that must execute both during Node.js pre-rendering and during browser hydration.
_Avoid_: Node-And-Browser, Rendering runtime, universal, shared runtime

**Type-only**:
TypeScript declarations that have no runtime execution.
_Avoid_: shared runtime
