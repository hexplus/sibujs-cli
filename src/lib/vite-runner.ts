import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import pc from "picocolors";

/**
 * Locating and running the project's own Vite.
 *
 * Vite is never launched through a shell. Every argument — including the
 * user-supplied `--host` and `--port` — is passed as a distinct element of an
 * argv array, so shell metacharacters (`;`, `&`, `|`, `$(...)`, backticks,
 * redirection, spaces) reach Vite as inert text instead of being interpreted as
 * commands.
 *
 * Vite is also never fetched on demand. The previous implementation ran
 * `npx vite`, which silently downloads Vite from the registry when the project
 * does not have it — arbitrary remote code, pulled in by a dev command. Only a
 * Vite already installed in the project is used.
 */

/** Maximum TCP port. */
const MAX_PORT = 65535;

export class ViteNotFoundError extends Error {
  constructor(readonly cwd: string) {
    super(`Could not find a local Vite installation in ${cwd}`);
    this.name = "ViteNotFoundError";
  }
}

/**
 * Absolute path to the project-local Vite CLI entry point.
 *
 * Resolution is package-based rather than path-based: guessing
 * `node_modules/.bin/vite` breaks on Windows (where the entry is `vite.CMD`, a
 * batch file that only a shell can execute) and misses pnpm/Yarn layouts and
 * hoisted monorepo installs. Node's own resolver handles all of those.
 *
 * @throws {ViteNotFoundError} when the project has no Vite installed.
 */
