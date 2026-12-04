const Faculty = require('../models/Faculty');
const { auth } = require('./auth');
const { resolveFacultyId } = require('../utils/helpers');

/**
 * Loads the Faculty profile linked to the logged-in user (if any) and
 * attaches `req.faculty` and `req.facultyRoles`.
 * Admin users get every role implicitly.
 */
async function loadFacultyRoles(req) {
  if (req.facultyRoles) return req.facultyRoles;
  if (!req.user) return [];

  if (req.user.role === 'admin') {
    req.facultyRoles = ['admin', 'faculty', 'coordinator', 'hod'];
    return req.facultyRoles;
  }

  const facultyId = resolveFacultyId(req.user);
  // Match on facultyId only (registration creates the profile with facultyId = userId).
  // Matching on email let anyone who could edit a profile's email inherit its roles.
  const faculty = await Faculty.findOne({ facultyId });
  req.faculty = faculty || null;
  req.facultyRoles = faculty?.roles?.length ? faculty.roles : ['faculty'];
  return req.facultyRoles;
}

/**
 * requireRole('coordinator') / requireRole('hod', 'coordinator') / requireRole('admin')
 * Runs the base JWT auth first, then checks the faculty's assigned roles.
 */
const requireRole = (...allowed) => (req, res, next) => {
  auth(req, res, async () => {
    try {
      const roles = await loadFacultyRoles(req);
      if (allowed.some((role) => roles.includes(role))) return next();
      return res.status(403).json({
        error: `Access denied. Requires role: ${allowed.join(' or ')}.`,
      });
    } catch (error) {
      console.error('Role middleware error:', error);
      return res.status(500).json({ error: 'Internal server error during authorization.' });
    }
  });
};

/** Chief coordinator only (assistant coordinators are rejected). Admin passes. */
const requireChiefCoordinator = (req, res, next) => {
  requireRole('coordinator')(req, res, () => {
    if (req.user.role === 'admin') return next();
    if (req.faculty && req.faculty.coordinatorRank === 'assistant') {
      return res.status(403).json({
        error: 'Only the chief coordinator can perform this action. Assistant coordinators have read/assist access.',
      });
    }
    return next();
  });
};

/** Who is acting — used to stamp generated documents (PDF sign block, letters). */
function describeActor(req) {
  const faculty = req.faculty;
  const roles = req.facultyRoles || faculty?.roles || [];
  let designation = 'Faculty';
  if (req.user?.role === 'admin') designation = 'Administrator';
  else if (roles.includes('coordinator')) designation = faculty?.coordinatorRank === 'assistant' ? 'Assistant Coordinator' : 'Coordinator';
  else if (roles.includes('hod')) designation = 'Head of the Department';
  return {
    facultyId: faculty?.facultyId || resolveFacultyId(req.user),
    name: faculty?.name || req.user?.name || 'Unknown',
    designation,
  };
}

module.exports = { requireRole, requireChiefCoordinator, loadFacultyRoles, describeActor };
