# Changelog

All notable changes to sibujs-cli will be documented in this file.

This project follows [Semantic Versioning](https://semver.org/).

---

## [1.9.0] - 2026-12-16

### Fixed: new projects register `sibuVitePlugin()`, so dev warnings show

The `vite.config.ts` that `sibujs create` writes for the default, `--tailwind`,
`--router` and `--ui` projects had no SibuJS plugin. `__SIBU_DEV__` was never
defined in the browser, so every SibuJS development warning (a lone class-like
string rendered as text, for example) was silently off in `sibujs dev`. Every
generated config now imports `sibuVitePlugin` from `sibujs/build` and registers
it, as the `--prerender` and `--ssr` configs already did.

What you might notice in a new project: development warnings in the browser
console during `sibujs dev`; in `sibujs build`, the warnings are removed, `html`
tagged templates are compiled at build time and sibujs factory calls are
marked pure for tree-shaking. Existing projects are not changed: add
`import { sibuVitePlugin } from "sibujs/build"` and `sibuVitePlugin()` to
`plugins` to get the same.

### Fixed: the generated `tsconfig.json` includes the ES2022 library

The template's `"lib": ["ES2020", "DOM", "DOM.Iterable"]` lacked the types for
`Object.hasOwn` and the `Error` `cause` option, which the SibuJS runtime uses.
It is now `"lib": ["ES2022", "DOM", "DOM.Iterable"]`. `"target"` stays
`"ES2020"`: newer syntax targets such as class static blocks need Safari 16.4,
above the SibuJS browser floor of Chrome/Edge 93, Firefox 92 and Safari 15.4.

### Added: `--mode`, `--config` and `--` arguments for `dev`, `build` and `preview`

`sibujs dev`, `sibujs build` and `sibujs preview` accept `-m, --mode <mode>`
and `-c, --config <file>` and forward them to Vite, so a package with several
Vite apps can run each one (`sibujs build --config vite.admin.config.ts`).
Everything after `--` is passed to Vite verbatim (`sibujs dev -- --strictPort`),
before the flags sibujs adds, so a positional among them (a root such as
`apps/admin`) is never read as the value of a bare `--host` or `--ssr`. With
`--` arguments, `sibujs dev` names Vite's `dev` command (`sibujs dev -- build`
runs `vite dev build`), so a root named `build` or `preview` is never run as
that Vite command. With `--ssr <entry>`, an `--outDir` after `--` replaces
`dist-server/`. Each value stays one argument and no shell is involved.
`--mode` and `--config` are passed as typed (`--mode 010` stays `010`); a value
that is empty or starts with `-`, or either flag given twice, exits with code 1
before Vite starts, as does a `--host` or `--ssr` value that starts with `-`
(`--host=--` would make Vite drop every flag after it). So does a flag sibujs passes to Vite (`--mode`, `--config`,
`--port`, `--host`, `--ssr`) that the `--` arguments set again, in any spelling
(`sibujs build --mode staging -- -m=production`), since Vite would silently
keep one of the two values, and a second `--` among the `--` arguments, after
which Vite would drop the flags sibujs adds. `sibujs prerender` gains `-m, --mode <mode>`, the mode the
Vite config is resolved in: as with `vite build --mode`, it wins over a `mode`
set in the Vite config, which wins over the `production` default. It also
gains `-c` as a short form of its existing `--config`, and exits with code 1
when given `--` arguments, which it cannot use. Commands run without these
flags pass Vite exactly the same arguments as before.

---

## [1.8.3] - 2026-12-04

### Changed: new projects start on sibujs 5.0.3

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^5.0.3` and `sibujs-cli ^1.8.3`, and `--ui` adds `sibujs-ui ^1.11.3`.
The templates are otherwise unchanged.

### Changed: `sibujs analyze` sizes re-measured on sibujs 5.0.3

- The base every app pays (core plus rendering) is now 17.2 KB min+gzip. It was
  17.1 KB on 5.0.2.
- The entry-point rows (charged for `import * as` imports) are re-measured. The
  largest changes are `sibujs/extras`, from 77.5 KB to 78.4 KB, and
  `sibujs/plugins`, from 47.7 KB to 48.3 KB. The root package is 36.3 KB, and
  `sibujs-ui` is unchanged at 137.4 KB.
- The per-feature cost for named imports is unchanged.

---

## [1.8.2] - 2026-12-03

### Changed: new projects start on sibujs 5.0.2

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^5.0.2` and `sibujs-cli ^1.8.2`, and `--ui` adds `sibujs-ui ^1.11.2`.
The templates are otherwise unchanged.

