const Claim = require('../models/Claim');
const Duty = require('../models/Duty');
const AdvanceClaim = require('../models/AdvanceClaim');
const Exam = require('../models/Exam');
const ForwardedAdvanceClaim = require('../models/ForwardedAdvanceClaim');
const AssignedQPSetter = require('../models/AssignedQPSetter');
const CompletedDuty = require('../models/CompletedDuty');
const QPOrder = require('../models/QPOrder');

exports.getAllClaims = async (req, res) => {
  try {
    const claims = await Claim.find()
      .sort({ createdAt: -1 });
    res.json(claims);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
}

exports.addClaim = async (req, res) => {
  try {
    const { claimId, facultyId, facultyName, dutyType, amount, status } = req.body;
    if (
      !claimId || !facultyId || !facultyName || !dutyType ||
      typeof amount !== 'number' || amount < 0 ||
      !['Signed Off'].includes(status)
    ) {
      return res.status(400).json({ message: 'Invalid data' });
    }
    const existing = await Claim.findOne({ claimId });
    if (existing) {
      if (existing.status === 'Signed Off') return res.status(400).json({ message: 'Claim already signed off' });
      // A generated (Pending) claim is signed off in place
      existing.amount = amount;
      existing.status = 'Signed Off';
      await existing.save();
      return res.status(200).json(existing);
    }
    const newClaim = new Claim({ claimId, facultyId, facultyName, dutyType, amount, status });
    await newClaim.save();
    res.status(201).json(newClaim);
  } catch (error) {
    console.error('Error creating claim:', error);
    res.status(500).json({ message: 'Server error while creating claim.' });
  }
}

exports.updateClaim = async (req, res) => {
  try {
    const claim = await Claim.findById(req.params.id);
    if (!claim) {
      return res.status(404).json({ message: 'Claim not found' });
    }

    Object.keys(req.body).forEach(key => {
      claim[key] = req.body[key];
    });

    const updatedClaim = await claim.save();
    res.json(updatedClaim);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
}

exports.deleteClaim = async (req, res) => {
  try {
    const claim = await Claim.findById(req.params.id);
    if (!claim) {
      return res.status(404).json({ message: 'Claim not found' });
    }

    await claim.deleteOne();
    res.json({ message: 'Claim deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
}

/**
 * POST /api/claims/generate { startDate?, endDate? }
 * Creates a Pending invigilation claim for every completed duty in the range that
 * doesn't have one yet (the old version queried fields the Duty model doesn't have
 * and always created nothing). Amount: CLAIM_AMOUNT_PER_SESSION (default ₹500).
 */
exports.generateClaimsFromDuties = async (req, res) => {
  try {
    const { startDate, endDate } = req.body || {};
    const day = (v) => (v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toISOString().slice(0, 10) : null);
    const completed = await CompletedDuty.find({ status: 'completed' }).lean();
    const inRange = completed.filter((d) => {
      const raw = d.dutyDetails?.date;
      const date = raw ? new Date(raw).toISOString().slice(0, 10) : '';
      return (!day(startDate) || date >= day(startDate)) && (!day(endDate) || date <= day(endDate));
    });
    const amount = Number(process.env.CLAIM_AMOUNT_PER_SESSION) || 500;
    const existing = new Set((await Claim.find({ claimId: { $in: inRange.map((d) => `INV-${d._id}`) } }, 'claimId').lean()).map((c) => c.claimId));
    const toCreate = inRange
      .filter((d) => !existing.has(`INV-${d._id}`))
      .map((d) => ({ claimId: `INV-${d._id}`, facultyId: d.facultyId, facultyName: d.facultyName, dutyType: 'Invigilation', amount, status: 'Pending' }));
    if (toCreate.length) await Claim.insertMany(toCreate, { ordered: false });
    res.status(201).json({ message: `Generated ${toCreate.length} claim(s)`, created: toCreate.length, alreadyExisting: existing.size });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
}

exports.getAllClaimsByFaculty = async (req, res) => {
  try {
    // The route param is called employeeId, but claims are stored by facultyId
    const claims = await Claim.find({ facultyId: req.params.employeeId })
      .sort({ createdAt: -1 });
    res.json(claims);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
}

exports.getAdvanceClaimDetails = async (req, res) => {
    try {
        // Fetch the latest advance claim amount
        const latestClaim = await AdvanceClaim.findOne().sort({ createdAt: -1 });
        if (!latestClaim) {
            return res.status(404).json({ message: 'No advance claim records found.' });
        }
        const totalAmount = latestClaim.totalAmount;

        // Fetch the latest exam to determine the exam month and year
        const latestExam = await Exam.findOne().sort({ date: -1 });
        if (!latestExam) {
            return res.status(404).json({ message: 'No exam records found.' });
        }
        
        // Format the date
        const date = new Date(latestExam.date);
        const month = date.toLocaleString('default', { month: 'short' }).toUpperCase();
        const year = date.getFullYear();

        const allMonths = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
        const monthIndex = date.getMonth();

        let formattedMonthYear;
        //This logic is based on common exam periods
        if (monthIndex >= 3 && monthIndex <= 5) { // Apr, May, Jun
            formattedMonthYear = `APR/MAY ${year}`;
        } else if (monthIndex >= 10 && monthIndex <= 12) { // Nov, Dec, Jan
            formattedMonthYear = `NOV/DEC ${year}`;
        } else {
            formattedMonthYear = `${allMonths[monthIndex]} ${year}`;
        }


        res.json({ totalAmount, formattedMonthYear });
    } catch (error) {
        console.error('Error fetching advance details:', error);
        res.status(500).json({ message: 'Server error while fetching advance details.' });
    }
}

exports.forwardAdvanceClaimLetter = async (req, res) => {
    try {
        const { totalAmount, formattedMonthYear } = req.body;
        if (typeof totalAmount !== 'number' || !formattedMonthYear) {
            return res.status(400).json({ message: 'Invalid data' });
        }
        const forwarded = new ForwardedAdvanceClaim({ totalAmount, formattedMonthYear });
        await forwarded.save();
        res.status(201).json({ message: 'Letter forwarded successfully' });
    } catch (error) {
        console.error('Error forwarding advance claim letter:', error);
        res.status(500).json({ message: 'Server error while forwarding letter.' });
    }
}

exports.getForwardedAdvanceLetters = async (req, res) => {
    try {
        const latest = await ForwardedAdvanceClaim.findOne().sort({ forwardedAt: -1 });
        if (!latest) {
            return res.status(404).json({ message: 'No forwarded letter found.' });
        }
        res.json({ totalAmount: latest.totalAmount, formattedMonthYear: latest.formattedMonthYear });
    } catch (error) {
        console.error('Error fetching forwarded advance claim letter:', error);
        res.status(500).json({ message: 'Server error while fetching forwarded letter.' });
    }
}

exports.getAllTypesOfClaims = async (req, res) => {
  try {
    // QP Setting claims
    const qpSetters = await AssignedQPSetter.find({});
    const qpSetterClaims = qpSetters.map(d => ({
      claimId: `QP-${d._id}`,
      facultyId: d.facultyId,
      facultyName: d.facultyName,
      dutyType: 'QP Setting',
      amount: null,
      status: 'Pending',
    }));

    // Invigilation claims
    const completedDuties = await CompletedDuty.find({ status: 'completed' });
    const invigilationClaims = completedDuties.map(d => ({
      claimId: `INV-${d._id}`,
      facultyId: d.facultyId,
      facultyName: d.facultyName,
      dutyType: 'Invigilation',
      amount: null,
      status: 'Pending',
    }));

    // Evaluation (Arrear) claims
    const arrearQPs = await QPOrder.find({ type: 'arrear' });
    const evaluationClaims = arrearQPs.map(d => ({
      claimId: `EV-${d._id}`,
      facultyId: d.facultyId,
      facultyName: d.facultyName,
      dutyType: 'Evaluation (Arrear)',
      amount: null,
      status: 'Pending',
    }));

    // Merge all, then overlay saved claims so sign-offs and amounts aren't lost on reload
    const derived = [...qpSetterClaims, ...invigilationClaims, ...evaluationClaims];
    const saved = await Claim.find({ claimId: { $in: derived.map((c) => c.claimId) } }).lean();
    const savedById = new Map(saved.map((c) => [c.claimId, c]));
    const allClaims = derived.map((c) => {
      const s = savedById.get(c.claimId);
      return s ? { ...c, amount: s.amount, status: s.status } : c;
    });
    res.json(allClaims);
  } catch (error) {
    console.error('Error fetching all claims:', error);
    res.status(500).json({ message: 'Server error while fetching all claims.' });
  }
}

exports.patchClaim = async (req, res) => {
  try {
    const { facultyId, facultyName, dutyType, amount, status } = req.body;
    if (
      !facultyId || !facultyName || !dutyType ||
      typeof amount !== 'number' || amount < 0 ||
      !['Signed Off'].includes(status)
    ) {
      return res.status(400).json({ message: 'Invalid data' });
    }
    const updated = await Claim.findOneAndUpdate(
      { claimId: req.params.claimId },
      {
        claimId: req.params.claimId,
        facultyId,
        facultyName,
        dutyType,
        amount,
        status
      },
      { upsert: true, new: true }
    );
    res.json(updated);
  } catch (error) {
    console.error('Error updating claim:', error);
    res.status(500).json({ message: 'Server error while updating claim.' });
  }
}

exports.getAdvanceClaimAmount = async (req, res) => {
  try {
    const AdvanceClaim = require('../models/AdvanceClaim');
    const latestClaim = await AdvanceClaim.findOne().sort({ createdAt: -1 });
    if (!latestClaim) {
      return res.status(404).json({ message: 'No advance claim found.' });
    }
    res.json({ totalAmount: latestClaim.totalAmount });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching advance claim.' });
  }
}
