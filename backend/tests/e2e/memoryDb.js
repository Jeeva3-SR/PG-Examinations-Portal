/**
 * memoryDb.js — in-memory MongoDB replacement for the PG Examinations Portal backend.
 *
 * DESIGN: instead of re-implementing every mongoose Model static (which would bypass
 * mongoose's own casting, hooks, validation, defaults, timestamps, populate, select,
 * lean, update casting, setDefaultsOnInsert ...), this file fakes the *driver* layer:
 * a `Db` / `Collection` / `Cursor` with the same API the official `mongodb` driver
 * exposes. It is plugged into `mongoose.connection` (conn.db = fakeDb; conn.onOpen()),
 * so every Model.find/findOne/findById/findOneAndUpdate/findByIdAndUpdate/
 * findByIdAndDelete/findOneAndDelete/updateOne/updateMany/deleteOne/deleteMany/
 * insertMany/bulkWrite/countDocuments/distinct/create/aggregate, doc.save()/
 * doc.deleteOne()/markModified and query chaining (.lean/.sort/.select/.populate/
 * .limit/.skip/.exec) run through REAL mongoose code and only the storage is fake.
 *
 * Writes are therefore validated by the real schemas (mongoose runs validate() on
 * save/create/insertMany; pre('save') hooks such as User password hashing run;
 * defaults and timestamps are applied by mongoose). Values are stored as BSON-like
 * JS values (ObjectId, Date) after mongoose casting, so Date comparisons are real.
 *
 * Unique indexes: mongoose's autoIndex calls createIndex() for every schema index;
 * the fake records them and enforces `unique` (incl. partialFilterExpression)
 * on every insert/update with E11000 errors shaped like the driver's.
 *
 * Usage:
 *   const mem = require('./memoryDb');
 *   mem.attach();            // after requiring the backend (models registered)
 *   await mem.ready();       // waits until model init / index creation finished
 *   mem.db                   // the FakeDb (collections in mem.db._cols)
 */
'use strict';
const path = require('path');

const BACKEND = process.env.PORTAL_BACKEND || require('path').join(__dirname, '..', '..');
const mongoose = require(path.join(BACKEND, 'node_modules/mongoose'));
const { ObjectId } = mongoose.mongo;

// ---------------------------------------------------------------- value helpers
const isOid = (v) => v != null && typeof v === 'object' && (v._bsontype === 'ObjectId' || v._bsontype === 'ObjectID');
const isDate = (v) => v instanceof Date;
const isRegex = (v) => v instanceof RegExp;
const isPlainObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v) && !isOid(v) && !isDate(v) && !isRegex(v) && !Buffer.isBuffer(v);

function clone(v) {
  if (v == null || typeof v !== 'object') return v;
  if (isOid(v)) return new ObjectId(v.toHexString());
  if (isDate(v)) return new Date(v.getTime());
  if (isRegex(v)) return new RegExp(v.source, v.flags);
  if (Buffer.isBuffer(v)) return Buffer.from(v);
  if (v._bsontype === 'Decimal128') return v;
  if (Array.isArray(v)) return v.map(clone);
  if (typeof v.toBSON === 'function' && !isPlainObj(v)) return clone(v.toBSON());
  const o = {};
  for (const k of Object.keys(v)) { if (v[k] !== undefined) o[k] = clone(v[k]); }
  return o;
}

// BSON comparison order (simplified): null < number < string < object < array < ObjectId < boolean < Date < RegExp
function typeRank(v) {
  if (v === undefined || v === null) return 1;
  if (typeof v === 'number' || typeof v === 'bigint') return 2;
  if (typeof v === 'string') return 3;
  if (isOid(v)) return 7;
  if (typeof v === 'boolean') return 8;
  if (isDate(v)) return 9;
  if (isRegex(v)) return 11;
  if (Array.isArray(v)) return 5;
  return 4;
}
function cmp(a, b) {
  const ra = typeRank(a); const rb = typeRank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  switch (ra) {
    case 1: return 0;
    case 2: return a < b ? -1 : a > b ? 1 : 0;
    case 3: return a < b ? -1 : a > b ? 1 : 0;
    case 7: { const x = a.toHexString(); const y = b.toHexString(); return x < y ? -1 : x > y ? 1 : 0; }
    case 8: return a === b ? 0 : (a ? 1 : -1);
    case 9: return a.getTime() - b.getTime() < 0 ? -1 : a.getTime() > b.getTime() ? 1 : 0;
    case 5: {
      for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i], b[i]); if (c) return c; }
      return a.length - b.length < 0 ? -1 : a.length > b.length ? 1 : 0;
    }
    case 4: {
      const ka = Object.keys(a); const kb = Object.keys(b);
      for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
        if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
        const c = cmp(a[ka[i]], b[kb[i]]); if (c) return c;
      }
      return ka.length - kb.length < 0 ? -1 : ka.length > kb.length ? 1 : 0;
    }
    default: return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  }
}
const eq = (a, b) => {
  if ((a === undefined || a === null) && (b === undefined || b === null)) return true;
  if (typeRank(a) !== typeRank(b)) return false;
  return cmp(a, b) === 0;
};

// ------------------------------------------------------------------- paths
function getPath(doc, p) {
  return p.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), doc);
}
/** All candidate values at a dotted path, expanding arrays like MongoDB does. */
function pathValues(doc, parts) {
  if (!parts.length) return [doc];
  if (doc == null || typeof doc !== 'object') return [undefined];
  const [head, ...rest] = parts;
  if (Array.isArray(doc)) {
    if (/^\d+$/.test(head)) return pathValues(doc[Number(head)], rest);
    const out = [];
    doc.forEach((el) => { if (el && typeof el === 'object') out.push(...pathValues(el, parts)); });
    return out.length ? out : [undefined];
  }
  if (!(head in doc)) return [undefined];
  return pathValues(doc[head], rest);
}
function setPath(doc, p, val) {
  const parts = p.split('.');
  let cur = doc;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = val;
}
function unsetPath(doc, p) {
  const parts = p.split('.');
  let cur = doc;
  for (let i = 0; i < parts.length - 1; i++) { cur = cur?.[parts[i]]; if (cur == null) return; }
  if (Array.isArray(cur)) cur[Number(parts[parts.length - 1])] = null; else delete cur[parts[parts.length - 1]];
}

