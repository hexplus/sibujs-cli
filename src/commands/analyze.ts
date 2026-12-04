import fs from "node:fs";
import path from "node:path";
import pc from "picocolors";

// Module sizes in KB, minified + gzipped.
//
// Measured against sibujs 5.0.3 / sibujs-ui 1.11.3 with esbuild (bundle +
// minify, gzip -9, `__SIBU_DEV__: false`). The entry-point rows are the MARGINAL
// cost of adding that entry on top of the root package, not its standalone
// size, because this command adds them to the per-import estimates below
// rather than replacing them — publishing standalone sizes here would count
// the shared reactivity core once per entry point.
//
// For reference, the standalone figures are larger than the marginal ones
// (sibujs/plugins is far larger alone than on top of the root), and the root
// package is 36.3 KB for `import * as`. 5.0 removed the `sibujs/ui` entry.
//
// Re-measure when the framework's dependency graph changes.
const MODULE_SIZES: Record<string, number> = {
  // Root package, whole surface.
  sibujs: 36.3,
  // Entry points: marginal cost over the root.
  "sibujs/extras": 78.4,
  "sibujs/plugins": 48.3,
  // Build tooling runs in Node and never reaches the browser bundle.
  "sibujs/build": 0,
  "sibujs/testing": 47.4,
  "sibujs/data": 10.4,
  "sibujs/browser": 11.1,
  "sibujs/patterns": 5.8,
  "sibujs/motion": 2.1,
  "sibujs/widgets": 1.9,
  "sibujs/ssr": 44.8,
  "sibujs/devtools": 7.0,
  "sibujs/performance": 5.5,
  "sibujs/ecosystem": 2.8,
  // sibujs-ui, marginal over the root. Tree-shakes hard: a single component
  // such as { Button } costs about 20 KB of this once its primitives land.
  "sibujs-ui": 137.4,
  // Individual named imports (tree-shaken sizes)
  signal: 0.3,
  effect: 0.2,
  derived: 0.3,
  watch: 0.2,
  mount: 0.8,
  each: 0.5,
  ref: 0.2,
  store: 0.4,
  array: 0.3,
  memo: 0.2,
  memoFn: 0.2,
  batch: 0.1,
  context: 0.3,
  ErrorBoundary: 0.4,
  getSlot: 0.1,
  lazy: 0.3,
  Suspense: 0.3,
  deepSignal: 0.3,
  writable: 0.2,
  KeepAlive: 0.3,
  html: 0.6,
  // Tag factories are nearly free (shared factory function)
  div: 0.05,
  span: 0.05,
  button: 0.05,
  input: 0.05,
  p: 0.05,
  h1: 0.05,
  h2: 0.05,
  h3: 0.05,
  a: 0.05,
  ul: 0.05,
  li: 0.05,
  nav: 0.05,
  section: 0.05,
  header: 0.05,
  footer: 0.05,
  form: 0.05,
  label: 0.05,
  textarea: 0.05,
  select: 0.05,
  option: 0.05,
  // Plugins
  router: 1.2,
  i18n: 0.8,
};

// Tag factory names share a single factory function, so the actual
// tree-shaken cost is the factory (~0.3 KB) + ~0 per additional tag.
// The reactivity core plus the rendering path (tag factories + mount) that any
// SibuJS app pulls in on its first import, measured as the default scaffold
// bundled on sibujs 5.0.3: 17.2 KB min+gzip (it was 35.0 KB on 4.14.0, before
// the published build's dev code and load-time setup stopped leaking into
// bundles). The per-import rows below are marginal costs ON TOP of this, which
// is why they are small. Without this base the total came out ~10x under what
// a real bundle weighs.
const BASE_RUNTIME_SIZE = 17.2;

