import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { prerenderCommand } from "../src/commands/prerender";

const TEMPLATES_ROOT = path.resolve(__dirname, "..", "templates");
const read = (rel: string) => fs.readFileSync(path.join(TEMPLATES_ROOT, rel), "utf-8");

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("the --prerender overlay", () => {
  it("pre-renders from a server entry exporting the browser's route table", () => {
    const config = read("prerender/vite.config.ts");
    expect(config).toContain('server: "src/entry-server.ts"');
    expect(config).toContain('hydration: "adopt"');
    const entry = read("prerender/src/entry-server.ts");
    expect(entry).toMatch(/export \{ head, routes \} from "\.\/routes\.ts"/);
    expect(read("prerender/src/router.ts")).toContain('trailingSlash: "ignore"');
  });

  it("shows per-route head, render modes, getStaticPaths, a fetched-data page and ClientOnly", () => {
    const routes = read("prerender/src/routes.ts");
    expect(routes).toContain("titleTemplate");
    expect(routes).toContain('render: "client"');
    expect(routes).toContain("getStaticPaths");
    expect(routes).toContain("status: 404");
    expect(read("prerender/src/pages/Products.ts")).toContain("query(");
    expect(read("prerender/src/components/Swatch.ts")).toContain("ClientOnly(");
    expect(read("prerender/src/main.ts")).toContain('strategy: "adopt"');
    expect(JSON.parse(read("prerender/public/api/products.json")).length).toBeGreaterThan(0);
  });

  it("depends on sibujs 5.0.3 and keeps the template conventions", () => {
    expect(read("prerender/package.json.tpl")).toMatch(/"sibujs":\s*"\^5\.0\.3"/);
    expect(read("prerender/package.json.tpl")).toContain('"prerender": "sibujs prerender"');
    for (const file of tsFiles(path.join(TEMPLATES_ROOT, "prerender", "src"))) {
      expect(fs.readFileSync(file, "utf-8"), file).not.toMatch(/[{,\n]\s*nodes\s*:/);
    }
  });
});

describe("the --ssr overlay", () => {
  it("adds a per-request server built from the same server entry", () => {
    const pkg = read("ssr/package.json.tpl");
    expect(pkg).toContain("sibujs build --ssr src/entry-server.ts");
    expect(pkg).toContain('"start": "node server.mjs"');
    expect(read("ssr/src/entry-server.ts")).toContain('export { createRenderHandler } from "sibujs/ssr"');
    const server = read("ssr/server.mjs");
    expect(server).toContain("createRenderHandler(routes");
    expect(server).toContain('hydration: "adopt"');
  });
});

describe("sibujs prerender", () => {
  it("fails clearly outside a project with sibujs and vite installed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sibu-cli-prerender-"));
    fs.writeFileSync(path.join(dir, "package.json"), "{}");
    const errors: string[] = [];
    const original = console.error;
    console.error = (msg: string) => errors.push(String(msg));
    try {
      expect(await prerenderCommand({ cwd: dir })).toBe(1);
    } finally {
      console.error = original;
      fs.rmSync(dir, { recursive: true, force: true });
    }
    expect(errors.join("\n")).toMatch(/vite is not installed/);
  });

  /**
   * A project whose `vite` and `sibujs/build` are stand-ins that record what
   * the command passes them, so the forwarding is checked without installing.
   * The stand-in `resolveConfig` picks the mode as Vite does: the inline
   * config's `mode`, then the config file's (`configuredMode` here), then the
   * default mode given as its third argument.
   */
  function fakeProject() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sibu-cli-prerender-mode-"));
    const write = (rel: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    };
    write("package.json", "{}");
    write("dist/index.html", "<!doctype html>");
    write("node_modules/vite/package.json", JSON.stringify({ name: "vite", exports: { ".": { import: "./index.mjs" } } }));
    write(
      "node_modules/vite/index.mjs",
      `export async function resolveConfig(inline, command, defaultMode, nodeEnv) {
        const mode = inline.mode || globalThis.__sibuConfiguredMode || defaultMode;
        globalThis.__sibuPrerenderCalls.push({ inline, command, defaultMode, mode, nodeEnv });
        return { root: inline.root, configFile: inline.configFile, mode, build: { outDir: "dist" },
          plugins: [{ name: "sibu-vite-plugin", api: { prerender: { server: "src/entry-server.ts" } } }] };
      }`,
    );
    write(
      "node_modules/sibujs/package.json",
      JSON.stringify({ name: "sibujs", exports: { "./build": { import: "./build.mjs" } } }),
    );
    write(
      "node_modules/sibujs/build.mjs",
      `export async function prerender(options, ctx) {
        globalThis.__sibuPrerenderCalls.push({ ctx });
        return [];
      }`,
    );
    return dir;
  }

  async function runPrerender(options: { mode?: string | number; config?: string }, configuredMode?: string) {
    const dir = fakeProject();
    const calls: Array<Record<string, any>> = [];
    (globalThis as any).__sibuPrerenderCalls = calls;
    (globalThis as any).__sibuConfiguredMode = configuredMode;
    const log = console.log;
    console.log = () => {};
    try {
      const code = await prerenderCommand({ cwd: dir, ...options });
      return { code, calls, dir };
    } finally {
      console.log = log;
      delete (globalThis as any).__sibuPrerenderCalls;
      delete (globalThis as any).__sibuConfiguredMode;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it("resolves the config in production mode by default", async () => {
    const { code, calls } = await runPrerender({});
    expect(code).toBe(0);
    expect(calls[0]).toMatchObject({ command: "build", defaultMode: "production", mode: "production", nodeEnv: "production" });
    expect(calls[0].inline.configFile).toBeUndefined();
    expect(calls[0].inline).not.toHaveProperty("mode");
    expect(calls[1].ctx.mode).toBe("production");
  });

  it("forwards --mode and --config to Vite's config resolution and the pre-renderer", async () => {
    const { code, calls, dir } = await runPrerender({ mode: "staging", config: "vite.admin.config.ts" });
    expect(code).toBe(0);
    expect(calls[0]).toMatchObject({ command: "build", defaultMode: "production", mode: "staging", nodeEnv: "production" });
    expect(calls[0].inline.mode).toBe("staging");
    expect(calls[0].inline.configFile).toBe(path.resolve(dir, "vite.admin.config.ts"));
    expect(calls[1].ctx.mode).toBe("staging");
  });

  it.each([
    ["staging", "production", "staging"],
    ["production", "staging", "production"],
    [undefined, "staging", "staging"],
    [undefined, undefined, "production"],
    ["", "staging", "staging"],
    [2, "production", "2"],
  ])("--mode %j with the config's mode %j resolves to %j", async (mode, configuredMode, expected) => {
    const { code, calls } = await runPrerender({ mode }, configuredMode);
    expect(code).toBe(0);
    expect(calls[0]).toMatchObject({ defaultMode: "production", mode: expected });
    expect(calls[1].ctx.mode).toBe(expected);
  });
});