// ------------------------------------------------------------------ matching
const unsupported = (what) => { const e = new Error(`[memoryDb] unsupported: ${what}`); e.code = 'MEMDB_UNSUPPORTED'; return e; };

function valueMatchesEq(vals, target) {
  // vals: candidate values at path (arrays expanded); also arrays themselves compared whole
  if (isRegex(target)) return vals.some((v) => (typeof v === 'string' && target.test(v)) || (Array.isArray(v) && v.some((x) => typeof x === 'string' && target.test(x))));
  return vals.some((v) => eq(v, target) || (Array.isArray(v) && v.some((x) => eq(x, target))));
}
function rawValues(doc, key) {
  // values at key, plus the array container itself (for whole-array equality)
  const parts = key.split('.');
  const expanded = pathValues(doc, parts);
  const direct = getPath(doc, key);
  return Array.isArray(direct) ? [direct, ...expanded] : expanded;
}

function opMatch(doc, key, cond) {
  const vals = rawValues(doc, key);
  const flat = [];
  vals.forEach((v) => { if (Array.isArray(v)) flat.push(...v); else flat.push(v); });
  const scalarVals = vals.filter((v) => !Array.isArray(v)).concat(flat);
  return Object.entries(cond).every(([op, arg]) => {
    switch (op) {
      case '$eq': return valueMatchesEq(vals, arg);
      case '$ne': return !valueMatchesEq(vals, arg);
      case '$gt': return scalarVals.some((v) => v !== undefined && typeRank(v) === typeRank(arg) && cmp(v, arg) > 0);
      case '$gte': return scalarVals.some((v) => v !== undefined && typeRank(v) === typeRank(arg) && cmp(v, arg) >= 0);
      case '$lt': return scalarVals.some((v) => v !== undefined && typeRank(v) === typeRank(arg) && cmp(v, arg) < 0);
      case '$lte': return scalarVals.some((v) => v !== undefined && typeRank(v) === typeRank(arg) && cmp(v, arg) <= 0);
      case '$in':
        if (!Array.isArray(arg)) throw Object.assign(new Error('$in needs an array'), { code: 2 });
        return arg.some((t) => valueMatchesEq(vals, t));
      case '$nin':
        if (!Array.isArray(arg)) throw Object.assign(new Error('$nin needs an array'), { code: 2 });
        return !arg.some((t) => valueMatchesEq(vals, t));
      case '$exists': {
        const present = pathValues(doc, key.split('.')).some((v) => v !== undefined);
        return arg ? present : !present;
      }
      case '$regex': {
        const re = isRegex(arg) ? new RegExp(arg.source, cond.$options || arg.flags) : new RegExp(arg, cond.$options || '');
        return scalarVals.some((v) => typeof v === 'string' && re.test(v));
      }
      case '$options': return true;
      case '$not': return !(isRegex(arg) ? valueMatchesEq(vals, arg) : opMatch(doc, key, arg));
      case '$size': { const d = getPath(doc, key); return Array.isArray(d) && d.length === arg; }
      case '$all': { return arg.every((t) => valueMatchesEq(vals, t)); }
      case '$elemMatch': {
        const d = getPath(doc, key);
        if (!Array.isArray(d)) return false;
        const isOpObj = Object.keys(arg).every((k) => k.startsWith('$'));
        return d.some((el) => (isOpObj ? opMatch({ v: el }, 'v', arg) : matches(el, arg)));
      }
      case '$type': {
        const types = Array.isArray(arg) ? arg : [arg];
        return scalarVals.some((v) => types.some((t) => (t === 'string' && typeof v === 'string') || (t === 'date' && isDate(v)) || (t === 'objectId' && isOid(v)) || ((t === 'number' || t === 'double' || t === 'int') && typeof v === 'number') || (t === 'null' && v === null) || (t === 'array' && Array.isArray(v)) || (t === 'bool' && typeof v === 'boolean')));
      }
      default: throw unsupported(`query operator ${op}`);
    }
  });
}

function matches(doc, filter) {
  if (!filter) return true;
  return Object.entries(filter).every(([k, c]) => {
    if (k === '$or') return c.some((sub) => matches(doc, sub));
    if (k === '$and') return c.every((sub) => matches(doc, sub));
    if (k === '$nor') return !c.some((sub) => matches(doc, sub));
    if (k === '$comment') return true;
    if (k.startsWith('$')) throw unsupported(`top-level operator ${k}`);
    if (isPlainObj(c) && Object.keys(c).length && Object.keys(c).every((x) => x.startsWith('$'))) return opMatch(doc, k, c);
    return valueMatchesEq(rawValues(doc, k), c);
  });
}

