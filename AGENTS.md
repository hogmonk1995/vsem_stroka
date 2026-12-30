# AGENTS.md

pnpm workspace monorepo, ESM-only TypeScript, Node >=20, pnpm@10.9.0. Spec docs (in Chinese) at repo root: `00-项目总览.md` / `01-需求规格.md` / `02-架构设计.md` — `00` is authoritative (its 决策记录 table wins conflicts); implementation must not deviate from them.

## Packages

- `terminal/core` → `@hmnk/core`: Vue custom renderer, CellBuffer/double buffering, EventBus, ScreenCoordinator, test renderer (`src/testing/renderToString.ts`)
- `terminal/readline` → `@hmnk/readline`: imperative line editor (history, completion, ghost suggestions)
- `terminal/components` → `@hmnk/components`: prompt components (Select/MultiSelect/Confirm/Input/…)
- `terminal/demo` → `@hmnk/demo` (private): terminal demo app
- `vue` → `vsemstroka-vue`: browser plugin; bundles all `@hmnk/*` packages via tsdown `noExternal`

Dependency direction: `components → readline → core`; `vue` depends on all three.

## Commands

```bash
pnpm test                                   # all vitest suites, from root
pnpm exec vitest run <file-or-name-filter>  # single test file (verified)
pnpm typecheck                              # recursive tsc --noEmit
pnpm --filter <pkg-name> build              # per-package build (tsdown, ESM + d.ts)
pnpm build:demo                             # @hmnk/demo build
pnpm build:vue                              # vsemstroka-vue build (runs build:wasm first)
pnpm demo                                   # run terminal demo (tsx)
pnpm preview:vue                            # vite dev server for browser demo, 127.0.0.1:5178
```

- No lint, CI, or formatter config exists — don't guess `pnpm lint`.
- Root `pnpm build` is broken (references `../../node_modules/tsdown` and a root `src/` that don't exist); use `--filter` or the `build:*` scripts.
- Tests and typecheck run against `src/` via aliases — no build needed first. `dist/` is gitignored.

## Gotchas

- Workspace package aliases are duplicated in 4 places and must stay in sync when adding a package or export: `tsconfig.base.json` (`paths`), root `vitest.config.ts`, root `vite.config.ts`, `vue/tsdown.config.ts`.
- Vue DOM tests need `// @vitest-environment happy-dom` at the top of the file (root vitest default environment is `node`).
- WASM core: edit `vue/wasm/assembly/*.ts` (AssemblyScript), then `pnpm --filter vsemstroka-vue build:wasm` regenerates `vue/src/wasm/vsemstroka-core.wasm` and the generated `kernelBinary.ts` (base64-embedded, marked "do not edit" — regenerate, never hand-edit).
- Browser builds stub Node builtins: `node:fs/promises` and `node:path` alias to `vue/src/nodeFsStub.ts` (in root `vite.config.ts` and `vue/tsdown.config.ts`).
- Strict TS everywhere: `verbatimModuleSyntax` + `isolatedModules` + `noUncheckedIndexedAccess` (see `tsconfig.base.json`) — use `import type` and guard indexed access.
- `.npmrc` pins the registry to npmmirror.com.

## Architecture essentials

- Core concept is **screen partitioning**: a committed output area (rendered by the Vue renderer) plus the current input line (imperatively managed by readline); only one "line owner" at a time.
- `EventBus` is dual-channel: a **single-consumer command queue** for keypresses (consumer is readline, or the one active prompt — never run two prompts concurrently, e.g. no `Promise.all` over prompts), and a separate **broadcast** channel (`api.publish`/`api.subscribe`) that bypasses the queue. Server/websocket pushes must use the broadcast channel or active prompts silently swallow them.
- Deep dive: `vue/README.md` section 「底层机制」 explains the render pipeline, prompt reentrancy, and history persistence.
