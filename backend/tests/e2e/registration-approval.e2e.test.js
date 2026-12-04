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
