import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, normalizePath } from 'vite';

export default defineConfig(() => {
  const root = import.meta.dirname;
  const file = normalizePath(path.resolve(process.env.TWO_FINANCE_DB_FILE || path.join(root, 'data/database.json')));
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': root,
      },
    },
    server: {
      fs: {
        deny: [
          '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/credentials/**',
          `${normalizePath(root)}/data/**`,
          `${normalizePath(root)}/server/**`,
          `${normalizePath(root)}/server.ts`,
          `${normalizePath(root)}/.aistudio/**`,
          file, `${file}.tmp.*`,
        ],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
