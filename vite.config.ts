import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig } from "vite";

const previewShell = "daymark-preview.html";

export default defineConfig({
  server: {
    host: "localhost",
    fs: {
      deny: ["**/.*", "**/{.git,.wrangler,.impeccable}/**", "*.{crt,pem,key,p12,pfx,cer,der}"],
    },
  },
  plugins: [
    react(),
    {
      name: "daymark-device-preview",
      apply: (_, env) => env.command === "build" && env.mode === "preview",
      config() {
        const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
        return {
          publicDir: "preview",
          build: { outDir: "dist-preview" },
          define: { "import.meta.env.PREVIEW_BUILD": JSON.stringify(revision.slice(0, 12)) },
        };
      },
      transformIndexHtml(html) {
        const manifest = JSON.parse(readFileSync("preview/manifest.webmanifest", "utf8"));
        return html
          .replace(/<title>.*?<\/title>/, `<title>${manifest.name}</title>`)
          .replace(
            /<meta name="description"[^>]*>/,
            `<meta name="description" content="${manifest.description}">`,
          );
      },
    },
    {
      name: "daymark-design-preview",
      apply: "serve",
      configureServer(server) {
        copyFileSync("index.html", previewShell);
        server.middlewares.use((request, _response, next) => {
          if (request.url === "/" || request.url?.startsWith("/?")) {
            request.url = `/${previewShell}${request.url.slice(1)}`;
          }
          next();
        });
      },
    },
    {
      name: "daymark-offline-shell",
      apply: "build",
      async writeBundle({ dir }) {
        if (!dir) throw new Error("Missing offline shell directory");
        const files: string[] = [];
        const walk = (directory: string, prefix = "") => {
          for (const file of readdirSync(directory, { withFileTypes: true })) {
            const relative = `${prefix}${file.name}`;
            if (file.name === ".DS_Store") {
              rmSync(join(directory, file.name));
              continue;
            }
            if (file.isDirectory()) walk(join(directory, file.name), `${relative}/`);
            else if (!["sw.js", "_headers", "_redirects", ".assetsignore"].includes(relative))
              files.push(relative);
          }
        };
        walk(dir);
        files.sort();
        const push = await build({
          configFile: false,
          publicDir: false,
          logLevel: "silent",
          build: {
            write: false,
            lib: { entry: "src/push-worker.js", formats: ["iife"], name: "DaymarkPush" },
          },
        });
        const output = Array.isArray(push) ? push[0] : push;
        if (
          !("output" in output) ||
          output.output.length !== 1 ||
          output.output[0].type !== "chunk"
        )
          throw new Error("Expected a single push worker script");
        const workerSource = `${readFileSync("public/sw.js", "utf8")}\n${output.output[0].code}`;
        const hash = createHash("sha256").update(workerSource);
        for (const file of files) {
          hash.update(file);
          hash.update(readFileSync(join(dir, file)));
        }
        const source = workerSource
          .replaceAll("__CACHE_VERSION__", hash.digest("hex").slice(0, 16))
          .replace(
            "const FILES = [];",
            `const FILES = ${JSON.stringify(files.map((file) => (file === "index.html" ? "/" : `/${file}`)))};`,
          );
        writeFileSync(join(dir, "sw.js"), source);
      },
    },
  ],
  build: { outDir: "dist", emptyOutDir: true },
});