// ------------------------------------------------------------------ projection & sort
function buildTree(paths) {
  const tree = {};
  paths.forEach(([p, v]) => { const parts = p.split('.'); let t = tree; parts.forEach((k, i) => { if (i === parts.length - 1) t[k] = v; else { if (t[k] === undefined || t[k] === true || typeof t[k] !== 'object') t[k] = {}; t = t[k]; } }); });
  return tree;
}
function includeTree(val, tree) {
  if (Array.isArray(val)) return val.filter((x) => x && typeof x === 'object' && !isOid(x) && !isDate(x)).map((x) => includeTree(x, tree));
  if (!isPlainObj(val)) return undefined;
  const out = {};
  for (const [k, sub] of Object.entries(tree)) {
    if (!(k in val)) continue;
    if (sub && typeof sub === 'object' && !('$slice' in sub)) { const r = includeTree(val[k], sub); if (r !== undefined) out[k] = r; } else if (sub && typeof sub === 'object' && '$slice' in sub) { const n = sub.$slice; const a = val[k]; out[k] = Array.isArray(a) ? clone(n >= 0 ? a.slice(0, n) : a.slice(n)) : clone(a); } else out[k] = clone(val[k]);
  }
  return out;
}
function excludeTree(val, tree) {
  if (Array.isArray(val)) return val.map((x) => (isPlainObj(x) ? excludeTree(x, tree) : x));
  if (!isPlainObj(val)) return val;
  const out = { ...val };
  for (const [k, sub] of Object.entries(tree)) {
    if (!(k in out)) continue;
    if (sub && typeof sub === 'object') out[k] = excludeTree(out[k], sub); else delete out[k];
  }
  return out;
}
function applyProjection(doc, proj) {
  if (!proj || !Object.keys(proj).length) return doc;
  const entries = Object.entries(proj).filter(([k]) => !k.startsWith('$'));
  for (const [, v] of entries) if (typeof v === 'object' && v !== null && !('$slice' in v)) throw unsupported('projection expression ' + JSON.stringify(v));
  const incl = entries.filter(([k, v]) => k !== '_id' && (v === 1 || v === true || (typeof v === 'object' && v !== null)));
  const excl = entries.filter(([k, v]) => (v === 0 || v === false) && !(incl.length && k === '_id'));
  if (incl.length && excl.length) { const e = new Error('Cannot do exclusion on field in inclusion projection'); e.code = 31254; throw e; }
  if (incl.length) {
    const out = includeTree(doc, buildTree(incl.map(([k, v]) => [k, v === 1 ? true : v])));
    if (proj._id !== 0 && proj._id !== false && doc._id !== undefined) return { _id: doc._id, ...out };
    delete out._id;
    return out;
  }
  return excludeTree(clone(doc), buildTree(excl.map(([k]) => [k, true])));
}
function normalizeSort(sort) {
  if (!sort) return [];
  if (sort instanceof Map) return [...sort.entries()];
  if (Array.isArray(sort)) return sort.map((s) => (Array.isArray(s) ? s : [s, 1]));
  if (typeof sort === 'string') return [[sort, 1]];
  return Object.entries(sort);
}
function sortDocs(docs, sort) {
  const spec = normalizeSort(sort).map(([k, d]) => [k, d === -1 || d === 'desc' || d === 'descending' ? -1 : 1]);
  if (!spec.length) return docs;
  const keyOf = (doc, k, dir) => {
    const v = getPath(doc, k);
    if (Array.isArray(v)) { if (!v.length) return undefined; return [...v].sort(cmp)[dir === 1 ? 0 : v.length - 1]; }
    return v;
  };
  return [...docs].sort((a, b) => {
    for (const [k, dir] of spec) { const c = cmp(keyOf(a, k, dir), keyOf(b, k, dir)); if (c) return c * dir; }
    return 0;
  });
}

// ------------------------------------------------------------------ updates
function isOperatorUpdate(u) { return u && Object.keys(u).some((k) => k.startsWith('$')); }

function applyUpdate(doc, update, { isInsert = false, arrayFilters } = {}) {
  if (Array.isArray(update)) throw unsupported('pipeline-style update');
  if (!isOperatorUpdate(update)) {
    const id = doc._id;
    for (const k of Object.keys(doc)) delete doc[k];
    Object.assign(doc, clone(update));
    doc._id = id;
    return;
  }
  if (arrayFilters) throw unsupported('arrayFilters');
  for (const [op, fields] of Object.entries(update)) {
    for (const [p, v] of Object.entries(fields || {})) {
      if (p.includes('.$')) throw unsupported(`positional update path ${p}`);
      switch (op) {
        case '$set': setPath(doc, p, clone(v)); break;
        case '$setOnInsert': if (isInsert) setPath(doc, p, clone(v)); break;
        case '$unset': unsetPath(doc, p); break;
        case '$inc': setPath(doc, p, (getPath(doc, p) || 0) + v); break;
        case '$mul': setPath(doc, p, (getPath(doc, p) || 0) * v); break;
        case '$min': { const cur = getPath(doc, p); if (cur === undefined || cmp(v, cur) < 0) setPath(doc, p, clone(v)); break; }
        case '$max': { const cur = getPath(doc, p); if (cur === undefined || cmp(v, cur) > 0) setPath(doc, p, clone(v)); break; }
        case '$currentDate': setPath(doc, p, new Date()); break;
        case '$rename': { const cur = getPath(doc, p); if (cur !== undefined) { unsetPath(doc, p); setPath(doc, v, cur); } break; }
        case '$push': case '$addToSet': {
          let arr = getPath(doc, p);
          if (arr === undefined) { arr = []; setPath(doc, p, arr); }
          if (!Array.isArray(arr)) throw Object.assign(new Error(`The field '${p}' must be an array`), { code: 2 });
          const items = isPlainObj(v) && '$each' in v ? v.$each : [v];
          if (isPlainObj(v) && ('$position' in v || '$slice' in v || '$sort' in v)) throw unsupported('$push modifiers');
          items.forEach((it) => { if (op === '$push' || !arr.some((x) => eq(x, it))) arr.push(clone(it)); });
          break;
        }
        case '$pull': case '$pullAll': {
          const arr = getPath(doc, p);
          if (!Array.isArray(arr)) break;
          const keep = arr.filter((el) => {
            if (op === '$pullAll') return !v.some((x) => eq(el, x));
            if (isPlainObj(v)) {
              const opObj = Object.keys(v).every((k) => k.startsWith('$'));
              return !(opObj ? opMatch({ v: el }, 'v', v) : (isPlainObj(el) && matches(el, v)));
            }
            return !eq(el, v);
          });
          arr.length = 0; arr.push(...keep);
          break;
        }
        case '$pop': { const arr = getPath(doc, p); if (Array.isArray(arr)) { if (v === 1) arr.pop(); else arr.shift(); } break; }
        default: throw unsupported(`update operator ${op}`);
      }
    }
  }
}

