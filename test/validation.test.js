import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRunRequest, validateGeneratedFiles } from '../src/validation.js';

test('run request is normalized and defaults to preview target', () => {
  const result = validateRunRequest({ name: '  Company site  ', brief: ' Build a clear company homepage ' });
  assert.equal(result.name, 'Company site');
  assert.equal(result.brief, 'Build a clear company homepage');
  assert.equal(result.target, 'preview');
});

test('run request rejects missing brief, unsupported target, and oversized brief', () => {
  assert.throws(() => validateRunRequest({ name: 'Site', brief: '' }), /brief/i);
  assert.throws(() => validateRunRequest({ name: 'Site', brief: 'ok', target: 'production' }), /target/i);
  assert.throws(() => validateRunRequest({ name: 'Site', brief: 'x'.repeat(12001) }), /maximum/i);
});

test('generated files accept safe static paths and supported content', () => {
  const files = validateGeneratedFiles([
    { path: 'index.html', content: '<!doctype html><title>Site</title>' },
    { path: 'assets/site.css', content: 'body { margin: 0 }' }
  ]);
  assert.equal(files.length, 2);
});

test('generated files reject traversal, secrets, workflow files, and binary masquerading', () => {
  for (const path of ['../index.html', '.env', '.github/workflows/deploy.yml', 'id_rsa.pem', 'package.json']) {
    assert.throws(() => validateGeneratedFiles([{ path, content: 'nope' }]), /path|file|forbidden|allowlist/i);
  }
});

test('generated files reject duplicate and oversized files', () => {
  assert.throws(() => validateGeneratedFiles([{ path: 'index.html', content: 'a' }, { path: 'index.html', content: 'b' }]), /duplicate/i);
  assert.throws(() => validateGeneratedFiles([{ path: 'index.html', content: 'a'.repeat(2_000_001) }]), /size/i);
});
