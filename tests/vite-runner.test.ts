import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { build } from "../src/commands/build";
import { dev } from "../src/commands/dev";
import { preview } from "../src/commands/preview";
import {
  buildForwardArgs,
  readRawOption,
  buildServerArgs,
  parsePort,
  passthroughConflict,
  resolveViteBin,
  runVite,
  ViteNotFoundError,
} from "../src/lib/vite-runner";

/**
 * Regression tests for the shell-injection defect.
 *
 * Nothing here executes a real payload. A fake spawn captures the executable
 * and the argv array, and the assertions prove that hostile input arrives as
 * one inert argument rather than as shell syntax.
 */

interface SpawnCall {
  command: string;
  args: string[];
  options: Record<string, unknown>;
}

type FakeChild = EventEmitter & { kill: ReturnType<typeof vi.fn>; closed?: boolean };

/** Every child created during a test, so the suite can close them afterwards. */
const liveChildren: FakeChild[] = [];

function makeFakeSpawn() {
  const calls: SpawnCall[] = [];
  const children: FakeChild[] = [];

  const spawnFn = vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
    calls.push({ command, args, options });
    const child: FakeChild = Object.assign(new EventEmitter(), { kill: vi.fn() });
    children.push(child);
    liveChildren.push(child);
    return child as never;
  });

  return { calls, children, spawnFn: spawnFn as never };
}

// Closing the children lets the runner detach its signal forwarders, which
// keeps the suite from accumulating process listeners across tests.
afterEach(() => {
  for (const child of liveChildren.splice(0)) {
    if (!child.closed) {
      child.closed = true;
      child.emit("close", 0);
    }
  }
});

const FAKE_VITE = "/fake/node_modules/vite/bin/vite.js";
const resolveBin = () => FAKE_VITE;

/** Payloads that a shell would interpret but an argv array must not. */
const HOSTILE_HOSTS = [
  "$(touch /tmp/pwned)",
  "`touch /tmp/pwned`",
  "127.0.0.1; touch /tmp/pwned",
  "127.0.0.1 && touch /tmp/pwned",
  "127.0.0.1 | tee /tmp/pwned",
  "127.0.0.1 > /tmp/pwned",
  "host with spaces",
  "a&b",
  "$IFS$(id)",
  "'; rm -rf / #",
];

describe("vite-runner: no shell, ever", () => {
  it("never passes shell: true", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj" });
    expect(calls).toHaveLength(1);
    expect(calls[0].options.shell).toBe(false);
  });

  it("runs vite through the current Node executable, not a PATH lookup", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj" });
    expect(calls[0].command).toBe(process.execPath);
    expect(calls[0].args[0]).toBe(FAKE_VITE);
  });

  it("never invokes npx, which could download vite from the registry", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj" });
    expect(calls[0].command).not.toContain("npx");
    expect(calls[0].args.join(" ")).not.toContain("npx");
  });

  it("inherits stdio and preserves the working directory", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/some/project" });
    expect(calls[0].options.stdio).toBe("inherit");
    expect(calls[0].options.cwd).toBe("/some/project");
  });
});

describe("dev --host: hostile values stay inert arguments", () => {
  for (const host of HOSTILE_HOSTS) {
    it(`keeps ${JSON.stringify(host)} as exactly one argv element`, () => {
      const { calls, spawnFn } = makeFakeSpawn();
      dev({ host }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });

      const args = calls[0].args;
      // The payload is present verbatim, as its own element...
      expect(args).toContain(host);
      expect(args.filter((a) => a === host)).toHaveLength(1);
      // ...immediately after --host, and never merged into a command string.
      expect(args[args.indexOf("--host") + 1]).toBe(host);
      expect(calls[0].options.shell).toBe(false);
      // The executable is Node, so nothing can reinterpret the payload.
      expect(calls[0].command).toBe(process.execPath);
    });
  }

  it("does not execute a literal $(...) host", () => {
    const marker = path.join(os.tmpdir(), `sibujs-cli-should-not-exist-${process.pid}`);
    const { calls, spawnFn } = makeFakeSpawn();
    dev({ host: `$(node -e "require('fs').writeFileSync('${marker}','x')")` }, {
      spawnFn,
      resolveBin,
      cwd: "/proj",
      onClose: () => {},
    });
    expect(fs.existsSync(marker)).toBe(false);
    expect(calls[0].options.shell).toBe(false);
  });
});

