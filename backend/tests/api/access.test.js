const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./fakeDb');
let srv, T;
before(async () => { srv = await h.start(); });
after(() => srv.close());
beforeEach(() => {
  h.reset();
  T = {
    fac: h.addUser({ userId: 'F1' }),
    fac2: h.addUser({ userId: 'F2' }),
    coord: h.addUser({ userId: 'C1', facultyRoles: ['faculty', 'coordinator'], rank: 'chief' }),
    hod: h.addUser({ userId: 'H1', facultyRoles: ['faculty', 'hod'] }),
    admin: h.addUser({ userId: 'A1', role: 'admin', faculty: false }),
  };
});
const coordWrites = [
  ['POST', '/api/exams', {}], ['POST', '/api/exams/auto-generate', {}],
  ['POST', '/api/seating-arrangement/generate-from-excel', {}], ['PUT', '/api/seating-arrangement/move-seat', {}],
  ['POST', '/api/rooms', {}], ['POST', '/api/acoe-letters', {}], ['GET', '/api/qporders', null],
];
for (const [m, p, b] of coordWrites) {
  test(`plain faculty 403 on ${m} ${p}`, async () => { const r = await h.call(m, p, T.fac, b); assert.equal(r.status, 403, JSON.stringify(r)); });
  test(`hod (no coordinator) 403 on ${m} ${p}`, async () => { const r = await h.call(m, p, T.hod, b); assert.equal(r.status, 403, JSON.stringify(r)); });
  test(`coordinator passes role check on ${m} ${p}`, async () => { const r = await h.call(m, p, T.coord, b); console.log(`  coord ${m} ${p} -> ${r.status}`); assert.ok(![401, 403].includes(r.status), JSON.stringify(r)); });
  test(`unauthenticated 401 on ${m} ${p}`, async () => { const r = await h.call(m, p, null, b); assert.equal(r.status, 401); });
  test(`bad token 401 on ${m} ${p}`, async () => { const r = await h.call(m, p, 'garbage', b); assert.equal(r.status, 401); });
}
const adminOnly = [
  ['POST', '/api/faculty/F2/roles', { role: 'coordinator', action: 'assign' }],
  ['POST', '/api/faculty/C1/make-chief', {}],
  ['POST', '/api/role-history/assign', { facultyId: 'F2', facultyName: 'F2', role: 'HoD' }],
  ['PUT', '/api/role-history/revoke', { facultyId: 'H1', role: 'HoD' }],
];
for (const [m, p, b] of adminOnly) {
  for (const who of ['fac', 'coord', 'hod']) {
    test(`${who} 403 on admin-only ${m} ${p}`, async () => { const r = await h.call(m, p, T[who], b); assert.equal(r.status, 403, JSON.stringify(r)); });
  }
  test(`unauthenticated 401 on ${m} ${p}`, async () => { const r = await h.call(m, p, null, b); assert.equal(r.status, 401); });
  test(`admin allowed on ${m} ${p}`, async () => { const r = await h.call(m, p, T.admin, b); console.log(`  admin ${m} ${p} -> ${r.status}`); assert.ok(r.status < 300, JSON.stringify(r)); });
}

