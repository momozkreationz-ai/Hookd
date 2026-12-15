const test = require('node:test');
const assert = require('node:assert/strict');
const { WorkspacesService } = require('../dist/workspaces/workspaces.service.js');

function expectStatus(status) {
  return (error) => {
    assert.equal(error?.getStatus?.(), status, error?.message);
    return true;
  };
}

test('workspace details and member lists are unavailable to non-members', async () => {
  let memberListCalls = 0;
  const prisma = {
    workspaceMembership: {
      findUnique: async () => null,
      findMany: async () => { memberListCalls += 1; return []; },
    },
  };
  const service = new WorkspacesService(prisma, {});
  await assert.rejects(() => service.getForMember('outsider', 'workspace-a'), expectStatus(404));
  await assert.rejects(() => service.listMembers('outsider', 'workspace-a'), expectStatus(404));
  assert.equal(memberListCalls, 0, 'member data must not be queried before membership is verified');
});

test('inactive workspaces are hidden even from existing members', async () => {
  const prisma = {
    workspaceMembership: {
      findUnique: async () => ({ role: 'OWNER', workspace: { id: 'workspace-a', status: 'SUSPENDED' } }),
    },
  };
  const service = new WorkspacesService(prisma, {});
  await assert.rejects(() => service.getForMember('owner', 'workspace-a'), expectStatus(404));
});

test('only owners can invite administrators and non-managers cannot invite members', async () => {
  const makeService = (actorRole) => {
    const prisma = {
      workspaceMembership: {
        findUnique: async () => ({
          id: 'membership-actor', role: actorRole,
          workspace: { id: 'workspace-a', status: 'ACTIVE', name: 'Workspace' },
          user: { email: 'actor@example.com' },
        }),
      },
    };
    return new WorkspacesService(prisma, {});
  };
  await assert.rejects(
    () => makeService('EDITOR').invite('editor', 'workspace-a', 'new@example.com', 'VIEWER'),
    expectStatus(403),
  );
  await assert.rejects(
    () => makeService('ADMIN').invite('admin', 'workspace-a', 'new@example.com', 'ADMIN'),
    expectStatus(403),
  );
  await assert.rejects(
    () => makeService('OWNER').invite('owner', 'workspace-a', 'new@example.com', 'OWNER'),
    expectStatus(403),
  );
});

test('member role changes cannot cross workspace boundaries or modify the owner', async () => {
  let lookup = 0;
  const prisma = {
    workspaceMembership: {
      findUnique: async () => {
        lookup += 1;
        if (lookup === 1) return { id: 'actor-membership', role: 'OWNER', workspace: { id: 'workspace-a', status: 'ACTIVE' } };
        if (lookup === 2) return null; // Target is not a member of workspace-a.
        return { id: 'owner-membership', role: 'OWNER', workspace: { id: 'workspace-a', status: 'ACTIVE' } };
      },
    },
  };
  const service = new WorkspacesService(prisma, {});
  await assert.rejects(
    () => service.updateMemberRole('owner-a', 'workspace-a', 'user-from-workspace-b', 'EDITOR'),
    expectStatus(404),
  );
  await assert.rejects(
    () => service.updateMemberRole('owner-a', 'workspace-a', 'owner-a', 'ADMIN'),
    expectStatus(403),
  );
});

test('workspace administrators cannot remove another administrator or the owner', async () => {
  let targetRole = 'ADMIN';
  let lookup = 0;
  const prisma = {
    workspaceMembership: {
      findUnique: async () => {
        lookup += 1;
        if (lookup % 2 === 1) return { id: 'actor', role: 'ADMIN', workspace: { id: 'workspace-a', status: 'ACTIVE' } };
        return { id: 'target', role: targetRole, workspace: { id: 'workspace-a', status: 'ACTIVE' } };
      },
    },
  };
  const service = new WorkspacesService(prisma, {});
  await assert.rejects(() => service.removeMember('admin', 'workspace-a', 'other-admin'), expectStatus(403));
  targetRole = 'OWNER';
  await assert.rejects(() => service.removeMember('admin', 'workspace-a', 'owner'), expectStatus(403));
});
