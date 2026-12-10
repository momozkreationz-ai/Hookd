import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const apiDockerfile = readFileSync('apps/api/Dockerfile', 'utf8');
const webDockerfile = readFileSync('apps/web/Dockerfile', 'utf8');

function assertRuntimeUsesNonRoot(name, dockerfile) {
  const runtime = dockerfile.split(/\nFROM\s+/).at(-1) ?? '';
  assert.match(runtime, /\bUSER\s+node\b/, `${name} runtime must explicitly switch to the unprivileged node user`);
  assert.match(runtime, /\bchown\s+-R\s+node:node\s+\/app\b/, `${name} runtime must grant the node user ownership of its application directory`);
}

assertRuntimeUsesNonRoot('API/worker', apiDockerfile);
assertRuntimeUsesNonRoot('web', webDockerfile);

console.log('Container security checks passed: API, worker, and web runtime stages use the unprivileged node user.');