// Marginal cost of one named import from a sub-entry (sibujs/plugins, …) or
// from sibujs-ui. Calibrated against four scaffolded apps built with Vite 8 on
// sibujs 4.14.0 and sibujs-ui 1.9.1:
//
//   scaffold   non-root named imports   real js gzip   this model   delta
//   plain                           0        35.6 KB      35.0 KB   -0.6
//   router                          5        46.1 KB      42.8 KB   -3.3
//   ui                              8        47.5 KB      47.4 KB   -0.1
//   full                           13        56.0 KB      55.2 KB   -0.8
//
// The per-feature cost was not re-calibrated for 5.0 (the base was): sub-entry
// features such as the router did not shrink with the base. It ran slightly
// under across all four, and it is a heuristic rather than a bundler: a single
// import that drags in a large subsystem (the router) is understated, and names
// shared between two sub-entries are counted once. Treat it as a floor.
const PER_FEATURE_SIZE = 1.55;
const TAG_NAMES = new Set([
  "div",
  "span",
  "button",
  "input",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "a",
  "ul",
  "li",
  "ol",
  "nav",
  "section",
  "header",
  "footer",
  "main",
  "article",
  "aside",
  "form",
  "label",
  "textarea",
  "select",
  "option",
  "table",
  "tr",
  "td",
  "th",
  "thead",
  "tbody",
  "img",
  "video",
  "audio",
  "canvas",
  "svg",
  "code",
  "pre",
  "strong",
  "em",
  "br",
  "hr",
]);

function collectFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== "dist") {
      results.push(...collectFiles(fullPath));
    } else if (/\.[tj]sx?$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

export function analyze() {
  const srcDir = path.resolve("src");
  const files = collectFiles(srcDir);

  if (files.length === 0) {
    console.log(pc.yellow("No source files found in src/."));
    return;
  }

  // Track named imports and module imports separately to avoid double-counting
  const namedImports = new Map<string, number>();
  const moduleImports = new Set<string>();
  // Modules pulled in wholesale via `import * as X` / `import X`. Only these
  // defeat tree-shaking, so only these are charged the whole entry-point cost.
  const wholeModuleImports = new Set<string>();
  // Named imports that came from a sub-entry or from sibujs-ui, i.e. the ones
  // that are NOT already inside the base runtime.
  const nonRootNamedImports = new Set<string>();

  for (const file of files) {
    const content = fs.readFileSync(file, "utf-8");

    // Match named imports: import { x, y } from "sibujs" or "sibujs/extras" or "sibujs-ui"
    // Exclude type-only imports (import type { X }) which don't affect bundle size
    const namedRegex = /import\s+\{([^}]+)\}\s+from\s+["'](sibujs(?:\/[^"']+)?|sibujs-ui)["']/g;
    let match: RegExpExecArray | null;
    while ((match = namedRegex.exec(content)) !== null) {
      // Skip type-only imports: "import type { X }"
      const fullMatch = content.slice(Math.max(0, match.index - 10), match.index + match[0].length);
      if (/import\s+type\s+\{/.test(fullMatch)) continue;

      const modulePath = match[2];
      moduleImports.add(modulePath);
      const names = match[1].split(",").map((s) => {
        const trimmed = s.trim();
        // Skip inline type imports: "type Foo" in "import { type Foo, bar }"
        if (trimmed.startsWith("type ")) return "";
        return trimmed.split(/\s+as\s+/)[0].trim();
      });
      for (const name of names) {
        if (!name) continue;
        namedImports.set(name, (namedImports.get(name) ?? 0) + 1);
        if (modulePath !== "sibujs") nonRootNamedImports.add(name);
      }
    }

    // Match default/namespace imports: import X from "sibujs/extras"
    // Exclude: import type X from "sibujs"
    const defaultRegex = /import\s+(?:\w+|\*\s+as\s+\w+)\s+from\s+["'](sibujs(?:\/[^"']+)?|sibujs-ui)["']/g;
    while ((match = defaultRegex.exec(content)) !== null) {
      const fullMatch = content.slice(Math.max(0, match.index - 10), match.index + match[0].length);
      if (/import\s+type\s+/.test(fullMatch)) continue;
      moduleImports.add(match[1]);
      wholeModuleImports.add(match[1]);
    }
  }

  if (namedImports.size === 0 && moduleImports.size === 0) {
    console.log(pc.yellow("No sibujs imports found."));
    return;
  }

  console.log(`\n${pc.bold("SibuJS Import Analysis")}\n`);

  // Calculate estimated tree-shaken size
  let totalSize = 0;

  // Every SibuJS app pays the core + rendering base exactly once.
  totalSize += BASE_RUNTIME_SIZE;

  // Named imports from anything other than the root package cost extra on top
  // of that base; root-package names are already inside it. Charged per row
  // below so the printed rows and the total cannot drift apart.
  const hasTagImports = [...namedImports.keys()].some((n) => TAG_NAMES.has(n));

  // Show named imports sorted by usage
  const sorted = [...namedImports.entries()].sort((a, b) => b[1] - a[1]);

  console.log(`${pc.dim("Import")}${" ".repeat(24)}${pc.dim("Uses")}  ${pc.dim("Est. Size")}\n`);

  console.log(
    `  ${"core + rendering (base)".padEnd(30)} ${pc.dim(" —")}  ${pc.green("█".repeat(12))} ${pc.dim(`${BASE_RUNTIME_SIZE.toFixed(1)} KB`)}`,
  );

  for (const [name, count] of sorted) {
    // Skip individual tag sizes — they're counted as the shared factory
    if (TAG_NAMES.has(name)) continue;

    // Root-package names live inside the base above; only names from a
    // sub-entry or sibujs-ui add bytes on top of it.
    const isExtra = nonRootNamedImports.has(name);
    const size = isExtra ? PER_FEATURE_SIZE : 0;
    totalSize += size;
    const paddedName = name.padEnd(30);
    const paddedCount = String(count).padStart(4);
    const sizeStr = isExtra ? `${size.toFixed(2)} KB` : pc.dim("in base");
    const bar = pc.green("█".repeat(Math.max(1, Math.ceil(size * 3))));
    console.log(`  ${paddedName} ${paddedCount}  ${isExtra ? bar : " "} ${pc.dim(sizeStr)}`);
  }

  // Add tag factory base cost if any tags are used
  if (hasTagImports) {
    const tagNames = [...namedImports.keys()].filter((n) => TAG_NAMES.has(n));
    const tagCount = tagNames.reduce((sum, n) => sum + (namedImports.get(n) ?? 0), 0);
    const paddedName = `tag factories (${tagNames.length} tags)`.padEnd(30);
    const paddedCount = String(tagCount).padStart(4);
    console.log(`  ${paddedName} ${paddedCount}   ${pc.dim("in base")}`);
  }

  // Add sub-package cost ONLY for modules imported wholesale (`import * as X`),
  // which is the case that genuinely defeats tree-shaking. A module reached
  // through named imports is already accounted for above, one name at a time —
  // charging its whole entry-point size on top would count the same bytes
  // twice, and for a big tree-shakeable package like sibujs-ui that overstates
  // a real bundle several times over.
  for (const mod of wholeModuleImports) {
    if (mod !== "sibujs" && MODULE_SIZES[mod]) {
      totalSize += MODULE_SIZES[mod];
      const paddedName = mod.padEnd(30);
      const sizeStr = `${MODULE_SIZES[mod].toFixed(1)} KB`;
      const bar = pc.green("█".repeat(Math.ceil(MODULE_SIZES[mod] * 3)));
      console.log(`  ${paddedName} ${pc.dim("pkg")}   ${bar} ${pc.dim(sizeStr)}`);
    }
  }

  console.log(`\n${pc.dim("─".repeat(50))}`);
  console.log(
    `  ${pc.bold("Estimated SibuJS footprint:")} ${pc.cyan(`~${totalSize.toFixed(1)} KB`)} ${pc.dim("(min+gzip, tree-shaken)")}`,
  );
  console.log(
    `  ${pc.dim(`Scanned ${files.length} file${files.length > 1 ? "s" : ""}, found ${namedImports.size} unique imports from ${moduleImports.size} module${moduleImports.size > 1 ? "s" : ""}`)}\n`,
  );
}
