# 错误笔记

构建或 CI 失败时，先按报错关键词定位到对应条目。

| 报错关键词 | 条目 |
| --- | --- |
| `Could not parse expression with acorn`、`Unexpected character '∈'`、`[next-mdx-remote] error compiling MDX` | [MDX 编译失败：`Could not parse expression with acorn`](#mdx-编译失败could-not-parse-expression-with-acorn) |
| `mermaid.json`、`is not valid JSON`、`tsx` prebuild 失败 | [构建失败：`mermaid.json` 被当成 JSON 解析，但内容是 JS](#构建失败mermaidjson-被当成-json-解析但内容是-js) |
| `ERR_PACKAGE_PATH_NOT_EXPORTED`、`estree-walker` | [同一条 tsx prebuild 条目](#构建失败mermaidjson-被当成-json-解析但内容是-js) |
| `Response is not defined`、`jest-environment-jsdom`、`yarn test-ci` 失败 | [单元测试失败：`Response is not defined`](#单元测试失败response-is-not-defined) |
| `Failed to load SWC binary`、`esbuild ... another platform` | [Node 与原生依赖架构不一致（SWC / esbuild）](#本地测试构建失败node-与原生依赖架构不一致swc--esbuild) |

## MDX 编译失败：`Could not parse expression with acorn`

### 现象（Symptoms）

- 执行 `yarn build`（或缓存初始化脚本 `scripts/init-cache.ts`）时失败。
- 终端输出中出现：
  - `[next-mdx-remote] error compiling MDX`
  - `Could not parse expression with acorn`
  - `More information: https://mdxjs.com/docs/troubleshooting-mdx`
- 失败文件示例：`public/content/learn_from_ai/2026-01-01-变分法入门与拉格朗日力学衔接.md`
- 特点：错误信息没有给出明确的行列号（被包装/格式化后丢失了底层位置信息），导致“看上去像内容随机坏掉”。

### 根因（Root Cause）

这次问题的本质不是某一条 LaTeX 公式写错，而是 **MDX 解析器把正文中的 `{...}` 当成了 MDX 表达式**，并交给 `acorn` 当 JavaScript 解析；当花括号内部包含 **非 JS 合法字符**（例如 `∈`）就会报：

- `Could not parse expression with acorn`
- `Unexpected character '∈'`

触发点示例（正文里出现 `max_{x∈[a,b]}` 这类写法时，`{x∈[a,b]}` 会被误当成 MDX 表达式）：

- `‖δy‖∞ = max_{x∈[a,b]} |δy(x)| 很小。`

更关键的“为什么现在才炸”：项目里使用 `next-mdx-remote/serialize` 编译内容时，**如果传入的是纯字符串**，它会创建一个没有 `.path` 的 `VFile`。在这种情况下，MDX 的解析路径会让 `{...}` 更容易按“MDX 表达式”处理，从而触发上述 acorn 错误。

换句话说：

- **传字符串给 `serialize()`（vfile.path 为空）** → 更容易触发表达式解析 → 文章里出现 `{x∈[a,b]}` 这类内容就会炸。
- **传带 `path` 的 `VFile` 给 `serialize()`** → 解析行为稳定 → 同样内容不炸。

### 如何排查与定位（How to Debug）

#### 1) 先拿到“真实报错位置”

因为 `next-mdx-remote` 会包装错误，默认输出可能没有行列号。可以用 `@mdx-js/mdx` 直接编译以获取底层错误对象（包含 `line/column`、`source` 等字段），并确认是否来自：

- `source: micromark-extension-mdx-expression`
- `ruleId: acorn`

在本次排查中，最终拿到了明确位置：

- `line: 210, column: 71`
- `cause.message: Unexpected character '∈'`

然后回到原文对应行附近检查 `{...}` 内容。

#### 2) 做“对照实验”验证是 path 缺失导致的

同一份内容分别用两种输入方式编译：

- `compile(string)` / `serialize(string)`：没有 `vfile.path`（更可能失败）
- `compile(VFile{path})` / `serialize(VFile{path})`：有 `vfile.path`（通过）

只要出现“无 path 失败，有 path 成功”，就基本可以确定：问题不是文章本身的 Markdown 结构，而是解析模式差异导致 `{...}` 被当成表达式。

#### 3) 不要误判为某个 remark/rehype 插件

本次最终定位到的“触发源”是 **MDX 内建的表达式扩展**（`micromark-extension-mdx-expression`），并非 `remark-gfm`/`remark-math`/`rehype-katex` 等插件自身“写坏了 AST”。

插件真正的影响点在于：项目在某些路径上把内容喂给编译器时，没有携带正确的 `vfile.path`，间接触发了 MDX 的表达式解析。

### 如何解决（Fix）

#### 方案 A：工程侧修复（推荐）

核心原则：**编译时必须给 `VFile` 设置正确的源文件路径**，并且保持项目内 `pagePath`/`filePath` 语义一致。

落地做法：

1. `parseMdx()` 的入参中同时传入：
   - `pagePath`：站点路由路径（保持原语义，不做“文件路径滥用”）
   - `filePath`：内容源文件路径（用于设置 `vfile.path`）
2. 在 `parseMdx()` 内部使用：
   - `new VFile({ value: content, path: props.filePath })`
   - 再传入 `serialize(vfile, { mdxOptions })`
3. 调用 `parseMdx()` 的位置（SSG / meta 收集阶段）同时补齐 `pagePath` 与 `filePath`。

结果：不修改文章内容也能稳定通过构建，且 `pagePath`/`filePath` 语义保持统一。

#### 方案 B：内容侧修复（可选兜底）

如果希望内容对“更严格的 MDX 解析”也安全，可以避免在普通文本中出现形如 `_{...}` 这种带花括号的写法，改为数学环境并用 LaTeX 命令，例如：

- 把 `max_{x∈[a,b]}` 放到 `$...$` 中，并写成 `\max_{x \in [a,b]}`

或用其它不含 `{...}` 的表达方式。

### 结论（Takeaway）

- `Could not parse expression with acorn` 很多时候不是“代码块”问题，而是 **MDX 把 `{...}` 当表达式解析**。
- 如果项目里对 Markdown/MDX 混用，务必保证编译阶段传入 `VFile` 时带上正确的 `path`，否则解析行为可能随输入形态改变，从而出现“同一篇文章在不同阶段/不同脚本里表现不一致”的诡异 bug。

### 附：排查脚本（已删除，仅保留备忘）

当你遇到同类问题，且终端只给出 `Could not parse expression with acorn` 而没有行列号时，可以用下面脚本做三件事：

1. 逐个启用 `remarkPlugins` / `rehypePlugins`，排除“某个插件导致的 AST 产出非法”。
2. 对比 `compile(string)` vs `compile(vfile with path)`，验证是否是 `vfile.path` 缺失导致解析模式变化。
3. 对比 `serialize(string)` vs `serialize(VFile{path})`，复现 `next-mdx-remote` 包装后的行为差异。

运行方式：

- `yarn tsx -C import scripts/debug-mdx-error.ts`

脚本内容（原文件：`scripts/debug-mdx-error.ts`）：

```ts
import { readFile } from "node:fs/promises";
import util from "node:util";
import { compile } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkUnwrapImages from "remark-unwrap-images";
import matter from "gray-matter";

import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeKatex from "rehype-katex";
import rehypePrettyCode from "rehype-pretty-code";
import rehypeSlug from "rehype-slug";
import { createHighlighter } from "shiki";
import { langAlias, langs } from "@/grammars";
import { removeImportsExportsPlugin } from "../node_modules/next-mdx-remote/dist/plugins/remove-imports-exports.js";
import { parseMdx } from "@/core/parsing/rendering-parse";
import { serialize } from "next-mdx-remote/serialize";
import { VFile } from "vfile";

import { remarkObsidianCallout } from "@/core/parsing/complex-plugins/obsidian-callout/remark-obsidian-callout";
import remarkObsidianHighlight from "@/core/parsing/complex-plugins/obsidian-highlight/remark-obsidian-highlight";
import remarkObsidianRich from "@/core/parsing/complex-plugins/obsidian-rich/remark-obsidian-rich";
import remarkObsidianWikilink from "@/core/parsing/complex-plugins/obsidian-wikilink/remark-obsidian-wikilink";
import { remarkObsidianTag } from "@/core/parsing/complex-plugins/obsidian-tag/remark-obsidian-tag";
import {
  remarkCodeBlockEscape,
  RemarkCodeBlockEscapeOptions,
} from "@/core/parsing/complex-plugins/code-block-escape/remark-code-block-escape";
import {
  rehypeHeadingAnchorCollection,
  RehypeSectionAnchorCollectionOptions,
} from "@/core/parsing/rehype-plugins/rehype-heading-anchor-collection";

async function main() {
  const mdPath =
    "public/content/learn_from_ai/2026-01-01-变分法入门与拉格朗日力学衔接.md";
  const rawFile = await readFile(mdPath, "utf8");
  const content = rawFile;

  const dumpError = (err: unknown) => {
    console.error("MDX compile FAILED. Full error dump:");
    console.error(util.inspect(err, { depth: null, showHidden: true }));

    const e = err as any;
    try {
      console.error("own props:", Object.getOwnPropertyNames(e));
    } catch {}
    for (const k of [
      "name",
      "message",
      "reason",
      "stack",
      "cause",
      "position",
      "loc",
      "line",
      "column",
      "place",
      "file",
      "source",
    ]) {
      if (e?.[k] !== undefined) {
        console.error(`${k}:`, e[k]);
      }
    }
  };

  const remarkPluginsToTest: Array<{ name: string; plugin: any; options?: any }> =
    [
      { name: "remark-gfm", plugin: remarkGfm },
      { name: "remark-math", plugin: remarkMath },
      { name: "remark-obsidian-callout", plugin: remarkObsidianCallout },
      {
        name: "remark-obsidian-rich",
        plugin: remarkObsidianRich,
        options: {
          matchers: [
            [
              (p: any) =>
                p.file.endsWith(".excalidraw") || p.file.endsWith(".excalidraw.md"),
              "ObsidianRichExcalidraw",
            ],
          ],
          isMetaPhase: true,
          collectRefAliases: () => {},
        },
      },
      {
        name: "remark-obsidian-wikilink",
        plugin: remarkObsidianWikilink,
        options: {
          isMetaPhase: true,
          collectRefAliases: () => {},
        },
      },
      {
        name: "remark-obsidian-tag",
        plugin: remarkObsidianTag,
        options: {
          isMetaPhase: true,
          firstTagParagraph: true,
          collectMdxTags: () => {},
        },
      },
      { name: "remark-obsidian-highlight", plugin: remarkObsidianHighlight },
      {
        name: "remark-code-block-escape",
        plugin: remarkCodeBlockEscape,
        options: {
          escapes: [
            ["mermaid", "CodeBlockMermaid"],
            ["jessiecode", "CodeBlockJessieCode"],
          ],
        } as RemarkCodeBlockEscapeOptions,
      },
      { name: "remark-unwrap-images", plugin: remarkUnwrapImages },
      { name: "next-mdx-remote:remove-imports-exports", plugin: removeImportsExportsPlugin },
    ];

  // Incrementally add plugins to find the first one that triggers the acorn error.
  const active: any[] = [];
  for (const item of remarkPluginsToTest) {
    active.push(item.options ? [item.plugin, item.options] : item.plugin);
    try {
      await compile(
        { value: content, path: mdPath },
        {
          development: true,
          remarkPlugins: active,
        }
      );
      console.log(`OK with ${item.name}`);
    } catch (err) {
      console.error(`FAILED after enabling ${item.name}`);
      dumpError(err);
      return;
    }
  }

  console.log("All tested remark plugins OK");

  const rehypePluginsToTest: Array<{ name: string; plugin: any; options?: any }> =
    [
      { name: "rehype-slug", plugin: rehypeSlug },
      {
        name: "rehype-autolink-headings",
        plugin: rehypeAutolinkHeadings,
        options: { behavior: "prepend" },
      },
      {
        name: "rehype-heading-anchor-collection",
        plugin: rehypeHeadingAnchorCollection,
        options: {
          collectResult: () => {},
        } as RehypeSectionAnchorCollectionOptions,
      },
      {
        name: "rehype-katex",
        plugin: rehypeKatex,
        options: { strict: false },
      },
      {
        name: "rehype-pretty-code",
        plugin: rehypePrettyCode,
        options: {
          theme: "plastic",
          keepBackground: false,
          defaultLang: "plaintext",
          onVisitLine: (node: any) => {
            if (node.children.length === 0) {
              node.children = [{ type: "text", value: " " }];
            }
          },
          onVisitHighlightedLine: (_node: any) => {},
          onVisitHighlightedWord: (node: any, _id: string | undefined) => {
            node.properties.className = ["word"];
          },
          getHighlighter: (options: any) =>
            createHighlighter({
              ...options,
              langs: [...options.langs, ...langs],
              langAlias: {
                ...options.langAlias,
                ...langAlias,
              },
            }),
        },
      },
    ];

  const activeRehype: any[] = [];
  for (const item of rehypePluginsToTest) {
    activeRehype.push(item.options ? [item.plugin, item.options] : item.plugin);
    try {
      await compile(
        { value: content, path: mdPath },
        {
          development: true,
          remarkPlugins: active,
          rehypePlugins: activeRehype,
        }
      );
      console.log(`OK with ${item.name}`);
    } catch (err) {
      console.error(`FAILED after enabling ${item.name}`);
      dumpError(err);
      return;
    }
  }

  console.log("All tested rehype plugins OK");

  // Finally, mimic next-mdx-remote compile options as closely as possible.
  try {
    await compile(
      { value: content, path: mdPath },
      {
        development: false,
        outputFormat: "function-body",
        providerImportSource: "@mdx-js/react",
        remarkPlugins: active,
        rehypePlugins: activeRehype,
      } as any
    );
    console.log("OK with next-mdx-remote-like compile options (function-body)");
  } catch (err) {
    console.error("FAILED with next-mdx-remote-like compile options (function-body)");
    dumpError(err);
    return;
  }

  // Identify which plugin *requires vfile.path* by forcing next-mdx-remote to
  // compile from a plain string (no VFile.path).
  console.log("\n--- detecting plugin that fails without vfile.path ---");
  const strippedForSerialize = matter(rawFile).content;

  // Prove whether @mdx-js/mdx itself behaves differently when `path` is missing.
  try {
    await compile(strippedForSerialize, {
      development: true,
      outputFormat: "function-body",
      providerImportSource: "@mdx-js/react",
      remarkPlugins: [remarkGfm, remarkMath],
    } as any);
    console.log("compile(string) OK (no path)");
  } catch (err) {
    console.error("compile(string) FAILED (no path)");
    dumpError(err);
  }

  try {
    await compile(
      { value: strippedForSerialize, path: mdPath },
      {
        development: true,
        outputFormat: "function-body",
        providerImportSource: "@mdx-js/react",
        remarkPlugins: [remarkGfm, remarkMath],
      } as any
    );
    console.log("compile(vfile with path) OK");
  } catch (err) {
    console.error("compile(vfile with path) FAILED");
    dumpError(err);
  }

  // Use the same baseline remark plugins as the real pipeline. Without remark-math,
  // `{}` inside `$...$` may be interpreted as MDX expressions.
  const baseRemarkForSerialize: any[] = [
    remarkPluginsToTest[0].plugin, // remark-gfm
    remarkPluginsToTest[1].plugin, // remark-math
  ];

  // 1) Sanity check: baseline should compile even without vfile.path.
  try {
    await serialize(strippedForSerialize, {
      mdxOptions: {
        remarkPlugins: baseRemarkForSerialize,
        rehypePlugins: activeRehype,
      },
    });
    console.log("serialize(string) OK with baseline remark plugins (gfm+math)");
  } catch (err) {
    console.error("serialize(string) FAILED with baseline remark plugins (gfm+math)");
    dumpError(err);
  }

  // 2) Incrementally add the remaining remark plugins while keeping rehype fixed.
  const activeForSerialize: any[] = [...baseRemarkForSerialize];
  for (const item of remarkPluginsToTest.slice(2)) {
    activeForSerialize.push(
      item.options ? [item.plugin, item.options] : item.plugin
    );
    try {
      await serialize(strippedForSerialize, {
        mdxOptions: {
          remarkPlugins: activeForSerialize,
          rehypePlugins: activeRehype,
        },
      });
      console.log(`serialize(string) OK with + ${item.name}`);
    } catch (err) {
      console.error(`serialize(string) FAILED after enabling ${item.name}`);
      dumpError(err);
      break;
    }
  }

  // Compare with the project's actual parseMdx() (next-mdx-remote/serialize wrapper).
  try {
    const stripped = matter(rawFile).content;
    await parseMdx(stripped, { pagePath: mdPath, filePath: mdPath, isMetaPhase: true });
    console.log("OK with project parseMdx() on gray-matter stripped content");
  } catch (err) {
    console.error("FAILED with project parseMdx() on gray-matter stripped content");
    dumpError(err);
  }

  // Try calling next-mdx-remote serialize with a VFile that has `.path`,
  // which some plugins depend on.
  try {
    const stripped = matter(rawFile).content;
    await serialize(new VFile({ value: stripped, path: mdPath }), {
      mdxOptions: {
        remarkPlugins: active,
        rehypePlugins: activeRehype,
      },
    });
    console.log("OK with next-mdx-remote serialize(VFile{path})");
  } catch (err) {
    console.error("FAILED with next-mdx-remote serialize(VFile{path})");
    dumpError(err);
  }
}

main().catch((e) => {
  console.error("debug script failed:", e);
  process.exit(1);
});
```

## 构建失败：`mermaid.json` 被当成 JSON 解析，但内容是 JS

### 现象（Symptoms）

- `yarn build` 的 `prebuild` 阶段失败，命令是 `tsx -C import scripts/init-cache.ts`。
- 报错类似：

  ```text
  SyntaxError: /.../src/grammars/mermaid.json: Unexpected token 'v', "var displayName"... is not valid JSON
  ```

- 仓库里的 `src/grammars/mermaid.json` 实际是合法 JSON；错误里的 `var displayName="Mermaid"...` 是 esbuild 把 JSON 转成 ESM 后的 JS 输出。
- 另一种同源症状（旧 CJS 配置下运行 `tsx -C import scripts/init-cache.ts`）：

  ```text
  Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in .../node_modules/estree-walker/package.json
  ```

  报错来自 `tsx` 的模块解析，不是 `estree-walker` 包损坏；按下面的显式 ESM 方案统一模块类型。

### 根因（Root Cause）

- tsx 4.23.15 在 Node ≥ 22.22.3 上改用 Node 同步 `module.registerHooks`；Node 的 hook 在处理 CJS 内部的 `require()` 时错误地给出了 `import` condition（[nodejs/node#51327](https://github.com/nodejs/node/issues/51327)）。
- tsx 因此把 `require("./mermaid.json")` 误判成 ESM import，用 esbuild 把 JSON 转成 JS，再交给 Node 的 JSON loader 执行 `JSON.parse`，于是报错。
- 本地 Node 22.20.0 仍走旧的 async hook 路径，所以同一个 tsx 版本可能通过；CI 的 `node-version: 22` 浮动到 22.23.5 后暴露。
- 旧写法 `tsx -C import scripts/init-cache.ts` 依赖了不明确的模块类型：根包没有 `"type"`，tsx 按 CommonJS 兼容路径运行，再用 `-C import` 让 CJS `require()` 能命中 ESM-only 依赖。

### 如何解决（Fix）

项目统一为显式 ESM：

1. 根 `package.json` 增加 `"type": "module"`。
2. 根目录 4 个 CJS 配置同步迁移为 ESM：`jest.config.js`、`next.config.js`、`postcss.config.js`、`next-sitemap.config.js`。
3. `prebuild` 改回标准写法 `tsx scripts/init-cache.ts`，删除 `-C import`。

不要在 tsx prebuild 中重新引入 `-C import`，也不要用子目录 `package.json` 临时覆盖模块类型。

## 单元测试失败：`Response is not defined`

### 现象（Symptoms）

- `yarn test-ci` 中 `remark-obsidian-wikilink`、`remark-obsidian-rich` 等测试失败。
- 报错为：

  ```text
  Failed to render abstract ... [next-mdx-remote] error compiling MDX:
  Response is not defined
  ```

- `yarn build` 通过，只有单元测试失败。

### 根因（Root Cause）

- `react-shiki` 升级后连带升级 `shiki`，其中 `@shikijs/engine-oniguruma@4.6.1` 的 `wasm-inlined.mjs` 在模块顶层用 `new Response(new Blob([binary]).stream().pipeThrough(new DecompressionStream("gzip"))).bytes()` 包装内嵌的 Oniguruma Wasm。
- Jest 默认的 `jest-environment-jsdom` 用 jsdom 的 `window` 替换测试全局对象，缺少 `Response`、`DecompressionStream`、`TextEncoder`，且 jsdom 的 `Blob` 没有 `.stream()`；模块一 import 就抛出异常。
- 这些测试调用 `loadCache()` → `parseMdx()` → Shiki，测的是 Node 侧构建/预渲染代码，并不是浏览器代码。Node 22 的构建进程和现代浏览器都有这些 Web API，所以构建和实际页面没有这个问题。

### 如何解决（Fix）

- Jest 默认 `testEnvironment` 使用 `node`，覆盖 Node-only 与 Isomorphic 的纯逻辑/服务端渲染测试；
- 真正需要 DOM 的测试在文件顶部显式写 `/** @jest-environment jsdom */`，缺失的 Web API 在测试侧显式 polyfill 或 mock；
- 依赖 canvas / WebGL / 真实 WASM 等行为的 Browser-only 代码用真实浏览器测试（如 Playwright），不要用 jsdom 模拟。

不要在 Isomorphic 或 Node-only 代码里为了 jsdom 加 `Response` 等运行时判断；先确认被测代码的 runtime contract，再选择测试环境。

## 本地测试/构建失败：Node 与原生依赖架构不一致（SWC / esbuild）

### 现象（Symptoms）

- Apple Silicon 上 shell/Node 跑在 Rosetta 下时可能出现：`uname -m` 是 `x86_64`、`node -p process.arch` 是 `x64`，但 `node_modules` 里的原生二进制是按 arm64 安装的。
- 运行 Jest 时：

  ```text
  ⚠ Attempted to load @next/swc-darwin-x64, but it was not installed
  ⨯ Failed to load SWC binary for darwin/x64, see more info here: https://nextjs.org/docs/messages/failed-loading-swc
  ```

- 运行 `tsx` 时 esbuild 报：

  ```text
  You installed esbuild for another platform than the one you're currently using.
  ...
  at generateBinPath (.../node_modules/esbuild/lib/main.js:...)
  ```

- 本地检查：`node_modules/@next/swc-darwin-arm64` 存在，但 `node_modules/@next/swc-darwin-x64` 不存在。

### 根因（Root Cause）

- 当前 Node 进程的架构和安装 `node_modules` 时的架构不一致（常见于一个进程在 Rosetta 内、另一个在 Rosetta 外）。Next/SWC 和 esbuild 因此都找不到与当前进程匹配的原生二进制。
- 这不是依赖版本或源码问题，重装依赖也要保证安装和运行用的 Node 架构一致。

### 如何解决（Fix）

1. 对齐架构：确认 `node -p process.arch` 与 `ls node_modules/@next` 中实际的 `swc-darwin-*` 一致。
2. 用与依赖相同的架构运行命令。本次在依赖为 arm64 时用：

   ```sh
   arch -arm64 /usr/local/bin/node --experimental-vm-modules node_modules/jest/bin/jest.js <test>
   arch -arm64 /usr/local/bin/node node_modules/next/dist/bin/next build
   ```

3. 或者用当前运行的 Node 架构重新安装依赖，例如 `rm -rf node_modules && yarn install`。

`arch -arm64` 后的 Node 路径按本机实际位置调整。
