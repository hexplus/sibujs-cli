import cac from "cac";
import pc from "picocolors";
import { exitOnInvalidForwardArg, readRawOption } from "./lib/vite-runner.js";

const cli = cac("sibujs");

cli
  .command("create [name]", "Create a new Sibu project")
  .option(
    "--ui [theme]",
    "Add sibujs-ui with a theme color (default, blue, green, red, orange, amber, yellow, teal, purple, violet, rose)",
  )
  .option("--router", "Add routing with example pages")
  .option("--tailwind", "Add Tailwind CSS without sibujs-ui")
  .option("--prerender", "Pre-render every route at build time (per-route head, sitemap, a fetched-data page)")
  .option("--ssr", "Pre-rendering plus a Node server that renders pages per request")
  .action(
    async (
      name?: string,
      options?: { tailwind?: boolean; ui?: string; router?: boolean; prerender?: boolean; ssr?: boolean },
    ) => {
      const { create } = await import("./commands/create.js");
      await create(name, {
        tailwind: options?.tailwind,
        ui: options?.ui,
        router: options?.router,
        prerender: options?.prerender,
        ssr: options?.ssr,
      });
    },
  );

cli
  .command("generate <type> <name>", "Generate a component")
  .alias("g")
  .action(async (type: string, name: string) => {
    const { generate } = await import("./commands/generate.js");
    generate(type, name);
  });

/**
 * The options cac hands the Vite-backed commands. cac reads a numeric value
 * (`--mode 2`) as a number, and collects every argument after `--` in `"--"`.
 */
interface ViteCommandFlags {
  mode?: string | number;
  config?: string | number;
  "--"?: string[];
}

/**
 * The value of `--mode` or `--config` as typed: cac's own reading turns
 * numeric-looking values into numbers and loses an empty `--mode=`. Given more
 * than once is an error (cac would join the values).
 */
function rawFlag(parsed: string | number | undefined, long: "--mode" | "--config", short: string): string | undefined {
  const raw = readRawOption(process.argv.slice(2), long, short);
  if (raw.length > 1) {
    console.error(`${pc.red("✖")} ${long} given more than once.`);
    process.exit(1);
  }
  if (raw.length === 1) return raw[0];
  return parsed === undefined ? undefined : String(parsed);
}

/** `--mode` / `--config` and the `--` arguments, in the commands' option shape. */
function forwardFlags(options: ViteCommandFlags) {
  return {
    mode: rawFlag(options.mode, "--mode", "-m"),
    config: rawFlag(options.config, "--config", "-c"),
    passthrough: options["--"] ?? [],
  };
}

cli
  .command("dev", "Start Vite dev server (arguments after -- go to Vite)")
  .option("--port <port>", "Port number")
  .option("--host [host]", "Host address")
  .option("-m, --mode <mode>", "Vite mode (default: development)")
  .option("-c, --config <file>", "Vite config file (default: Vite's lookup)")
  .example("sibujs dev --config vite.admin.config.ts --mode staging")
  .example("sibujs dev -- --strictPort --open")
  .action(async (options: ViteCommandFlags & { port?: number | string; host?: string | boolean }) => {
    const { dev } = await import("./commands/dev.js");
    dev({ port: options.port, host: options.host, ...forwardFlags(options) });
  });

cli
  .command("build", "Build for production (arguments after -- go to Vite)")
  .option("--ssr [entry]", "Build for server-side rendering (with an entry: that server entry, into dist-server/)")
  .option("-m, --mode <mode>", "Vite mode (default: production)")
  .option("-c, --config <file>", "Vite config file (default: Vite's lookup)")
  .example("sibujs build --config vite.admin.config.ts --mode staging")
  .example("sibujs build -- --emptyOutDir")
  .action(async (options: ViteCommandFlags & { ssr?: boolean | string }) => {
    const { build } = await import("./commands/build.js");
    build({ ssr: options.ssr, ...forwardFlags(options) });
  });

cli
  .command("prerender", "Pre-render the built app again (all routes, or --routes for the pages whose data changed)")
  .option("--routes <list>", "Comma-separated routes, e.g. /,/products/mug")
  .option("-c, --config <file>", "Vite config file")
  .option("-m, --mode <mode>", "Vite mode to resolve the config in (default: production)")
  .action(async (options: ViteCommandFlags & { routes?: string }) => {
    if (options["--"]?.length) {
      console.error(`${pc.red("✖")} prerender takes no arguments after --.`);
      process.exit(1);
    }
    const { prerenderCommand } = await import("./commands/prerender.js");
    const { mode, config } = forwardFlags(options);
    for (const [flag, value] of [
      ["--mode", mode],
      ["--config", config],
    ] as const) {
      if (value !== undefined && (value.length === 0 || value.startsWith("-"))) exitOnInvalidForwardArg(flag, value);
    }
    process.exit(await prerenderCommand({ routes: options.routes, config, mode }));
  });

cli
  .command("preview", "Preview production build locally (arguments after -- go to Vite)")
  .option("--port <port>", "Port number")
  .option("--host [host]", "Host address")
  .option("-m, --mode <mode>", "Vite mode (default: production)")
  .option("-c, --config <file>", "Vite config file (default: Vite's lookup)")
  .example("sibujs preview --config vite.admin.config.ts")
  .example("sibujs preview -- --strictPort")
  .action(async (options: ViteCommandFlags & { port?: number | string; host?: string | boolean }) => {
    const { preview } = await import("./commands/preview.js");
    preview({ port: options.port, host: options.host, ...forwardFlags(options) });
  });

