import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defineConfig, type ViteDevServer, type HttpProxy, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import pkg from "./package.json" with { type: "json" };
import { lowerAndroidCss } from "./scripts/android-css-compat.mjs";

import process from "node:process";

function silenceMediapipeSourcemap() {
  return {
    name: "silence-mediapipe-sourcemap",
    enforce: "pre" as const,
    load(id: string) {
      const file = id.split("?")[0];
      if (file.includes("@mediapipe") && file.endsWith(".mjs")) {
        const code = readFileSync(file, "utf-8").replace(/\/\/#\s*sourceMappingURL=[^\n]*/g, "");
        return { code, map: null };
      }
      return null;
    },
  };
}

function servePublicMediapipe(): Plugin {
  const runtime = `${process.cwd()}/node_modules/@mediapipe/tasks-vision/wasm`;
  const files = [
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
    "vision_wasm_module_internal.js",
    "vision_wasm_module_internal.wasm",
  ];
  return {
    name: "serve-public-mediapipe",
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        const file = path.startsWith("/mp-wasm/") ? path.slice("/mp-wasm/".length) : "";
        if (!files.includes(file)) {
          next();
          return;
        }
        let body: Buffer;
        try {
          body = readFileSync(`${runtime}/${file}`);
        } catch {
          next();
          return;
        }
        res.setHeader(
          "Content-Type",
          file.endsWith(".wasm") ? "application/wasm" : "text/javascript; charset=utf-8",
        );
        res.setHeader("Cache-Control", "no-cache");
        res.end(body);
      });
    },
    generateBundle() {
      // Keep the locally bundled runtime in lockstep with the installed SDK.
      // Tracked public copies can otherwise silently belong to an older release.
      for (const file of files)
        this.emitFile({
          type: "asset",
          fileName: `mp-wasm/${file}`,
          source: readFileSync(`${runtime}/${file}`),
        });
    },
  };
}

const WEB_TAURI_CORE_SHIM_PATH = fileURLToPath(
  new URL("./src/lib/tauri-core-web-shim.ts", import.meta.url),
);

function webTauriCoreShimPlugin(): Plugin {
  return {
    name: "web-tauri-core-shim",
    enforce: "pre" as const,
    transform(_code: string, id: string) {
      const file = id.split("?")[0].replace(/\\/g, "/");
      if (file.endsWith("/@tauri-apps/api/core.js")) {
        return {
          code: `export * from ${JSON.stringify(WEB_TAURI_CORE_SHIM_PATH)};`,
          map: null,
        };
      }
      return null;
    },
  };
}

function androidLegacyCssPlugin() {
  return {
    name: "android-legacy-css-compat",
    apply: "build" as const,
    enforce: "post" as const,
    generateBundle(
      _options: unknown,
      bundle: Record<string, { type: string; source?: string | Uint8Array }>,
    ) {
      for (const [fileName, item] of Object.entries(bundle)) {
        if (fileName.endsWith(".css") && item.type === "asset" && typeof item.source === "string") {
          item.source = lowerAndroidCss(item.source);
        }
      }
    },
  };
}