describe("preview --host: hostile values stay inert arguments", () => {
  for (const host of HOSTILE_HOSTS.slice(0, 5)) {
    it(`keeps ${JSON.stringify(host)} as exactly one argv element`, () => {
      const { calls, spawnFn } = makeFakeSpawn();
      preview({ host }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
      const args = calls[0].args;
      expect(args[1]).toBe("preview");
      expect(args[args.indexOf("--host") + 1]).toBe(host);
      expect(calls[0].options.shell).toBe(false);
    });
  }
});

describe("port validation", () => {
  it.each([
    ["1", 1],
    ["80", 80],
    ["3000", 3000],
    ["65535", 65535],
    [3000, 3000],
  ])("accepts %s", (input, expected) => {
    expect(parsePort(input as string | number)).toBe(expected);
  });

  it.each([
    "0",
    "-1",
    "65536",
    "99999",
    "3000.5",
    "NaN",
    "",
    " ",
    "abc",
    "3000abc",
    "3000 ",
    " 3000",
    "+3000",
    "0x1f90",
    "1e4",
    "3000;rm -rf /",
    "$(id)",
    "3000|whoami",
    "8080&&touch /tmp/pwned",
  ])("rejects %j", (input) => {
    expect(parsePort(input)).toBeNull();
  });

  it("rejects a malicious port before anything is spawned", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    const onInvalid = vi.fn(() => {
      throw new Error("invalid port");
    });
    expect(() => buildServerArgs({ port: "3000; touch /tmp/pwned" }, onInvalid as never)).toThrow("invalid port");
    expect(onInvalid).toHaveBeenCalledWith("3000; touch /tmp/pwned");
    expect(calls).toHaveLength(0);
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it("forwards a valid port as its own argument", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    dev({ port: 4321 }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    const args = calls[0].args;
    expect(args[args.indexOf("--port") + 1]).toBe("4321");
  });
});

describe("argument forwarding is preserved", () => {
  it("dev with no options", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    dev({}, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE]);
  });

  it("dev --host (bare) stays a flag with no value", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    dev({ host: true }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "--host"]);
  });

  it("dev --host <address>", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    dev({ host: "0.0.0.0" }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "--host", "0.0.0.0"]);
  });

  it("dev --port and --host together", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    dev({ port: 3000, host: "::1" }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "--port", "3000", "--host", "::1"]);
  });

  it("accepts valid IPv4, IPv6, hostname and wildcard hosts unchanged", () => {
    for (const host of ["127.0.0.1", "0.0.0.0", "::1", "::", "localhost", "my-host.local", "true"]) {
      const { calls, spawnFn } = makeFakeSpawn();
      dev({ host }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
      expect(calls[0].args).toEqual([FAKE_VITE, "--host", host]);
    }
  });

  it("preview --host (bare)", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    preview({ host: true }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "preview", "--host"]);
  });

  it("preview --port", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    preview({ port: 5000 }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "preview", "--port", "5000"]);
  });

  it("build", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    build({}, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "build"]);
  });

  it("build --ssr", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    build({ ssr: true }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "build", "--ssr"]);
  });

  it("build --ssr <entry> builds that server entry into dist-server/", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    build({ ssr: "src/entry-server.ts" }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    expect(calls[0].args).toEqual([FAKE_VITE, "build", "--ssr", "src/entry-server.ts", "--outDir", "dist-server"]);
  });
});