function upsertSeed(filter) {
  const seed = {};
  const walk = (f) => {
    for (const [k, c] of Object.entries(f || {})) {
      if (k === '$and') { c.forEach(walk); continue; }
      if (k.startsWith('$')) continue;
      if (isPlainObj(c) && Object.keys(c).some((x) => x.startsWith('$'))) { if ('$eq' in c) setPath(seed, k, clone(c.$eq)); continue; }
      setPath(seed, k, clone(c));
    }
  };
  walk(filter);
  return seed;
}

// ------------------------------------------------------------------ aggregation
function evalExpr(expr, doc, vars = {}) {
  if (typeof expr === 'string') {
    if (expr.startsWith('$$')) { const [v, ...rest] = expr.slice(2).split('.'); const base = v === 'ROOT' || v === 'CURRENT' ? doc : vars[v]; return rest.length ? getPath(base, rest.join('.')) : base; }
    if (expr.startsWith('$')) return getPath(doc, expr.slice(1));
    return expr;
  }
  if (Array.isArray(expr)) return expr.map((e) => evalExpr(e, doc, vars));
  if (!isPlainObj(expr)) return expr;
  const keys = Object.keys(expr);
  if (keys.length === 1 && keys[0].startsWith('$')) {
    const op = keys[0]; const a = expr[op];
    const args = () => (Array.isArray(a) ? a.map((x) => evalExpr(x, doc, vars)) : [evalExpr(a, doc, vars)]);
    switch (op) {
      case '$literal': return a;
      case '$eq': { const [x, y] = args(); return eq(x, y); }
      case '$ne': { const [x, y] = args(); return !eq(x, y); }
      case '$gt': { const [x, y] = args(); return cmp(x, y) > 0; }
      case '$gte': { const [x, y] = args(); return cmp(x, y) >= 0; }
      case '$lt': { const [x, y] = args(); return cmp(x, y) < 0; }
      case '$lte': { const [x, y] = args(); return cmp(x, y) <= 0; }
      case '$and': return args().every(Boolean);
      case '$or': return args().some(Boolean);
      case '$not': return !args()[0];
      case '$cond': {
        if (Array.isArray(a)) return evalExpr(a[0], doc, vars) ? evalExpr(a[1], doc, vars) : evalExpr(a[2], doc, vars);
        return evalExpr(a.if, doc, vars) ? evalExpr(a.then, doc, vars) : evalExpr(a.else, doc, vars);
      }
      case '$ifNull': { const xs = args(); return xs.find((x) => x != null) ?? xs[xs.length - 1]; }
      case '$add': { const xs = args(); if (xs.some(isDate)) return new Date(xs.reduce((s, x) => s + (isDate(x) ? x.getTime() : x || 0), 0)); return xs.reduce((s, x) => s + (x || 0), 0); }
      case '$subtract': { const [x, y] = args(); if (isDate(x) && isDate(y)) return x - y; return (x || 0) - (y || 0); }
      case '$multiply': return args().reduce((s, x) => s * (x || 0), 1);
      case '$divide': { const [x, y] = args(); return x / y; }
      case '$concat': { const xs = args(); return xs.some((x) => x == null) ? null : xs.join(''); }
      case '$toString': { const [x] = args(); return x == null ? null : isOid(x) ? x.toHexString() : isDate(x) ? x.toISOString() : String(x); }
      case '$size': { const [x] = args(); return Array.isArray(x) ? x.length : 0; }
      case '$in': { const [x, arr] = args(); return (arr || []).some((y) => eq(x, y)); }
      case '$sum': { const xs = args(); return xs.flat().reduce((s, x) => s + (typeof x === 'number' ? x : 0), 0); }
      case '$dateToString': {
        const d = evalExpr(a.date, doc, vars); if (!isDate(d)) return null;
        const pad = (n) => String(n).padStart(2, '0');
        return a.format.replace('%Y', d.getUTCFullYear()).replace('%m', pad(d.getUTCMonth() + 1)).replace('%d', pad(d.getUTCDate()));
      }
      default: throw unsupported(`aggregation expression ${op}`);
    }
  }
  const out = {};
  for (const k of keys) out[k] = evalExpr(expr[k], doc, vars);
  return out;
}