function manualChunks(id: string) {
  if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/")) {
    return "react-vendor";
  }
  if (id.includes("node_modules/@tauri-apps/")) {
    return "tauri-vendor";
  }
  if (id.includes("node_modules/@noble/")) {
    return "crypto-vendor";
  }
  if (id.includes("node_modules/cheerio")) {
    return "cheerio-vendor";
  }
  if (id.includes("node_modules/gifenc") || id.includes("node_modules/gifuct-js")) {
    return "gif-vendor";
  }
  if (
    id.includes("node_modules/react-markdown") ||
    id.includes("node_modules/remark-") ||
    id.includes("node_modules/rehype-")
  ) {
    return "markdown-vendor";
  }
  if (id.includes("node_modules/hls.js") || id.includes("node_modules/mpegts.js")) {
    return "media-streams";
  }
  if (id.includes("node_modules/pdfmake") || id.includes("node_modules/html-to-pdfmake")) {
    return "pdf-export";
  }
  if (id.includes("node_modules/skinview3d")) {
    return "skinview3d";
  }
  if (id.includes("node_modules/@mediapipe/tasks-vision")) {
    return "mediapipe-vision";
  }
  if (id.includes("node_modules/onnxruntime-web")) {
    return "onnxruntime-vendor";
  }
  if (id.includes("node_modules/@rive-app/")) {
    return "rive-vendor";
  }
  if (id.includes("node_modules/lottie-web")) {
    return "lottie-vendor";
  }
  if (id.includes("node_modules/fflate")) {
    return "compression-vendor";
  }
  if (id.includes("node_modules/parse-torrent-title")) {
    return "torrent-parser";
  }
  if (id.includes("node_modules/tldts")) {
    return "domain-parser";
  }
  if (id.includes("node_modules/@tanstack/")) {
    return "virtual-vendor";
  }
  if (id.includes("node_modules/qrcode")) {
    return "qrcode-vendor";
  }
  if (id.includes("node_modules/ts-fsrs")) {
    return "fsrs-vendor";
  }
  if (id.includes("node_modules/flag-icons")) {
    return "flag-icons";
  }
}

