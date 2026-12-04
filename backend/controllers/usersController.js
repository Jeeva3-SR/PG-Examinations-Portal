const User = require('../models/User');
const bcrypt = require('bcryptjs');

exports.getAllUsers = async (req, res) => {
  try {
    const users = await User.find({}, '-password -resetPasswordToken -resetPasswordExpires').sort({ name: 1 });
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
};

exports.getUserByUserId = async (req, res) => {
  try {
    // Never return the password hash or reset tokens
    const user = await User.findOne({ userId: req.params.userId }, '-password -resetPasswordToken -resetPasswordExpires');
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (req.user.role !== 'admin' && req.user.userId !== user.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
};

/**
 * With single login (item 1) HoD and coordinators are ordinary faculty accounts
 * with extra roles, so "reset password" changes the logged-in user's own password.
 * (The old shared csehod@ / coordinator@ accounts no longer exist.)
 */
exports.changeOwnPassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  try {
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Current and new password are required' });
    if (String(newPassword).trim().length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const isMatch = await bcrypt.compare(String(currentPassword).trim(), user.password);
    if (!isMatch) return res.status(400).json({ error: 'Current password is incorrect' });
    // The User model hashes on save — hashing here too stored a double hash (locked users out)
    user.password = String(newPassword).trim();
    await user.save();
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
};

exports.legacyRoleLogin = (req, res) => res.status(410).json({
  error: 'Separate HoD / Coordinator logins were removed. Log in with your faculty account; assigned roles unlock HoD and Coordinator features.',
});
