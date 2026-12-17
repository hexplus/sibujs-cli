import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type ScaffoldOptions, scaffoldProject } from "../src/commands/create";

/**
 * What `sibujs create` writes, for every flag combination it accepts. The
 * flags resolve the same way `create()` resolves them: `--ui` implies
 * Tailwind, `--ssr` implies `--prerender`, which implies `--router`.
 */
const TEMPLATES_ROOT = path.resolve(__dirname, "..", "templates");

const COMBINATIONS: Array<[string, ScaffoldOptions]> = [
  ["plain", { pkgName: "app", tailwind: false, router: false, prerender: false, ssr: false }],
  ["--tailwind", { pkgName: "app", tailwind: true, router: false, prerender: false, ssr: false }],
  ["--router", { pkgName: "app", tailwind: false, router: true, prerender: false, ssr: false }],
  ["--ui blue", { pkgName: "app", tailwind: true, theme: "blue", router: false, prerender: false, ssr: false }],
  ["--ui violet --router", { pkgName: "app", tailwind: true, theme: "violet", router: true, prerender: false, ssr: false }],
  ["--prerender", { pkgName: "app", tailwind: false, router: true, prerender: true, ssr: false }],
  ["--ui --prerender", { pkgName: "app", tailwind: true, theme: "default", router: true, prerender: true, ssr: false }],
  ["--ssr", { pkgName: "app", tailwind: false, router: true, prerender: true, ssr: true }],
  ["--ui --ssr", { pkgName: "app", tailwind: true, theme: "default", router: true, prerender: true, ssr: true }],
];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function generate(options: ScaffoldOptions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sibu-cli-scaffold-"));
  dirs.push(dir);
  scaffoldProject(dir, options, TEMPLATES_ROOT);
  const read = (rel: string) => fs.readFileSync(path.join(dir, rel), "utf-8");
  return { dir, read };
}

describe("sibujs create: generated vite.config.ts", () => {
  for (const [name, options] of COMBINATIONS) {
    it(`${name}: registers sibuVitePlugin() so dev warnings are on in sibujs dev`, () => {
      const config = generate(options).read("vite.config.ts");
      expect(config).toContain('import { sibuVitePlugin } from "sibujs/build";');
      expect(config.match(/sibuVitePlugin\(/g)).toHaveLength(1);
      expect(config).toMatch(/plugins: \[[\s\S]*sibuVitePlugin\(/);
      expect(config).not.toMatch(/\{\{[A-Z_]+\}\}/);
    });

    it(`${name}: adds the Tailwind plugin only with Tailwind, next to sibuVitePlugin()`, () => {
      const config = generate(options).read("vite.config.ts");
      if (options.tailwind) {
        expect(config).toContain('import tailwindcss from "@tailwindcss/vite";');
        expect(config).toMatch(/\n {4}tailwindcss\(\),\n {4}sibuVitePlugin\(/);
      } else {
        expect(config).not.toContain("tailwindcss");
      }
    });
  }

  it("the --prerender config keeps its pre-render options on the same plugin", () => {
    const config = generate(COMBINATIONS[5][1]).read("vite.config.ts");
    expect(config).toMatch(/sibuVitePlugin\(\{\n {6}prerender: \{/);
  });
});

describe("sibujs create: generated tsconfig.json", () => {
  for (const [name, options] of COMBINATIONS) {
    it(`${name}: lib covers Object.hasOwn and Error cause (ES2022) plus the DOM`, () => {
      const tsconfig = JSON.parse(generate(options).read("tsconfig.json"));
      expect(tsconfig.compilerOptions.lib).toEqual(["ES2022", "DOM", "DOM.Iterable"]);
      // The syntax target stays at ES2020: ES2022 syntax (class static blocks)
      // needs Safari 16.4, above the sibujs browser floor (Safari 15.4).
      expect(tsconfig.compilerOptions.target).toBe("ES2020");
    });
  }
});

describe("sibujs create: generated package.json", () => {
  it("depends on sibujs, which provides sibujs/build for the Vite config", () => {
    const pkg = JSON.parse(generate(COMBINATIONS[0][1]).read("package.json"));
    expect(pkg.dependencies.sibujs).toMatch(/^\^5\./);
    expect(pkg.devDependencies.vite).toBeDefined();
  });
});

describe("scaffoldProject applies the flag implications itself", () => {
  it("a theme adds Tailwind, and ssr adds prerender and the router", () => {
    const { read, dir } = generate({ pkgName: "app", tailwind: false, theme: "blue", router: false, prerender: false, ssr: true });
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.devDependencies.tailwindcss ?? pkg.dependencies.tailwindcss).toBeDefined();
    expect(read("vite.config.ts")).toContain("tailwindcss()");
    expect(fs.existsSync(path.join(dir, "server.mjs"))).toBe(true);
    expect(read("vite.config.ts")).toContain("prerender");
  });
});
