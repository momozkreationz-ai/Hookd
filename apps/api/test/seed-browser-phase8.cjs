const { randomUUID } = require('node:crypto');
const argon2 = require('argon2');
const { PrismaClient } = require('@prisma/client');
const { encryptTotpSecret, generateTotpSecret, hashRecoveryCode } = require('../dist/auth/mfa.crypto.js');

async function main() {
  const prisma = new PrismaClient();
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const email = process.env.HOOKD_E2E_EMAIL;
  const password = process.env.HOOKD_E2E_PASSWORD;
  const recoveryCode = process.env.HOOKD_E2E_RECOVERY_CODE;
  if (!email || !password || !recoveryCode) throw new Error('Browser test credentials must be supplied by the isolated CI job.');
  try {
    await prisma.user.create({
      data: {
        id: userId,
        email,
        displayName: 'Phase 8 Browser Owner',
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        mfaSecretEncrypted: encryptTotpSecret(generateTotpSecret()),
        mfaEnabledAt: new Date(),
      },
    });
    await prisma.workspace.create({
      data: { id: workspaceId, name: 'Phase 8 Browser Workspace', slug: 'phase8-browser-' + userId.slice(0, 8) },
    });
    await prisma.workspaceMembership.create({ data: { workspaceId, userId, role: 'OWNER' } });
    await prisma.mfaRecoveryCode.create({ data: { userId, codeHash: hashRecoveryCode(recoveryCode) } });
    process.stdout.write('Disposable browser integration account seeded.\\n');
  } finally {
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