function runPipeline(docs, pipeline) {
  let cur = docs.map(clone);
  for (const stage of pipeline) {
    const [[name, spec]] = Object.entries(stage);
    switch (name) {
      case '$match': cur = cur.filter((d) => matches(d, spec)); break;
      case '$sort': cur = sortDocs(cur, spec); break;
      case '$limit': cur = cur.slice(0, spec); break;
      case '$skip': cur = cur.slice(spec); break;
      case '$sample': cur = [...cur].sort(() => Math.random() - 0.5).slice(0, spec.size); break;
      case '$count': cur = [{ [spec]: cur.length }]; break;
      case '$unwind': {
        const p = (typeof spec === 'string' ? spec : spec.path).slice(1);
        const keepEmpty = typeof spec === 'object' && spec.preserveNullAndEmptyArrays;
        const out = [];
        cur.forEach((d) => { const arr = getPath(d, p); if (Array.isArray(arr) && arr.length) arr.forEach((el) => { const c = clone(d); setPath(c, p, clone(el)); out.push(c); }); else if (keepEmpty) out.push(d); else if (arr != null && !Array.isArray(arr)) out.push(d); });
        cur = out; break;
      }
      case '$addFields': case '$set': cur = cur.map((d) => { const c = clone(d); for (const [k, e] of Object.entries(spec)) setPath(c, k, evalExpr(e, d)); return c; }); break;
      case '$project': {
        const vals = Object.values(spec);
        const exclusionOnly = vals.every((v) => v === 0 || v === false);
        cur = cur.map((d) => {
          if (exclusionOnly) { const c = clone(d); Object.keys(spec).forEach((k) => unsetPath(c, k)); return c; }
          const out = {};
          if (spec._id === undefined) out._id = d._id;
          for (const [k, e] of Object.entries(spec)) {
            if (e === 0 || e === false) continue;
            if (e === 1 || e === true) { const v = getPath(d, k); if (v !== undefined) setPath(out, k, clone(v)); } else setPath(out, k, evalExpr(e, d));
          }
          return out;
        });
        break;
      }
      case '$group': {
        const groups = new Map();
        for (const d of cur) {
          const key = evalExpr(spec._id, d);
          const kstr = JSON.stringify(clone(key ?? null), (k, v) => v);
          if (!groups.has(kstr)) groups.set(kstr, { _id: key ?? null, docs: [] });
          groups.get(kstr).docs.push(d);
        }
        cur = [...groups.values()].map(({ _id, docs: gd }) => {
          const out = { _id };
          for (const [field, acc] of Object.entries(spec)) {
            if (field === '_id') continue;
            const [[aop, aexpr]] = Object.entries(acc);
            const vals = gd.map((d) => evalExpr(aexpr, d));
            switch (aop) {
              case '$sum': out[field] = vals.reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0); break;
              case '$avg': { const n = vals.filter((v) => typeof v === 'number'); out[field] = n.length ? n.reduce((s, v) => s + v, 0) / n.length : null; break; }
              case '$min': out[field] = vals.filter((v) => v != null).sort(cmp)[0] ?? null; break;
              case '$max': out[field] = vals.filter((v) => v != null).sort(cmp).pop() ?? null; break;
              case '$first': out[field] = vals[0]; break;
              case '$last': out[field] = vals[vals.length - 1]; break;
              case '$push': out[field] = vals; break;
              case '$addToSet': out[field] = vals.filter((v, i) => vals.findIndex((w) => eq(w, v)) === i); break;
              case '$count': out[field] = vals.length; break;
              default: throw unsupported(`$group accumulator ${aop}`);
            }
          }
          return out;
        });
        break;
      }
      case '$facet': {
        const out = {};
        for (const [k, sub] of Object.entries(spec)) out[k] = runPipeline(cur, sub);
        cur = [out]; break;
      }
      case '$lookup': {
        const foreign = DB_REGISTRY.current?.collection(spec.from)._docs || [];
        cur = cur.map((d) => { const c = clone(d); const local = getPath(d, spec.localField); c[spec.as] = foreign.filter((f) => valueMatchesEq(rawValues(f, spec.foreignField), local) || (Array.isArray(local) && local.some((l) => valueMatchesEq(rawValues(f, spec.foreignField), l)))).map(clone); return c; });
        break;
      }
      default: throw unsupported(`aggregation stage ${name}`);
    }
  }
  return cur;
}

// ------------------------------------------------------------------ cursor
class FakeCursor {
  constructor(producer) { this._producer = producer; this._sort = null; this._skip = 0; this._limit = 0; this._proj = null; this._mapFns = []; }
  sort(s) { this._sort = s; return this; }
  skip(n) { this._skip = n; return this; }
  limit(n) { this._limit = n; return this; }
  project(p) { this._proj = p; return this; }
  map(fn) { this._mapFns.push(fn); return this; }
  batchSize() { return this; }
  maxTimeMS() { return this; }
  addCursorFlag() { return this; }
  async toArray() {
    let docs = this._producer();
    if (this._sort) docs = sortDocs(docs, this._sort);
    if (this._skip) docs = docs.slice(this._skip);
    if (this._limit) docs = docs.slice(0, Math.abs(this._limit));
    if (this._proj) docs = docs.map((d) => applyProjection(d, this._proj));
    docs = docs.map(clone);
    for (const fn of this._mapFns) docs = docs.map(fn);
    return docs;
  }
  async next() { if (!this._buf) this._buf = await this.toArray(); return this._buf.length ? this._buf.shift() : null; }
  async hasNext() { if (!this._buf) this._buf = await this.toArray(); return this._buf.length > 0; }
  async close() {}
  async *[Symbol.asyncIterator]() { for (const d of await this.toArray()) yield d; }
  stream() { const { Readable } = require('stream'); return Readable.from(this[Symbol.asyncIterator]()); }
}

// ------------------------------------------------------------------ errors
function dupKeyError(col, idx, doc) {
  const keyValue = {};
  Object.keys(idx.key).forEach((k) => { keyValue[k] = getPath(doc, k) ?? null; });
  const kv = Object.entries(keyValue).map(([k, v]) => `${k}: ${JSON.stringify(isOid(v) ? `ObjectId('${v}')` : v)}`).join(', ');
  const e = new Error(`E11000 duplicate key error collection: ${col.dbName}.${col.collectionName} index: ${idx.name} dup key: { ${kv} }`);
  e.name = 'MongoServerError'; e.code = 11000; e.codeName = 'DuplicateKey';
  e.keyPattern = { ...idx.key }; e.keyValue = keyValue; e.index = 0;
  e.errorResponse = { index: 0, code: 11000, errmsg: e.message, keyPattern: e.keyPattern, keyValue };
  return e;
}

// ------------------------------------------------------------------ collection
class FakeCollection {
  constructor(db, name) {
    this.db = db; this.s = { db, namespace: { db: db.databaseName, collection: name } };
    this.collectionName = name; this.dbName = db.databaseName;
    this._docs = [];
    this._indexes = [{ v: 2, key: { _id: 1 }, name: '_id_' }];
    this.opLog = [];
  }
  get namespace() { return `${this.dbName}.${this.collectionName}`; }
  _touch() { this.db._created.add(this.collectionName); }
  _log(op, ...args) { this.opLog.push([op, ...args]); if (process.env.MEMDB_DEBUG) console.log('[memdb]', this.collectionName, op, JSON.stringify(args).slice(0, 400)); }

