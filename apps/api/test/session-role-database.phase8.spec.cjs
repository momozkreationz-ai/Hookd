const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { AuthService } = require('../dist/auth/auth.service.js');
const { AccessTokenGuard } = require('../dist/auth/access-token.guard.js');
const { WorkspacesService } = require('../dist/workspaces/workspaces.service.js');

process.env.JWT_ACCESS_SECRET ??= randomBytes(32).toString('base64');
const prisma = new PrismaClient();
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function createUser(email) {
  return prisma.user.create({ data: { id: randomUUID(), email, displayName: 'Phase 8 Session Test' } });
}
async function createSession(userId, refreshToken) {
  return prisma.userSession.create({
    data: {
      userId,
      refreshTokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + 60 * 60_000),
    },
  });
}
function makeGuard(userId, sessionId) {
  return new AccessTokenGuard(
    { verifyAsync: async () => ({ sub: userId, email: 'phase8@example.invalid', sid: sessionId }) },
    prisma,
  );
}
function makeContext() {
  return { switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer phase8-test-token' } }) }) };
}

test('database-backed logout revokes the session immediately for access-token and refresh-token use', async t => {
  const user = await createUser(`phase8-logout-${randomUUID()}@example.invalid`);
  const refreshToken = randomBytes(48).toString('base64url');
  const session = await createSession(user.id, refreshToken);
  t.after(async () => { await prisma.user.deleteMany({ where: { id: user.id } }); });

  const auth = new AuthService(prisma, {}, {});
  await auth.logout(refreshToken);

  const stored = await prisma.userSession.findUnique({ where: { id: session.id } });
  assert.ok(stored.revokedAt, 'logout must persist session revocation in PostgreSQL');
  await assert.rejects(
    () => makeGuard(user.id, session.id).canActivate(makeContext()),
    error => error?.getStatus?.() === 401,
  );
  await assert.rejects(
    () => auth.refresh(refreshToken),
    error => error?.getStatus?.() === 401,
  );
});

test('database-backed promotion to workspace administrator is blocked until MFA enrollment', async t => {
  const owner = await createUser(`phase8-owner-${randomUUID()}@example.invalid`);
  const member = await createUser(`phase8-member-${randomUUID()}@example.invalid`);
  const workspaceId = randomUUID();
  const slug = `phase8-role-${workspaceId.slice(0, 8)}`;
  const refreshToken = randomBytes(48).toString('base64url');
  let session;
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, member.id] } } });
    await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  });

  await prisma.workspace.create({ data: { id: workspaceId, name: 'Phase 8 Role Test', slug } });
  await prisma.workspaceMembership.createMany({
    data: [
      { workspaceId, userId: owner.id, role: 'OWNER' },
      { workspaceId, userId: member.id, role: 'EDITOR' },
    ],
  });
  session = await createSession(member.id, refreshToken);

  const workspaces = new WorkspacesService(prisma, {});
  const changed = await workspaces.updateMemberRole(owner.id, workspaceId, member.id, 'ADMIN');
  assert.equal(changed.role, 'ADMIN');

  const membership = await prisma.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: member.id } },
  });
  assert.equal(membership.role, 'ADMIN');
  await assert.rejects(
    () => makeGuard(member.id, session.id).canActivate(makeContext()),
    error => error?.getStatus?.() === 401,
  );
});
