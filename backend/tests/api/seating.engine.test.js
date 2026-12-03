// Engine tests for items 11, 12, 13 (strategy-level)
const E = require(require('path').join(__dirname, '..', '..', 'utils', 'seatMappingEngine.js'));
const results = [];
const check = (name, ok, evidence) => { results.push({ name, ok: !!ok, evidence }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${evidence ? ' :: ' + evidence : ''}`); };

// Classroom: 6 rows x 3 benches x 2 seats, + 2 single seats at the back, some blocked
function classroom({ blocked = [] } = {}) {
  const els = [];
  const rows = 'ABCDEF';
  for (let r = 0; r < 6; r++) {
    for (let b = 0; b < 3; b++) {
      for (let s = 0; s < 2; s++) {
        const label = `${rows[r]}${b * 2 + s + 1}`;
        els.push({ id: `seat-${label}`, type: 'Seat', x: b * 3 + s, y: r, label, benchId: `bench-${rows[r]}${b + 1}`, status: blocked.includes(label) ? 'Broken' : 'Available' });
      }
    }
  }
  els.push({ id: 'seat-G1', type: 'Seat', x: 0, y: 6, label: 'G1', benchId: '', status: 'Available' });
  els.push({ id: 'seat-G2', type: 'Seat', x: 3, y: 6, label: 'G2', benchId: '', status: 'Available' });
  els.push({ id: 'door', type: 'Door', x: 9, y: 0, label: '', status: 'Available' });
  els.push({ id: 'desk', type: 'Invigilator Desk', x: 4, y: -1, label: '', status: 'Available' });
  return els;
}
function lab() {
  const els = [];
  for (let i = 1; i <= 40; i++) els.push({ id: `pc-${i}`, type: 'Seat', label: `S${i}`, x: (i - 1) % 10, y: Math.floor((i - 1) / 10), benchId: '', status: 'Available' });
  // shuffle element order + put S10 at a "front" position to make sure natural ordering beats grid order
  els.sort(() => Math.random() - 0.5);
  const s10 = els.find((e) => e.label === 'S10'); s10.x = 0; s10.y = -1;
  return els;
}
const mk = (prefix, n, cat, type = 'Regular', start = 1) => Array.from({ length: n }, (_, i) => ({ regNo: `${prefix}${String(start + i).padStart(3, '0')}`, name: `${cat} Stu ${i + 1}`, category: cat, candidateType: type }));
const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const benchOf = (els) => { const m = new Map(els.map((e) => [e.id, e.benchId])); return (sid) => m.get(sid); };

// ---- one-student-per-bench
{
  const els = classroom({ blocked: ['A1', 'C4'] });
  const cap = E.capacityFor(els, 'one-student-per-bench');
  // 18 benches (bench A1 still has A2; bench C2 still has C3) + 2 singles = 20
  check('11/12 one-per-bench capacityFor = benches + singles (blocked seat in bench does not remove bench)', cap === 20, `capacityFor=${cap} expected 20`);
  const studs = shuffle([...mk('2025178', 15, 'CEG Regular'), ...mk('2025179', 10, 'MIT Regular')]);
  const out = E.mapStudentsToSeats(studs, els, 0, { strategy: 'one-student-per-bench' });
  const bo = benchOf(els);
  const benches = out.map((s) => bo(s.seatId)).filter(Boolean);
  const dupBench = benches.length !== new Set(benches).size;
  check('12 one-per-bench never seats two on the same benchId', !dupBench && out.length === 20, `placed=${out.length} benchesUsed=${benches.length} unique=${new Set(benches).size}`);
  const blockedUsed = out.filter((s) => ['A1', 'C4'].includes(s.seatNo));
  check('11 blocked seats (status!=Available) never used', blockedUsed.length === 0, `blockedUsed=${blockedUsed.map((s) => s.seatNo)}`);
  const anna = E.capacityFor(els, 'anna-university');
  check('12 anna-university alias == one-per-bench', anna === 20, `anna=${anna}`);
  const mapped = E.mapStudentsToSeats(studs, els, 0, { strategy: 'anna_university' });
  check('12 strategy normalisation anna_university', mapped.length === 20, `n=${mapped.length}`);
}

// ---- two-per-bench
{
  const els = classroom({ blocked: ['B3'] });
  const cap = E.capacityFor(els, 'two-students-per-bench');
  check('12 two-per-bench capacityFor = all available seats', cap === 37, `cap=${cap} expected 36-1+2=37`);
  const studs = shuffle([...mk('2025178', 20, 'CEG Regular'), ...mk('2025179', 17, 'MIT Regular')]);
  const out = E.mapStudentsToSeats(studs, els, 0, { strategy: 'two-students-per-bench' });
  const seats = new Set(out.map((s) => s.seatId));
  check('12 two-per-bench fills every available seat once', out.length === 37 && seats.size === 37 && !out.some((s) => s.seatNo === 'B3'), `placed=${out.length} uniqueSeats=${seats.size}`);
  // category separation on benches
  const bo = benchOf(els);
  const byBench = new Map();
  out.forEach((s) => { const b = bo(s.seatId); if (!b) return; (byBench.get(b) || byBench.set(b, []).get(b)).push(s.category); });
  const sameCat = [...byBench.entries()].filter(([, c]) => c.length === 2 && c[0] === c[1]);
  // 20 CEG + 17 MIT into 17 full benches + 1 half bench(B) + 2 singles => min same-cat benches is small; with interleave expect <= 2
  check('11 categories do not share a bench when avoidable (two-per-bench, 20 CEG/17 MIT)', sameCat.length <= 2, `sameCategoryBenches=${sameCat.length} ${JSON.stringify(sameCat.slice(0, 4))}`);
  // equal sizes -> zero same bench
  const out2 = E.mapStudentsToSeats(shuffle([...mk('X', 18, 'CEG Regular'), ...mk('Y', 18, 'CEG Arrear', 'Arrear')]), classroom(), 0, { strategy: 'two-students-per-bench' });
  const bo2 = benchOf(classroom());
  const bb = new Map(); out2.forEach((s) => { const b = bo2(s.seatId); if (b) (bb.get(b) || bb.set(b, []).get(b)).push(s.category); });
  const same2 = [...bb.values()].filter((c) => c.length === 2 && c[0] === c[1]).length;
  check('11 equal-size categories: zero benches shared by same category', same2 === 0, `sameCatBenches=${same2}`);
}

// ---- reg-no order within category
{
  const els = classroom();
  const studs = shuffle([...mk('2025178', 12, 'CEG Regular'), ...mk('2025179', 12, 'MIT Regular'), ...mk('2024178', 6, 'CEG Arrear', 'Arrear')]);
  // include tricky natural-order regNos
  studs.push({ regNo: 'R9', name: 'n9', category: 'Lab' }, { regNo: 'R10', name: 'n10', category: 'Lab' }, { regNo: 'R2', name: 'n2', category: 'Lab' });
  for (const strat of ['round-robin', 'two-students-per-bench', 'one-student-per-bench', 'alternate-bench', 'spread']) {
    const out = E.mapStudentsToSeats(studs, els, 0, { strategy: strat });
    const order = E.getSeatOrder(E.buildSeatPool(els), strat, studs.length).map((s) => s.id);
    const pos = (s) => order.indexOf(s.seatId);
    let bad = [];
    const byCat = {};
    out.forEach((s) => (byCat[s.category] = byCat[s.category] || []).push(s));
    Object.entries(byCat).forEach(([c, list]) => {
      list.sort((a, b) => pos(a) - pos(b));
      for (let i = 1; i < list.length; i++) if (list[i - 1].regNo.localeCompare(list[i].regNo, undefined, { numeric: true }) > 0) bad.push(`${c}:${list[i - 1].regNo}>${list[i].regNo}`);
    });
    check(`11 register-number order within category (${strat})`, bad.length === 0, bad.length ? bad.slice(0, 3).join(',') : `placed=${out.length}`);
  }
}

// ---- serial-lab
{
  const els = lab();
  const order = E.getSeatOrder(E.buildSeatPool(els), 'serial-lab').map((s) => s.label);
  const expected = Array.from({ length: 40 }, (_, i) => `S${i + 1}`);
  check('12 serial-lab natural label order S1..S40 (S2 before S10)', JSON.stringify(order) === JSON.stringify(expected), order.slice(0, 12).join(','));
  const studs = shuffle(mk('2025178', 25, 'CEG Regular'));
  const out = E.mapStudentsToSeats(studs, els, 0, { strategy: 'lab' });
  const pairs = out.map((s) => `${s.seatNo}=${s.regNo.slice(-3)}`);
  const ok = out.every((s, i) => s.seatNo === `S${i + 1}` && s.regNo === `2025178${String(i + 1).padStart(3, '0')}`);
  check('12 serial-lab: reg no N -> S(N) with single category', ok, pairs.slice(0, 12).join(' '));
}

// ---- occupiedSeats
{
  const els = classroom();
  const occ = ['A1', 'seat-A2', 'B5'];
  const out = E.mapStudentsToSeats(mk('Z', 40, 'CEG Regular'), els, 0, { strategy: 'two-students-per-bench', occupiedSeats: occ });
  const hit = out.filter((s) => ['A1', 'A2', 'B5'].includes(s.seatNo));
  check('11 occupiedSeats (by label or id) skipped', hit.length === 0 && out.length === 35, `placed=${out.length} (38-3=35) hits=${hit.length}`);
  const cap = E.capacityFor(els, 'two-students-per-bench', 0, occ);
  check('11 capacityFor honours occupiedSeats', cap === 35, `cap=${cap}`);
  // no layout fallback
  const out2 = E.mapStudentsToSeats(mk('Z', 5, 'C'), [], 10, { occupiedSeats: ['1', '3'] });
  check('11 no-layout fallback skips occupied numbers', out2.map((s) => s.seatNo).join(',') === '2,4,5,6,7', out2.map((s) => s.seatNo).join(','));
}

// ---- allocateAcrossRooms
{
  const rooms = [
    { name: '101', layoutElements: classroom({ blocked: ['A1'] }), occupiedSeats: ['B1'] },
    { name: '102', layoutElements: classroom() },
    { name: 'LAB1', layoutElements: lab() },
  ];
  const studs = shuffle([...mk('2025178', 40, 'CEG Regular'), ...mk('2025179', 30, 'MIT Regular'), ...mk('2024178', 20, 'CEG Arrear', 'Arrear'), ...mk('2024179', 10, 'MIT Arrear', 'Arrear')]);
  for (const strat of ['one-student-per-bench', 'two-students-per-bench', 'spread', 'round-robin']) {
    const r = E.allocateAcrossRooms(studs, rooms, { strategy: strat, avoidSameBenchCategory: true });
    const placed = r.arrangements.flatMap((a) => a.students.map((s) => s.regNo));
    const all = [...placed, ...r.unplaced.map((s) => s.regNo)];
    const dup = placed.length - new Set(placed).size;
    const missing = studs.filter((s) => !all.includes(s.regNo)).length;
    const seatDup = r.arrangements.some((a) => new Set(a.students.map((s) => s.seatId)).size !== a.students.length);
    check(`11 allocateAcrossRooms exactly-once (${strat})`, dup === 0 && missing === 0 && all.length === studs.length && !seatDup, `placed=${placed.length} unplaced=${r.unplaced.length} dup=${dup} missing=${missing} rooms=${r.arrangements.map((a) => `${a.roomName}:${a.students.length}`).join(',')}`);
  }
  // tiny rooms: overflow
  const r = E.allocateAcrossRooms(mk('Q', 10, 'C'), [{ name: 'a', layoutElements: [], capacity: 3 }, { name: 'b', layoutElements: [], capacity: 4 }], {});
  check('11 allocateAcrossRooms returns overflow as unplaced', r.unplaced.length === 3 && r.unplaced.map((s) => s.regNo).join() === 'Q008,Q009,Q010', `unplaced=${r.unplaced.map((s) => s.regNo)}`);
  // Edge: same regNo in two categories (e.g. regular + arrear list both contain student) — engine-level
  const r2 = E.allocateAcrossRooms([{ regNo: 'D1', category: 'A' }, { regNo: 'D1', category: 'A' }, { regNo: 'D2', category: 'A' }], [{ name: 'a', capacity: 2 }, { name: 'b', capacity: 5 }], {});
  const tot = r2.arrangements.reduce((n, a) => n + a.students.length, 0) + r2.unplaced.length;
  check('11 (edge) exact duplicate record in input is conserved (info only)', tot === 3, `total out=${tot} of 3 (duplicates with same category|regNo are dropped together)`);
}

// ---- spread (item 13)
{
  const els = classroom();
  const order = E.getSeatOrder(E.buildSeatPool(els), 'spread', 8);
  const bo = benchOf(els);
  const benches = order.map((s) => s.id).map(bo).filter(Boolean);
  check('13 spread with 8 students uses 8 distinct benches/single seats', order.length === 8 && benches.length === new Set(benches).size, order.map((s) => s.label).join(','));
  const rows = new Set(order.map((s) => s.y));
  check('13 spread leaves gaps (not packed in front rows)', rows.size >= 4, `rows used=${[...rows].sort()} labels=${order.map((s) => s.label).join(',')}`);
  const o20 = E.getSeatOrder(E.buildSeatPool(els), 'spread', 20);
  const b20 = o20.map((s) => bo(s.id)).filter(Boolean);
  check('13 spread with 20 (= benches+singles) still one per bench', o20.length === 20 && new Set(b20).size === b20.length, `n=${o20.length}`);
  const o26 = E.getSeatOrder(E.buildSeatPool(els), 'spread', 26);
  const b26 = o26.map((s) => bo(s.id)).filter(Boolean);
  check('13 spread with 26 > benches uses only 6 second seats', o26.length === 26 && b26.length - new Set(b26).size === 6, `n=${o26.length} doubled=${b26.length - new Set(b26).size}`);
  const out = E.mapStudentsToSeats(mk('S', 8, 'C'), [], 40, { strategy: 'spread' });
  check('13 spread without layout spaces numbered seats', out.map((s) => s.seatNo).join(',') !== '1,2,3,4,5,6,7,8', out.map((s) => s.seatNo).join(','));
  const capS = E.capacityFor(els, 'spread');
  check('13 capacityFor(spread) = all seats', capS === 38, `cap=${capS}`);
}

const fails = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'engine-results.json'), JSON.stringify(results, null, 2));
