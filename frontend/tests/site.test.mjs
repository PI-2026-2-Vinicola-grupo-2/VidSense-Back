import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

test('o build inclui os recursos da tela de login', () => {
  assert.ok(existsSync('dist/index.html'));
  const html = readFileSync('dist/login.html', 'utf8');
  for (const [, asset] of html.matchAll(/(?:src|href)="((?:js|css|imagens)\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
    assert.ok(existsSync('dist/' + asset), asset);
  }
  assert.match(html, /login\.js/);
});
test('o cliente usa a API selecionada e escapa texto para HTML', () => {
  const context = vm.createContext({});
  vm.runInContext(readFileSync('dist/js/api.js', 'utf8'), context);
  assert.equal(vm.runInContext('API_BASE', context), (process.env.PUBLIC_API_URL || 'https://vidsense-back.onrender.com').replace(/\/$/, ''));
  assert.equal(vm.runInContext('escapeHTML("<uva>")', context), '&lt;uva&gt;');
});
