import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// CI sets VITE_APP_VERSION (see .github/workflows/build-apk.yml). For local builds fall back
// to the same default UpdateCenter uses, so index.html never keeps a literal placeholder.
process.env.VITE_APP_VERSION ||= '0.0.0';

const PWA_MANIFEST = {
  id: '/',
  name: 'رفیقو',
  short_name: 'رفیقو',
  description: 'برنامه‌ریزی هدفمند روزانه، شکرگذاری، پیام‌های صبحگاهی با صدای روان فارسی و اعلام دوزبانه تماس‌گیرنده',
  theme_color: '#01124B',
  background_color: '#01124B',
  display: 'standalone' as const,
  dir: 'rtl' as const,
  lang: 'fa',
  start_url: '/',
  scope: '/',
  icons: [
    {
      src: '/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};

const DEV_CLEAN_SW_SCRIPT = `
importScripts('/sw-notifications.js');
self.addEventListener('install', function () {
  self.skipWaiting();
});
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) {
            return k.indexOf('workbox-') === 0 || k.indexOf('precache') !== -1;
          })
          .map(function (k) {
            return caches.delete(k);
          })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});
`.trimStart();

export default defineConfig(({mode}) => {
  return {
    // Release hardening: production bundles ship minified, without console
    // logging or debugger statements and without source maps. Dev serve
    // keeps console output for debugging.
    esbuild: {
      drop: mode === 'production' ? ['console', 'debugger'] : [],
    },
    build: {
      minify: 'esbuild',
      sourcemap: false,
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['refigho-icon.png', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png', 'sw-notifications.js'],
        manifest: PWA_MANIFEST,
        workbox: {
          importScripts: ['/sw-notifications.js'],
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['ort/**'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/__\/auth/, /^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'dev-pwa-manifest-sw',
        apply: 'serve',
        transformIndexHtml() {
          return [
            {
              tag: 'link',
              attrs: {rel: 'manifest', href: '/manifest.webmanifest'},
              injectTo: 'head',
            },
          ];
        },
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const cleanPath = (req.url || '').split('?')[0];
            if (cleanPath === '/manifest.webmanifest') {
              res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.end(JSON.stringify(PWA_MANIFEST));
              return;
            }
            if (cleanPath === '/sw.js' || cleanPath === '/dev-sw.js') {
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.end(DEV_CLEAN_SW_SCRIPT);
              return;
            }
            next();
          });
        },
      },
      // Copies the onnxruntime-web WASM runtime into /ort/ so Pocket TTS Farsi
      // ONNX runs offline inside the Capacitor APK. Vite also emits the same
      // 28 MB WASM as a hashed asset; drop that duplicate and point the worker
      // chunk at the single /ort/ copy instead.
      {
        name: 'copy-ort-wasm-runtime',
        apply: 'build',
        generateBundle(_options: unknown, bundle: Record<string, {type: string; code?: string; source?: string | Uint8Array}>): void {
          for (const fileName of Object.keys(bundle)) {
            if (/ort-wasm-simd-threaded\.asyncify-[A-Za-z0-9_-]+\.wasm$/.test(fileName)) {
              delete bundle[fileName];
            }
          }
          for (const item of Object.values(bundle)) {
            // The worker arrives as an emitted asset, not a main-bundle chunk.
            if (item.type === 'chunk' && item.code) {
              item.code = item.code.replace(
                /\/assets\/ort-wasm-simd-threaded\.asyncify-[A-Za-z0-9_-]+\.wasm/g,
                '/ort/ort-wasm-simd-threaded.asyncify.wasm'
              );
            }
            if (item.type === 'asset' && typeof item.source === 'string') {
              item.source = item.source.replace(
                /\/assets\/ort-wasm-simd-threaded\.asyncify-[A-Za-z0-9_-]+\.wasm/g,
                '/ort/ort-wasm-simd-threaded.asyncify.wasm'
              );
            }
          }
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const ortSrcDir = path.resolve(import.meta.dirname, 'node_modules/onnxruntime-web/dist');
          const ortDestDir = path.resolve(distDir, 'ort');
          const ortFiles = [
            'ort-wasm-simd-threaded.asyncify.mjs',
            'ort-wasm-simd-threaded.asyncify.wasm',
          ];
          if (fs.existsSync(distDir) && fs.existsSync(ortSrcDir)) {
            fs.mkdirSync(ortDestDir, {recursive: true});
            for (const file of ortFiles) {
              const srcFile = path.resolve(ortSrcDir, file);
              if (fs.existsSync(srcFile)) {
                fs.copyFileSync(srcFile, path.resolve(ortDestDir, file));
              }
            }
          }
        },
      },
      {
        name: 'serve-ort-wasm-dev',
        configureServer(server) {
          server.middlewares.use('/ort', (req, res, next) => {
            const cleanName = (req.url || '').split('?')[0].replace(/^\/+/, '');
            if (!cleanName || cleanName.includes('..')) {
              return next();
            }
            const filePath = path.resolve(import.meta.dirname, 'node_modules/onnxruntime-web/dist', cleanName);
            if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
              return next();
            }
            if (cleanName.endsWith('.wasm')) {
              res.setHeader('Content-Type', 'application/wasm');
            } else if (cleanName.endsWith('.mjs') || cleanName.endsWith('.js')) {
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            }
            fs.createReadStream(filePath).pipe(res);
          });
        },
      },
    ],
    worker: {
      format: 'es',
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
