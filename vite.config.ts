import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Every build gets a name. The app carries its own, and version.json says which one is published: when they differ,
// the app knows a newer build is out (see src/update.ts).
const build = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);

// Relative base so the same build works on GitHub Pages, a custom domain, or inside a phone app shell.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [react(), { name: 'version-file', apply: 'build', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ v: build }) }); } }],
});