  _checkUnique(candidate, ignoreId) {
    for (const idx of this._indexes) {
      if (!idx.unique || idx.name === '_id_') continue;
      if (idx.partialFilterExpression && !matches(candidate, idx.partialFilterExpression)) continue;
      const keys = Object.keys(idx.key);
      if (idx.sparse && keys.every((k) => getPath(candidate, k) === undefined)) continue;
      const clash = this._docs.find((d) => !eq(d._id, ignoreId)
        && (!idx.partialFilterExpression || matches(d, idx.partialFilterExpression))
        && keys.every((k) => eq(getPath(d, k), getPath(candidate, k))));
      if (clash) throw dupKeyError(this, idx, candidate);
    }
    if (ignoreId === undefined && this._docs.some((d) => eq(d._id, candidate._id))) throw dupKeyError(this, this._indexes[0], candidate);
  }
  _insert(doc) {
    const d = clone(doc);
    if (d._id === undefined) d._id = new ObjectId();
    this._checkUnique(d);
    this._docs.push(d);
    this._touch();
    if (doc._id === undefined) doc._id = d._id; // driver mutates input with _id
    return d._id;
  }
  _find(filter) { return this._docs.filter((d) => matches(d, filter)); }

  // ---- reads
  find(filter = {}, options = {}) {
    this._log('find', filter, options);
    const c = new FakeCursor(() => this._find(filter));
    if (options.sort) c.sort(options.sort);
    if (options.skip) c.skip(options.skip);
    if (options.limit) c.limit(options.limit);
    if (options.projection) c.project(options.projection);
    return c;
  }
  async findOne(filter = {}, options = {}) {
    this._log('findOne', filter, options);
    let docs = this._find(filter);
    if (options.sort) docs = sortDocs(docs, options.sort);
    if (options.skip) docs = docs.slice(options.skip);
    const d = docs[0];
    return d ? clone(applyProjection(d, options.projection)) : null;
  }
  async countDocuments(filter = {}, options = {}) {
    this._log('countDocuments', filter);
    let n = this._find(filter).length;
    if (options.skip) n = Math.max(0, n - options.skip);
    if (options.limit) n = Math.min(n, options.limit);
    return n;
  }
  async estimatedDocumentCount() { return this._docs.length; }
  async count(filter) { return this.countDocuments(filter); }
  async distinct(field, filter = {}) {
    this._log('distinct', field, filter);
    const out = [];
    this._find(filter).forEach((d) => {
      pathValues(d, field.split('.')).forEach((v) => {
        const vs = Array.isArray(v) ? v : [v];
        vs.forEach((x) => { if (x !== undefined && !out.some((y) => eq(x, y))) out.push(clone(x)); });
      });
    });
    return out;
  }
  aggregate(pipeline = [], options = {}) {
    this._log('aggregate', pipeline);
    return new FakeCursor(() => runPipeline(this._docs, pipeline));
  }

