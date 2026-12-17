import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
