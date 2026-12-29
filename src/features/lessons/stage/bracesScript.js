// The lesson brace-colour script as injected into lesson frames: the app's own brace scanner (components/code/braceScan.js,
// the same one the code editor uses) followed by the runtime (hv-braces.js), wrapped so nothing leaks into the lesson's globals.
import SCAN_SRC from '../../../components/code/braceScan.js?raw';
import BRACES_SRC from './hv-braces.js?raw';

const scanner = String(SCAN_SRC).replace(/^export\s+/gm, '');
export const BRACES_JS = `(function(){\n${scanner}\n${BRACES_SRC}\n})();`;
