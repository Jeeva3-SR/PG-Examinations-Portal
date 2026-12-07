const Faculty = require('../models/Faculty');
const Course = require('../models/Course');
const Duty = require('../models/Duty');
const { resolveFacultyId } = require('../utils/helpers');

// Fields a non-admin may never change through the generic update endpoints
const stripProtected = (body, isAdmin) => {
  const { _id, __v, roles, coordinatorRank, facultyId, ...rest } = body || {};
  if (isAdmin && roles) rest.roles = roles;
  return rest;
};

const toIdString = (value) => {
  if (!value) return '';
  return String(value._id || value);
};

const resolveCourseReference = async (ref) => {
  const id = toIdString(ref);
  if (!id) return '';

  const course = await Course.findById(id).lean();
  if (course) return course._id;

  const legacyFaculty = await Faculty.findById(id).lean();
  if (legacyFaculty?.courseCode) {
    const matchedCourse = await Course.findOne({ courseCode: legacyFaculty.courseCode }).lean();
    if (matchedCourse) return matchedCourse._id;
  }

  return '';
};

const resolveCourseReferences = async (refs = []) => {
  const results = await Promise.all(refs.map(ref => resolveCourseReference(ref)));
  const resolvedSet = new Set(results.flatMap(courseId => { const id = toIdString(courseId); return id ? [id] : []; }));
  return [...resolvedSet];
};

const buildProfileResponse = async (facultyDoc) => {
  const faculty = facultyDoc?.toObject ? facultyDoc.toObject() : facultyDoc;
  const [resolvedCourses, resolvedClasses] = await Promise.all([
    resolveCourseReferences(faculty.courses || []),
    Promise.all((faculty.classesHandled || []).map(async (cls) => ({
      semester: cls.semester || '',
      section: cls.section || '',
      year: cls.year || '',
      course: toIdString(await resolveCourseReference(cls.course))
    })))
  ]);

  return {
    ...faculty,
    courses: resolvedCourses,
    classesHandled: resolvedClasses.length ? resolvedClasses : faculty.classesHandled || []
  };
};

