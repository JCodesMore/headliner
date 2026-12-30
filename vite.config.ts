// Dev: `npm run dev` serves the game on http://127.0.0.1:5180/.
// Build: `npm run build` writes a static site to dist/.
//
// The page must be cross-origin isolated (the two headers below) so the engine's
// CPU fallback can use threads; any static host that can send these headers works
// (Cloudflare Pages, Vercel, Netlify; not GitHub Pages). A `_headers` file is
// written into dist/ for hosts that read one.
//
// Models: by default they come from the pinned Hugging Face repositories listed in
// vendor/autochart/engine/catalog.json. For offline development set
// HEADLINER_MODELS_DIR to a folder holding the model folders (f3-guitar-1, ...);
// the dev server then serves it at /models/ and the game reads from there.
import { defineConfig, loadEnv, type Plugin, type Connect } from "vite";
import fs from "node:fs";
import path from "node:path";

const ISOLATION = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
const ORT_DIST = path.resolve("node_modules/onnxruntime-web/dist");
// From the environment or app/.env.local (not committed).
const ENV = { ...loadEnv("development", process.cwd(), "HEADLINER_"), ...process.env };
const MODELS_DIR = ENV.HEADLINER_MODELS_DIR ? path.resolve(ENV.HEADLINER_MODELS_DIR) : "";
const TYPES: Record<string, string> = { ".json": "application/json", ".mjs": "text/javascript", ".wasm": "application/wasm" };

function serveFolder(prefix: string, base: string): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (!url.pathname.startsWith(prefix)) return next();
    const file = path.resolve(base, "." + path.posix.normalize("/" + decodeURIComponent(url.pathname.slice(prefix.length))));
    if (!file.startsWith(base + path.sep)) return next();
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      const range = /^bytes=(\d+)-$/.exec(String(req.headers.range || ""));
      const start = range ? Math.min(Number(range[1]), stat.size) : 0;
      res.writeHead(range ? 206 : 200, {
        ...ISOLATION,
        "Cross-Origin-Resource-Policy": "same-origin",
        "Accept-Ranges": "bytes",
        "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
        "Content-Length": stat.size - start,
        ...(range ? { "Content-Range": `bytes ${start}-${stat.size - 1}/${stat.size}` } : {}),
      });
      if (req.method === "HEAD") res.end();
      else fs.createReadStream(file, { start }).pipe(res);
    });
  };
}

function headliner(): Plugin {
  return {
    name: "headliner",
    configureServer(server) {
      if (MODELS_DIR) server.middlewares.use(serveFolder("/models/", MODELS_DIR));
      // The dev server's prebundled onnxruntime-web can't find its WebAssembly; a build bundles it.
      server.middlewares.use(serveFolder("/ort/", ORT_DIST));
    },
    configurePreviewServer(server) {
      if (MODELS_DIR) server.middlewares.use(serveFolder("/models/", MODELS_DIR));
    },
    generateBundle() {
      const headers = Object.entries(ISOLATION).map(([name, value]) => `  ${name}: ${value}`).join("\n");
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: `/*\n${headers}\n  Access-Control-Allow-Origin: *\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [headliner()],
  base: "./",
  define: {
    __LOCAL_MODELS__: JSON.stringify(Boolean(MODELS_DIR)),
  },
  worker: { format: "es" },
  optimizeDeps: { include: ["onnxruntime-web/webgpu"] },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  server: { host: "127.0.0.1", port: 5180, strictPort: true, headers: ISOLATION, watch: { ignored: ["**/dist/**"] } },
  preview: { host: "127.0.0.1", port: 5181, strictPort: true, headers: ISOLATION },
});
