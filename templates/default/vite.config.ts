import { defineConfig } from "vite";
import { sibuVitePlugin } from "sibujs/build";
{{TAILWIND_IMPORT}}
export default defineConfig({
  // The SibuJS plugin turns SibuJS's development warnings on in the dev
  // server (`__SIBU_DEV__`) and removes them from production builds.
  plugins: [
    {{TAILWIND_PLUGIN}}sibuVitePlugin(),
  ],
});
