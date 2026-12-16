import pc from "picocolors";
import {
  buildForwardArgs,
  buildServerArgs,
  exitOnInvalidForwardArg,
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
 * Start the project's Vite dev server: `vite [...passthrough] [--port]
 * [--host] [--mode] [--config]`.
 */
export function dev(options: DevOptions, runnerOptions: RunViteOptions = {}) {
  const args = passthroughArgs(options);
  args.push(
    ...buildServerArgs(options, (value) => {
      console.error(`${pc.red("✖")} Invalid --port ${pc.yellow(JSON.stringify(value))}.`);
      console.error(`  Expected a whole number between 1 and 65535.`);
      process.exit(1);
    }),
  );
  args.push(...buildForwardArgs(options, exitOnInvalidForwardArg));

  console.log(`${pc.cyan("sibujs")} ${pc.dim("starting dev server...")}\n`);

  return runVite(args, {
    forwardSignals: true,
    onClose: (code) => process.exit(code),
    ...runnerOptions,
  });
}