cli
  .command("lint [...paths]", "Lint source files for Sibu best practices (files or directories; default: src/)")
  .option("--warn-only", "Report findings but exit 0 (default: violations fail the command)")
  .action(async (paths: string[], options?: { warnOnly?: boolean }) => {
    const { lint } = await import("./commands/lint.js");
    lint(paths, { warnOnly: options?.warnOnly });
  });

cli.command("analyze", "Analyze Sibu bundle size impact").action(async () => {
  const { analyze } = await import("./commands/analyze.js");
  analyze();
});

/** Run a registry command, printing actionable failures without a stack trace. */
async function runRegistryCommand(task: () => Promise<void>) {
  try {
    await task();
  } catch (error) {
    const { CliError } = await import("./lib/registry/errors.js");
    if (error instanceof CliError) {
      console.error(`\n${pc.red("✖")} ${error.message}`);
      if (error.hint) console.error(pc.dim(error.hint.replace(/^/gm, "  ")));
    } else {
      console.error(`\n${pc.red("✖")} ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    }
    process.exit(1);
  }
}

cli
  .command("init", "Set up a project for sibujs-ui components (components.json, Tailwind, aliases, cn)")
  .option("--style <name>", "Color theme: default, blue, green, red, orange, amber, yellow, teal, purple, violet, rose")
  .option("--css <file>", "Project stylesheet to add the style @imports to (default: detected, or src/app.css)")
  .option("--force", "Regenerate components.json even if it exists")
  .option("--overwrite", "Replace base files that exist and differ")
  .option("-y, --yes", "Use defaults and never prompt")
  .option("--dry-run", "Show what would be written, write nothing")
  .option("--no-install", "Print the package install command instead of running it")
  .option("--registry <source>", "Registry directory or URL (default: the sibujs-ui registry on unpkg)")
  .option("--cwd <dir>", "Project directory (default: current directory)")
  .example("sibujs init")
  .example("sibujs init --style violet --yes")
  .example("sibujs init --registry ../sibujs-ui/dist/registry")
  .action((options: Record<string, any>) =>
    runRegistryCommand(async () => {
      const { init } = await import("./commands/init.js");
      await init({
        cwd: options.cwd,
        style: options.style,
        css: options.css,
        registry: options.registry,
        force: options.force,
        overwrite: options.overwrite,
        yes: options.yes,
        dryRun: options.dryRun,
        install: options.install,
      });
    }),
  );

cli
  .command("add [...components]", "Copy sibujs-ui components and their dependencies into the project")
  .option("--all", "Add every component in the registry")
  .option("--overwrite", "Replace files that exist and differ (default: ask, or skip when not interactive)")
  .option("-y, --yes", "Never prompt: skip conflicting files, create components.json with defaults if missing")
  .option("-p, --path <dir>", "Install components into this directory instead of paths.ui")
  .option("--dry-run", "Show what would be written, write nothing")
  .option("--no-install", "Print the package install command instead of running it")
  .option("--registry <source>", "Registry directory or URL (default: components.json, then the sibujs-ui registry)")
  .option("--cwd <dir>", "Project directory (default: current directory)")
  .example("sibujs add button")
  .example("sibujs add dialog dropdown-menu --dry-run")
  .example("sibujs add card --overwrite")
  .action((components: string[], options: Record<string, any>) =>
    runRegistryCommand(async () => {
      const { add } = await import("./commands/add.js");
      await add(components, {
        cwd: options.cwd,
        registry: options.registry,
        all: options.all,
        overwrite: options.overwrite,
        yes: options.yes,
        path: options.path,
        dryRun: options.dryRun,
        install: options.install,
      });
    }),
  );

cli
  .command("list", "List the components available in the registry")
  .alias("ls")
  .option("--type <type>", "Only one kind: ui, lib, style, theme (default: all)")
  .option("--json", "Print machine-readable JSON")
  .option("--registry <source>", "Registry directory or URL")
  .option("--cwd <dir>", "Project directory (default: current directory)")
  .example("sibujs list --type ui")
  .action((options: Record<string, any>) =>
    runRegistryCommand(async () => {
      const { list } = await import("./commands/list.js");
      await list({ cwd: options.cwd, registry: options.registry, type: options.type, json: options.json });
    }),
  );

cli.help();
cli.version("1.8.3");

cli.on("command:*", () => {
  console.error(pc.red(`Unknown command: ${cli.args.join(" ")}`));
  cli.outputHelp();
  process.exit(1);
});

try {
  cli.parse();
} catch (error) {
  // An argument-parsing failure is a user error, not a crash. `--port -1`, for
  // example, is read as an unknown `-1` flag before any command runs; printing
  // a stack trace for that helps nobody.
  console.error(`${pc.red("✖")} ${error instanceof Error ? error.message : String(error)}`);
  console.error(`  ${pc.dim("Run `sibujs --help` to see the available commands and options.")}`);
  process.exit(1);
}
