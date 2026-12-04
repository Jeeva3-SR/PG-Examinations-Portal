const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  findDuplicatesInBatch,
  buildExamKey,
  inferRescheduleType,
  getUtcDayBounds,
  formatDateKey,
  getExamDisplayStatus,
  DUPLICATE_MESSAGE,
} = require('../utils/examHelpers');

test('buildExamKey normalizes course code and includes department', () => {
  const key = buildExamKey('2025-06-04', 'FN', 'cs101', 'Computer Science and Engineering');
  assert.equal(key, '2025-06-04|FN|CS101|Computer Science and Engineering|Regular');
});

test('regular and arrear exams of the same course in the same slot are not duplicates', () => {
  const duplicates = findDuplicatesInBatch([
    { date: '2025-06-04', session: 'FN', courseCode: 'CS101', department: 'CSE', examType: 'Regular' },
    { date: '2025-06-04', session: 'FN', courseCode: 'CS101', department: 'CSE', examType: 'Arrear' },
  ]);
  assert.equal(duplicates.length, 0);
});

test('findDuplicatesInBatch detects duplicate rows with department', () => {
  const duplicates = findDuplicatesInBatch([
    {
      date: '2025-06-04T00:00:00.000Z',
      session: 'FN',
      courseCode: 'CS101',
      department: 'Computer Science and Engineering',
    },
    {
      date: '2025-06-04T00:00:00.000Z',
      session: 'FN',
      courseCode: 'CS101',
      department: 'Computer Science and Engineering',
    },
    {
      date: '2025-06-04T00:00:00.000Z',
      session: 'FN',
      courseCode: 'CS101',
      department: 'Mechanical Engineering',
    },
  ]);

  assert.equal(duplicates.length, 1);
});

test('getExamDisplayStatus prioritizes cancelled and rescheduled', () => {
  assert.equal(getExamDisplayStatus({ status: 'cancelled', date: '2030-01-01' }), 'cancelled');
  assert.equal(getExamDisplayStatus({ status: 'active', rescheduleType: 'postpone', date: '2030-01-01' }), 'rescheduled');
});

test('duplicate message mentions department', () => {
  assert.match(DUPLICATE_MESSAGE, /department/i);
});

test('getUtcDayBounds creates full UTC day range', () => {
  const bounds = getUtcDayBounds('2025-06-04');
  assert.equal(bounds.start.toISOString(), '2025-06-04T00:00:00.000Z');
  assert.equal(bounds.end.toISOString(), '2025-06-04T23:59:59.999Z');
  assert.equal(formatDateKey('2025-06-04'), '2025-06-04');
});

test('inferRescheduleType detects prepone and postpone', () => {
  assert.equal(
    inferRescheduleType('2025-06-10T00:00:00.000Z', '2025-06-08T00:00:00.000Z'),
    'prepone'
  );
  assert.equal(
    inferRescheduleType('2025-06-08T00:00:00.000Z', '2025-06-10T00:00:00.000Z'),
    'postpone'
  );
});
