import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
      `export async function resolveConfig(inline, command, mode, nodeEnv) {
        globalThis.__sibuPrerenderCalls.push({ inline, command, mode, nodeEnv });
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

  async function runPrerender(options: { mode?: string | number; config?: string }) {
    const dir = fakeProject();
    const calls: Array<Record<string, any>> = [];
    (globalThis as any).__sibuPrerenderCalls = calls;
    const log = console.log;
    console.log = () => {};
    try {
      const code = await prerenderCommand({ cwd: dir, ...options });
      return { code, calls, dir };
    } finally {
      console.log = log;
      delete (globalThis as any).__sibuPrerenderCalls;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it("resolves the config in production mode by default", async () => {
    const { code, calls } = await runPrerender({});
    expect(code).toBe(0);
    expect(calls[0]).toMatchObject({ command: "build", mode: "production", nodeEnv: "production" });
    expect(calls[0].inline.configFile).toBeUndefined();
    expect(calls[1].ctx.mode).toBe("production");
  });

  it("forwards --mode and --config to Vite's config resolution and the pre-renderer", async () => {
    const { code, calls, dir } = await runPrerender({ mode: "staging", config: "vite.admin.config.ts" });
    expect(code).toBe(0);
    expect(calls[0]).toMatchObject({ command: "build", mode: "staging", nodeEnv: "production" });
    expect(calls[0].inline.configFile).toBe(path.resolve(dir, "vite.admin.config.ts"));
    expect(calls[1].ctx.mode).toBe("staging");
  });
});