export default defineConfig(({ mode }) => {
  const android = mode === "android" || process.env.ARGUS_TARGET === "android";
  const mobile = mode === "mobile" || process.env.ARGUS_TARGET === "mobile";
  // Static browser build: main entry only, no Tauri windows. The base path is
  // set for hosting under a subpath such as GitHub Pages.
  const web = mode === "web";
  const devHost = process.env.TAURI_DEV_HOST;
  return {
    staged: { "*": "vp check --fix" },
    plugins: [
      ...(web ? [webTauriCoreShimPlugin()] : []),
      react(),
      tailwindcss(),
      silenceMediapipeSourcemap(),
      ...(!android && !web ? [servePublicMediapipe()] : []),
      ...(android ? [androidLegacyCssPlugin()] : []),
    ],
    clearScreen: false,
    base: web ? process.env.ARGUS_WEB_BASE || "./" : "./",
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __IS_BETA_BUILD__: JSON.stringify(process.env.ARGUS_CHANNEL !== "stable"),
      __BUILD_ID__: JSON.stringify(
        process.env.ARGUS_BUILD_ID ||
          (() => {
            try {
              return execSync("git rev-parse --short HEAD").toString().trim();
            } catch {
              return "local";
            }
          })(),
      ),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    },
    // Both entries ship. index-tv.html is what the TV window loads; index.html
    // exists only so web_server.rs has a page to hand the phone for /remote,
    // which the QR hand-off in onboarding depends on. Listing tv alone left the
    // phone staring at "web assets are not available in this build".
    // Vite 7 defaults to baseline-widely-available, a chrome107 floor. Android
    // TV sticks, projectors and Fire TV ship a System WebView well below that, and the
    // failure is a bare SyntaxError before React mounts, with no error surface
    // on a device you cannot open devtools on. Pin a floor the hardware meets.
    // Lowering to chrome74 ensures all syntax (optional chaining, nullish coalescing,
    // logical assignment ??=) is transpiled for older projector firmwares.
    ...(android
      ? {
          build: {
            target: ["es2020", "chrome87"],
            cssTarget: "chrome87",
            rollupOptions: {
              input: { tv: "index-tv.html", main: "index.html" } as Record<string, string>,
              output: { manualChunks },
            },
          },
        }
      : mobile
        ? {
            build: {
              outDir: "dist",
              target: ["es2020", "safari16"],
              cssTarget: "safari16",
              modulePreload: false,
              rollupOptions: {
                input: { main: "index.html" } as Record<string, string>,
                output: { manualChunks },
              },
            },
          }
        : web
          ? {
              build: {
                outDir: "dist-web",
                modulePreload: false,
                rollupOptions: {
                  input: { main: "index.html" } as Record<string, string>,
                  output: { manualChunks },
                },
              },
            }
          : {
              build: {
                target: ["es2020", "chrome87"],
                cssTarget: "chrome87",
                rollupOptions: {
                  input: {
                    main: "index.html",
                    ...(process.platform !== "darwin" ? { retro: "retro-player.html" } : {}),
                    tray: "tray.html",
                  } as Record<string, string>,
                  output: { manualChunks },
                },
              },
            }),
    server: {
      host: devHost || "127.0.0.1",
      port: 1420,
      strictPort: true,
      ...(devHost ? { hmr: { protocol: "ws", host: devHost, port: 1421 } } : {}),
      watch: {
        ignored: [
          "**/src-tauri/**",
          "**/android-native/**",
          "**/android/**",
          "**/android-extension-compat/**",
          "**/.gradle/**",
          "**/target/**",
          "**/work/**",
          "**/scratchpad/**",
          "**/.firecrawl/**",
          "**/.diag/**",
          "**/_private/**",
          "**/argus-install-recovery/**",
        ],
      },
      proxy: Object.fromEntries(
        [
          "mcp-api.op.gg",
          "store.steampowered.com",
          "api.steampowered.com",
          "steamcommunity.com",
          "partner.steamgames.com",
          "help.steampowered.com",
          "worldofwarcraft.blizzard.com",
          "api.warframe.com",
          "www.youtube.com",
          "www.pcgamingwiki.com",
          "kick.com",
          "prosettings.net",
          "www.speedrun.com",
          "graphql.anilist.co",
          "openlibrary.org",
          "covers.openlibrary.org",
          "www.googleapis.com",
          "www.wikidata.org",
          "api.deepseek.com",
        ].map((host) => [
          `/api-proxy/${host}`,
          {
            target: `https://${host}`,
            changeOrigin: true,
            ...(["www.youtube.com", "kick.com", "prosettings.net"].includes(host)
              ? {
                  configure(proxy: HttpProxy.ProxyServer) {
                    proxy.on("proxyReq", (request) => {
                      // Public guide fetches are server-to-server, like native Argus.
                      // Local webview fetch metadata describes our proxy, not the source.
                      for (const name of [
                        "origin",
                        "referer",
                        "sec-fetch-site",
                        "sec-fetch-mode",
                        "sec-fetch-dest",
                      ])
                        request.removeHeader(name);
                    });
                  },
                }
              : {}),
            ...(host === "steamcommunity.com"
              ? {
                  configure(proxy: HttpProxy.ProxyServer) {
                    proxy.on("proxyRes", (response, request) => {
                      // Keep canonical achievement redirects (440 → TF2) inside the dev proxy.
                      if (
                        !/^\/stats\/[^/]+\/achievements\/?(?:\?|$)/.test(request.url ?? "") ||
                        !response.headers.location
                      )
                        return;
                      try {
                        const destination = new URL(
                          response.headers.location,
                          "https://steamcommunity.com",
                        );
                        if (
                          destination.origin === "https://steamcommunity.com" &&
                          /^\/stats\/[^/]+\/achievements\/?$/.test(destination.pathname)
                        ) {
                          response.headers.location = `/api-proxy/steamcommunity.com${destination.pathname}${destination.search}`;
                        }
                      } catch {
                        /* Leave malformed or unrelated upstream redirects unchanged. */
                      }
                    });
                  },
                }
              : {}),
            rewrite: (path: string) => path.replace(`/api-proxy/${host}`, ""),
          },
        ]),
      ),
    },
    resolve: {
      alias: { "@": "/src" },
    },
    assetsInclude: ["**/*.onnx", "**/*.tflite"],
    optimizeDeps: {
      // Scan only app entries, not the installer or local HTML previews.
      entries: ["index.html", "index-tv.html"],
      // Reached only from a lazy route's own lazy child, so the scanner does not find it from an
      // entry. Discovered at runtime instead, it answers the first request with a 504 and a reload
      // the error boundary swallows, which strands that route until the dep cache is rebuilt.
      include: ["qrcode"],
      exclude: ["onnxruntime-web", "@mediapipe/tasks-vision"],
    },
    worker: { format: "es" },
  };
});
