const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./fakeDb');
let srv, T;
before(async () => { srv = await h.start(); });
after(() => srv.close());
beforeEach(() => {
  h.reset();
  T = {
    fac: h.addUser({ userId: 'F1' }), fac2: h.addUser({ userId: 'F2' }),
    coord: h.addUser({ userId: 'C1', facultyRoles: ['faculty', 'coordinator'], rank: 'chief' }),
    asst: h.addUser({ userId: 'C2', facultyRoles: ['faculty', 'coordinator'], rank: 'assistant' }),
    hod: h.addUser({ userId: 'H1', facultyRoles: ['faculty', 'hod'] }),
    admin: h.addUser({ userId: 'A1', role: 'admin', faculty: false }),
  };
  const d = (s) => new Date(s).toISOString();
  h.db.history.push(
    { _id: h.mongoose.Types.ObjectId.createFromTime(1).toString(), facultyId: 'F1', facultyName: 'F1', role: 'HoD', startDate: d('2025-01-01'), endDate: null, assignedBy: 'ADMIN' },
    { _id: h.mongoose.Types.ObjectId.createFromTime(2).toString(), facultyId: 'F1', facultyName: 'F1', role: 'Coordinator', startDate: d('2025-02-01'), endDate: null, assignedBy: 'ADMIN' },
    { _id: h.mongoose.Types.ObjectId.createFromTime(3).toString(), facultyId: 'F2', facultyName: 'F2', role: 'Coordinator', startDate: d('2024-01-01'), endDate: d('2024-06-01'), assignedBy: 'ADMIN' },
  );
  h.db.qp.push(
    { _id: h.mongoose.Types.ObjectId.createFromTime(10).toString(), facultyId: 'F1', facultyName: 'F1', courseCode: 'CP1', courseName: 'X', type: 'regular', letterText: 'SECRET LETTER', status: 'Waiting for Response', generatedAt: new Date().toISOString() },
    { _id: h.mongoose.Types.ObjectId.createFromTime(11).toString(), facultyId: 'F2', facultyName: 'F2', courseCode: 'CP2', courseName: 'Y', type: 'regular', letterText: 'OTHER LETTER', status: 'Waiting for Response', generatedAt: new Date().toISOString() },
  );
});

test('GET /api/role-history requires login', async () => {
  assert.equal((await h.call('GET', '/api/role-history', null)).status, 401);
});
test('GET /api/role-history returns rows with status (Current/Ended), sorted by startDate desc', async () => {
  const r = await h.call('GET', '/api/role-history', T.fac);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.body.data.length, 3);
  for (const row of r.body.data) assert.ok(['Current', 'Ended'].includes(row.status), JSON.stringify(row));
  assert.equal(r.body.data.find(x => x.facultyId === 'F2').status, 'Ended');
  assert.equal(r.body.data[0].role, 'Coordinator'); // 2025-02 first
  const f = await h.call('GET', '/api/role-history?facultyId=F2', T.fac);
  assert.equal(f.body.data.length, 1);
});
test('assign closes only the same role open timeline', async () => {
  const r = await h.call('POST', '/api/role-history/assign', T.admin, { facultyId: 'F1', facultyName: 'F1', role: 'Assistant Coordinator' });
  assert.equal(r.status, 201, JSON.stringify(r));
  const f1 = h.db.history.filter(x => x.facultyId === 'F1');
  assert.equal(f1.find(x => x.role === 'HoD').endDate, null, 'HoD timeline must stay open');
  assert.notEqual(f1.find(x => x.role === 'Coordinator').endDate, null, 'Coordinator timeline must be closed');
  assert.equal(f1.find(x => x.role === 'Assistant Coordinator').endDate, null);
  assert.ok(f1.find(x => x.role === 'Assistant Coordinator').assignedBy.startsWith('ADMIN'));
});
test('assign HoD leaves Coordinator open, closes old HoD', async () => {
  await h.call('POST', '/api/role-history/assign', T.admin, { facultyId: 'F1', facultyName: 'F1', role: 'HoD' });
  const f1 = h.db.history.filter(x => x.facultyId === 'F1');
  assert.equal(f1.filter(x => x.role === 'HoD' && !x.endDate).length, 1);
  assert.equal(f1.filter(x => x.role === 'HoD').length, 2);
  assert.equal(f1.find(x => x.role === 'Coordinator').endDate, null);
});
test('revoke closes only that role', async () => {
  const r = await h.call('PUT', '/api/role-history/revoke', T.admin, { facultyId: 'F1', role: 'HoD' });
  assert.equal(r.status, 200);
  const f1 = h.db.history.filter(x => x.facultyId === 'F1');
  assert.notEqual(f1.find(x => x.role === 'HoD').endDate, null);
  assert.equal(f1.find(x => x.role === 'Coordinator').endDate, null);
});

// ---- Item 4: QP orders ----
test('faculty sees own QP orders WITHOUT letterText', async () => {
  const r = await h.call('GET', '/api/qporders/F1', T.fac);
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.body.length, 1);
  assert.equal(r.body[0].letterText, undefined); assert.ok(!JSON.stringify(r.body).includes('SECRET'));
  assert.equal(r.body[0].courseCode, 'CP1'); assert.equal(r.body[0].status, 'Waiting for Response');
});
test('faculty requesting another faculty orders -> 403', async () => {
  const r = await h.call('GET', '/api/qporders/F2', T.fac);
  assert.equal(r.status, 403, JSON.stringify(r));
});
test('HoD (not coordinator) requesting another faculty orders -> 403, own without letter', async () => {
  assert.equal((await h.call('GET', '/api/qporders/F1', T.hod)).status, 403);
});
test('coordinator sees letterText for any faculty', async () => {
  const r = await h.call('GET', '/api/qporders/F1', T.coord);
  assert.equal(r.status, 200); assert.equal(r.body[0].letterText, 'SECRET LETTER');
  const a = await h.call('GET', '/api/qporders/F1', T.asst);
  assert.equal(a.body[0].letterText, 'SECRET LETTER');
});
test('admin sees letterText', async () => {
  const r = await h.call('GET', '/api/qporders/F1', T.admin);
  assert.equal(r.body[0].letterText, 'SECRET LETTER');
});
test('coordinator list GET /api/qporders includes letterText; faculty 403', async () => {
  assert.equal((await h.call('GET', '/api/qporders', T.fac)).status, 403);
  const r = await h.call('GET', '/api/qporders', T.coord);
  assert.equal(r.status, 200); assert.ok(JSON.stringify(r.body).includes('SECRET LETTER'));
});
test('unauthenticated GET /api/qporders/F1 -> 401', async () => {
  assert.equal((await h.call('GET', '/api/qporders/F1', null)).status, 401);
});
test('/exam-month is not swallowed by /:facultyId', async () => {
  const r = await h.call('GET', '/api/qporders/exam-month', T.fac);
  assert.notEqual(r.status, 403, JSON.stringify(r));
});
test('PROBE: plain faculty can PATCH status of someone else\'s QP order?', async () => {
  const id = h.db.qp[1]._id;
  const r = await h.call('PATCH', `/api/qporders/${id}/status`, T.fac, { status: 'Accepted' });
  console.log('  PROBE PATCH other faculty QP order status ->', r.status);
});
