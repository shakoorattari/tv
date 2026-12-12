// Loads the browser's dist/arabic.js glossary for the catalogue tools, so the app and the scripts share one set of rules.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
export const ArabicText = vm.runInNewContext(readFileSync(new URL('../dist/arabic.js', import.meta.url), 'utf8') + '\nArabicText');