describe("--mode, --config and -- pass-through reach Vite", () => {
  const runner = () => {
    const fake = makeFakeSpawn();
    return { ...fake, options: { spawnFn: fake.spawnFn, resolveBin, cwd: "/proj", onClose: () => {} } };
  };

  it("dev --mode --config", () => {
    const { calls, options } = runner();
    dev({ mode: "staging", config: "vite.admin.config.ts" }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "--mode", "staging", "--config", "vite.admin.config.ts"]);
  });

  it("dev puts the -- arguments first, then --port/--host and the forwarded flags", () => {
    const { calls, options } = runner();
    dev({ port: 4000, host: true, mode: "staging", passthrough: ["--strictPort", "--open"] }, options);
    expect(calls[0].args).toEqual([
      FAKE_VITE,
      "dev",
      "--strictPort",
      "--open",
      "--port",
      "4000",
      "--host",
      "--mode",
      "staging",
    ]);
  });

  it("a positional after -- is never read as the value of a bare --host or --ssr", () => {
    const { calls, options } = runner();
    dev({ host: true, passthrough: ["apps/admin"] }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "dev", "apps/admin", "--host"]);
    build({ ssr: true, passthrough: ["apps/admin"] }, options);
    expect(calls[1].args).toEqual([FAKE_VITE, "build", "apps/admin", "--ssr"]);
  });

  it.each([
    [["--outDir", "build/server"]],
    [["--outDir=build/server"]],
    [["--out-dir", "build/server"]],
    [["--out-dir=build/server"]],
  ])("build --ssr <entry> -- %j keeps that output directory, without --outDir dist-server", (passthrough) => {
    const { calls, options } = runner();
    build({ ssr: "src/entry-server.ts", passthrough }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "build", ...passthrough, "--ssr", "src/entry-server.ts"]);
    expect(calls[0].args).not.toContain("dist-server");
  });

  it("build --ssr <entry> leaves out its --outDir dist-server when -- gives an --outDir", () => {
    const { calls, options } = runner();
    build({ ssr: "src/entry-server.ts", passthrough: ["--outDir", "build/server"] }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "build", "--outDir", "build/server", "--ssr", "src/entry-server.ts"]);
    build({ ssr: "src/entry-server.ts", passthrough: ["--outDir=out"] }, options);
    expect(calls[1].args).toEqual([FAKE_VITE, "build", "--outDir=out", "--ssr", "src/entry-server.ts"]);
  });

  it("build --mode --config with --ssr <entry> and pass-through", () => {
    const { calls, options } = runner();
    build(
      { ssr: "src/entry-server.ts", mode: "staging", config: "apps/admin/vite.config.ts", passthrough: ["--sourcemap"] },
      options,
    );
    expect(calls[0].args).toEqual([
      FAKE_VITE,
      "build",
      "--sourcemap",
      "--ssr",
      "src/entry-server.ts",
      "--outDir",
      "dist-server",
      "--mode",
      "staging",
      "--config",
      "apps/admin/vite.config.ts",
    ]);
  });

  it("build with only pass-through arguments", () => {
    const { calls, options } = runner();
    build({ passthrough: ["--emptyOutDir"] }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "build", "--emptyOutDir"]);
  });

  it("preview --mode --config --port and pass-through", () => {
    const { calls, options } = runner();
    preview({ port: 5000, mode: "staging", config: "vite.admin.config.ts", passthrough: ["--strictPort"] }, options);
    expect(calls[0].args).toEqual([
      FAKE_VITE,
      "preview",
      "--strictPort",
      "--port",
      "5000",
      "--mode",
      "staging",
      "--config",
      "vite.admin.config.ts",
    ]);
  });

  it.each([
    [["build"], ["dev", "build"]],
    [["preview"], ["dev", "preview"]],
    [["optimize"], ["dev", "optimize"]],
    [["my-app"], ["dev", "my-app"]],
    [["--host", "0.0.0.0"], ["dev", "--host", "0.0.0.0"]],
    [["build", "--strictPort"], ["dev", "build", "--strictPort"]],
  ])("dev -- %j never runs another Vite command: vite %j", (passthrough, expected) => {
    const { calls, options } = runner();
    dev({ passthrough }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, ...expected]);
  });

  it("dev -- build keeps build a root when sibujs adds --port, --host and --mode", () => {
    const { calls, options } = runner();
    dev({ port: 4000, host: true, mode: "staging", passthrough: ["build"] }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "dev", "build", "--port", "4000", "--host", "--mode", "staging"]);
  });

  it("dev without -- arguments passes Vite the same arguments as before", () => {
    const { calls, options } = runner();
    dev({}, options);
    dev({ port: 3000, host: "0.0.0.0", mode: "staging" }, options);
    expect(calls[0].args).toEqual([FAKE_VITE]);
    expect(calls[1].args).toEqual([FAKE_VITE, "--port", "3000", "--host", "0.0.0.0", "--mode", "staging"]);
  });

  it("an empty pass-through list adds nothing", () => {
    const { calls, options } = runner();
    dev({ passthrough: [] }, options);
    expect(calls[0].args).toEqual([FAKE_VITE]);
  });

  it("forwards a numeric --mode (as the argument parser delivers it) as a string", () => {
    expect(buildForwardArgs({ mode: 2 }, () => {
      throw new Error("unexpected");
    })).toEqual(["--mode", "2"]);
  });

  it("keeps hostile --config and pass-through values as single inert argv elements", () => {
    const { calls, options } = runner();
    const config = "vite.config.ts; touch /tmp/pwned";
    dev({ config, passthrough: ["$(id)", "a b"] }, options);
    expect(calls[0].args).toEqual([FAKE_VITE, "dev", "$(id)", "a b", "--config", config]);
    expect(calls[0].options.shell).toBe(false);
  });

  it.each([
    [["--mode", "010"], ["010"]],
    [["--mode=1e3"], ["1e3"]],
    [["-m", "staging"], ["staging"]],
    [["-m=staging"], ["staging"]],
    [["--mode="], [""]],
    [["--mode"], [""]],
    [["--mode", "a", "--mode", "b"], ["a", "b"]],
    [["--port", "3000", "--", "--mode", "x"], []],
  ] as const)("readRawOption reads %j as typed", (argv, values) => {
    expect(readRawOption(argv, "--mode", "-m")).toEqual(values);
  });

  it.each([
    ["--mode", { mode: "" }, ""],
    ["--mode", { mode: "--open" }, "--open"],
    ["--config", { config: "-x" }, "-x"],
  ] as const)("refuses %s %j before anything is spawned", (flag, value, raw) => {
    const onInvalid = vi.fn((): never => {
      throw new Error("invalid");
    });
    expect(() => buildForwardArgs(value, onInvalid)).toThrow("invalid");
    expect(onInvalid).toHaveBeenCalledWith(flag, raw);
  });
});