  // ---- writes
  async insertOne(doc) { this._log('insertOne', doc); const id = this._insert(doc); return { acknowledged: true, insertedId: id }; }
  async insertMany(docs, options = {}) {
    this._log('insertMany', docs.length, options);
    const ordered = options.ordered !== false;
    const insertedIds = {}; const writeErrors = [];
    docs.forEach((doc, i) => {
      if (ordered && writeErrors.length) return;
      try { insertedIds[i] = this._insert(doc); } catch (e) {
        if (e.code !== 11000) throw e;
        writeErrors.push({ index: i, code: 11000, errmsg: e.message, keyPattern: e.keyPattern, keyValue: e.keyValue, err: { index: i, code: 11000, errmsg: e.message, op: doc } });
      }
    });
    if (writeErrors.length) {
      const e = new Error(writeErrors[0].errmsg);
      e.name = 'MongoBulkWriteError'; e.code = 11000; e.writeErrors = writeErrors;
      e.insertedIds = insertedIds; e.insertedCount = Object.keys(insertedIds).length;
      e.result = { insertedCount: e.insertedCount, insertedIds, matchedCount: 0, modifiedCount: 0, deletedCount: 0, upsertedCount: 0, upsertedIds: {}, ok: 1, writeErrors, getWriteErrors: () => writeErrors };
      throw e;
    }
    return { acknowledged: true, insertedCount: Object.keys(insertedIds).length, insertedIds };
  }
  _updateDocs(filter, update, options, multi) {
    let targets = this._find(filter);
    if (!multi) { if (options.sort) targets = sortDocs(targets, options.sort); targets = targets.slice(0, 1); }
    let modified = 0;
    for (const d of targets) {
      const before = clone(d);
      const next = clone(d);
      applyUpdate(next, update, { arrayFilters: options.arrayFilters });
      this._checkUnique(next, d._id);
      if (cmp(before, next) !== 0) modified++;
      for (const k of Object.keys(d)) delete d[k];
      Object.assign(d, next);
    }
    let upsertedId = null;
    if (!targets.length && options.upsert) {
      const nd = upsertSeed(filter);
      applyUpdate(nd, update, { isInsert: true, arrayFilters: options.arrayFilters });
      if (nd._id === undefined) nd._id = new ObjectId();
      // keep _id first like Mongo does
      const ordered = { _id: nd._id, ...nd };
      upsertedId = this._insert(ordered);
    }
    return { matched: targets, modified, upsertedId };
  }
  async updateOne(filter, update, options = {}) {
    this._log('updateOne', filter, update, options);
    const r = this._updateDocs(filter, update, options, false);
    return { acknowledged: true, matchedCount: r.matched.length, modifiedCount: r.modified, upsertedCount: r.upsertedId ? 1 : 0, upsertedId: r.upsertedId };
  }
  async updateMany(filter, update, options = {}) {
    this._log('updateMany', filter, update, options);
    const r = this._updateDocs(filter, update, options, true);
    return { acknowledged: true, matchedCount: r.matched.length, modifiedCount: r.modified, upsertedCount: r.upsertedId ? 1 : 0, upsertedId: r.upsertedId };
  }
  async replaceOne(filter, replacement, options = {}) {
    if (isOperatorUpdate(replacement)) throw new Error('Replacement document must not contain atomic operators');
    return this.updateOne(filter, replacement, options);
  }
  async deleteOne(filter = {}) {
    this._log('deleteOne', filter);
    const i = this._docs.findIndex((d) => matches(d, filter));
    if (i >= 0) this._docs.splice(i, 1);
    return { acknowledged: true, deletedCount: i >= 0 ? 1 : 0 };
  }
  async deleteMany(filter = {}) {
    this._log('deleteMany', filter);
    const before = this._docs.length;
    this._docs = this._docs.filter((d) => !matches(d, filter));
    return { acknowledged: true, deletedCount: before - this._docs.length };
  }
  _wrap(doc, options, extra) {
    const value = doc ? clone(applyProjection(doc, options.projection)) : null;
    if (options.includeResultMetadata) return { value, ok: 1, lastErrorObject: extra };
    return value;
  }
  async findOneAndUpdate(filter, update, options = {}) {
    this._log('findOneAndUpdate', filter, update, options);
    let docs = this._find(filter);
    if (options.sort) docs = sortDocs(docs, options.sort);
    const target = docs[0];
    const after = options.returnDocument === 'after' || options.returnOriginal === false || options.new === true;
    if (target) {
      const before = clone(target);
      const next = clone(target);
      applyUpdate(next, update, { arrayFilters: options.arrayFilters });
      this._checkUnique(next, target._id);
      for (const k of Object.keys(target)) delete target[k];
      Object.assign(target, next);
      return this._wrap(after ? target : before, options, { n: 1, updatedExisting: true });
    }
    if (options.upsert) {
      const r = this._updateDocs(filter, update, options, false);
      const created = this._docs.find((d) => eq(d._id, r.upsertedId));
      return this._wrap(after ? created : null, options, { n: 1, updatedExisting: false, upserted: r.upsertedId });
    }
    return this._wrap(null, options, { n: 0, updatedExisting: false });
  }
  async findOneAndReplace(filter, replacement, options = {}) { return this.findOneAndUpdate(filter, replacement, options); }
  async findOneAndDelete(filter, options = {}) {
    this._log('findOneAndDelete', filter);
    let docs = this._find(filter);
    if (options.sort) docs = sortDocs(docs, options.sort);
    const target = docs[0];
    if (target) this._docs = this._docs.filter((d) => d !== target);
    return this._wrap(target || null, options, { n: target ? 1 : 0 });
  }
  async bulkWrite(ops, options = {}) {
    this._log('bulkWrite', ops.length, options);
    const ordered = options.ordered !== false;
    const res = { insertedCount: 0, matchedCount: 0, modifiedCount: 0, deletedCount: 0, upsertedCount: 0, upsertedIds: {}, insertedIds: {} };
    const writeErrors = [];
    for (let i = 0; i < ops.length; i++) {
      if (ordered && writeErrors.length) break;
      const [[kind, spec]] = Object.entries(ops[i]);
      try {
        if (kind === 'insertOne') { res.insertedIds[i] = this._insert(spec.document); res.insertedCount++; } else if (kind === 'updateOne' || kind === 'updateMany' || kind === 'replaceOne') {
          const r = this._updateDocs(spec.filter, spec.update || spec.replacement, { upsert: spec.upsert, arrayFilters: spec.arrayFilters }, kind === 'updateMany');
          res.matchedCount += r.matched.length; res.modifiedCount += r.modified;
          if (r.upsertedId) { res.upsertedCount++; res.upsertedIds[i] = r.upsertedId; }
        } else if (kind === 'deleteOne') { res.deletedCount += (await this.deleteOne(spec.filter)).deletedCount; } else if (kind === 'deleteMany') { res.deletedCount += (await this.deleteMany(spec.filter)).deletedCount; } else throw unsupported(`bulkWrite op ${kind}`);
      } catch (e) {
        if (e.code !== 11000) throw e;
        writeErrors.push({ index: i, code: 11000, errmsg: e.message });
      }
    }
    if (writeErrors.length) {
      const e = new Error(writeErrors[0].errmsg); e.name = 'MongoBulkWriteError'; e.code = 11000; e.writeErrors = writeErrors; e.result = res; throw e;
    }
    return { acknowledged: true, ok: 1, ...res, isOk: () => true, hasWriteErrors: () => false, getWriteErrors: () => [] };
  }

