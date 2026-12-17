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

/** Options of `sibujs preview`. `mode`, `config` and `passthrough` are forwarded to Vite. */
export interface PreviewOptions extends ViteForwardOptions {
  port?: number | string;
  /** String when `--host <addr>` is used, true when bare `--host` is used */
  host?: string | boolean;
}

/**
 * Serve the production build: `vite preview [...passthrough] [--port]
 * [--host] [--mode] [--config]`.
 */
export function preview(options: PreviewOptions, runnerOptions: RunViteOptions = {}) {
  const own = [
    ...buildServerArgs(options, (value) => {
      console.error(`${pc.red("✖")} Invalid --port ${pc.yellow(JSON.stringify(value))}.`);
      console.error(`  Expected a whole number between 1 and 65535.`);
      process.exit(1);
    }),
    ...buildForwardArgs(options, exitOnInvalidForwardArg),
  ];
  exitOnPassthroughConflict(options, own);
  const args = [...passthroughArgs(options), ...own];

  console.log(`${pc.cyan("sibujs")} ${pc.dim("previewing production build...")}\n`);

  return runVite(["preview", ...args], {
    forwardSignals: true,
    onClose: (code) => process.exit(code),
    ...runnerOptions,
  });
}