test('update-profile: own facultyId with roles:[hod] -> roles stripped', async () => {
  const r = await h.call('POST', '/api/faculty/update-profile', T.fac, { facultyId: 'F1', name: 'F1', email: 'F1@x.edu', roles: ['faculty', 'hod'], coordinatorRank: 'chief' });
  assert.equal(r.status, 200, JSON.stringify(r));
  const f = h.db.faculty.find(x => x.facultyId === 'F1');
  assert.deepEqual(f.roles, ['faculty']); assert.equal(f.coordinatorRank, null);
  const me = await h.call('GET', '/api/faculty/me/roles', T.fac);
  assert.deepEqual(me.body.roles, ['faculty']);
});
test('update-profile: other facultyId -> 403', async () => {
  const r = await h.call('POST', '/api/faculty/update-profile', T.fac, { facultyId: 'F2', name: 'x', roles: ['hod'] });
  assert.equal(r.status, 403, JSON.stringify(r));
});
test('update-profile unauthenticated -> 401', async () => {
  const r = await h.call('POST', '/api/faculty/update-profile', null, { facultyId: 'F1', roles: ['hod'] });
  assert.equal(r.status, 401);
});
test('PUT /api/faculty/:id roles ignored for non-admin (own record)', async () => {
  const r = await h.call('PUT', '/api/faculty/F1', T.fac, { roles: ['faculty', 'hod', 'coordinator'], coordinatorRank: 'chief' });
  const f = h.db.faculty.find(x => x.facultyId === 'F1');
  assert.deepEqual(f.roles, ['faculty'], JSON.stringify(r));
  assert.equal(f.coordinatorRank, null);
});
test('PUT /api/faculty/:id by Mongo _id roles ignored', async () => {
  const id = h.db.faculty.find(x => x.facultyId === 'F1')._id;
  await h.call('PUT', `/api/faculty/${id}`, T.fac, { roles: ['hod'] });
  assert.deepEqual(h.db.faculty.find(x => x.facultyId === 'F1').roles, ['faculty']);
});
test('PUT /api/faculty/:id unauthenticated -> 401', async () => {
  assert.equal((await h.call('PUT', '/api/faculty/F1', null, { roles: ['hod'] })).status, 401);
});
test('PUT /api/faculty/:id admin CAN set roles', async () => {
  const r = await h.call('PUT', '/api/faculty/F1', T.admin, { roles: ['faculty', 'hod'] });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual(h.db.faculty.find(x => x.facultyId === 'F1').roles, ['faculty', 'hod']);
});
// Extra probe: can a faculty edit ANOTHER faculty's record (non-role fields)?
test('PROBE: PUT /api/faculty/:id on another faculty by plain faculty should be 403', async () => {
  const r = await h.call('PUT', '/api/faculty/C1', T.fac, { name: 'Hacked', email: 'F2@x.edu' });
  console.log('  PROBE PUT /api/faculty/C1 as F1 ->', r.status, JSON.stringify(r.body).slice(0, 120));
  assert.equal(r.status, 403, 'faculty F1 could modify C1 record: ' + JSON.stringify(h.db.faculty.find(x => x.facultyId === 'C1')));
});
test('PROBE: escalation chain - F1 rewrites coordinator email to own, then gets coordinator roles', async () => {
  // a faculty user that has no Faculty profile yet (new user)
  const tok = h.addUser({ userId: 'NEW1', faculty: false });
  const r1 = await h.call('PUT', '/api/faculty/C1', tok, { email: 'NEW1@x.edu' });
  const r2 = await h.call('GET', '/api/faculty/me/roles', tok);
  const r3 = await h.call('GET', '/api/qporders', tok);
  console.log('  PROBE chain:', r1.status, JSON.stringify(r2.body), 'GET /api/qporders ->', r3.status);
  assert.ok(!r2.body.roles.includes('coordinator'), 'escalated: ' + JSON.stringify(r2.body));
});

test('GET /api/users/:userId self: no password hash', async () => {
  const r = await h.call('GET', '/api/users/F1', T.fac);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.body.password, undefined); assert.equal(r.body.resetPasswordToken, undefined);
  assert.ok(!JSON.stringify(r.body).includes('HASH'));
});
test('GET /api/users/:userId admin: no password hash', async () => {
  const r = await h.call('GET', '/api/users/F1', T.admin);
  assert.equal(r.status, 200); assert.equal(r.body.password, undefined);
});
test('GET /api/users/:userId other user -> 403', async () => {
  const r = await h.call('GET', '/api/users/F2', T.fac);
  assert.equal(r.status, 403); assert.ok(!JSON.stringify(r.body).includes('HASH'));
});
test('GET /api/users/:userId no token -> 401', async () => {
  assert.equal((await h.call('GET', '/api/users/F1', null)).status, 401);
});
test('GET /api/users (list) as faculty -> 403, admin list has no password', async () => {
  assert.equal((await h.call('GET', '/api/users', T.fac)).status, 403);
  const r = await h.call('GET', '/api/users', T.admin);
  assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.body).includes('HASH'));
});

test('GET /api/faculty/me/roles returns live roles', async () => {
  let r = await h.call('GET', '/api/faculty/me/roles', T.fac);
  assert.equal(r.status, 200); assert.deepEqual(r.body.roles, ['faculty']);
  h.db.faculty.find(x => x.facultyId === 'F1').roles = ['faculty', 'coordinator'];
  r = await h.call('GET', '/api/faculty/me/roles', T.fac);
  assert.deepEqual(r.body.roles, ['faculty', 'coordinator']);
  // and the newly granted role is effective immediately (same token)
  const q = await h.call('GET', '/api/qporders', T.fac);
  assert.ok(![401, 403].includes(q.status));
  r = await h.call('GET', '/api/faculty/me/roles', T.coord);
  assert.deepEqual(r.body.roles, ['faculty', 'coordinator']); assert.equal(r.body.coordinatorRank, 'chief');
  r = await h.call('GET', '/api/faculty/me/roles', T.admin);
  assert.equal(r.body.isAdmin, true);
  assert.equal((await h.call('GET', '/api/faculty/me/roles', null)).status, 401);
});
test('inactive user token -> 401', async () => {
  h.db.users.find(u => u.userId === 'C1').isActive = false;
  assert.equal((await h.call('POST', '/api/rooms', T.coord, {})).status, 401);
});
test('revoked coordinator loses access with the same token', async () => {
  h.db.faculty.find(x => x.facultyId === 'C1').roles = ['faculty'];
  assert.equal((await h.call('POST', '/api/rooms', T.coord, {})).status, 403);
});
test('legacy HoD/coordinator login endpoints are gone (410)', async () => {
  assert.equal((await h.call('POST', '/api/users/hod/login', null, { email: 'a', password: 'b' })).status, 410);
  assert.equal((await h.call('POST', '/api/users/coordinator/login', null, { email: 'a', password: 'b' })).status, 410);
});
