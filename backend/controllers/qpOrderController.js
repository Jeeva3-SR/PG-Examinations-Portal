const QPOrder = require('../models/QPOrder');
const Faculty = require('../models/Faculty');
const Course = require('../models/Course');
const Exam = require('../models/Exam');
const StudentInput = require('../models/StudentInput');

exports.getAllOrders = async (req, res) => {
  try {
    const orders = await QPOrder.find()
      .populate('courseCode', 'courseCode courseName studentCount')
      .sort({ orderDate: -1 });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.addOrder = async (req, res) => {
  try {
    const course = await Course.findById(req.body.courseCode);
    if (!course) return res.status(404).json({ message: 'Course not found' });

    const quantity = Math.ceil(course.studentCount * 1.1);
    const order = new QPOrder({ courseCode: req.body.courseCode, quantity, status: 'Pending' });
    const newOrder = await order.save();
    res.status(201).json(newOrder);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const QP_STATUSES = ['Waiting for Response', 'Approved', 'Rejected'];

exports.updateOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!QP_STATUSES.includes(status)) return res.status(400).json({ message: `status must be one of: ${QP_STATUSES.join(', ')}` });
    const updatedOrder = await QPOrder.findByIdAndUpdate(req.params.id, { status }, { new: true, runValidators: true });
    if (!updatedOrder) return res.status(404).json({ message: 'Order not found' });
    res.json(updatedOrder);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.deleteOrder = async (req, res) => {
  try {
    const order = await QPOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    await order.deleteOne();
    res.json({ message: 'Order deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.generateAllOrders = async (req, res) => {
  try {
    const courses = await Course.find();
    const orders = [];
    for (const course of courses) {
      const quantity = Math.ceil(course.studentCount * 1.1);
      orders.push({ courseCode: course._id, quantity, status: 'Pending' });
    }
    await QPOrder.insertMany(orders);
    res.status(201).json({ message: 'Orders generated successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.generateOrder = async (req, res) => {
  console.log('[QP Generate] Body:', JSON.stringify(req.body));
  try {
    const { facultyId, courseCode, courseName, type } = req.body;

    console.log('[QP Generate] Looking up Faculty with facultyId:', facultyId);
    const faculty = await Faculty.findOne({ facultyId });
    if (!faculty) {
      console.log('[QP Generate] Faculty NOT found for facultyId:', facultyId);
      console.log('[QP Generate] Faculty model name:', Faculty.modelName);
      return res.status(404).json({ error: 'Faculty not found' });
    }
    console.log('[QP Generate] Faculty found:', faculty.name, '(model:', Faculty.modelName + ')');

    console.log('[QP Generate] Looking up Exam with courseCode:', courseCode, '| courseName:', courseName);
    let exam = null;
    if (courseCode) {
      // Prefer the exam of the matching type (a course can have Regular and Arrear exams)
      const wantedType = { regular: 'Regular', arrear: 'Arrear', supplementary: 'Supplementary' }[String(type || '').toLowerCase()];
      const candidates = await Exam.find({ courseCode, status: { $ne: 'cancelled' } }).sort({ date: 1 });
      exam = candidates.find((e) => (e.examType || 'Regular') === wantedType) || candidates[0] || null;
      console.log('[QP Generate] Exam lookup by courseCode:', courseCode, '->', exam ? exam.courseCode : 'NOT FOUND');
    }
    if (!exam) {
      exam = await Exam.findOne({ courseName });
      console.log('[QP Generate] Exam lookup by courseName:', courseName, '->', exam ? exam.courseCode : 'NOT FOUND');
    }
    if (!exam) return res.status(404).json({ error: 'Course exam not found' });

    // Names are often stored with the title already ("Dr. X") — don't print "Dr. Dr. X"
    const facultyAddressName = /^(dr|prof)\.?\s/i.test(String(faculty.name).trim()) ? String(faculty.name).trim() : `Dr. ${faculty.name}`;
    const examDate = new Date(exam.date);
    const examMonth = examDate.toLocaleString('default', { month: 'long' }).toUpperCase() + ' ' + examDate.getFullYear();
    const lastDateToSubmit = new Date(examDate);
    lastDateToSubmit.setDate(lastDateToSubmit.getDate() - 7);

    let letterText = '';
    if (type === 'regular') {
      letterText = `DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING\nCOLLEGE OF ENGINEERING, GUINDY CAMPUS\nANNA UNIVERSITY:: CHENNAI - 600 025.\n                 PG (FT) & Ph.D REGULAR EXAMINATIONS – ${examMonth}\n\n                                            Date: ${new Date().toLocaleDateString()}\n\nTo  \n\t${facultyAddressName},  \n\tDepartment of Computer Science and Engineering,  \n\tCEG Campus,  \n\tAnna University, Chennai 600 025.  \n\nSir/Madam,\n\nSub: PG (FT) – Regular Examination ${examMonth} – Appointment of Question Paper Setter – Reg.\n\nIt is informed that, you are appointed as Question Paper Setter for the Examinations to be held in ${examMonth} for the subject whose details are given below:\n\n<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse; margin-bottom: 10px;">\n  <tr style="background:#f2f2f2; font-weight:bold;">\n    <td>DEGREE</td>\n    <td>BRANCH</td>\n    <td>DURATION</td>\n    <td>MAX. MARKS</td>\n    <td>REGULATION</td>\n  </tr>\n  <tr>\n    <td>M.E.</td>\n    <td>${exam.specialization}</td>\n    <td>3 Hrs.</td>\n    <td>100</td>\n    <td>2023</td>\n  </tr>\n</table>\n\nSl.No  Subject Code and Subject Title     Last Date to submit the Question Paper  \n1.     ${exam.courseCode} - ${exam.courseName}    ${lastDateToSubmit.toLocaleDateString()}\n\nYou are requested to prepare the question paper with required number of copies, securely sealed in a cover, along with two additional copies placed in a separate sealed cover, and hand over both the covers to Dr. C. Valliyammai, Professor, Chief Superintendent (P.G. Examinations) in the Department of Computer Science and Engineering.\n\nYour kind cooperation is requested for the smooth and successful conduct of examination as per schedule.\n\n  \n\tHead of the department`;
    } else if (type === 'supplementary') {
      letterText = `DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING\nCOLLEGE OF ENGINEERING, GUINDY CAMPUS\nANNA UNIVERSITY:: CHENNAI - 600 025.\n                 PG (FT) & Ph.D SUPPLEMENTARY EXAMINATIONS – ${examMonth}\n\n                                            Date: ${new Date().toLocaleDateString()}\n\nTo  \n\t${facultyAddressName},  \n\tDepartment of Computer Science and Engineering,  \n\tCEG Campus,  \n\tAnna University, Chennai 600 025.  \n\nSir/Madam,\n\nSub: PG (FT) – Supplementary Examination ${examMonth} – Appointment of Question Paper Setter – Reg.\n\nIt is informed that, you are appointed as Question Paper Setter for the Examinations to be held in ${examMonth} for the subject whose details are given below:\n\n<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse; margin-bottom: 10px;">\n  <tr style="background:#f2f2f2; font-weight:bold;">\n    <td>DEGREE</td>\n    <td>BRANCH</td>\n    <td>DURATION</td>\n    <td>MAX. MARKS</td>\n    <td>REGULATION</td>\n  </tr>\n  <tr>\n    <td>M.E.</td>\n    <td>${exam.specialization}</td>\n    <td>3 Hrs.</td>\n    <td>100</td>\n    <td>2023</td>\n  </tr>\n</table>\n\nSl.No  Subject Code and Subject Title     Last Date to submit the Question Paper  \n1.     ${exam.courseCode} - ${exam.courseName}    ${lastDateToSubmit.toLocaleDateString()}\n\nYou are requested to prepare the question paper with required number of copies, securely sealed in a cover, along with two additional copies placed in a separate sealed cover, and hand over both the covers to Dr. C. Valliyammai, Professor, Chief Superintendent (P.G. Examinations) in the Department of Computer Science and Engineering.\n\nYour kind cooperation is requested for the smooth and successful conduct of examination as per schedule.\n\n  \n\tHead of the department`;
    } else {
      letterText = `DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING\nCOLLEGE OF ENGINEERING, GUINDY CAMPUS\nANNA UNIVERSITY:: CHENNAI - 600 025.\nPG (FT) & Ph.D ARREAR EXAMINATIONS – ${examMonth}\n\n\n                                        Date: ${new Date().toLocaleDateString()}\nTo\n${facultyAddressName},\nDepartment of Computer Science and Engineering,\nCEG Campus,\nAnna University, Chennai 600 025.\n\nSir/Madam,\n\nSub: PG (FT) – Arrear Examination ${examMonth} – Appointment of Question Paper Setter – Reg.\n\nIt is informed that, you are appointed as Question Paper Setter for the Examinations to be held in ${examMonth} for the subject whose details are given below:\n\n<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse; margin-bottom: 10px;">\n  <tr style="background:#f2f2f2; font-weight:bold;">\n    <td>DEGREE</td>\n    <td>BRANCH</td>\n    <td>DURATION</td>\n    <td>MAX. MARKS</td>\n    <td>REGULATION</td>\n  </tr>\n  <tr>\n    <td>M.E.</td>\n    <td>${exam.specialization}</td>\n    <td>3 Hrs.</td>\n    <td>100</td>\n    <td>2023</td>\n  </tr>\n</table>\n\nSl.No Subject Code and Subject Title Total number of copies Last Date to submit the Question Paper\n\n\n${exam.courseCode} - ${exam.courseName}    50           ${lastDateToSubmit.toLocaleDateString()}\n\nYou are requested to prepare the question paper with required number of copies, securely sealed in a cover, along with two additional copies placed in a separate sealed cover, and hand over both the covers to Dr. C. Valliyammai, Professor, Chief Superintendent (P.G. Examinations) in the Department of Computer Science and Engineering.\n\nYour kind cooperation is requested for the smooth and successful conduct of examination as per schedule.\n\nHead of the department`;
    }

    const qpOrder = new QPOrder({
      facultyId, facultyName: faculty.name,
      courseCode: exam.courseCode, courseName: exam.courseName,
      specialization: exam.specialization, type, examMonth, lastDateToSubmit, letterText,
      status: 'Waiting for Response'
    });
    await qpOrder.save();
    res.json({ success: true, letterText });
  } catch (error) {
    console.error('Error generating QP Order:', error);
    res.status(500).json({ error: 'Failed to generate QP Order' });
  }
};

exports.getOrdersByFaculty = async (req, res) => {
  try {
    const { facultyId } = req.params;
    const projection = req.hideLetterText ? '-letterText' : '';
    const orders = await QPOrder.find({ facultyId }, projection).sort({ generatedAt: -1 });
    res.json(orders);
  } catch (error) {
    console.error('Error fetching QP Orders:', error);
    res.status(500).json({ error: 'Failed to fetch QP Orders' });
  }
};

exports.generateArrearEvalLetter = async (req, res) => {
  try {
    const studentInputs = await StudentInput.find({ cegArrear: { $ne: 0 } });
    const rows = await Promise.all(studentInputs.map(async (input) => {
      // Evaluator = the QP setter for the course (arrear order first), else the course teacher
      // (Faculty has no 'course' field, so the old lookup never found anyone)
      const order = await QPOrder.findOne({ courseCode: input.courseCode, type: 'arrear', status: { $ne: 'Rejected' } })
        || await QPOrder.findOne({ courseCode: input.courseCode, status: { $ne: 'Rejected' } });
      const assignment = order ? null : await require('../models/SubjectAssignment').findOne({ courseCode: input.courseCode });
      const faculty = order
        ? { name: order.facultyName, facultyId: order.facultyId }
        : assignment ? { name: assignment.facultyName, facultyId: assignment.facultyId } : null;
      return {
        courseCode: input.courseCode,
        courseName: input.courseName,
        facultyName: faculty ? faculty.name : '',
        facultyId: faculty ? faculty.facultyId : ''
      };
    }));
    let letter = `From\nHead of Department\nDepartment of Computer Science and Engineering\nAnna University\nChennai 600025\n\nTo\nThe ACOE\nAnna University\nChennai 600025\n\nDear Ma'am,\n\nSub: Assignment of evaluators for PG arrear examinations – reg.\n\nKindly assign faculty members to evaluate the PG arrear answer scripts as per the mapping given below:\n\n`;
    letter += `Course Code    Course Title    Faculty Name    Faculty Emp. ID\n`;
    letter += `----------------------------------------------------------\n`;
    letter += rows.map(row => `${row.courseCode}    ${row.courseName}    ${row.facultyName}    ${row.facultyId}`).join('\n');
    letter += `\n\nThank you`;
    res.json({ letterText: letter });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getExamMonth = async (req, res) => {
  try {
    const QPOrderModel = require('../models/QPOrder');
    const latestOrder = await QPOrderModel.findOne().sort({ createdAt: -1 });
    if (!latestOrder) return res.status(404).json({ message: 'No QP order found.' });
    res.json({ examMonth: latestOrder.examMonth });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching exam month.' });
  }
};

exports.updateOrderStatusByOrderId = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;
    const updatedOrder = await QPOrder.findByIdAndUpdate(orderId, { status }, { new: true });
    if (!updatedOrder) return res.status(404).json({ message: 'Order not found' });
    res.json(updatedOrder);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update order status' });
  }
};

exports.bulkUpdateStatus = async (req, res) => {
  const { orderIds, status } = req.body;
  if (!orderIds || !status || !Array.isArray(orderIds)) {
    return res.status(400).json({ error: 'Invalid request body' });
  }
  if (!QP_STATUSES.includes(status)) return res.status(400).json({ error: `status must be one of: ${QP_STATUSES.join(', ')}` });
  try {
    await QPOrder.updateMany({ _id: { $in: orderIds } }, { $set: { status } });
    res.status(200).json({ message: 'Bulk update successful' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to perform bulk update' });
  }
};