/**
 * `sibujs prerender` against the real Vite this package is tested with, so the
 * mode precedence is Vite's own and not a stand-in's. `sibujs/build` is still a
 * stand-in that records the context it is given.
 */
describe("sibujs prerender with Vite's own config resolution", () => {
  const viteDir = path.resolve(__dirname, "..", "node_modules", "vite");

  /**
   * The installed Vite's `resolveConfig`, called here the way `vite build
   * [root] [--mode]` calls it: without a root, the config's own `root` (or the
   * current directory) decides.
   */
  async function viteBuildConfig(root: string | undefined, mode: string | undefined) {
    const manifest = JSON.parse(fs.readFileSync(path.join(viteDir, "package.json"), "utf8"));
    const vite = await import(pathToFileURL(path.join(viteDir, manifest.exports["."])).href);
    return vite.resolveConfig({ root, mode, logLevel: "silent" }, "build", "production", "production");
  }

  /**
   * A stand-in `sibujs` of `version` in `dir/node_modules`, whose `prerender`
   * records the context it is given and its own version as `renderer`.
   */
  function fakeSibujs(dir: string, version: string) {
    const pkg = path.join(dir, "node_modules", "sibujs");
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({ name: "sibujs", version, exports: { "./build": { import: "./build.mjs" } } }),
    );
    fs.writeFileSync(
      path.join(pkg, "build.mjs"),
      `export async function prerender(options, ctx) {
        globalThis.__sibuPrerenderContexts.push({ ...ctx, renderer: ${JSON.stringify(version)} });
        return [];
      }`,
    );
  }

  /**
   * A project with a `vite.config.mjs` body, the real Vite linked in, sibujs
   * 5.0.3 installed at its top, and a build in each `outDirs`.
   */
  function project(configBody: string, outDirs: string[] = ["dist"]) {
    // The long form of the path, as Vite resolves the root: on Windows the
    // temp directory can be an 8.3 short name (`C:\Users\RUNNER~1\...`).
    const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "sibu-cli-prerender-vite-")));
    const write = (rel: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    };
    write("package.json", JSON.stringify({ name: "prerender-mode-fixture", type: "module" }));
    for (const outDir of outDirs) write(`${outDir}/index.html`, "<!doctype html>");
    write(
      "vite.config.mjs",
      `const sibu = { name: "sibu-vite-plugin", api: { prerender: { server: "src/entry-server.ts" } } };
      export default ${configBody};`,
    );
    fakeSibujs(dir, "5.0.3");
    fs.symlinkSync(viteDir, path.join(dir, "node_modules", "vite"), "junction");
    return dir;
  }

  /**
   * Run `sibujs prerender` in `dir` and give the context the pre-renderer got.
   * `fromCli` runs it as the command line does: from `dir` as the current
   * directory, with no `cwd` option.
   */
  async function prerenderIn(dir: string, mode?: string, fromCli = false) {
    const contexts: Array<Record<string, any>> = [];
    (globalThis as any).__sibuPrerenderContexts = contexts;
    const log = console.log;
    const original = process.cwd();
    console.log = () => {};
    try {
      if (fromCli) process.chdir(dir);
      expect(await prerenderCommand(fromCli ? { mode } : { cwd: dir, mode })).toBe(0);
    } finally {
      process.chdir(original);
      console.log = log;
      delete (globalThis as any).__sibuPrerenderContexts;
    }
    expect(contexts).toHaveLength(1);
    return contexts[0];
  }

  async function withProject<T>(configBody: string, outDirs: string[], run: (dir: string) => Promise<T>) {
    const dir = project(configBody, outDirs);
    try {
      return await run(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each([
    ["staging", "production", "staging"],
    ["production", "staging", "production"],
    [undefined, "staging", "staging"],
    [undefined, undefined, "production"],
  ])(
    "--mode %j with mode %j in vite.config resolves to %j, as vite build does",
    async (mode, configuredMode, expected) => {
      const body = configuredMode ? `{ mode: ${JSON.stringify(configuredMode)}, plugins: [sibu] }` : "{ plugins: [sibu] }";
      await withProject(body, ["dist"], async (dir) => {
        const ctx = await prerenderIn(dir, mode);
        expect(ctx.mode).toBe(expected);
        expect((await viteBuildConfig(dir, mode)).mode).toBe(expected);
      });
    },
    30_000,
  );

  it("from the command line, uses the config's mode-dependent root and its output directory, as vite build does", async () => {
    const body = `({ mode }) => ({ plugins: [sibu], root: mode === "staging" ? "apps/staging" : "apps/site" })`;
    await withProject(body, ["apps/site/dist", "apps/staging/dist"], async (dir) => {
      for (const [mode, root] of [
        ["staging", "apps/staging"],
        [undefined, "apps/site"],
      ] as const) {
        const ctx = await prerenderIn(dir, mode, true);
        const original = process.cwd();
        process.chdir(dir);
        try {
          const viteBuild = await viteBuildConfig(undefined, mode);
          expect(path.resolve(ctx.root)).toBe(path.resolve(viteBuild.root));
          expect(ctx.outDir).toBe(path.resolve(viteBuild.root, viteBuild.build.outDir));
        } finally {
          process.chdir(original);
        }
        expect(path.resolve(ctx.root)).toBe(path.join(dir, root));
        expect(ctx.outDir).toBe(path.join(dir, root, "dist"));
      }
    });
  }, 30_000);

  it("renders a workspace app with the sibujs installed in that app, not the workspace's", async () => {
    const body = `{ plugins: [sibu], root: "apps/admin" }`;
    await withProject(body, ["apps/admin/dist"], async (dir) => {
      fakeSibujs(path.join(dir, "apps/admin"), "5.1.0");
      const ctx = await prerenderIn(dir, undefined, true);
      expect(ctx.renderer).toBe("5.1.0");
      expect(ctx.outDir).toBe(path.join(dir, "apps/admin/dist"));
    });
  }, 30_000);

  it("finds the renderer from the mode's root: the app's own sibujs, else the hoisted one", async () => {
    const body = `({ mode }) => ({ plugins: [sibu], root: mode === "staging" ? "apps/staging" : "apps/site" })`;
    await withProject(body, ["apps/site/dist", "apps/staging/dist"], async (dir) => {
      fakeSibujs(path.join(dir, "apps/staging"), "5.1.0");
      const staging = await prerenderIn(dir, "staging", true);
      expect(staging.renderer).toBe("5.1.0");
      expect(staging.outDir).toBe(path.join(dir, "apps/staging/dist"));

      const site = await prerenderIn(dir, undefined, true);
      expect(site.renderer).toBe("5.0.3");
      expect(site.outDir).toBe(path.join(dir, "apps/site/dist"));
    });
  }, 30_000);

  /**
   * Separate directories: `runner` (where the command runs, Vite linked in),
   * `tooling` (the Vite config, given with `--config`) and `app` (the root the
   * config names, with the build). `install` puts a stand-in sibujs of a
   * version in any of them; `broken` one fails to load.
   */
  async function separateDirs(
    install: Partial<Record<"runner" | "tooling" | "app", string>>,
    broken: Partial<Record<"runner" | "tooling" | "app", true>> = {},
  ) {
    const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "sibu-cli-prerender-dirs-")));
    const dirs = { runner: path.join(base, "runner"), tooling: path.join(base, "tooling"), app: path.join(base, "app") };
    for (const dir of Object.values(dirs)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }));
    }
    fs.mkdirSync(path.join(dirs.app, "dist"));
    fs.writeFileSync(path.join(dirs.app, "dist", "index.html"), "<!doctype html>");
    fs.writeFileSync(
      path.join(dirs.tooling, "vite.config.mjs"),
      `export default { root: ${JSON.stringify(dirs.app)},
        plugins: [{ name: "sibu-vite-plugin", api: { prerender: { server: "src/entry-server.ts" } } }] };`,
    );
    fs.mkdirSync(path.join(dirs.runner, "node_modules"));
    fs.symlinkSync(viteDir, path.join(dirs.runner, "node_modules", "vite"), "junction");
    for (const [where, version] of Object.entries(install)) fakeSibujs(dirs[where as keyof typeof dirs], version);
    for (const where of Object.keys(broken)) {
      const build = path.join(dirs[where as keyof typeof dirs], "node_modules", "sibujs", "build.mjs");
      fs.writeFileSync(build, `throw new Error("this renderer fails to load");`);
    }

    const contexts: Array<Record<string, any>> = [];
    const errors: string[] = [];
    (globalThis as any).__sibuPrerenderContexts = contexts;
    const { log, error } = console;
    const original = process.cwd();
    console.log = () => {};
    console.error = (msg: unknown) => errors.push(String(msg));
    try {
      process.chdir(dirs.runner);
      const code = await prerenderCommand({ config: path.join(dirs.tooling, "vite.config.mjs") });
      return { code, contexts, errors: errors.join("\n"), dirs };
    } finally {
      process.chdir(original);
      console.log = log;
      console.error = error;
      delete (globalThis as any).__sibuPrerenderContexts;
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  it.each([
    ["the app's own", { app: "5.2.0", tooling: "5.1.0", runner: "5.0.3" }, "5.2.0"],
    ["the Vite config directory's, when the app has none", { tooling: "5.1.0", runner: "5.0.3" }, "5.1.0"],
    ["the invocation directory's, when neither has one", { runner: "5.0.3" }, "5.0.3"],
  ])("with separate tooling and app directories, renders with %s sibujs", async (_name, install, expected) => {
    const { code, contexts, dirs } = await separateDirs(install);
    expect(code).toBe(0);
    expect(contexts).toHaveLength(1);
    expect(contexts[0].renderer).toBe(expected);
    expect(contexts[0].outDir).toBe(path.join(dirs.app, "dist"));
  }, 30_000);

  it("does not fall back past an installed sibujs that fails to load", async () => {
    const { code, contexts, errors } = await separateDirs({ app: "5.2.0", tooling: "5.1.0" }, { app: true });
    expect(code).toBe(1);
    expect(contexts).toHaveLength(0);
    expect(errors).toContain("this renderer fails to load");
  }, 30_000);

  it("names every directory it looked in when sibujs is installed in none", async () => {
    const { code, contexts, errors, dirs } = await separateDirs({});
    expect(code).toBe(1);
    expect(contexts).toHaveLength(0);
    expect(errors).toContain("sibujs is not installed in");
    for (const dir of Object.values(dirs)) expect(errors).toContain(dir);
  }, 30_000);

  it("with an explicit cwd, uses it as the root over the config's", async () => {
    const body = `{ plugins: [sibu], root: "apps/site" }`;
    await withProject(body, ["dist"], async (dir) => {
      const ctx = await prerenderIn(dir);
      expect(ctx.outDir).toBe(path.join(dir, "dist"));
    });
  }, 30_000);

  it("renders into the output directory of the mode it resolves", async () => {
    const body = `({ mode }) => ({ plugins: [sibu], build: { outDir: mode === "staging" ? "dist-staging" : "dist" } })`;
    await withProject(body, ["dist", "dist-staging"], async (dir) => {
      const staging = await prerenderIn(dir, "staging");
      const stagingBuild = await viteBuildConfig(dir, "staging");
      expect(staging.outDir).toBe(path.join(dir, "dist-staging"));
      expect(staging.outDir).toBe(path.resolve(stagingBuild.root, stagingBuild.build.outDir));

      const fallback = await prerenderIn(dir);
      const fallbackBuild = await viteBuildConfig(dir, undefined);
      expect(fallback.outDir).toBe(path.join(dir, "dist"));
      expect(fallback.outDir).toBe(path.resolve(fallbackBuild.root, fallbackBuild.build.outDir));
    });
  }, 30_000);
});
