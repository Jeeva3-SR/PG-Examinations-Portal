/**
 * Item 3.1 — when there is more than one coordinator, exactly one is the
 * (chief) Coordinator and the others are Assistant Coordinators.
 */
const Faculty = require('../models/Faculty');
const RoleHistory = require('../models/RoleHistory');

/**
 * Decide ranks for a list of coordinators. Pure, so it can be unit tested.
 * Keeps an existing chief if there is one (or `preferredChiefId` if given),
 * otherwise picks the coordinator who was assigned earliest.
 * @param {Array<{facultyId:string, coordinatorRank?:string, assignedAt?:Date}>} coordinators
 * @returns {Map<string,'chief'|'assistant'>}
 */
function decideRanks(coordinators, preferredChiefId = null) {
  const ranks = new Map();
  if (!coordinators.length) return ranks;

  let chief = preferredChiefId && coordinators.find((c) => c.facultyId === preferredChiefId);
  if (!chief) chief = coordinators.find((c) => c.coordinatorRank === 'chief');
  if (!chief) {
    chief = [...coordinators].sort((a, b) =>
      (new Date(a.assignedAt || 0) - new Date(b.assignedAt || 0)) || String(a.facultyId).localeCompare(String(b.facultyId)))[0];
  }
  coordinators.forEach((c) => ranks.set(c.facultyId, c.facultyId === chief.facultyId ? 'chief' : 'assistant'));
  return ranks;
}

/**
 * Re-applies ranks to every coordinator in the database and records a
 * RoleHistory entry whenever someone's coordinator title changes.
 */
async function rebalanceCoordinatorRanks(options = {}) {
  // Serialised: two simultaneous role changes could otherwise both open history rows
  return require('./locks').withLock('coordinator-ranks', () => rebalanceLocked(options));
}

async function rebalanceLocked({ preferredChiefId = null, actor = 'ADMIN' } = {}) {
  const coordinators = await Faculty.find({ roles: 'coordinator' });
  // Non-coordinators must not keep a rank
  await Faculty.updateMany({ roles: { $ne: 'coordinator' }, coordinatorRank: { $ne: null } }, { $set: { coordinatorRank: null } });

  const openTimelines = await RoleHistory.find({
    facultyId: { $in: coordinators.map((c) => c.facultyId) },
    role: { $in: ['Coordinator', 'Assistant Coordinator'] },
    endDate: null,
  });
  const assignedAt = new Map(openTimelines.map((t) => [t.facultyId, t.startDate]));

  const ranks = decideRanks(
    coordinators.map((c) => ({ facultyId: c.facultyId, coordinatorRank: c.coordinatorRank, assignedAt: assignedAt.get(c.facultyId) })),
    preferredChiefId,
  );

  const now = new Date();
  for (const faculty of coordinators) {
    const rank = ranks.get(faculty.facultyId);
    if (faculty.coordinatorRank === rank) continue;
    faculty.coordinatorRank = rank;
    await faculty.save();

    const title = rank === 'chief' ? 'Coordinator' : 'Assistant Coordinator';
    const open = openTimelines.find((t) => t.facultyId === faculty.facultyId);
    if (open && open.role === title) continue;
    if (open) {
      open.endDate = now;
      await open.save();
    }
    await RoleHistory.create({
      facultyId: faculty.facultyId,
      facultyName: faculty.name,
      role: title,
      startDate: now,
      endDate: null,
      assignedBy: actor,
    });
  }
  return coordinators.map((c) => ({ facultyId: c.facultyId, name: c.name, rank: ranks.get(c.facultyId) }));
}

module.exports = { decideRanks, rebalanceCoordinatorRanks };
