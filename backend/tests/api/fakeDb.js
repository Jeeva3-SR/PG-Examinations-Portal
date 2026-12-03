// In-memory stub for mongoose model statics used by the code under test.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'qa-secret';
process.env.NODE_ENV = 'test';
const B = require('path').join(__dirname, '..', '..');
const mongoose = require(B + '/node_modules/mongoose');
mongoose.set('bufferCommands', false);
mongoose.set('bufferTimeoutMS', 50);

const get = (o, k) => k.split('.').reduce((a, p) => (a == null ? a : a[p]), o);
const eq = (a, b) => (a == null && b == null) || String(a) === String(b);
function matchCond(val, cond) {
  if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !mongoose.isValidObjectId(cond) && Object.keys(cond).some(k => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, v]) => {
      if (op === '$in') return Array.isArray(val) ? val.some(x => v.some(y => eq(x, y))) : v.some(y => eq(val, y));
      if (op === '$nin') return !(Array.isArray(val) ? val.some(x => v.some(y => eq(x, y))) : v.some(y => eq(val, y)));
      if (op === '$ne') return !(Array.isArray(val) ? val.some(x => eq(x, v)) : eq(val, v));
      if (op === '$eq') return eq(val, v);
      throw new Error('unsupported op ' + op);
    });
  }
  if (Array.isArray(val) && !Array.isArray(cond)) return val.some(x => eq(x, cond));
  return eq(val, cond);
}
function matches(doc, q = {}) {
  return Object.entries(q).every(([k, c]) => {
    if (k === '$or') return c.some(sub => matches(doc, sub));
    if (k === '$and') return c.every(sub => matches(doc, sub));
    return matchCond(get(doc, k), c);
  });
}
function project(obj, proj) {
  if (!proj) return obj;
  const o = { ...obj };
  String(proj).split(/\s+/).filter(Boolean).forEach(f => { if (f.startsWith('-')) delete o[f.slice(1)]; });
  const incl = String(proj).split(/\s+/).filter(f => f && !f.startsWith('-'));
  if (incl.length) { const r = { _id: o._id }; incl.forEach(f => { r[f] = o[f]; }); return r; }
  return o;
}
const clone = (x) => JSON.parse(JSON.stringify(x));

function stubModel(Model, store) {
  const log = [];
  const hydrate = (o) => { const d = Model.hydrate(clone(o)); return d; };
  const q = (producer) => {
    let lean = false, sortSpec = null;
    const self = {
      lean() { lean = true; return self; }, sort(s) { sortSpec = s; return self; },
      select() { return self; }, populate() { return self; }, limit() { return self; }, exec() { return self.then(x => x); },
      then(res, rej) {
        return Promise.resolve().then(() => {
          let r = producer();
          if (Array.isArray(r) && sortSpec && typeof sortSpec === 'object') {
            const [[k, dir]] = Object.entries(sortSpec);
            r = [...r].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir);
          }
          if (r == null) return r;
          return Array.isArray(r) ? r.map(x => (lean ? clone(x) : hydrate(x))) : (lean ? clone(r) : hydrate(r));
        }).then(res, rej);
      },
    };
    return self;
  };
  Model.find = (filter = {}, proj) => { log.push(['find', filter, proj]); return q(() => store.filter(d => matches(d, filter)).map(d => project(d, proj))); };
  Model.findOne = (filter = {}, proj) => { log.push(['findOne', filter, proj]); return q(() => { const d = store.find(x => matches(x, filter)); return d ? project(d, proj) : null; }); };
  Model.findById = (id) => q(() => store.find(x => eq(x._id, id)) || null);
  Model.updateMany = async (filter, update) => {
    log.push(['updateMany', filter, update]);
    let n = 0; store.filter(d => matches(d, filter)).forEach(d => { Object.assign(d, clone(update.$set || {})); n++; });
    return { modifiedCount: n };
  };
  Model.findOneAndUpdate = (filter, update, opts = {}) => q(() => {
    log.push(['findOneAndUpdate', filter, update, opts]);
    let d = store.find(x => matches(x, filter));
    if (!d && opts.upsert) { d = { _id: new mongoose.Types.ObjectId().toString(), ...filter }; const v = new Model({ ...d, ...update.$set }); const e = v.validateSync(); if (e) throw e; Object.assign(d, clone(v.toObject())); store.push(d); }
    if (!d) return null;
    Object.assign(d, clone(update.$set || {}));
    return d;
  });
  Model.create = async (data) => { const doc = new Model(data); await doc.save(); return doc; };
  Model.aggregate = async () => [];
  Model.countDocuments = async (f) => store.filter(d => matches(d, f || {})).length;
  Model.prototype.save = async function () {
    const err = this.validateSync(); if (err) throw err;
    const o = clone(this.toObject());
    const i = store.findIndex(x => eq(x._id, o._id));
    if (i >= 0) store[i] = o; else store.push(o);
    log.push(['save', o]);
    return this;
  };
  return log;
}

const User = require(B + '/models/User');
const Faculty = require(B + '/models/Faculty');
const RoleHistory = require(B + '/models/RoleHistory');
const QPOrder = require(B + '/models/QPOrder');
const db = { users: [], faculty: [], history: [], qp: [] };
const logs = {
  User: stubModel(User, db.users), Faculty: stubModel(Faculty, db.faculty),
  RoleHistory: stubModel(RoleHistory, db.history), QPOrder: stubModel(QPOrder, db.qp),
};
function reset() { for (const k of Object.keys(db)) db[k].length = 0; for (const k of Object.keys(logs)) logs[k].length = 0; }

const jwt = require(B + '/node_modules/jsonwebtoken');
const { getJwtSecret } = require(B + '/utils/jwtSecret');
const oid = () => new mongoose.Types.ObjectId().toString();
function addUser({ userId, role = 'faculty', email, name, facultyRoles, rank = null, faculty = true }) {
  const _id = oid();
  db.users.push({ _id, userId, name: name || userId, email: email || `${userId}@x.edu`, password: '$2a$10$HASHHASHHASH', role, isActive: true, resetPasswordToken: 'tok' });
  if (faculty) db.faculty.push({ _id: oid(), facultyId: userId, name: name || userId, email: email || `${userId}@x.edu`, roles: facultyRoles || ['faculty'], coordinatorRank: rank, courses: [], classesHandled: [], areasOfExpertise: [], bankAccounts: [] });
  return jwt.sign({ userId: _id }, getJwtSecret(), { expiresIn: '1h' });
}

let base;
async function start() {
  const app = require(B + '/server.js');
  const srv = app.listen(0);
  await new Promise(r => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  return srv;
}
async function call(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}
module.exports = { db, logs, reset, addUser, start, call, mongoose, B };