### Changed: `sibujs analyze` sizes re-measured on sibujs 5.0.2

- The base every app pays (core plus rendering) is now 17.1 KB min+gzip. It was
  16.8 KB on 5.0.0.
- The entry-point rows (charged for `import * as` imports) are re-measured. The
  largest changes are `sibujs/plugins`, from 45.2 KB to 47.7 KB, and
  `sibujs-ui`, from 132.6 KB (1.11.0) to 137.4 KB (1.11.2).
- The per-feature cost for named imports is unchanged.

---

## [1.8.1] - 2026-12-01

### Changed: new projects start on sibujs 5.0.1

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^5.0.1` and `sibujs-cli ^1.8.1`, and `--ui` adds `sibujs-ui ^1.11.1`.
The templates are otherwise unchanged. The `sibujs analyze` sizes still hold:
the 5.0.1 bundles measure the same as 5.0.0.

---

## [1.8.0] - 2026-12-01

### Changed: new projects start on sibujs 5.0

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^5.0.0` and `sibujs-cli ^1.8.0`, and `--ui` adds `sibujs-ui ^1.11.0`.
The templates use no API that sibujs 5.0 moved or removed, so they are
otherwise unchanged. Existing projects are unaffected; see the sibujs
migration guide (`docs/migration-4-to-5.md` in the sibujs package) before
upgrading one.

### Changed: `sibujs analyze` sizes re-measured on sibujs 5.0

- The base every app pays (core plus rendering) is now 16.8 KB min+gzip,
  measured as the default scaffold bundled on sibujs 5.0.0. It was 35.0 KB,
  calibrated on 4.14.0, so estimates for current projects came out about
  twice too high.
- The entry-point rows (charged for `import * as` imports) are re-measured,
  and the `sibujs/ui` row is gone with the entry itself. `sibujs/widgets`
  dropped from 8.9 KB to 1.9 KB.
- The per-feature cost for named imports from sub-entries and sibujs-ui is
  unchanged, so totals for apps that use the router or sibujs-ui heavily stay
  a floor rather than an exact figure.

---

## [1.7.4] — 2026-11-30

### Changed — new projects start on sibujs 4.15.6

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^4.15.6` and `sibujs-cli ^1.7.4`, and `--ui` adds `sibujs-ui ^1.10.4`.
Existing projects are unaffected.

---

## [1.7.3] — 2026-11-29

### Changed — new projects start on sibujs 4.15.5

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^4.15.5` and `sibujs-cli ^1.7.3`, and `--ui` adds `sibujs-ui ^1.10.3`.
Existing projects are unaffected.

---

## [1.7.2] — 2026-11-28

