const RoleHistory = require('../models/RoleHistory'); 

// 1. Fetch entire registry
exports.getRoleHistory = async (req, res) => {
  try {
    const { facultyId } = req.query;
    let query = {};
    
    if (facultyId) {
      query.facultyId = facultyId;
    }

    const history = await RoleHistory.find(query).sort({ startDate: -1 }).lean();
    // Open timelines have no endDate; expose a status so the UI can show "Current"
    history.forEach((row) => { row.status = row.endDate ? 'Ended' : 'Current'; });
    return res.status(200).json({ success: true, data: history });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// 2. Assign role and save the string name parameter
exports.assignRole = async (req, res) => {
  try {
    const { facultyId, facultyName, role } = req.body;
    const assignedBy = req.user?.userId ? `ADMIN:${req.user.userId}` : 'ADMIN';

    if (!facultyId || !facultyName || !role) {
      return res.status(400).json({ success: false, message: 'Missing parameters.' });
    }

    // Close only the older timeline of the SAME role (a faculty can be Coordinator
    // while still holding other titles; closing everything lost history)
    const sameRoles = ['Coordinator', 'Assistant Coordinator'].includes(role) ? ['Coordinator', 'Assistant Coordinator'] : [role];
    await RoleHistory.updateMany(
      { facultyId, role: { $in: sameRoles }, endDate: null },
      { $set: { endDate: new Date() } }
    );

    const newHistoryRecord = new RoleHistory({
      facultyId,
      facultyName, // Stored securely
      role,
      assignedBy,
      startDate: new Date(),
      endDate: null
    });
    
    await newHistoryRecord.save();
    return res.status(201).json({ success: true, data: newHistoryRecord });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// 3. Revoke role
exports.revokeRole = async (req, res) => {
  try {
    const { facultyId, role } = req.body;

    if (!facultyId || !role) {
      return res.status(400).json({ success: false, message: 'Missing parameters.' });
    }

    const roleSet = ['Coordinator', 'Assistant Coordinator'].includes(role) ? ['Coordinator', 'Assistant Coordinator'] : [role];
    const updatedHistory = await RoleHistory.findOneAndUpdate(
      { facultyId, role: { $in: roleSet }, endDate: null },
      { $set: { endDate: new Date() } },
      { new: true }
    );

    return res.status(200).json({ success: true, data: updatedHistory });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};