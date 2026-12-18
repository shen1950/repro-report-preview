import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { widget: "src/widget-host.ts" },
  format: ["iife"],
  platform: "browser",
  target: "es2022",
  
  dts: false,
  outDir: "dist",
  outExtensions: () => ({ js: ".js" }),
  clean: true,
  sourcemap: false,
  minify: true,
  deps: {
    alwaysBundle: ["@dp-bohrium/widget-sdk"],
    onlyBundle: false,
  },
});
