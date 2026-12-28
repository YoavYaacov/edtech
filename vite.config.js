import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Build id: lets an app that stayed open (an installed phone app is often only resumed, never reloaded) notice that a
// newer version is live and reload itself (src/lib/appUpdate.js). Written into the bundle and into /version.json.
const BUILD = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || `local-${Date.now()}`;

const versionFile = {
  name: 'hevanti-version-file',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD }) }); },
};

// pdf.js needs the standard PDF fonts (Helvetica, Times...) for files that use them without embedding them; without them
// the letters of such a PDF come out badly spaced in the in-app file preview. Served at /pdfjs/standard_fonts/.
const FONTS_DIR = fileURLToPath(new URL('./node_modules/pdfjs-dist/standard_fonts/', import.meta.url));
const pdfFonts = {
  name: 'hevanti-pdf-standard-fonts',
  configureServer(server) {
    server.middlewares.use('/pdfjs/standard_fonts/', (req, res, next) => {
      const name = decodeURIComponent((req.url ?? '').split('?')[0].replace(/^\//, ''));
      if (!/^[\w.-]+$/.test(name) || !existsSync(join(FONTS_DIR, name))) return next();
      res.end(readFileSync(join(FONTS_DIR, name)));
    });
  },
  generateBundle() {
    for (const name of readdirSync(FONTS_DIR)) {
      this.emitFile({ type: 'asset', fileName: `pdfjs/standard_fonts/${name}`, source: readFileSync(join(FONTS_DIR, name)) });
    }
  },
};

export default defineConfig({
  plugins: [react(), versionFile, pdfFonts],
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
});
