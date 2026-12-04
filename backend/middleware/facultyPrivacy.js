/**
 * Hides personal fields (date of birth, pay, phone, bank details) of OTHER faculty.
 * Only the admin and the person themselves see them (no other page uses them).
 */
const { loadFacultyRoles } = require('./roles');

const PRIVATE_FIELDS = ['dob', 'presentPay', 'scaleOfPay', 'contactInfo', 'bankAccounts', 'bankDetails', 'natureOfAppointment', 'panNumber', 'bankAccount', 'ifscCode'];

function strip(record, selfId) {
  if (!record || typeof record !== 'object') return record;
  const plain = typeof record.toObject === 'function' ? record.toObject() : record;
  if (!plain.facultyId || plain.facultyId === selfId) return plain;
  const copy = { ...plain };
  PRIVATE_FIELDS.forEach((field) => { delete copy[field]; });
  return copy;
}

const facultyPrivacy = async (req, res, next) => {
  try {
    const roles = await loadFacultyRoles(req);
    if (roles.includes('admin') && req.user?.role === 'admin') return next();
    const selfId = req.faculty?.facultyId || req.user?.userId;
    const json = res.json.bind(res);
    res.json = (body) => {
      if (Array.isArray(body)) return json(body.map((r) => strip(r, selfId)));
      if (body && Array.isArray(body.data)) return json({ ...body, data: body.data.map((r) => strip(r, selfId)) });
      return json(strip(body, selfId));
    };
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = { facultyPrivacy, PRIVATE_FIELDS };
