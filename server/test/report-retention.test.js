'use strict';
/**
 * report-retention (2026-12-29): Leung approved keeping player
 * reports for 12 months. Boot + daily cleanup deletes reports
 * strictly older than 12 calendar months, both backends, and
 * logs only the deleted count — never report content.
 * Run: node --test server/test/report-retention.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { getDb, resetDb } = require('../src/db');
const { reportRetentionCutoff, runReportRetention } =
  require('../src/index');

test.after(() => resetDb());

function freshDb(backend) {
  resetDb();
  return backend === 'json'
    ? getDb({ backend: 'json', dataDir: ':memory:' })
    : getDb({ backend: 'memory' });
}

const NOW = Date.parse('2026-12-29T04:26:00.000Z');
const CUTOFF = '2025-12-29T04:26:00.000Z'; // exactly 12 months before

function seed(db) {
  const mk = (id, ts) => db.createReport({
    id, ts, targetId: 'u_target', targetName: 'Target',
    reason: '其他', detail: 'detail-' + id,
    reporterId: 'u_rep', reporterName: 'Reporter',
  });
  mk('r_old_2y', '2024-12-29T04:26:00.000Z');
  mk('r_old_1ms', '2025-12-29T04:25:59.999Z'); // 1ms past retention
  mk('r_boundary', CUTOFF);                    // exactly 12 months: keep
  mk('r_recent', '2026-12-28T04:26:00.000Z');
  mk('r_now', '2026-12-29T04:26:00.000Z');
}

for (const backend of ['sqlite', 'json']) {
  test(`retention deletes only reports older than 12 months (${backend})`,
    () => {
      const db = freshDb(backend);
      seed(db);
      const deleted = db.deleteReportsOlderThan(CUTOFF);
      assert.equal(deleted, 2);
      const left = db.listReports(50).map((r) => r.id).sort();
      assert.deepEqual(left, ['r_boundary', 'r_now', 'r_recent']);
      // idempotent: a second run deletes nothing
      assert.equal(db.deleteReportsOlderThan(CUTOFF), 0);
      assert.equal(db.listReports(50).length, 3);
    });

  test(`retention on empty store deletes 0 (${backend})`, () => {
    const db = freshDb(backend);
    assert.equal(db.deleteReportsOlderThan(CUTOFF), 0);
  });
}

test('cutoff is 12 calendar months back (leap year safe)', () => {
  assert.equal(reportRetentionCutoff(NOW), CUTOFF);
  // 2028 is a leap year: Feb 29 minus 12 months lands Mar 1 2027
  // (JS month arithmetic), never a nonexistent Feb 29 2027.
  assert.equal(
    reportRetentionCutoff(Date.parse('2028-02-29T00:00:00.000Z')),
    '2027-03-01T00:00:00.000Z');
});

test('runner logs the count only, never report content', () => {
  const db = freshDb('sqlite');
  seed(db);
  const lines = [];
  const deleted = runReportRetention(db, NOW, (m) => lines.push(m));
  assert.equal(deleted, 2);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /deleted 2 report\(s\)/);
  assert.doesNotMatch(lines[0], /detail-|Target|Reporter|u_target|u_rep/);
});

test('runner tolerates missing db / old db double', () => {
  assert.equal(runReportRetention(null, NOW, () => {}), 0);
  assert.equal(runReportRetention({}, NOW, () => {}), 0);
});
