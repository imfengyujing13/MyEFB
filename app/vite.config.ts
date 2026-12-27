import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

async function resolveGitShortSha(): Promise<string> {
  try {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const envSha = env?.VERCEL_GIT_COMMIT_SHA || env?.GITHUB_SHA;
    if (envSha && envSha.trim().length >= 7) {
      return envSha.trim().slice(0, 7);
    }
    const cpSpec = 'node:child_process';
    const cp = (await import(/* @vite-ignore */ cpSpec)) as {
      execSync: (cmd: string, opts: { encoding: string }) => string;
    };
    return cp.execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim().slice(0, 7) || 'dev';
  } catch {
    return 'dev';
  }
}

const APP_VERSION = 'v19.3.1';

function injectSwBuildVersionPlugin(gitSha: string): Plugin {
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
          raw.replace(/__BUILD_VERSION__/g, `${APP_VERSION}-${gitSha}-${versionStamp}`),
          'utf8'
        );
      } catch {
        // sw.js not present
      }
    },
  };
}

export default defineConfig(async () => {
  const gitSha = await resolveGitShortSha();
  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __GIT_SHA__: JSON.stringify(gitSha),
    },
    plugins: [react(), injectSwBuildVersionPlugin(gitSha)],
    server: {
      port: 5173,
      host: true,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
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
  };
});
