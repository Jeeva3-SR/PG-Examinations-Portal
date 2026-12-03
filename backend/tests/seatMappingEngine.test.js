const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mapStudentsToSeats } = require('../utils/seatMappingEngine');

test('mapStudentsToSeats assigns available layout seats using exact labels', () => {
  const students = [
    { regNo: 'r1', name: 'Alice', category: 'CEG Regular' },
    { regNo: 'r2', name: 'Bob', category: 'MIT Regular' },
  ];
  const layout = [
    { id: '1', type: 'Seat', status: 'Available', label: 'A1', x: 1, y: 1, benchId: '' },
    { id: '2', type: 'Seat', status: 'Available', label: 'A2', x: 2, y: 1, benchId: '' },
  ];

  const assigned = mapStudentsToSeats(students, layout, 2);
  assert.equal(assigned.length, 2);
  assert.equal(assigned[0].seatNo, 'A1');
  assert.equal(assigned[1].seatNo, 'A2');
});

test('mapStudentsToSeats falls back to sequential numbering when no layout exists', () => {
  const students = [
    { regNo: 'r1', name: 'Alice', category: 'CEG Regular' },
    { regNo: 'r2', name: 'Bob', category: 'MIT Regular' },
  ];

  const assigned = mapStudentsToSeats(students, [], 2);
  assert.equal(assigned.length, 2);
  assert.equal(assigned[0].seatNo, '1');
  assert.equal(assigned[1].seatNo, '2');
});

test('mapStudentsToSeats uses bench category mapping to avoid same bench group assignments when possible', () => {
  const students = [
    { regNo: 'r1', name: 'Alice', category: 'CEG Regular' },
    { regNo: 'r2', name: 'Bob', category: 'CEG Regular' },
    { regNo: 'r3', name: 'Charlie', category: 'MIT Regular' },
  ];
  const layout = [
    { id: 'b1-s1', type: 'Bench', status: 'Available', label: 'B1', x: 1, y: 1, benchId: 'bench1' },
    { id: 'b1-s2', type: 'Bench', status: 'Available', label: 'B2', x: 2, y: 1, benchId: 'bench1' },
    { id: 's3', type: 'Seat', status: 'Available', label: 'C1', x: 1, y: 2, benchId: '' },
  ];

  const assigned = mapStudentsToSeats(students, layout, 3, { avoidSameBenchCategory: true });
  assert.equal(assigned.length, 3);
  assert.equal(assigned[0].category, 'CEG Regular');
  assert.equal(assigned[1].category, 'MIT Regular');
  assert.equal(assigned[1].seatNo, 'B2');
  assert.equal(assigned[2].seatNo, 'C1');
});

test('mapStudentsToSeats supports bench-first seating strategy (first seat of each bench, then second seats)', () => {
  const students = [
    { regNo: 'r1', name: 'Alice', category: 'CEG Regular' },
    { regNo: 'r2', name: 'Bob', category: 'CEG Regular' },
    { regNo: 'r3', name: 'Charlie', category: 'MIT Regular' },
  ];
  const layout = [
    { id: 'b1-s1', type: 'Bench', status: 'Available', label: 'B1', x: 1, y: 1, benchId: 'bench1' },
    { id: 'b1-s2', type: 'Bench', status: 'Available', label: 'B2', x: 2, y: 1, benchId: 'bench1' },
    { id: 's3', type: 'Seat', status: 'Available', label: 'C1', x: 1, y: 2, benchId: '' },
  ];

  const assigned = mapStudentsToSeats(students, layout, 3, { strategy: 'bench-first' });
  assert.equal(assigned.length, 3);
  assert.equal(assigned[0].seatNo, 'B1');
  assert.equal(assigned[1].seatNo, 'C1');
  assert.equal(assigned[2].seatNo, 'B2');
});