export function resolveViteBin(cwd: string = process.cwd()): string {
  // Resolve as the project would, not as this CLI would: a globally installed
  // sibujs-cli must still find the Vite sitting next to the user's app.
  const require = createRequire(path.join(path.resolve(cwd), "package.json"));

  // Preferred: read the package manifest and honour its declared `bin`.
  try {
    const manifestPath = require.resolve("vite/package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as {
      bin?: string | Record<string, string>;
    };
    const relBin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.vite;
    if (relBin) {
      const binPath = path.join(path.dirname(manifestPath), relBin);
      if (fs.existsSync(binPath)) return binPath;
    }
  } catch {
    // Falls through to the entry-point strategy below.
  }

  // Fallback for packages whose `exports` map hides ./package.json: resolve the
  // main entry and walk up to the package root.
  try {
    let dir = path.dirname(require.resolve("vite"));
    for (let depth = 0; depth < 10; depth++) {
      const candidate = path.join(dir, "package.json");
      if (fs.existsSync(candidate)) {
        const manifest = JSON.parse(fs.readFileSync(candidate, "utf-8")) as {
          name?: string;
          bin?: string | Record<string, string>;
        };
        if (manifest.name === "vite") {
          const relBin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.vite;
          if (relBin) {
            const binPath = path.join(dir, relBin);
            if (fs.existsSync(binPath)) return binPath;
          }
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // Falls through to the error below.
  }

  throw new ViteNotFoundError(path.resolve(cwd));
}

/**
 * Parse and validate a `--port` value.
 *
 * Accepts only a plain base-10 integer in 1-65535. Rejects empty strings,
 * `0`, negatives, decimals, `NaN`, out-of-range values, and anything carrying
 * extra characters (`8080;rm -rf /`, `8080 `, `0x1f90`, `1e4`, `+8080`).
 *
 * @returns the port number, or `null` when the value is not a valid port.
 */
export function parsePort(value: string | number): number | null {
  const raw = typeof value === "number" ? String(value) : value;
  // Deliberately strict: no sign, no whitespace, no separators, digits only.
  if (!/^[0-9]+$/.test(raw)) return null;
  const port = Number(raw);
  if (!Number.isInteger(port)) return null;
  if (port < 1 || port > MAX_PORT) return null;
  return port;
}

/** Message shown when Vite cannot be found, kept next to the error it explains. */
export function viteNotFoundMessage(cwd: string): string {
  return [
    `${pc.red("✖")} Could not find Vite in this project.`,
    "",
    `  Looked for a local ${pc.cyan("vite")} package from ${pc.dim(cwd)}.`,
    "",
    "  Install it, then try again:",
    `    ${pc.cyan("npm install --save-dev vite")}`,
    "",
    `  ${pc.dim("sibujs never downloads Vite on the fly — the version your project")}`,
    `  ${pc.dim("builds with must be one you have declared and locked.")}`,
  ].join("\n");
}

export interface RunViteOptions {
  /** Working directory for the child. Defaults to the current directory. */
  cwd?: string;
  /** Forward SIGINT/SIGTERM to the child. */
  forwardSignals?: boolean;
  /** Called with the child's exit code once it closes. */
  onClose?: (code: number) => void;
  /** Injection seam for tests. Defaults to `child_process.spawn`. */
  spawnFn?: typeof spawn;
  /** Injection seam for tests. Defaults to `resolveViteBin`. */
  resolveBin?: (cwd: string) => string;
}

/**
 * Run the project's Vite with `args`, without a shell.
 *
 * The child is started as `process.execPath <vite-bin> ...args` so the same
 * Node that runs this CLI runs Vite. That avoids depending on a PATH lookup, on
 * executable bits, and on Windows shim resolution.
 */
export function runVite(args: string[], options: RunViteOptions = {}): ChildProcess | null {
  const cwd = options.cwd ?? process.cwd();
  const spawnImpl = options.spawnFn ?? spawn;
  const resolve = options.resolveBin ?? resolveViteBin;

  let viteBin: string;
  try {
    viteBin = resolve(cwd);
  } catch {
    console.error(viteNotFoundMessage(path.resolve(cwd)));
    options.onClose?.(1);
    return null;
  }

  const child = spawnImpl(process.execPath, [viteBin, ...args], {
    stdio: "inherit",
    cwd,
    // No shell. Arguments stay arguments.
    shell: false,
  });

  // Handlers are detached once the child is gone, so a long-lived host process
  // (or a test suite) does not accumulate one pair per invocation.
  const forwarders: Array<[NodeJS.Signals, () => void]> = [];
  if (options.forwardSignals) {
    const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM"];
    for (const signal of signals) {
      const forward = () => {
        child.kill(signal);
      };
      forwarders.push([signal, forward]);
      process.on(signal, forward);
    }
  }

  child.on("close", (code) => {
    for (const [signal, forward] of forwarders) process.off(signal, forward);
    options.onClose?.(code ?? 0);
  });

  return child;
}

/**
 * Options that `dev`, `build` and `preview` forward to Vite unchanged, so a
 * package with several Vite apps (or several modes) can drive each one.
 */
export interface ViteForwardOptions {
  /**
   * Vite `--mode` (loads `.env.<mode>` and sets `import.meta.env.MODE`). A
   * number is accepted because the argument parser reads `--mode 2` as one.
   */
  mode?: string | number;
  /** Vite `--config`: the config file to use instead of Vite's own lookup. */
  config?: string | number;
  /**
   * Extra arguments for Vite, placed right after the Vite command and before
   * the flags sibujs adds, so a positional among them (a root) is never read
   * as the value of a bare `--host` or `--ssr`. On the command line these are
   * the arguments after `--` (`sibujs dev -- --strictPort`).
   */
  passthrough?: readonly string[];
}

/** The `--` pass-through arguments, each one argv element. See {@link ViteForwardOptions.passthrough}. */
export function passthroughArgs(options: ViteForwardOptions): string[] {
  return options.passthrough ? options.passthrough.map(String) : [];
}

/**
 * Whether the pass-through arguments set `flag` themselves, so sibujs does not
 * add its own copy. Vite reads a camelCase flag in kebab-case too, so
 * `--outDir` matches `--outDir x`, `--outDir=x`, `--out-dir x` and
 * `--out-dir=x`.
 */
export function passthroughHas(options: ViteForwardOptions, flag: string): boolean {
  const kebab = flag.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return passthroughArgs(options).some((arg) =>
    [flag, kebab].some((spelling) => arg === spelling || arg.startsWith(`${spelling}=`)),
  );
}

/**
 * How Vite spells each flag sibujs adds itself: the long form and Vite's short
 * alias, if it has one. A `Map`, because the arguments looked up in it include
 * user values (`--mode constructor`) that a plain object would find on its
 * prototype.
 */
const VITE_FLAG_SPELLINGS: ReadonlyMap<string, readonly string[]> = new Map([
  ["--port", ["--port"]],
  ["--host", ["--host"]],
  ["--ssr", ["--ssr"]],
  ["--mode", ["--mode", "-m"]],
  ["--config", ["--config", "-c"]],
]);

/** A flag sibujs adds that the `--` arguments set again. */
export interface PassthroughConflict {
  /** The flag as sibujs adds it (`--mode`). */
  flag: string;
  /** The `--` argument that sets it again (`-m`, `--mode=production`). */
  arg: string;
}

/**
 * The first flag among `added`, the arguments sibujs passes Vite, that the
 * `--` arguments also set, in any of Vite's spellings (`--mode x`,
 * `--mode=x`, `-m x`, `-m=x`). Vite would get the flag twice and keep one
 * value without a word, so `sibujs build --mode staging -- --mode production`
 * could build for the wrong environment. A flag set only after `--` is no
 * conflict.
 */
export function passthroughConflict(
  options: ViteForwardOptions,
  added: readonly string[],
): PassthroughConflict | undefined {
  const passthrough = passthroughArgs(options);
  for (const flag of added) {
    const spellings = VITE_FLAG_SPELLINGS.get(flag);
    if (!spellings) continue;
    const arg = passthrough.find((a) => spellings.some((s) => a === s || a.startsWith(`${s}=`)));
    if (arg !== undefined) return { flag, arg };
  }
  return undefined;
}

/**
 * Refuse `--` arguments Vite would not read as given, printing what was wrong
 * and exiting with code 1 before anything is spawned:
 *
 * - a `--` among them: Vite stops reading options there, so every flag after
 *   it, the ones sibujs adds included, would be dropped without a word
 *   (`sibujs build --mode staging -- --` would build in the default mode);
 * - a flag that sibujs adds and they set again (see {@link passthroughConflict}).
 */
export function exitOnPassthroughConflict(options: ViteForwardOptions, added: readonly string[]): void {
  if (passthroughArgs(options).includes("--")) {
    console.error(`${pc.red("✖")} A second -- is not passed to Vite.`);
    console.error(`  Vite ignores every flag after it, including the ones sibujs adds.`);
    process.exit(1);
  }
  const conflict = passthroughConflict(options, added);
  if (!conflict) return;
  console.error(
    `${pc.red("✖")} ${conflict.flag} is given twice: as a sibujs flag and as ${pc.yellow(JSON.stringify(conflict.arg))} after --.`,
  );
  console.error(`  Give it once, before -- or after it.`);
  process.exit(1);
}

/**
 * Every value given for an option in a raw argv, before any parsing: `--mode x`,
 * `--mode=x`, `-m x` and `-m=x`. Stops at `--`. A flag with nothing after it
 * gives `""`.
 *
 * The argument parser turns a numeric-looking value into a number (`010`
 * becomes `10`, `1e3` becomes `1000`) and an empty `--mode=` into something
 * else, so the commands read `--mode` and `--config` from here.
 */
export function readRawOption(argv: readonly string[], long: string, short?: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") break;
    if (arg === long || (short !== undefined && arg === short)) {
      const next = argv[i + 1];
      values.push(next === undefined || next === "--" ? "" : next);
      i++;
    } else if (arg.startsWith(`${long}=`)) {
      values.push(arg.slice(long.length + 1));
    } else if (short !== undefined && arg.startsWith(`${short}=`)) {
      values.push(arg.slice(short.length + 1));
    }
  }
  return values;
}

/**
 * Build the `--mode` / `--config` argv, shared by `dev`, `build` and
 * `preview`. The `--` pass-through arguments are not included: see
 * {@link passthroughArgs}.
 *
 * Every value stays one argv element. A `--mode` or `--config` value that is
 * empty or starts with `-` is refused through `onInvalid`: Vite would read it
 * as another flag rather than as the value. (cac turns a numeric value such as
 * `--mode 2` into a number; it is forwarded as its string form.)
 *
 * @param onInvalid Called with the flag name and the rejected value; must not return.
 * @returns The arguments to add after the command's own ones.
 */
export function buildForwardArgs(
  options: ViteForwardOptions,
  onInvalid: (flag: "--mode" | "--config", value: string) => never,
): string[] {
  const args: string[] = [];

  for (const flag of ["--mode", "--config"] as const) {
    const raw = flag === "--mode" ? options.mode : options.config;
    if (raw === undefined || raw === null) continue;
    const value = String(raw);
    if (value.length === 0 || value.startsWith("-")) onInvalid(flag, value);
    args.push(flag, value);
  }

  return args;
}

/** What each flag whose value can be refused expects, for the error message. */
const EXPECTED_VALUE = {
  "--mode": "a non-empty mode name",
  "--config": "a non-empty config file path",
  "--host": "a host address",
  "--ssr": "a server entry path",
} as const;

/**
 * The `onInvalid` handler the commands give {@link buildForwardArgs}, and the
 * one for a `--host` or `--ssr` value Vite would read as a flag: print what was
 * wrong and exit with code 1 before anything is spawned.
 */
export function exitOnInvalidForwardArg(flag: keyof typeof EXPECTED_VALUE, value: string): never {
  console.error(`${pc.red("✖")} Invalid ${flag} ${pc.yellow(JSON.stringify(value))}.`);
  console.error(`  Expected ${EXPECTED_VALUE[flag]} that does not start with "-".`);
  process.exit(1);
}

/**
 * Build the `--host` / `--port` argv shared by `dev` and `preview`.
 *
 * `host` is passed through verbatim as a single argv element: Vite decides what
 * is a valid interface, and no value of it can become executable syntax here.
 * A host that starts with `-` (`--host=--`, `--host=-m`) is refused through
 * `onInvalidHost`: Vite would read it as another flag, and a `--` would make
 * it drop every flag after it. An invalid port is a hard failure rather than
 * something quietly dropped.
 */
export function buildServerArgs(
  options: { port?: number | string; host?: string | boolean },
  onInvalidPort: (value: string) => never,
  onInvalidHost: (value: string) => never = (value) => exitOnInvalidForwardArg("--host", value),
): string[] {
  const args: string[] = [];

  if (options.port !== undefined && options.port !== null && options.port !== "") {
    const port = parsePort(options.port);
    if (port === null) onInvalidPort(String(options.port));
    args.push("--port", String(port));
  }

  if (options.host === true) {
    args.push("--host");
  } else if (typeof options.host === "string" && options.host.length > 0) {
    if (options.host.startsWith("-")) onInvalidHost(options.host);
    args.push("--host", options.host);
  }

  return args;
}