describe("exit-code propagation and signal forwarding", () => {
  it("propagates the child's exit code", () => {
    const { children, spawnFn } = makeFakeSpawn();
    const onClose = vi.fn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj", onClose });
    children[0].emit("close", 3);
    expect(onClose).toHaveBeenCalledWith(3);
  });

  it("treats a null exit code as 0", () => {
    const { children, spawnFn } = makeFakeSpawn();
    const onClose = vi.fn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj", onClose });
    children[0].emit("close", null);
    expect(onClose).toHaveBeenCalledWith(0);
  });

  it("forwards SIGINT and SIGTERM to the child when requested", () => {
    const { children, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj", forwardSignals: true, onClose: () => {} });
    process.emit("SIGINT");
    process.emit("SIGTERM");
    expect(children[0].kill).toHaveBeenCalledWith("SIGINT");
    expect(children[0].kill).toHaveBeenCalledWith("SIGTERM");
  });

  it("does not register signal handlers when not requested", () => {
    const { children, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
    process.emit("SIGINT");
    expect(children[0].kill).not.toHaveBeenCalled();
  });

  it("detaches its signal handlers once the child closes", () => {
    const before = process.listenerCount("SIGINT");
    const { children, spawnFn } = makeFakeSpawn();
    runVite(["build"], { spawnFn, resolveBin, cwd: "/proj", forwardSignals: true, onClose: () => {} });
    expect(process.listenerCount("SIGINT")).toBe(before + 1);
    children[0].emit("close", 0);
    expect(process.listenerCount("SIGINT")).toBe(before);
  });
});

describe("a flag sibujs passes is not set again after --", () => {
  it.each([
    [["--mode", "staging"], ["--mode", "production"], "--mode", "--mode"],
    [["--mode", "staging"], ["--mode=production"], "--mode", "--mode=production"],
    [["--mode", "staging"], ["-m", "production"], "--mode", "-m"],
    [["--mode", "staging"], ["-m=production"], "--mode", "-m=production"],
    [["--config", "a.ts"], ["-c", "b.ts"], "--config", "-c"],
    [["--config", "a.ts"], ["--config=b.ts"], "--config", "--config=b.ts"],
    [["--port", "3000"], ["--port=4000"], "--port", "--port=4000"],
    [["--host"], ["--host", "0.0.0.0"], "--host", "--host"],
    [["--ssr", "src/entry-server.ts"], ["--ssr"], "--ssr", "--ssr"],
  ])("sibujs %j with -- %j is a conflict on %s", (added, passthrough, flag, arg) => {
    expect(passthroughConflict({ passthrough }, added)).toEqual({ flag, arg });
  });

  it.each([
    [[], ["--mode", "production"]],
    [["--mode", "staging"], ["--strictPort", "apps/admin"]],
    [["--mode", "staging"], ["--modeX"]],
    [["--ssr", "src/entry-server.ts", "--outDir", "dist-server"], ["--emptyOutDir"]],
    [["--config", "a.ts"], ["--configLoader", "runner"]],
  ])("sibujs %j with -- %j is no conflict", (added, passthrough) => {
    expect(passthroughConflict({ passthrough }, added)).toBeUndefined();
  });

  function refused(run: (options: { spawnFn: never; resolveBin: typeof resolveBin; cwd: string }) => void) {
    const { calls, spawnFn } = makeFakeSpawn();
    const errors: string[] = [];
    const error = vi.spyOn(console, "error").mockImplementation((msg?: unknown) => {
      errors.push(String(msg));
    });
    const exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    try {
      expect(() => run({ spawnFn, resolveBin, cwd: "/proj" })).toThrow("exit 1");
    } finally {
      error.mockRestore();
      exit.mockRestore();
    }
    expect(calls).toHaveLength(0);
    return errors.join("\n");
  }

  it("build --mode staging -- --mode production exits before Vite starts", () => {
    const output = refused((o) => build({ mode: "staging", passthrough: ["--mode", "production"] }, o));
    expect(output).toContain("--mode is given twice");
    expect(output).toContain('"--mode"');
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "a --mode or --config value named %s is no flag and no conflict",
    (value) => {
      expect(passthroughConflict({ passthrough: ["--emptyOutDir"] }, ["--mode", value])).toBeUndefined();
      expect(passthroughConflict({ passthrough: [value] }, ["--config", value])).toBeUndefined();
      const { calls, spawnFn } = makeFakeSpawn();
      build({ mode: value, config: value, passthrough: ["--emptyOutDir"] }, { spawnFn, resolveBin, cwd: "/proj", onClose: () => {} });
      expect(calls[0].args).toEqual([FAKE_VITE, "build", "--emptyOutDir", "--mode", value, "--config", value]);
    },
  );

  it.each([
    ["build", (o: never) => build({ mode: "staging", passthrough: ["--"] }, o)],
    ["build --ssr", (o: never) => build({ ssr: "src/entry-server.ts", passthrough: ["--sourcemap", "--", "x"] }, o)],
    ["dev", (o: never) => dev({ port: 4000, passthrough: ["apps/admin", "--"] }, o)],
    ["preview", (o: never) => preview({ passthrough: ["--"] }, o)],
  ])("%s refuses a second -- after --, which would drop the flags after it", (_name, run) => {
    const output = refused((o) => run(o as never));
    expect(output).toContain("A second -- is not passed to Vite");
  });

  it.each([
    ["dev --host=-- --mode staging", "Invalid --host", (o: never) => dev({ host: "--", mode: "staging" }, o)],
    ["dev --host=-m", "Invalid --host", (o: never) => dev({ host: "-m", passthrough: ["apps/admin"] }, o)],
    ["preview --host=-- --port 5000", "Invalid --host", (o: never) => preview({ host: "--", port: 5000 }, o)],
    ["build --ssr=-- --mode staging", "Invalid --ssr", (o: never) => build({ ssr: "--", mode: "staging" }, o)],
    ["build --ssr=-m", "Invalid --ssr", (o: never) => build({ ssr: "-m", passthrough: ["--sourcemap"] }, o)],
  ])("%s exits before Vite starts: Vite would read the value as a flag", (_name, message, run) => {
    const output = refused((o) => run(o as never));
    expect(output).toContain(message);
    expect(output).toContain('that does not start with "-"');
  });

  it("buildServerArgs refuses a host that starts with - through onInvalidHost", () => {
    const onInvalidHost = vi.fn((value: string): never => {
      throw new Error(`invalid host ${value}`);
    });
    const onInvalidPort = (): never => {
      throw new Error("unexpected");
    };
    expect(() => buildServerArgs({ host: "--" }, onInvalidPort, onInvalidHost)).toThrow("invalid host --");
    expect(() => buildServerArgs({ host: "-x" }, onInvalidPort, onInvalidHost)).toThrow("invalid host -x");
    expect(buildServerArgs({ host: "a-b.local" }, onInvalidPort, onInvalidHost)).toEqual(["--host", "a-b.local"]);
    expect(onInvalidHost).toHaveBeenCalledTimes(2);
  });

  it("dev --config and preview --port refuse the same flag after --", () => {
    expect(refused((o) => dev({ config: "a.ts", passthrough: ["build", "-c=b.ts"] }, o))).toContain(
      "--config is given twice",
    );
    expect(refused((o) => preview({ port: 5000, passthrough: ["--port", "6000"] }, o))).toContain(
      "--port is given twice",
    );
  });
});

describe("the CLI boundary: --port, --mode, --config and -- arguments", () => {
  const CLI = path.resolve(__dirname, "..", "dist", "index.js");
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sibujs-cli-port-"));
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "port-fixture" }));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function runDev(args: string[]) {
    return runCli(["dev", ...args]);
  }

  function runCli(args: string[]) {
    try {
      execFileSync(process.execPath, [CLI, ...args], {
        cwd: dir,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { code: 0, output: "" };
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string };
      return { code: e.status ?? 1, output: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  }

  it.each([
    "--port=0",
    "--port=-1",
    "--port=65536",
    "--port=99999",
    "--port=3000.5",
    "--port=abc",
    "--port=3000;rm -rf /",
    "--port=$(id)",
  ])("rejects %s with a clear message and no stack trace", (arg) => {
    const result = runDev([arg]);
    expect(result.code).not.toBe(0);
    expect(result.output).toContain("Invalid --port");
    expect(result.output).not.toContain("at Object.");
  });

  it.each([
    ["build", "--mode", "constructor", "--", "--emptyOutDir"],
    ["dev", "--config", "toString", "--", "--strictPort"],
    ["preview", "--mode", "__proto__", "--", "--strictPort"],
    ["dev", "--mode", "staging", "--config", "vite.admin.config.ts"],
    ["dev", "-m", "staging", "-c", "vite.admin.config.ts", "--", "--strictPort"],
    ["build", "--mode", "staging", "--config", "vite.admin.config.ts", "--", "--sourcemap"],
    ["preview", "--mode", "staging", "--config", "vite.admin.config.ts", "--", "--strictPort"],
  ])("accepts %s with --mode, --config and -- arguments (fails only on the missing Vite)", (...argv) => {
    const result = runCli(argv);
    expect(result.code).not.toBe(0);
    expect(result.output).not.toContain("Unknown option");
    expect(result.output).toContain("Could not find Vite");
  });

  it.each([
    [["build", "--mode", "staging", "--", "--mode", "production"], "--mode is given twice"],
    [["dev", "-m", "staging", "--", "-m=production"], "--mode is given twice"],
    [["preview", "--config", "a.ts", "--", "-c", "b.ts"], "--config is given twice"],
    [["build", "--mode", "staging", "--", "--"], "A second -- is not passed to Vite"],
    [["dev", "--", "--strictPort", "--", "--port", "4000"], "A second -- is not passed to Vite"],
    [["dev", "--host=--", "--mode", "staging"], "Invalid --host"],
    [["preview", "--host=-m", "--port", "5000"], "Invalid --host"],
    [["build", "--ssr=--", "--mode", "staging"], "Invalid --ssr"],
  ])("%j exits with code 1 before Vite starts", (argv, message) => {
    const result = runCli(argv);
    expect(result.code).toBe(1);
    expect(result.output).toContain(message);
    expect(result.output).not.toContain("Could not find Vite");
  });

  it.each([
    ["dev", "--mode=--open", "Invalid --mode"],
    ["build", "--config=-x", "Invalid --config"],
  ])("%s rejects %s with a clear message", (command, arg, message) => {
    const result = runCli([command, arg]);
    expect(result.code).toBe(1);
    expect(result.output).toContain(message);
    expect(result.output).not.toContain("Could not find Vite");
  });

  it("rejects a separated negative port without crashing", () => {
    // cac reads `-1` as an unknown flag before the command runs; that must
    // still be a clean message rather than an unhandled CACError stack.
    const result = runDev(["--port", "-1"]);
    expect(result.code).not.toBe(0);
    expect(result.output).toContain("Unknown option");
    expect(result.output).not.toContain("at Command.checkUnknownOptions");
  });
});

describe("missing local vite", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sibujs-cli-novite-"));
    fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ name: "no-vite" }));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("resolveViteBin throws ViteNotFoundError", () => {
    expect(() => resolveViteBin(tmpDir)).toThrow(ViteNotFoundError);
  });

  it("runVite reports an actionable error, spawns nothing and yields a nonzero code", () => {
    const { calls, spawnFn } = makeFakeSpawn();
    const onClose = vi.fn();
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((msg?: unknown) => {
      errors.push(String(msg));
    });

    const child = runVite(["build"], { spawnFn, cwd: tmpDir, onClose });

    spy.mockRestore();
    expect(child).toBeNull();
    expect(calls).toHaveLength(0);
    expect(onClose).toHaveBeenCalledWith(1);
    const output = errors.join("\n");
    expect(output).toContain("Could not find Vite");
    expect(output).toContain("npm install --save-dev vite");
  });

  it("resolves a real vite installation from a project directory", () => {
    // This repository has no vite; the sibling docs site does. Resolution is
    // package-based, so it must work from that project's directory.
    const sibling = path.resolve(__dirname, "..", "..", "sibujs-web");
    if (!fs.existsSync(path.join(sibling, "node_modules", "vite"))) {
      // Nothing to assert against in this checkout.
      expect(true).toBe(true);
      return;
    }
    const bin = resolveViteBin(sibling);
    expect(fs.existsSync(bin)).toBe(true);
    expect(bin.replace(/\\/g, "/")).toContain("/vite/");
    // Never the platform-specific shim, which needs a shell on Windows.
    expect(bin.endsWith(".CMD")).toBe(false);
    expect(bin.endsWith(".cmd")).toBe(false);
  });
});
