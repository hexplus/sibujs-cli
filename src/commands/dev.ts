import pc from "picocolors";
import {
  buildForwardArgs,
  buildServerArgs,
  exitOnInvalidForwardArg,
  exitOnPassthroughConflict,
  passthroughArgs,
  type RunViteOptions,
  runVite,
  type ViteForwardOptions,
} from "../lib/vite-runner.js";

/** Options of `sibujs dev`. `mode`, `config` and `passthrough` are forwarded to Vite. */
export interface DevOptions extends ViteForwardOptions {
  port?: number | string;
  /** String when `--host <addr>` is used, true when bare `--host` is used */
  host?: string | boolean;
}

/**
 * Start the project's Vite dev server: `vite [dev ...passthrough] [--port]
 * [--host] [--mode] [--config]`.
 */
export function dev(options: DevOptions, runnerOptions: RunViteOptions = {}) {
  // Vite reads a first positional that names one of its commands as that
  // command, so `sibujs dev -- build` would run `vite build`. With `--`
  // arguments the dev command is named, and every positional after it is a
  // root. Without them Vite gets the same arguments as before.
  const passthrough = passthroughArgs(options);
  const own = [
    ...buildServerArgs(options, (value) => {
      console.error(`${pc.red("✖")} Invalid --port ${pc.yellow(JSON.stringify(value))}.`);
      console.error(`  Expected a whole number between 1 and 65535.`);
      process.exit(1);
    }),
    ...buildForwardArgs(options, exitOnInvalidForwardArg),
  ];
  exitOnPassthroughConflict(options, own);
  const args = passthrough.length > 0 ? ["dev", ...passthrough, ...own] : own;

  console.log(`${pc.cyan("sibujs")} ${pc.dim("starting dev server...")}\n`);

  return runVite(args, {
    forwardSignals: true,
    onClose: (code) => process.exit(code),
    ...runnerOptions,
  });
}
