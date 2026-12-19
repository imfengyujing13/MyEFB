import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function injectSwBuildVersionPlugin(): Plugin {
  return {
    name: 'myefb-inject-sw-version',
    apply: 'build',
    async writeBundle(options) {
      const outDir = options.dir || 'dist';
      const swPath = `${outDir.replace(/\/$/, '')}/sw.js`;
      const fsSpec = 'node:fs/promises';
      const fs = (await import(/* @vite-ignore */ fsSpec)) as {
        readFile: (p: string, enc: string) => Promise<string>;
        writeFile: (p: string, data: string, enc: string) => Promise<void>;
      };
      try {
        const raw = await fs.readFile(swPath, 'utf8');
        const versionStamp = new Date()
          .toISOString()
          .replace(/[-:.TZ]/g, '')
          .slice(0, 14);
        await fs.writeFile(
          swPath,
          raw.replace(/__BUILD_VERSION__/g, `v${versionStamp}`),
          'utf8'
        );
      } catch {
        // sw.js not present
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), injectSwBuildVersionPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('globalAirports.json')) {
            return 'airports-db';
          }
          if (
            id.includes('node_modules/d3-geo') ||
            id.includes('node_modules/topojson-client') ||
            id.includes('node_modules/world-atlas')
          ) {
            return 'map-vendor';
          }
          if (id.includes('node_modules/@supabase/')) {
            return 'supabase-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