exports.getAllFaculty = async (req, res) => {
  const { limit, date, session, excludeIds } = req.query;
  try {
    let faculties;
    if (limit) {
      const count = parseInt(limit, 10);
      if (isNaN(count) || count <= 0) {
        return res.status(400).json({ message: 'Invalid limit parameter' });
      }

      const aggregationPipeline = [];
      let allExcludedIds = [];

      if (date && session) {
        const queryDate = new Date(date).toISOString().split('T')[0];
        const busyFaculty = await Duty.find({ date: queryDate, session }).select('facultyId -_id');
        const busyFacultyIds = busyFaculty.map(f => f.facultyId);
        allExcludedIds.push(...busyFacultyIds);
      }

      if (excludeIds) {
        allExcludedIds.push(...excludeIds.split(','));
      }

      if (allExcludedIds.length > 0) {
        aggregationPipeline.push({ $match: { facultyId: { $nin: allExcludedIds } } });
      }

      aggregationPipeline.push({ $sample: { size: count } });

      faculties = await Faculty.aggregate(aggregationPipeline);
    } else {
      faculties = await Faculty.find().sort({ name: 1 });
    }
    res.json(faculties);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.upsertProfile = async (req, res) => {
  try {
    // roles / coordinatorRank are managed only through the admin role endpoints
    const { facultyId, _id, __v, createdAt, updatedAt, roles, coordinatorRank, ...rest } = req.body;

    if (!facultyId) {
      return res.status(400).json({ message: 'facultyId is required' });
    }
    if (req.user && req.user.role !== 'admin' && resolveFacultyId(req.user) !== facultyId) {
      return res.status(403).json({ message: 'You can only update your own profile.' });
    }

    rest.courses = rest.courses || [];
    rest.classesHandled =
      rest.classesHandled?.map(cls => ({
        course: cls.course,
        semester: cls.semester,
        section: cls.section,
        year: cls.year
      })) || [];
    rest.areasOfExpertise =
      rest.areasOfExpertise?.filter(area => area && area.trim()) || [];

    if (rest.presentPay === '' || rest.presentPay == null) {
      delete rest.presentPay;
    } else {
      rest.presentPay = Number(rest.presentPay);
    }

    const updated = await Faculty.findOneAndUpdate(
      { facultyId },
      { $set: { facultyId, ...rest } },
      { upsert: true, new: true, runValidators: true }
    );

    const profile = await buildProfileResponse(updated);
    res.json({ message: 'Profile updated successfully', faculty: profile });
  } catch (error) {
    console.log('Error in upsert faculty profile:', error);
    res.status(400).json({ message: error.message });
  }
};

exports.getFacultyById = async (req, res) => {
  try {
    const faculty = await Faculty.findOne({ facultyId: req.params.facultyId }).lean();
    if (!faculty) return res.status(404).json({ message: 'Faculty member not found' });

    res.json(await buildProfileResponse(faculty));
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
};

exports.addFaculty = async (req, res) => {
  // Profiles created by the admin ahead of registration (the person registers later
  // with the same facultyId + email). facultyId was never copied, so this always failed.
  const { idMatcher, isValidEmail } = require('../utils/ids');
  const rawId = req.body.facultyId ?? req.body.employeeId;
  if (typeof rawId !== 'string' || !rawId.trim() || typeof req.body.name !== 'string' || !req.body.name.trim()) {
    return res.status(400).json({ message: 'facultyId and name are required (as text)' });
  }
  const facultyId = rawId.trim();
  if (!isValidEmail(req.body.email)) return res.status(400).json({ message: 'A valid email is required' });
  const email = req.body.email.trim().toLowerCase();
  // IDs match ignoring case; one email per profile (sign-up approval matches by email)
  const sameId = await Faculty.findOne({ facultyId: idMatcher(facultyId) }, 'facultyId').lean();
  if (sameId) return res.status(409).json({ message: `Faculty ${sameId.facultyId} already exists` });
  const sameEmail = await Faculty.findOne({ email: idMatcher(email) }, 'facultyId').lean();
  if (sameEmail) return res.status(409).json({ message: `Email already used by faculty ${sameEmail.facultyId}` });
  const faculty = new Faculty({
    facultyId,
    roles: ['faculty'],
    name: req.body.name,
    employeeId: req.body.employeeId,
    department: req.body.department,
    email,
    phone: req.body.phone,
    specialization: req.body.specialization,
    isAvailable: req.body.isAvailable,
    maxDutiesPerDay: req.body.maxDutiesPerDay,
    maxDutiesPerWeek: req.body.maxDutiesPerWeek
  });

  try {
    const newFaculty = await faculty.save();
    res.status(201).json(newFaculty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateFaculty = async (req, res) => {
  try {
    const faculty = /^[a-f\d]{24}$/i.test(req.params.id)
      ? await Faculty.findById(req.params.id)
      : await Faculty.findOne({ facultyId: req.params.id });
    if (!faculty) return res.status(404).json({ message: 'Faculty member not found' });

    // Non-admins may only edit their own profile
    const isAdmin = req.user?.role === 'admin';
    if (!isAdmin && faculty.facultyId !== resolveFacultyId(req.user)) {
      return res.status(403).json({ message: 'You can only update your own profile.' });
    }
    Object.assign(faculty, stripProtected(req.body, isAdmin));
    const updatedFaculty = await faculty.save();
    res.json(updatedFaculty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.updateFacultyByFacultyId = async (req, res) => {
  try {
    const faculty = await Faculty.findOne({ facultyId: req.params.facultyId });
    if (!faculty) return res.status(404).json({ message: 'Faculty member not found' });

    Object.assign(faculty, stripProtected(req.body, req.user?.role === 'admin'));
    const updatedFaculty = await faculty.save();
    res.json(updatedFaculty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteFaculty = async (req, res) => {
  try {
    const faculty = await Faculty.findById(req.params.id);
    if (!faculty) return res.status(404).json({ message: 'Faculty member not found' });

    await faculty.deleteOne();
    res.json({ message: 'Faculty member deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getFacultyByDepartment = async (req, res) => {
  try {
    const faculty = await Faculty.find({ department: req.params.department }).sort({ name: 1 });
    res.json(faculty);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getFacultyBySpecialization = async (req, res) => {
  try {
    const faculty = await Faculty.find({ specialization: req.params.specialization }).sort({ name: 1 });
    res.json(faculty);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateFacultyAvailability = async (req, res) => {
  try {
    const faculty = await Faculty.findById(req.params.id);
    if (!faculty) return res.status(404).json({ message: 'Faculty member not found' });

    faculty.isAvailable = req.body.isAvailable;
    const updatedFaculty = await faculty.save();
    res.json(updatedFaculty);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
