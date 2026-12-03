import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const api = new URL(process.env.PUBLIC_API_URL || 'https://vidsense-back.onrender.com');
if (!['https:', 'http:'].includes(api.protocol) || api.username || api.password || api.search || api.hash) {
  throw new Error('PUBLIC_API_URL deve indicar uma API HTTP(S) pública.');
}
mkdirSync('dist', { recursive: true });
for (const name of readdirSync('.').filter(name => name.endsWith('.html')).concat(['css', 'js', 'imagens'])) {
  cpSync(name, 'dist/' + name, { recursive: true });
}
const path = 'dist/js/api.js';
const source = readFileSync(path, 'utf8');
const declaration = /^const API_BASE = [^;]+;/m;
if (!declaration.test(source)) throw new Error('Declaração API_BASE ausente.');
writeFileSync(path, source.replace(declaration, () => 'const API_BASE = ' + JSON.stringify(api.href.replace(/\/$/, '')) + ';'));
