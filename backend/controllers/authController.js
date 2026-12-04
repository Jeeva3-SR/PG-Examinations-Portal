const User = require('../models/User');
const Faculty = require('../models/Faculty');
const { idMatcher, isValidEmail } = require('../utils/ids');
const { getJwtSecret } = require('../utils/jwtSecret');
const jwt = require('jsonwebtoken');
const { normalizeEmail, formatUserResponse } = require('../utils/helpers');
const { AppError, asyncHandler } = require('../utils/AppError');

exports.setupAdmin = asyncHandler(async (req, res) => {
  const adminExists = await User.findOne({ role: 'admin' });
  if (adminExists) throw new AppError('Admin user already exists', 400);

  const { name, email, password, department, employeeId } = req.body;
  if (!name || !email || !password || !employeeId) {
    throw new AppError('Required fields are missing.', 400);
  }

  const normalizedEmail = normalizeEmail(email);
  const existingUser = await User.findOne({ $or: [{ email: normalizedEmail }, { employeeId }] });
  if (existingUser) throw new AppError('User with this email or employee ID already exists', 400);

  const admin = new User({ name, email: normalizedEmail, password, department, employeeId, userId: employeeId, role: 'admin' });
  await admin.save();

  res.status(201).json({ message: 'Admin user created successfully', user: formatUserResponse(admin) });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) throw new AppError('Email and password are required', 400);
  if (typeof email !== 'string' || typeof password !== 'string') throw new AppError('Email and password must be text', 400);

  const normalizedEmail = normalizeEmail(email);
  const normalizedPassword = typeof password === 'string' ? password.trim() : password;

  const user = await User.findOne({ email: normalizedEmail });
  const passwordMatches = user ? await user.comparePassword(normalizedPassword) : false;

  if (!user || !passwordMatches) throw new AppError('Invalid credentials', 401);
  if (user.approvalStatus === 'pending') throw new AppError('Your registration is awaiting admin approval. You can log in once the admin approves it.', 403);
  if (user.isActive === false) throw new AppError('Your account has been deactivated.', 403);

  // Strict Role Enforcement: Explicitly permit only faculty and admin tiers
  const allowedRoles = ['faculty', 'admin'];
  if (!allowedRoles.includes(user.role)) {
    throw new AppError('Unauthorized role platform assignment.', 403);
  }

  const token = jwt.sign({ userId: user._id }, getJwtSecret(), { expiresIn: '1h' });

  res.json({ token, user: formatUserResponse(user) });
});

exports.register = asyncHandler(async (req, res) => {
  const { name, email } = req.body;
  // Passwords are trimmed everywhere (login trims), so a trailing space can't lock the user out
  const password = typeof req.body.password === 'string' ? req.body.password.trim() : req.body.password;
  if (!name || !email || !password) throw new AppError('Name, email, and password are required.', 400);
  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') throw new AppError('Invalid registration details.', 400);
  if (password.length < 6) throw new AppError('Password must be at least 6 characters.', 400);

  if (req.body.userId !== undefined && typeof req.body.userId !== 'string') throw new AppError('Invalid faculty ID.', 400);
  if (!isValidEmail(email)) throw new AppError('Please enter a valid email address.', 400);
  const normalizedEmail = normalizeEmail(email);
  let userId = String(req.body.userId || `FAC-${Date.now()}`).trim();

  // IDs are matched ignoring case ("f960" is the same person as "F960")
  const existingUser = await User.findOne({ $or: [{ userId: idMatcher(userId) }, { email: normalizedEmail }] });
  if (existingUser) throw new AppError('User with this email or faculty ID already exists.', 400);

  // A faculty profile created by the admin (possibly with roles) can only be claimed
  // by someone registering with the same email — otherwise anyone could take it over.
  const existingProfile = await Faculty.findOne({ facultyId: idMatcher(userId) });
  if (existingProfile) userId = existingProfile.facultyId; // keep the stored spelling
  if (existingProfile && existingProfile.email && normalizeEmail(existingProfile.email) !== normalizedEmail) {
    throw new AppError('A faculty profile with this ID already exists. Register with the email on that profile or contact the admin.', 409);
  }

  // Emails aren't verified, so a profile the admin already gave Coordinator/HoD powers
  // is only activated after the admin approves the new login (no silent takeover).
  const elevated = Boolean(existingProfile && (existingProfile.roles || []).some((r) => r === 'coordinator' || r === 'hod'));

  // Registration profile remains strictly locked into the 'faculty' paradigm
  const user = new User({
    userId, name, email: normalizedEmail, password, role: 'faculty', isActive: !elevated,
    approvalStatus: elevated ? 'pending' : 'approved',
    department: req.body.department, employeeId: req.body.employeeId,
    bankAccount: req.body.bankAccount, ifscCode: req.body.ifscCode
  });

  await user.save();

  if (existingProfile) {
    // Link the account to the existing profile without overwriting what the admin set up
    await Faculty.updateOne({ facultyId: userId }, { $set: { email: normalizedEmail } });
  } else {
    await Faculty.findOneAndUpdate(
      { facultyId: userId },
      { facultyId: userId, name, email: normalizedEmail, department: req.body.department, employeeId: req.body.employeeId, roles: ['faculty'] },
      { upsert: true, new: true }
    );
  }

  res.status(201).json({
    message: elevated
      ? 'Registration received. This profile has Coordinator/HoD access, so the admin must activate your login before you can sign in.'
      : 'Registration successful. You can now log in.',
    pendingApproval: elevated,
  });
});

