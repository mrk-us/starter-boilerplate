import { defineConfig } from "electron-vite";

const PLACEHOLDER_APP_URL = "https://app.example.com";
const prodAppUrl = process.env.DESKTOP_APP_URL ?? PLACEHOLDER_APP_URL;

if (prodAppUrl === PLACEHOLDER_APP_URL) {
  process.emitWarning(
    `DESKTOP_APP_URL is unset, so this build uses the placeholder ${PLACEHOLDER_APP_URL}. Set it before cutting a release.`
  );
}

const sharedBuild = {
  // main and preload write to the same directory; the `clean` script empties it.
  emptyOutDir: false,
  minify: true,
  outDir: "dist-electron",
  sourcemap: false,
} as const;

// Omit externalizeDepsPlugin so workspace imports inline into dist-electron with no packaged node_modules.
export default defineConfig({
  main: {
    build: {
      ...sharedBuild,
      lib: { entry: "src/main.ts", formats: ["cjs"] },
      rollupOptions: { output: { entryFileNames: "main.cjs" } },
    },
    define: { __PROD_APP_URL__: JSON.stringify(prodAppUrl) },
  },
  preload: {
    build: {
      ...sharedBuild,
      lib: { entry: "src/preload.ts", formats: ["cjs"] },
      rollupOptions: { output: { entryFileNames: "preload.cjs" } },
    },
  },
});