### Changed — new projects start on sibujs 4.15.4

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^4.15.4` and `sibujs-cli ^1.7.2`, and `--ui` adds `sibujs-ui ^1.10.2`.
Existing projects are unaffected.

---

## [1.7.1] — 2026-11-19

### Changed — new projects start on sibujs 4.15.3

`sibujs create` scaffolds every template (default, `--prerender`, `--ssr`) with
`sibujs ^4.15.3` and `sibujs-cli ^1.7.1`, and `--ui` adds `sibujs-ui ^1.10.1`.
Existing projects are unaffected.

---

## [1.7.0] — 2026-10-30

### Upgrade notes

- Additive. Existing flags and templates are unchanged; projects created with
  the new flags depend on `sibujs` `^4.14.1`.

### Added — `sibujs create --prerender` and `--ssr`

`--prerender` (implies `--router`) scaffolds a pre-rendered app: the route
table in `src/routes.ts` with per-route `head`, `render: "client"` pages,
`getStaticPaths` and a 404 route; a server entry; a page whose data comes from
`fetch()` through `query()`; a `ClientOnly` canvas; and a Vite config whose
`vite build` writes one HTML file per page plus `404.html`, `200.html`,
`sitemap.xml` and `robots.txt`. The browser adopts the pre-rendered markup.

`--ssr` adds `server.mjs`, which serves the static assets and renders pages per
request with `createRenderHandler` (status codes, redirects, a page cache
invalidated by `POST /__invalidate`), plus the scripts to build and start it.

### Added — `sibujs prerender`

Renders the built app again with the project's own `sibuVitePlugin({ prerender })`
options, without rebuilding the bundle. `--routes /,/products/mug` refreshes
only those pages and leaves `sitemap.xml`, `robots.txt` and `404.html` as the
last full run wrote them.

### Changed — `sibujs build --ssr <entry>`

`--ssr` takes an optional server entry; with one, it is built into
`dist-server/`. A bare `--ssr` behaves as before.

### Changed — template dependencies and `sibujs analyze` sizes

- Every template now starts from `sibujs` `^4.14.1` (the default template was
  on `^4.10.0`) and, with `--ui`, `sibujs-ui` `^1.9.1` (was `^1.8.1`). All
  five flag combinations were certified against the published packages: they
  install, type-check, lint and build.
- `sibujs analyze` measures against `sibujs` 4.14.0 and `sibujs-ui` 1.9.1. The
  entry-point rows are re-measured (`sibujs/ssr` is 40.1 KB over the root, was
  10.5 KB; `sibujs/plugins` 40.5 KB, was 18.7 KB), and the base and per-import
  cost are recalibrated on the scaffolded apps: base 35.0 KB (was 25.9 KB),
  1.55 KB per named import from a sub-entry or `sibujs-ui` (was 1.35 KB). The
  estimate still runs slightly under a real build.

---

## [1.6.0] — 2026-09-28

### Changed — template dependencies

Projects scaffolded by `sibujs create` now start from:

- `sibujs` → `^4.10.0`, which keeps an outgoing route page on its own route
  and stops `query()` refetching when its key getter re-runs to the same key;
- `sibujs-ui` → `^1.8.1`;
- `sibujs-cli` → `^1.6.0`, so `sibujs lint` accepts directories (below);
- `vite` → `^8.3.1`, `typescript` → `~6.0.3`, and with `--tailwind`
  `tailwindcss` / `@tailwindcss/vite` → `^4.3.3`.

Every range stays within its current major.

### Fixed — `sibujs lint` accepts directories

Every explicit argument was read as a file, so `sibujs lint src tests scripts`
crashed with an uncaught `EISDIR`, and a mistyped path with `ENOENT`. Arguments
may now be files or directories:

- a directory is linted recursively (`.ts`, `.tsx`, `.js`, `.jsx`), skipping
  `node_modules` and `dist` at any depth, exactly like the default `src/` scan;
  a directory named explicitly is always read;
- several paths combine in the order given, and a file reached twice is linted
  once;
- a path that does not exist, a file of another type, or a file or directory
  that cannot be read (a permission error, say — including one met while
  recursing) is reported (`Path not found: …`, `Unsupported file type: …`,
  `Cannot read directory: …`) and fails the command — even with `--warn-only`
  — while the remaining paths are still linted. A failed run never ends with
  "No lint issues found".

`sibujs lint` with no arguments is unchanged. Files are now visited in sorted
order within each directory, so the report order no longer depends on the
filesystem.

### Fixed — the TypeScript compiler is resolved per project

The linter resolves TypeScript from the project being linted. The first
compiler found was cached for the whole process, so a second project linted in
the same process was parsed with the first project's TypeScript, and the
programmatic `lint(paths, { cwd })` resolved its paths against `cwd` but its
compiler against `process.cwd()`. The compiler is now resolved against the same
directory as the paths, and cached per project root.

## [1.5.1] — 2026-09-26

### Changed — template dependencies

- `sibujs-cli` → `^1.5.1` in the generated `devDependencies`, so scaffolded
  projects get the `init` fixes below.

### Fixed — `sibujs init` and spreads in the Vite config

A spread later in the exported config overrides explicit properties before it:
in `export default { plugins: [], ...base }` Vite reads `base.plugins`. `init`
still added `tailwindcss()` to the explicit array and reported success, and
trusted an existing `resolve.alias` or `vite-tsconfig-paths` call that a spread
could replace. Any spread, computed key or shorthand property in the config
object now leaves the file untouched and prints the lines to add, as documented.

### Fixed — renamed `fileURLToPath` imports

With `import { fileURLToPath as toPath } from "node:url"`, `init` skipped adding
its import but generated `fileURLToPath(…)`, an undefined identifier. The alias
now calls the existing local name (`toPath(…)`). A type-only import, or an
unrelated `fileURLToPath` already declared in the file, gets instructions
instead of a clashing import.

---

## [1.5.0] — 2026-09-13

Copy sibujs-ui components into a project as source code.

### Changed — template dependencies

- `sibujs-cli` → `^1.5.0` in the generated `devDependencies`, so scaffolded
  projects get `init`, `add` and `list`.

### Added — `sibujs init`

Prepares a project for copied components: writes `components.json`, sets up
Tailwind CSS 4 (dependencies and the `@tailwindcss/vite` plugin) when the
project does not have it, creates or detects the stylesheet and adds the style
`@import` lines, declares the `@/*` alias in tsconfig and in the Vite config,
and copies the `base` styles, `utils` (`cn()`) and the chosen theme. Config
files are edited only when the edit is unambiguous: the Vite config is read
structurally — only the object after the single `export default` is the
configuration, a plugin counts only when its imported binding is called in that
object's top-level `plugins` array, and comments or strings never count — and
only top-level keys of that object are changed; anything else gets the exact
lines to add. An explicit
`--registry` is recorded in `components.json` even when the file exists, and a
recorded registry survives `--force`. Flags: `--style`, `--css`, `--force`,
`--overwrite`, `--yes`, `--dry-run`, `--no-install`, `--registry`, `--cwd`.

### Added — `sibujs add <component...>`

Fetches components from the registry, resolves `registryDependencies`
recursively, rewrites registry imports to the project's aliases, writes the
files and installs missing npm packages with the project's package manager
(from `packageManager` or a lockfile, up to the repository root). Files that
exist and differ are never replaced silently: `--overwrite` replaces them, an
interactive terminal asks per file before anything is written, and anywhere
else they are kept and reported. Unknown names get "did you mean"
suggestions. `--path` (relative to `--cwd`) moves the ui import alias along
with the files, so components that import each other still resolve; the alias
comes only from a tsconfig `paths` wildcard, and a directory none covers is
refused. Flags: `--all`, `--overwrite`, `--yes`, `--path`, `--dry-run`,
`--no-install`, `--registry`, `--cwd`.

### Added — `sibujs list`

Lists registry items grouped as components, library, styles and themes, marks
the installed ones, and supports `--type` and `--json`.

### Added — `components.json` and its JSON Schema

Every key is optional: `style`, `tailwind` (`version`, `css`), `registry`,
`aliases` (`components`, `ui`, `utils`, `lib`) and `paths` (`ui`, `lib`,
`styles`). Directories are derived from the aliases through tsconfig `paths`.
The file is also readable by the `sibujs-ui` CLI. The schema ships as
`schema/components.json`.

### Added — registry sources

`--registry`, `SIBUJS_REGISTRY`, the `registry` key, or the official registry
at `https://unpkg.com/sibujs-ui@latest/dist/registry`. A source can be a local
directory, a base URL or a `{name}` URL template. Redirecting base URLs are
pinned to their target for the rest of the run; requests time out after 15
seconds and retry on network errors and 5xx. Item names, file paths, CSS
imports and dependency specs from the registry are validated before use, and
every write is checked to stay inside its configured directory. Package names
may not start with `-`, so no registry entry can pass an option to the package
manager; npm additionally receives the packages after `--`.

### Unchanged

`create`, `generate`, `dev`, `build`, `preview`, `lint` and `analyze` behave as
before.

---

## [1.4.3] — 2026-09-07

Keeps scaffolded projects on the current releases.

### Changed — template dependencies

- `sibujs` → `^4.4.0` (was `^4.3.0`)
- `sibujs-ui` → `^1.6.0` (was `^1.5.3`)
- `sibujs-cli` → `^1.4.3` in the generated `devDependencies`

The declared FLOOR moves to the versions the templates are actually tested
against. The Node floor is unchanged: sibujs 4.4.0 still requires `>=22.3.0`,
and Vite 8's `>=22.12.0` remains the binding constraint a generated project
declares.

Nothing in the scaffold's Tailwind setup changes. sibujs-ui 1.6.0 adds a
compiled stylesheet for CDN consumers; a bundler project keeps importing
`tailwindcss` and the theme files, which is what the generated CSS already
does.

### Changed — `analyze` size estimates re-measured

The table in `analyze` carried figures taken against sibujs 4.0.0 and
sibujs-ui 1.5.0, with a note to re-measure when the dependency graph moves —
which this bump does. Re-measured with the same method (esbuild bundle +
minify, gzip -9, marginal cost over the root package):

| module | was | now |
| --- | --- | --- |
| `sibujs` (root) | 26.0 KB | 25.9 KB |
| `sibujs/extras` | 54.8 KB | 54.6 KB |
| `sibujs/patterns` | 3.6 KB | 3.4 KB |
| `sibujs/ui` | 8.7 KB | 8.6 KB |
| `sibujs/devtools` | 6.6 KB | 6.7 KB |
| `sibujs/performance` | 3.4 KB | 3.3 KB |
| `sibujs-ui` | 126.5 KB | 130.3 KB |

Every other row re-measured identical. These are estimates the command prints,
so a stale table quietly misreports what an import costs.

---

## [1.4.2] — 2026-09-07

Keeps scaffolded projects on the current releases.

### Changed — template dependencies

- `sibujs` → `^4.3.0` (was `^4.0.1`)
- `sibujs-ui` → `^1.5.3` (was `^1.5.2`)
- `sibujs-cli` → `^1.4.2` in the generated `devDependencies`

The caret ranges already resolved to these versions, so a project scaffolded
yesterday installed the same packages. What moves is the declared FLOOR: a
generated `package.json` now states the version the templates are actually
tested against, instead of one that happens to still satisfy the range. The
tests that pin these values were updated with them, so the templates and their
assertions cannot drift apart silently.

`sibujs --version` was bumped in lockstep with `package.json`. Those drifted
apart once before — the package said 1.3.3 while the CLI printed 1.3.0 — and a
test has guarded the pair since.

No change to the Node floor: sibujs 4.3 still requires `>=22.3.0` and Vite 8
requires `^20.19.0 || >=22.12.0`, so the intersection a scaffolded project
declares remains `>=22.12.0`.

---

## [1.4.1] — 2026-09-01

Keeps scaffolded projects on the current releases.

### Changed — template dependencies

- `sibujs ^4.0.1` (was `^4.0.0`) and `sibujs-ui ^1.5.2` (was `^1.5.0`).

  Both were caret ranges, so a fresh `npm install` already resolved to these
  versions — what changes is the floor a generated `package.json` declares, and
  therefore the baseline `certify-templates.mjs` builds against. Verified before
  raising: 4.0.1 still requires Node `>= 22.3.0`, so the templates' `>= 22.12.0`
  floor is unchanged (Vite 8 remains the binding constraint), and sibujs-ui
  1.5.2 peers `sibujs >= 3.2.0 < 5.0.0`, which 4.0.1 satisfies.

- `sibujs-cli ^1.4.1` in the generated `devDependencies`, matching this release.

---

## [1.4.0] — 2026-08-29

Scaffolds SibuJS 4.0 projects.

### Changed — template dependencies

- `sibujs ^4.0.0` (was `^3.2.0`). 4.0 is the stability release: the public API
  is still the 3.x API, so the templates needed no code changes for it, but a
  new project should not start on a major that is now behind.
- `sibujs-ui ^1.5.0` (was `^1.4.1`).
- `sibujs-cli ^1.4.0` in the generated `devDependencies`, matching this release.
- `--version` reported `1.3.0` while `package.json` said `1.3.3`. It had been
  stale since 1.3.0 and is now read off the same version this package publishes.

### Changed — Node floor is now 22.12.0, and generated projects declare it

Both this package's `engines` (was `>= 18.0.0`) and every scaffolded
`package.json` (which declared nothing at all) now require `>= 22.12.0`.

That number is an intersection, not a preference: `sibujs` 4.0 requires
`>= 22.3.0` — its SSR request isolation is built on `process.getBuiltinModule`,
added in 22.3 — and the Vite 8 the templates pin requires
`^20.19.0 || >= 22.12.0`. Only `>= 22.12.0` satisfies both.

This is worth declaring because the failure mode is otherwise unreadable. On
Node 22.3 — a version that satisfies `sibujs` itself — npm quietly skips Vite's
optional native bundler binding, `npm install` reports success, and the first
`sibujs build` dies with `Cannot find native binding` and a suggestion to delete
`node_modules`, which does not help. With `engines` declared, npm prints an
`EBADENGINE` warning naming the required and current versions at install time.

### Fixed — `sibujs analyze` was off by an order of magnitude

Its size table was written for an early 2.x and never re-measured. Every
entry-point row understated 4-10x (`sibujs/plugins` was listed at 3.5 KB and is
18.7 KB, `sibujs-ui` at 8.0 KB and is 126.5 KB for the full library), and there
was no base cost at all, so a scaffolded app that really ships 26.9 KB was
reported as 2.5 KB.

All rows are now measured against the published sibujs 4.0.0 / sibujs-ui 1.5.0
packages with esbuild (bundle + minify, gzip -9). Entry-point rows are the
*marginal* cost of adding that entry on top of the root package rather than the
standalone size, because the command adds them to the per-import estimates
instead of replacing them — publishing standalone sizes would count the shared
reactivity core once per entry point.

Three model bugs came out of re-measuring, all fixed:

- A module reached only through named imports was charged its whole entry-point
  size on top of the per-name estimates. For a large tree-shakeable package that
  is a severe double count; the whole-package cost is now charged only for
  `import * as X` / `import X`, which is the case that actually defeats
  tree-shaking.
- There was no base cost, but every SibuJS app pays for the reactivity core plus
  the rendering path on its first import. That base is 25.9 KB, and it is now
  charged once. Root-package names show as `in base` rather than as separate
  fractions of a kilobyte.
- Names from a sub-entry or from sibujs-ui are charged a marginal 1.35 KB each,
  calibrated against four scaffolded apps built with Vite 8.

Validated against those four real bundles rather than asserted:

| scaffold | real js gzip | reported | delta |
| --- | --- | --- | --- |
| plain | 26.9 KB | 25.9 KB | -1.0 |
| router | 33.1 KB | 32.7 KB | -0.4 |
| ui | 37.9 KB | 36.7 KB | -1.2 |
| full | 43.3 KB | 40.8 KB | -2.5 |

It runs slightly under across all four and is a heuristic, not a bundler, so it
is documented in the source as a floor.

### Verified

Every flag combination was scaffolded, installed against the real registry, type
checked, built, and driven in a browser — not just diffed:

| scaffold | flags | install | `tsc --noEmit` | `vite build` | browser |
| --- | --- | --- | --- | --- | --- |
| plain | *(none)* | ok | ok | 79 kB / 27 kB gzip | counter increments, no console errors |
| ui | `--ui blue` | ok | ok | 115 kB js + 117 kB css | counter increments, no console errors |
| router | `--router` | ok | ok | 101 kB / 33 kB gzip | full navigation, no console errors |
| full | `--ui violet --router` | ok | ok | 134 kB / 43 kB gzip | full navigation, no console errors |

All four resolved `sibujs 4.0.0`, `vite 8.2.2` and `typescript 6.0.3`; the two
`--ui` variants resolved `sibujs-ui 1.5.0` and emitted the themed stylesheet, so
the `sibujs-ui/themes/*` imports resolve through that package's exports map.

The routing scaffolds were exercised rather than merely loaded: navigating to
`/about` swaps the view, `/dashboard` while logged out redirects to `/login`
through the route's `beforeEnter` guard, and after logging in the same click
lands on `/dashboard`. `sibujs generate component` still emits code that type
checks inside a generated project.

The templates already used the 4.0-correct router API (`beforeEnter`, not a
`guard` key) and the canonical positional shorthand, so no template source
changed in this release.

---

## [1.3.3] — 2026-06-01

### Changed — generated projects pin the latest sibujs / sibujs-ui

`sibujs create` now scaffolds `package.json` with:

- `sibujs ^3.2.0` (was `^3.0.0`). 3.2.0 is a security + bug-fix release (RouterLink/SSR sanitization, htm-parser fixes, disposal-correctness, the request-scoped SSR query cache), so flooring at `^3.2.0` ensures new projects can't resolve an older, vulnerable 3.0.x.
- `sibujs-ui ^1.4.1` (was `^1.3.0`), which fixes the portal-disposal leak in dropdown-menu / menubar / tooltip.
- `sibujs-cli ^1.3.3` (was `^1.3.0`) in devDependencies, matching this release.

Reviewed every template against the new versions: the `each()` usages correctly read the item/index **getters** (`todo()`, `key: (t) => t.id`), children are passed positionally, events use `on: { … }`, the router templates use current `sibujs/plugins` exports (`createRouter`, `route`, `navigate`, `Route`, `Outlet`), and the `sibujs-ui` theme imports (`sibujs-ui/themes/*.css`) still resolve. The `generate` command emits current-API code (`div("…")`). No CLI command, flag, or generated-source changes.

---

## [1.3.2] — 2026-04-19

### Fixed — generated projects install on sibujs 3.x

`sibujs create` was pinning `sibujs ^2.0.0` in the generated `package.json`, which is incompatible with the ecosystem after sibujs 3.0.0 shipped. Specifically, `sibujs-ui ^1.3.2` now peers on `sibujs ^3.0.0`, so `sibujs create --ui` would fail peer resolution on `npm install`.

Template `templates/default/package.json.tpl` now pins `sibujs ^3.0.0`. New projects scaffold cleanly with the current reactivity core and ErrorBoundary positional-children API.

No changes to the CLI's own commands, flags, generated source, or lint rules.

---

## [1.3.1] — 2026-04-18

### Fixed — generated-project dependencies align with current sibujs / sibujs-ui

`sibujs create` previously emitted `package.json` files pinning `sibujs ^1.5.0` and `sibujs-ui ^1.1.0`. Two problems:

- The sibujs pin was two major versions behind — new projects were scaffolded against a stale reactivity core missing every 2.x improvement.
- Combined with `--ui`, `npm install` on the generated project failed peer resolution: `sibujs-ui ^1.1.0` resolves to the latest 1.3.x, whose peer requires `sibujs ^2.0.0`, which the `^1.5.0` pin cannot satisfy.

Templates now pin `sibujs ^2.0.0` (in `templates/default/package.json.tpl`) and `sibujs-ui ^1.3.0` (in `src/commands/create.ts`). Newly scaffolded projects install cleanly on first try and pick up the current reactivity core.

No changes to the CLI's own API, commands, flags, or generated source code — only the version pins in the emitted `package.json`.

---

## [1.3.0] — 2026-04-12

### Added

- **Test suite** — New vitest-based test suite covering create/generate commands, lint rules, template structure, dependency versions, and router API compliance.
- **Active route highlighting in routing templates** — Generated `routing` and `ui-routing` templates now highlight the current page in the navigation bar and mark the active tab inside the Dashboard (Overview / Settings).

### Changed

- **Generated code uses shorthand canonical syntax** — All templates (`default`, `routing`, `ui`, `ui-routing`) and the `generate component` command emit positional tag-factory calls like `div("class", [children])` instead of the verbose `div({ class: "...", nodes: [...] })` object form.
- **Pinned dependency versions** — Generated `package.json` now pins `sibujs ^1.5.0` and `sibujs-ui ^1.1.0` (when `--ui` is used).
- **Tailwind-only template includes BASE_CSS** — `sibujs create --tailwind` (without `--ui`) now ships both Tailwind and the base CSS design tokens so the sample `App.ts` renders with proper styling out of the box.

---

## [1.2.0] — 2026-04-09

### Added

- **Inline lint disable comments for `no-direct-dom-mutation`** — The CLI `sibujs lint` command now respects `// sibujs-disable-next-line no-direct-dom-mutation` and `// sibujs-disable no-direct-dom-mutation` inline comments, allowing legitimate DOM mutations to be suppressed per-line.

---

## [1.1.1] — 2026-04-03

### Changed

- **Templates migrated to `each()` reactive getter API** — Both `default` and `ui` starter templates updated to use the new `each()` render signature where `item` is a getter (`item()`) instead of a plain value. Aligns with sibujs 1.0.8 breaking change.
