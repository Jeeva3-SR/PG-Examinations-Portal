const RoleHistory = require('../models/RoleHistory'); 

// 1. Fetch entire registry
exports.getRoleHistory = async (req, res) => {
  try {
    const { facultyId } = req.query;
    let query = {};
    
    if (facultyId) {
      query.facultyId = facultyId;
    }

    const history = await RoleHistory.find(query).sort({ startDate: -1 });
    return res.status(200).json({ success: true, data: history });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// 2. Assign role and save the string name parameter
exports.assignRole = async (req, res) => {
  try {
    const { facultyId, facultyName, role } = req.body;
    const assignedBy = req.user?.facultyId || 'ADMIN-001';

    if (!facultyId || !facultyName || !role) {
      return res.status(400).json({ success: false, message: 'Missing parameters.' });
    }

    // Systematically close older timelines
    await RoleHistory.updateMany(
      { facultyId, endDate: null },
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

    const updatedHistory = await RoleHistory.findOneAndUpdate(
      { facultyId, role, endDate: null },
      { $set: { endDate: new Date() } },
      { new: true }
    );

    return res.status(200).json({ success: true, data: updatedHistory });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};