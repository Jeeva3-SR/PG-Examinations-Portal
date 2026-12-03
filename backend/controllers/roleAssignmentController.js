/**
 * Admin-only role management (items 1, 3, 3.1, 4).
 *
 * One endpoint changes a faculty's roles, writes the role-history timeline and
 * re-balances chief/assistant coordinators, so the three can never drift apart
 * (previously the frontend made two separate unauthenticated calls).
 */
const Faculty = require('../models/Faculty');
const RoleHistory = require('../models/RoleHistory');
const { rebalanceCoordinatorRanks } = require('../utils/coordinatorRanks');
const { resolveFacultyId } = require('../utils/helpers');

const HISTORY_TITLE = { hod: 'HoD', coordinator: 'Coordinator' };

const actorOf = (req) => (req.user?.role === 'admin' ? `ADMIN:${resolveFacultyId(req.user)}` : resolveFacultyId(req.user));

async function closeTimeline(facultyId, titles) {
  await RoleHistory.updateMany(
    { facultyId, role: { $in: titles }, endDate: null },
    { $set: { endDate: new Date() } },
  );
}

// POST /api/faculty/:facultyId/roles  { role: 'coordinator'|'hod', action: 'assign'|'revoke' }
exports.changeRole = async (req, res) => {
  try {
    const { role, action } = req.body;
    if (!['coordinator', 'hod'].includes(role) || !['assign', 'revoke'].includes(action)) {
      return res.status(400).json({ error: "role must be 'coordinator' or 'hod' and action 'assign' or 'revoke'." });
    }

    const faculty = await Faculty.findOne({ facultyId: req.params.facultyId });
    if (!faculty) return res.status(404).json({ error: 'Faculty member not found' });

    const roles = new Set(faculty.roles?.length ? faculty.roles : ['faculty']);
    const other = role === 'hod' ? 'coordinator' : 'hod';

    if (action === 'assign') {
      if (roles.has(role)) return res.status(409).json({ error: `${faculty.name} already has the ${role} role.` });
      if (roles.has(other)) {
        return res.status(409).json({ error: `${faculty.name} is already ${other === 'hod' ? 'HoD' : 'a Coordinator'}. A user cannot be both HoD and Coordinator.` });
      }
      roles.add(role);
    } else {
      if (!roles.has(role)) return res.status(409).json({ error: `${faculty.name} does not have the ${role} role.` });
      roles.delete(role);
    }
    roles.add('faculty');

    faculty.roles = [...roles];
    if (role === 'coordinator' && action === 'revoke') faculty.coordinatorRank = null;
    await faculty.save();

    const titles = role === 'coordinator' ? ['Coordinator', 'Assistant Coordinator'] : ['HoD'];
    await closeTimeline(faculty.facultyId, titles);

    if (action === 'assign' && role === 'hod') {
      await RoleHistory.create({
        facultyId: faculty.facultyId,
        facultyName: faculty.name,
        role: HISTORY_TITLE.hod,
        assignedBy: actorOf(req),
        startDate: new Date(),
        endDate: null,
      });
    }

    let coordinators = null;
    if (role === 'coordinator') {
      // New coordinators get their Coordinator / Assistant Coordinator history row here.
      coordinators = await rebalanceCoordinatorRanks({ actor: actorOf(req) });
    }

    const fresh = await Faculty.findOne({ facultyId: faculty.facultyId }).lean();
    return res.json({ success: true, faculty: fresh, coordinators });
  } catch (error) {
    console.error('changeRole error:', error);
    return res.status(500).json({ error: error.message });
  }
};

// POST /api/faculty/:facultyId/make-chief — promote an assistant coordinator to chief (3.1)
exports.makeChiefCoordinator = async (req, res) => {
  try {
    const faculty = await Faculty.findOne({ facultyId: req.params.facultyId });
    if (!faculty) return res.status(404).json({ error: 'Faculty member not found' });
    if (!faculty.roles?.includes('coordinator')) {
      return res.status(400).json({ error: `${faculty.name} is not a coordinator.` });
    }
    // Clear the current chief so the preferred one wins
    await Faculty.updateMany({ roles: 'coordinator', coordinatorRank: 'chief', facultyId: { $ne: faculty.facultyId } }, { $set: { coordinatorRank: 'assistant' } });
    // Close the demoted chief's "Coordinator" timeline; rebalance will open "Assistant Coordinator"
    const coordinators = await rebalanceCoordinatorRanks({ preferredChiefId: faculty.facultyId, actor: actorOf(req) });
    return res.json({ success: true, coordinators });
  } catch (error) {
    console.error('makeChiefCoordinator error:', error);
    return res.status(500).json({ error: error.message });
  }
};

// GET /api/faculty/coordinators/list — chief first, then assistants
exports.listCoordinators = async (req, res) => {
  try {
    const list = await Faculty.find({ roles: 'coordinator' }, 'facultyId name department designation coordinatorRank email').lean();
    list.sort((a, b) => (a.coordinatorRank === 'chief' ? -1 : 0) - (b.coordinatorRank === 'chief' ? -1 : 0) || a.name.localeCompare(b.name));
    return res.json(list.map((c) => ({ ...c, title: c.coordinatorRank === 'assistant' ? 'Assistant Coordinator' : 'Coordinator' })));
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

// GET /api/faculty/me/roles — live roles for the logged-in user (used by the frontend route guard)
exports.myRoles = async (req, res) => {
  const faculty = req.faculty;
  return res.json({
    facultyId: faculty?.facultyId || resolveFacultyId(req.user),
    roles: req.facultyRoles,
    coordinatorRank: faculty?.coordinatorRank || null,
    isAdmin: req.user.role === 'admin',
  });
};
