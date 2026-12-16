import pc from "picocolors";
import {
  buildForwardArgs,
  exitOnInvalidForwardArg,
  passthroughArgs,
  passthroughHas,
  type RunViteOptions,
  runVite,
  type ViteForwardOptions,
} from "../lib/vite-runner.js";

/** Options of `sibujs build`. `mode`, `config` and `passthrough` are forwarded to Vite. */
export interface BuildOptions extends ViteForwardOptions {
  /** `true`: Vite's own `--ssr`. A path: build that server entry into `dist-server/`. */
  ssr?: boolean | string;
}

/**
 * Build for production: `vite build [...passthrough] [--ssr [entry] --outDir
 * dist-server] [--mode] [--config]`. A pass-through `--outDir` replaces
 * `dist-server`.
 */
export function build(options: BuildOptions, runnerOptions: RunViteOptions = {}) {
  const args = ["build", ...passthroughArgs(options)];
  if (typeof options.ssr === "string") {
    args.push("--ssr", options.ssr);
    if (!passthroughHas(options, "--outDir")) args.push("--outDir", "dist-server");
  } else if (options.ssr) args.push("--ssr");
  args.push(...buildForwardArgs(options, exitOnInvalidForwardArg));

  console.log(`${pc.cyan("sibujs")} ${pc.dim("building for production...")}\n`);

  return runVite(args, {
    onClose: (code) => {
      if (code === 0) {
        console.log(`\n${pc.green("✔")} Build complete.`);
      } else {
        console.error(`\n${pc.red("✖")} Build failed.`);
      }
      process.exit(code === 0 ? 0 : (code ?? 1));
    },
    ...runnerOptions,
  });
}
