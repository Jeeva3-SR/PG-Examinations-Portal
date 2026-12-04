const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
process.env.PORT = '5450'; process.env.MOCK_ROOM_BOOKING_PORT = '6450'; process.env.MOCK_TIMETABLE_PORT = '6460';
test('elevated profile registration needs admin activation', async () => {
  const { spawn } = require('child_process');
  const srv = spawn('node', [path.join(__dirname, 'serve-memory.js')], { env: { ...process.env, PORT: '5450' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  srv.stdout.on('data', (d) => { out += d; });
  await new Promise((r) => setTimeout(r, 4000));
  const base = 'http://127.0.0.1:5450';
  const j = async (method, url, body, token) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const admin = await j('POST', '/api/login', { email: 'admin@annauniv.edu', password: 'Admin@123', role: 'admin' });
    assert.equal(admin.status, 200, JSON.stringify(admin.body) + out.slice(0, 300));
    const T = admin.body.token;
    const created = await j('POST', '/api/faculty', { facultyId: 'F950', name: 'Dr. Elevated', email: 'elev@annauniv.edu', employeeId: 'F950' }, T);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal((await j('POST', '/api/faculty/F950/roles', { role: 'coordinator', action: 'assign' }, T)).status, 200);
    const other = await j('POST', '/api/register', { name: 'Mallory', email: 'mal@x.com', password: 'Secret@123', userId: 'F950' });
    assert.equal(other.status, 409);
    const reg = await j('POST', '/api/register', { name: 'Dr. Elevated', email: 'elev@annauniv.edu', password: 'Secret@123', userId: 'F950' });
    assert.equal(reg.status, 201); assert.equal(reg.body.pendingApproval, true);
    const login1 = await j('POST', '/api/login', { email: 'elev@annauniv.edu', password: 'Secret@123' });
    assert.notEqual(login1.status, 200, 'inactive user must not log in');
    const users = await j('GET', '/api/users', null, T);
    const u = users.body.find((x) => x.userId === 'F950');
    assert.equal((await j('PATCH', `/api/users/${u._id}/status`, { isActive: true }, T)).status, 200);
    const login2 = await j('POST', '/api/login', { email: 'elev@annauniv.edu', password: 'Secret@123' });
    assert.equal(login2.status, 200, JSON.stringify(login2.body));
    const roles = await j('GET', '/api/faculty/me/roles', null, login2.body.token);
    assert.ok(roles.body.roles.includes('coordinator'));
  } finally { srv.kill(); }
});

test('pending approval message, email checks and case-insensitive IDs', async () => {
  const { spawn } = require('child_process');
  const srv = spawn('node', [path.join(__dirname, 'serve-memory.js')], { env: { ...process.env, PORT: '5451', MOCK_ROOM_BOOKING_PORT: '6451', MOCK_TIMETABLE_PORT: '6461' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((r) => setTimeout(r, 4000));
  const base = 'http://127.0.0.1:5451';
  const j = async (method, url, body, token) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const T = (await j('POST', '/api/login', { email: 'admin@annauniv.edu', password: 'Admin@123' })).body.token;
    // email checks on admin-created profiles
    assert.equal((await j('POST', '/api/faculty', { facultyId: 'F970', name: 'A', email: 'not-an-email' }, T)).status, 400);
    assert.equal((await j('POST', '/api/faculty', { facultyId: { x: 1 }, name: 'A', email: 'a@b.co' }, T)).status, 400);
    assert.equal((await j('POST', '/api/faculty', { facultyId: 'F970', name: 'A', email: 'anitha@annauniv.edu' }, T)).status, 409, 'email already used by F001');
    assert.equal((await j('POST', '/api/faculty', { facultyId: 'f001', name: 'A', email: 'new1@annauniv.edu' }, T)).status, 409, 'f001 clashes with F001');
    assert.equal((await j('POST', '/api/faculty', { facultyId: 'F970', name: 'Dr. Pending', email: 'pending@annauniv.edu' }, T)).status, 201);
    assert.equal((await j('POST', '/api/faculty/F970/roles', { role: 'hod', action: 'assign' }, T)).status, 200);
    // lower-case ID registers onto the same profile
    const reg = await j('POST', '/api/register', { name: 'Dr. Pending', email: 'pending@annauniv.edu', password: 'Secret@123', userId: 'f970' });
    assert.equal(reg.status, 201); assert.equal(reg.body.pendingApproval, true);
    const blocked = await j('POST', '/api/login', { email: 'pending@annauniv.edu', password: 'Secret@123' });
    assert.equal(blocked.status, 403); assert.match(blocked.body.error, /awaiting admin approval/);
    const u = (await j('GET', '/api/users', null, T)).body.find((x) => x.email === 'pending@annauniv.edu');
    assert.equal(u.userId, 'F970', 'stored spelling kept'); assert.equal(u.approvalStatus, 'pending');
    assert.equal((await j('PATCH', `/api/users/${u._id}/status`, { isActive: true }, T)).status, 200);
    const ok = await j('POST', '/api/login', { email: 'pending@annauniv.edu', password: 'Secret@123' });
    assert.equal(ok.status, 200);
    // a switched-off account still gets the "deactivated" message
    assert.equal((await j('PATCH', `/api/users/${u._id}/status`, { isActive: false }, T)).status, 200);
    const off = await j('POST', '/api/login', { email: 'pending@annauniv.edu', password: 'Secret@123' });
    assert.equal(off.status, 403); assert.match(off.body.error, /deactivated/);
    // registering an existing ID in another case is refused
    assert.equal((await j('POST', '/api/register', { name: 'X', email: 'x@annauniv.edu', password: 'Secret@123', userId: 'f001' })).status, 400);
    // bad email on sign-up
    assert.equal((await j('POST', '/api/register', { name: 'X', email: 'bad', password: 'Secret@123' })).status, 400);
  } finally { srv.kill(); }
});