  // ---- indexes
  async createIndex(key, options = {}) {
    const name = options.name || Object.entries(key).map(([k, v]) => `${k}_${v}`).join('_');
    if (!this._indexes.some((i) => i.name === name)) {
      const idx = { v: 2, key: { ...key }, name };
      ['unique', 'sparse', 'partialFilterExpression', 'expireAfterSeconds', 'background'].forEach((o) => { if (options[o] !== undefined) idx[o] = options[o]; });
      if (idx.unique) {
        // creating a unique index over existing duplicates fails in MongoDB too
        const seen = [];
        for (const d of this._docs) {
          if (idx.partialFilterExpression && !matches(d, idx.partialFilterExpression)) continue;
          if (seen.some((s) => Object.keys(key).every((k) => eq(getPath(s, k), getPath(d, k))))) throw dupKeyError(this, idx, d);
          seen.push(d);
        }
      }
      this._indexes.push(idx);
    }
    this._touch();
    return name;
  }
  async createIndexes(specs) { const names = []; for (const s of specs) names.push(await this.createIndex(s.key, s)); return names; }
  listIndexes() { return new FakeCursor(() => clone(this._indexes)); }
  async indexes() { return clone(this._indexes); }
  async indexInformation() { const o = {}; this._indexes.forEach((i) => { o[i.name] = Object.entries(i.key); }); return o; }
  async indexExists(names) { const n = Array.isArray(names) ? names : [names]; return n.every((x) => this._indexes.some((i) => i.name === x)); }
  async dropIndex(name) {
    const i = this._indexes.findIndex((x) => x.name === name);
    if (i < 0) { const e = new Error(`index not found with name [${name}]`); e.code = 27; e.codeName = 'IndexNotFound'; throw e; }
    this._indexes.splice(i, 1); return { ok: 1 };
  }
  async dropIndexes() { this._indexes = this._indexes.filter((i) => i.name === '_id_'); return true; }
  async drop() { this._docs = []; this._indexes = this._indexes.slice(0, 1); this.db._created.delete(this.collectionName); return true; }
  async rename(newName) {
    const target = this.db.collection(newName);
    if (this.db._created.has(newName)) { const e = new Error('target namespace exists'); e.code = 48; throw e; }
    target._docs = this._docs; target._indexes = this._indexes; target._touch();
    this._docs = []; this._indexes = this._indexes.slice(0, 1); this.db._created.delete(this.collectionName);
    return target;
  }
  async isCapped() { return false; }
  async options() { return {}; }
  watch() { throw unsupported('change streams'); }
  initializeOrderedBulkOp() { throw unsupported('legacy bulk ops'); }
  initializeUnorderedBulkOp() { throw unsupported('legacy bulk ops'); }
  async createSearchIndex() { throw unsupported('search indexes'); }
  listSearchIndexes() { return new FakeCursor(() => []); }
}

// Optional artificial latency (MEMDB_LATENCY_MS=n -> each op waits 0..n ms) so that
// read-then-write races that a real networked MongoDB would expose can surface here too.
const LATENCY = Number(process.env.MEMDB_LATENCY_MS || 0);
if (LATENCY > 0) {
  const delay = () => new Promise((r) => setTimeout(r, Math.random() * LATENCY));
  for (const m of ['findOne', 'countDocuments', 'distinct', 'insertOne', 'insertMany', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndUpdate', 'findOneAndDelete', 'bulkWrite']) {
    const orig = FakeCollection.prototype[m];
    FakeCollection.prototype[m] = async function (...args) { await delay(); return orig.apply(this, args); };
  }
  const origToArray = FakeCursor.prototype.toArray;
  FakeCursor.prototype.toArray = async function () { await delay(); return origToArray.call(this); };
}

// ------------------------------------------------------------------ db
const DB_REGISTRY = { current: null };
class FakeDb {
  constructor(name = 'exam-management') {
    this.databaseName = name; this._cols = new Map(); this._created = new Set();
    this.s = { namespace: { db: name } }; this.namespace = name;
    DB_REGISTRY.current = this;
  }
  collection(name) { if (!this._cols.has(name)) this._cols.set(name, new FakeCollection(this, name)); return this._cols.get(name); }
  listCollections(filter = {}) {
    return new FakeCursor(() => [...this._created].map((n) => ({ name: n, type: 'collection', options: {}, info: { readOnly: false } })).filter((c) => matches(c, filter)));
  }
  async collections() { return [...this._created].map((n) => this.collection(n)); }
  async createCollection(name) { const c = this.collection(name); c._touch(); return c; }
  async dropCollection(name) { if (this._cols.has(name)) await this._cols.get(name).drop(); return true; }
  async dropDatabase() { this._cols.clear(); this._created.clear(); return true; }
  async command(cmd) { if (cmd.ping) return { ok: 1 }; if (cmd.buildInfo || cmd.buildinfo) return { version: '7.0.0-memorydb', ok: 1 }; if (cmd.hello || cmd.isMaster) return { ok: 1, isWritablePrimary: true }; throw unsupported('db.command ' + JSON.stringify(cmd)); }
  admin() { return { command: (c) => this.command(c), ping: async () => ({ ok: 1 }), buildInfo: async () => ({ version: '7.0.0-memorydb' }) }; }
  async stats() { return { ok: 1, collections: this._created.size }; }
  watch() { throw unsupported('change streams'); }
  /** test helper: plain dump of a collection */
  dump(name) { return clone(this.collection(name)._docs); }
}

// ------------------------------------------------------------------ wiring
const db = new FakeDb(process.env.MEMDB_NAME || 'exam-management');
let attached = false;
function attach(conn = mongoose.connection) {
  if (attached) return db;
  attached = true;
  // make mongoose believe the connection is open against our fake db
  conn.db = db;
  conn.name = db.databaseName; conn.host = 'memorydb'; conn.port = 0;
  conn.client = {
    db: () => db,
    startSession: () => { throw unsupported('sessions / transactions'); },
    close: async () => {},
    on() {}, once() {}, removeListener() {},
    topology: null,
  };
  conn.onOpen();
  // Prevent mongoose.connect() from trying to reach a real server if something calls it.
  mongoose.connect = async () => mongoose;
  return db;
}
/** Wait for every registered model's init() (autoCreate + ensureIndexes). */
async function ready() {
  const conn = mongoose.connection;
  const results = await Promise.allSettled(Object.values(conn.models).map((m) => m.init()));
  const failed = results.map((r, i) => [r, Object.keys(conn.models)[i]]).filter(([r]) => r.status === 'rejected');
  failed.forEach(([r, n]) => console.warn(`[memoryDb] init of model ${n} failed: ${r.reason && r.reason.message}`));
  return db;
}
function reset() { for (const c of db._cols.values()) c._docs = []; }

module.exports = { db, attach, ready, reset, mongoose, ObjectId, matches, applyUpdate, runPipeline, FakeDb, FakeCollection, BACKEND, _internals: { cmp, eq, sortDocs, applyProjection } };