exports.getProfile = asyncHandler(async (req, res) => {
  res.json({ user: formatUserResponse(req.user) });
});

exports.updateProfile = asyncHandler(async (req, res) => {
  const updates = Object.keys(req.body);
  // Password changes go through /api/users/me/change-password (needs the current password)
  const allowedUpdates = ['name', 'bankAccount', 'ifscCode'];
  const isValidOperation = updates.every(update => allowedUpdates.includes(update));

  if (!isValidOperation) throw new AppError('Invalid updates', 400);

  updates.forEach(update => req.user[update] = req.body[update]);
  await req.user.save();

  res.json({ message: 'Profile updated successfully', user: formatUserResponse(req.user) });
});

exports.getAllUsers = asyncHandler(async (req, res) => {
  // Filters list to display only faculty and admin fields for data safety
  const users = await User.find({ role: { $in: ['faculty', 'admin'] } }, '-password -resetPasswordToken -resetPasswordExpires');
  res.json(users);
});

exports.changeUserStatus = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404);
  if (typeof req.body.isActive !== 'boolean') throw new AppError('isActive must be a boolean value', 400);

  user.isActive = req.body.isActive;
  // Activating a pending registration approves it
  if (req.body.isActive) user.approvalStatus = 'approved';
  await user.save();
  // Keep the faculty profile in step (auto-assign and other lists use it)
  await Faculty.updateOne({ facultyId: user.userId }, { $set: { isActive: req.body.isActive } });

  res.json({ message: 'User status updated successfully', user: { id: user._id, name: user.name, email: user.email, role: user.role, isActive: user.isActive, approvalStatus: user.approvalStatus } });
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) throw new AppError('Email is required', 400);

  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    return res.json({ message: 'If that email exists, a password reset link has been generated.' });
  }

  const crypto = require('crypto');
  const resetToken = crypto.randomBytes(32).toString('hex');

  user.resetPasswordToken = resetToken;
  user.resetPasswordExpires = Date.now() + 3600000;
  await user.save();

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const resetUrl = `${frontendUrl}/reset-password/${resetToken}`;

  const sendEmail = require('../utils/email');
  await sendEmail({
    email: user.email,
    subject: 'PG Exam Portal - Password Reset',
    message: `Hello ${user.name},\n\nYou requested a password reset. Please click on the link below (or copy and paste it into your browser) to reset your password:\n\n${resetUrl}\n\nThis link is valid for 1 hour. If you did not make this request, you can safely ignore this email.\n\nBest regards,\nPG Exam Portal Team`
  });

  res.json({ message: 'If that email exists, a password reset link has been generated.' });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const { token } = req.params;
  const password = typeof req.body.password === 'string' ? req.body.password.trim() : '';
  if (!password) throw new AppError('New password is required', 400);
  if (password.length < 6) throw new AppError('Password must be at least 6 characters.', 400);

  const user = await User.findOne({
    resetPasswordToken: token,
    resetPasswordExpires: { $gt: Date.now() }
  });

  if (!user) throw new AppError('Password reset token is invalid or has expired.', 400);
  if (user.approvalStatus === 'pending') throw new AppError('This registration is awaiting admin approval.', 403);
  if (user.isActive === false) throw new AppError('This account has been deactivated.', 403);

  user.password = password;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  res.json({ message: 'Password reset successful. You can now log in with your new password.' });
});