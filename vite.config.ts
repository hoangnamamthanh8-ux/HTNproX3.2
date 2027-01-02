import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig, type PluginOption} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isElectronBuild = process.env.ELECTRON_BUILD === 'true';

export default defineConfig(() => {
  return {
    base: isElectronBuild ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      ...(!isElectronBuild
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              includeAssets: [
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-512x512.png',
              ],
              manifest: {
                id: '/',
                name: 'HTNproX X32 Vintage Console 32CH',
                short_name: 'HTNproX X32',
                description:
                  'Bàn mixer số 32 kênh & DSP thời gian thực hỗ trợ micro trực tiếp và USB Soundcard.',
                theme_color: '#0b1220',
                background_color: '#0b1220',
                display: 'standalone',
                orientation: 'any',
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
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                globIgnores: [
                  '**/downloads/**',
                  '**/assets/aistudio/*.html',
                  '**/assets/aistudio/*.heic',
                  '**/assets/aistudio/Paste_*',
                ],
                maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
              },
              devOptions: {
                enabled: process.env.DISABLE_HMR !== 'true',
                type: 'module',
              },
            }),
          ]
        : []),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'disable-hmr-client-connect',
        apply: 'serve',
        transform(code: string, id: string) {
          if (process.env.DISABLE_HMR !== 'true') {
            return null;
          }
          if (id.includes('vite/dist/client/client.mjs') || id.includes('/@vite/client')) {
            const patched = code.replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR disabled: skip WebSocket connection */',
            );
            if (patched !== code) {
              return { code: patched, map: null };
            }
          }
          return null;
        },
      },
    ] as PluginOption[],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'qrcode'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 750,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-lucide': ['lucide-react'],
            'vendor-qr': ['qrcode'],
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
