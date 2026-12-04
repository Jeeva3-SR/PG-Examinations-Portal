const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./fakeDb');
let srv, A, F;
before(async () => { srv = await h.start(); });
after(() => srv.close());
beforeEach(() => {
  h.reset();
  A = h.addUser({ userId: 'A1', role: 'admin', faculty: false });
  F = {}; for (const id of ['F1', 'F2', 'F3', 'F4']) F[id] = h.addUser({ userId: id });
});
const fac = (id) => h.db.faculty.find(x => x.facultyId === id);
const openRows = (id) => h.db.history.filter(r => r.facultyId === id && !r.endDate).map(r => r.role);
const rows = (id) => h.db.history.filter(r => r.facultyId === id).map(r => `${r.role}${r.endDate ? '(ended)' : '(open)'}`);
const role = (id, role, action) => h.call('POST', `/api/faculty/${id}/roles`, A, { role, action });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test('first coordinator = chief, later ones = assistant; history rows written', async () => {
  let r = await role('F1', 'coordinator', 'assign'); assert.equal(r.status, 200, JSON.stringify(r));
  await sleep(5);
  r = await role('F2', 'coordinator', 'assign'); assert.equal(r.status, 200);
  await sleep(5);
  r = await role('F3', 'coordinator', 'assign'); assert.equal(r.status, 200);
  console.log('  response coordinators:', JSON.stringify(r.body.coordinators));
  assert.equal(fac('F1').coordinatorRank, 'chief');
  assert.equal(fac('F2').coordinatorRank, 'assistant');
  assert.equal(fac('F3').coordinatorRank, 'assistant');
  assert.deepEqual(fac('F2').roles.sort(), ['coordinator', 'faculty']);
  assert.deepEqual(openRows('F1'), ['Coordinator']);
  assert.deepEqual(openRows('F2'), ['Assistant Coordinator']);
  assert.deepEqual(openRows('F3'), ['Assistant Coordinator']);
  const list = await h.call('GET', '/api/faculty/coordinators/list', F.F4);
  assert.equal(list.body[0].facultyId, 'F1'); assert.equal(list.body[0].title, 'Coordinator');
  assert.equal(list.body.filter(x => x.title === 'Assistant Coordinator').length, 2);
});

test('make-chief swaps chief and assistant (ranks)', async () => {
  await role('F1', 'coordinator', 'assign'); await sleep(5); await role('F2', 'coordinator', 'assign');
  const r = await h.call('POST', '/api/faculty/F2/make-chief', A, {});
  assert.equal(r.status, 200, JSON.stringify(r));
  console.log('  after make-chief:', JSON.stringify(r.body.coordinators));
  assert.equal(fac('F2').coordinatorRank, 'chief');
  assert.equal(fac('F1').coordinatorRank, 'assistant');
  assert.equal(h.db.faculty.filter(x => x.coordinatorRank === 'chief').length, 1);
});
test('make-chief writes history for BOTH (new chief -> Coordinator, old chief -> Assistant Coordinator)', async () => {
  await role('F1', 'coordinator', 'assign'); await sleep(5); await role('F2', 'coordinator', 'assign');
  await h.call('POST', '/api/faculty/F2/make-chief', A, {});
  console.log('  F1 history:', rows('F1'), ' F2 history:', rows('F2'));
  assert.deepEqual(openRows('F2'), ['Coordinator']);
  assert.deepEqual(openRows('F1'), ['Assistant Coordinator'], 'F1 history: ' + JSON.stringify(rows('F1')));
});
test('make-chief on non-coordinator -> 400', async () => {
  const r = await h.call('POST', '/api/faculty/F3/make-chief', A, {});
  assert.equal(r.status, 400);
});

test('revoking the chief promotes another coordinator; history closed', async () => {
  await role('F1', 'coordinator', 'assign'); await sleep(5);
  await role('F2', 'coordinator', 'assign'); await sleep(5);
  await role('F3', 'coordinator', 'assign');
  const r = await role('F1', 'coordinator', 'revoke'); assert.equal(r.status, 200, JSON.stringify(r));
  assert.deepEqual(fac('F1').roles, ['faculty']); assert.equal(fac('F1').coordinatorRank, null);
  assert.equal(fac('F2').coordinatorRank, 'chief', 'earliest remaining should be chief');
  assert.equal(fac('F3').coordinatorRank, 'assistant');
  assert.deepEqual(openRows('F1'), []);
  assert.deepEqual(openRows('F2'), ['Coordinator']);
  assert.ok(rows('F2').includes('Assistant Coordinator(ended)'));
  console.log('  F1:', rows('F1'), 'F2:', rows('F2'), 'F3:', rows('F3'));
});
test('single coordinator is chief; revoking the only one leaves none', async () => {
  await role('F1', 'coordinator', 'assign');
  assert.equal(fac('F1').coordinatorRank, 'chief');
  await role('F1', 'coordinator', 'revoke');
  assert.equal(h.db.faculty.filter(x => x.roles.includes('coordinator')).length, 0);
  assert.deepEqual(openRows('F1'), []);
});

test('HoD and Coordinator cannot be held together (both directions)', async () => {
  await role('F1', 'hod', 'assign');
  let r = await role('F1', 'coordinator', 'assign');
  assert.equal(r.status, 409, JSON.stringify(r)); assert.ok(!fac('F1').roles.includes('coordinator'));
  await role('F2', 'coordinator', 'assign');
  r = await role('F2', 'hod', 'assign');
  assert.equal(r.status, 409); assert.ok(!fac('F2').roles.includes('hod'));
});
test('HoD assign/revoke writes HoD history row', async () => {
  let r = await role('F1', 'hod', 'assign'); assert.equal(r.status, 200);
  assert.deepEqual(fac('F1').roles.sort(), ['faculty', 'hod']);
  assert.deepEqual(openRows('F1'), ['HoD']);
  assert.equal(h.db.history.find(x => x.facultyId === 'F1').assignedBy.startsWith('ADMIN'), true);
  r = await role('F1', 'hod', 'revoke'); assert.equal(r.status, 200);
  assert.deepEqual(openRows('F1'), []); assert.deepEqual(rows('F1'), ['HoD(ended)']);
});
test('duplicate assign / revoke non-held -> 409; bad input -> 400; unknown faculty -> 404', async () => {
  await role('F1', 'coordinator', 'assign');
  assert.equal((await role('F1', 'coordinator', 'assign')).status, 409);
  assert.equal((await role('F2', 'hod', 'revoke')).status, 409);
  assert.equal((await role('F2', 'admin', 'assign')).status, 400);
  assert.equal((await role('NOPE', 'hod', 'assign')).status, 404);
});
test('legacy coordinators without rank/history: newly assigned one should not jump to chief', async () => {
  // existing data from before this branch: coordinators, no coordinatorRank, no RoleHistory rows
  fac('F1').roles = ['faculty', 'coordinator']; fac('F2').roles = ['faculty', 'coordinator'];
  await role('F3', 'coordinator', 'assign');
  const chiefs = h.db.faculty.filter(x => x.coordinatorRank === 'chief').map(x => x.facultyId);
  console.log('  chiefs after legacy assign:', chiefs, h.db.faculty.map(f => `${f.facultyId}:${f.coordinatorRank}`));
  assert.equal(chiefs.length, 1);
});
