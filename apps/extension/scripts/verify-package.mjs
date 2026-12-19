import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const manifestPath = resolve(process.cwd(), '.output/chrome-mv3/manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const apiOrigin = new URL(process.env.HOOKD_API_ORIGIN || 'http://localhost:3000').origin;
const expectedPermissions = ['storage'];
const expectedHosts = [`${apiOrigin}/*`, 'https://studio.youtube.com/*'];

assert.equal(manifest.manifest_version, 3, 'The packaged extension must use Manifest V3.');
assert.equal(manifest.name, 'Hookd Creator Intelligence', 'Unexpected extension name.');
assert.ok(typeof manifest.version === 'string' && manifest.version.length > 0, 'A packaged version is required.');

const actualPermissions = [...(manifest.permissions || [])].sort();
assert.deepEqual(actualPermissions, expectedPermissions, 'The extension permissions must remain minimal.');
const actualHosts = [...(manifest.host_permissions || [])].sort();
assert.deepEqual(actualHosts, expectedHosts.sort(), 'Host permissions must be limited to the configured Hookd API and YouTube Studio.');

for (const permission of [...actualPermissions, ...actualHosts]) {
  assert.notEqual(permission, '<all_urls>', 'Broad all-URLs access is not permitted.');
}
for (const contentScript of manifest.content_scripts || []) {
  for (const match of contentScript.matches || []) {
    assert.equal(match, 'https://studio.youtube.com/*', 'Content scripts may only match YouTube Studio.');
  }
}

console.log('Extension package manifest verified: Manifest V3, expected identity, minimal permissions, and restricted host access.');
