import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Build id: lets an app that stayed open (an installed phone app is often only resumed, never reloaded) notice that a
// newer version is live and reload itself (src/lib/appUpdate.js). Written into the bundle and into /version.json.
const BUILD = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || `local-${Date.now()}`;

const versionFile = {
  name: 'hevanti-version-file',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD }) }); },
};

export default defineConfig({
  plugins: [react(), versionFile],
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
});
