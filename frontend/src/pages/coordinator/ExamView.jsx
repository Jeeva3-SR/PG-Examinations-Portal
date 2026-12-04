import React, { useEffect, useState } from 'react';
import api from '../../lib/api';
import { m } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import TimetableUpload from '../../components/TimetableUpload';
import ExamReportModal from '../../components/ExamReportModal';

const DEPARTMENT_OPTIONS = [
  'Computer Science and Engineering',
  'Electronics and Communication Engineering',
  'Mechanical Engineering',
  'Mathematics',
  'Physics',
  'Civil Engineering',
  'Electrical Engineering',
];

const DUPLICATE_ALERT = 'This exam entity is already present. Same date, session slot, department, course code and exam type cannot be duplicated.';

const VIEW_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'completed', label: 'Completed' },
  { id: 'future', label: 'Future' },
  { id: 'cancelled', label: 'Cancelled' },
];

const STICKY_HEAD = 'sticky left-0 z-30 bg-blue-100 border-r border-slate-300 shadow-[2px_0_6px_-2px_rgba(0,0,0,0.12)]';

const toDateInputValue = (isoDate) => {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const getTodayKey = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

const getDisplayStatus = (exam) => {
  if (exam.displayStatus) return exam.displayStatus;
  if (exam.status === 'cancelled') return 'cancelled';
  if (exam.rescheduleType === 'prepone' || exam.rescheduleType === 'postpone') return 'rescheduled';
  const examKey = toDateInputValue(exam.date);
  const todayKey = getTodayKey();
  if (examKey && examKey < todayKey) return 'completed';
  return 'active';
};

const getStatusLabel = (status) => {
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'rescheduled') return 'Rescheduled';
  if (status === 'completed') return 'Completed';
  return 'Scheduled';
};

const matchesViewFilter = (exam, filter) => {
  const status = getDisplayStatus(exam);
  const examKey = toDateInputValue(exam.date);
  const todayKey = getTodayKey();

  switch (filter) {
    case 'completed':
      return status !== 'cancelled' && examKey && examKey < todayKey;
    case 'future':
      return status !== 'cancelled' && examKey && examKey >= todayKey;
    case 'cancelled':
      return status === 'cancelled';
    case 'all':
    default:
      return true;
  }
};

const getRowClassName = (exam) => {
  const status = getDisplayStatus(exam);
  if (status === 'cancelled') return 'bg-red-50';
  if (status === 'rescheduled') return 'bg-blue-50';
  if (status === 'completed') return 'bg-green-50';
  return 'bg-white hover:bg-slate-50';
};

const stickyCellClass = (rowBg) =>
  `sticky left-0 z-20 ${rowBg} border-r border-slate-200 shadow-[2px_0_6px_-2px_rgba(0,0,0,0.1)] px-2 py-4 text-center min-w-[52px]`;

const PencilIcon = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M12 20h9" strokeLinecap="round" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const EXAM_TYPES = ['Regular', 'Arrear', 'Supplementary', 'Re-Exam'];

const EXAM_TYPE_BADGE = {
  Regular: 'bg-emerald-100 text-emerald-800',
  Arrear: 'bg-amber-100 text-amber-800',
  Supplementary: 'bg-purple-100 text-purple-800',
  'Re-Exam': 'bg-rose-100 text-rose-800',
};

const isDuplicateExam = (exams, { date, session, courseCode, department, examType, excludeId }) => {
  const code = String(courseCode).trim().toUpperCase();
  const dept = String(department || '').trim();
  return exams.some((e) => {
    if (excludeId && e._id === excludeId) return false;
    if (e.status === 'cancelled') return false;
    return (
      toDateInputValue(e.date) === date &&
      e.session === session &&
      String(e.courseCode).trim().toUpperCase() === code &&
      String(e.department || '').trim() === dept &&
      (e.examType || 'Regular') === (examType || 'Regular')
    );
  });
};

const DepartmentSelect = ({ value, onChange, className = '' }) => {
  const options = [...DEPARTMENT_OPTIONS];
  if (value && !options.includes(value)) {
    options.unshift(value);
  }

  return (
    <select value={value} onChange={onChange} className={className}>
      <option value="">Select Department</option>
      {options.map((dept) => (
        <option key={dept} value={dept}>{dept}</option>
      ))}
    </select>
  );
};

const ExamView = () => {
  const navigate = useNavigate();
  const [exams, setExams] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [rescheduleModal, setRescheduleModal] = useState(null);
  const [viewFilter, setViewFilter] = useState('all');
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [newExam, setNewExam] = useState({
    date: '',
    session: 'FN',
    specialization: '',
    department: '',
    courseCode: '',
    courseName: '',
    examType: 'Regular',
  });
  // Item 9: show Regular and Arrear exams separately
  const [typeFilter, setTypeFilter] = useState('All');

  const fetchExams = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/exams');
      setExams(res.data);
    } catch {
      setExams([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExams();
    api.get('/api/courses').then((res) => setCourses(res.data)).catch(() => {});
  }, []);

  const handleNewExamChange = (e) => {
    const { name, value } = e.target;
    setNewExam((prev) => ({ ...prev, [name]: value }));
  };

  const handleAddExam = async () => {
    if (!newExam.department) {
      alert('Please select a department.');
      return;
    }
    if (!newExam.date || !newExam.courseCode) {
      alert('Please fill all required fields.');
      return;
    }

    if (isDuplicateExam(exams, newExam)) {
      alert(DUPLICATE_ALERT);
      return;
    }

    try {
      await api.post('/api/exams', newExam);
      alert('Exam added successfully!');
      setNewExam({
        date: '',
        session: 'FN',
        specialization: '',
        department: '',
        courseCode: '',
        courseName: '',
        examType: 'Regular',
      });
      fetchExams();
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || 'Failed to add exam.';
      alert(msg);
    }
  };

  const startEdit = (exam) => {
    setEditingId(exam._id);
    setEditForm({
      date: toDateInputValue(exam.date),
      day: exam.day || '',
      session: exam.session,
      department: exam.department || '',
      courseCode: exam.courseCode,
      courseName: exam.courseName,
      specialization: exam.specialization,
      examType: exam.examType || 'Regular',
      originalDate: toDateInputValue(exam.date),
      originalSession: exam.session,
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm(null);
    setRescheduleModal(null);
  };

  const handleEditChange = (field, value) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
  };

  const scheduleChanged = (form) => form.date !== form.originalDate || form.session !== form.originalSession;

  const submitEdit = async (rescheduleData = null) => {
    if (!editForm.department) {
      alert('Department name is required.');
      return;
    }

    if (isDuplicateExam(exams, {
      date: editForm.date,
      session: editForm.session,
      courseCode: editForm.courseCode,
      department: editForm.department,
      examType: editForm.examType,
      excludeId: editingId,
    })) {
      alert(DUPLICATE_ALERT);
      return;
    }

    const changed = scheduleChanged(editForm);
    if (changed && !rescheduleData) {
      setRescheduleModal({
        rescheduleType: 'postpone',
        rescheduleReason: '',
      });
      return;
    }

    if (changed && (!rescheduleData.rescheduleType || !rescheduleData.rescheduleReason.trim())) {
      alert('Pre-pone/Postpone selection and reason are required when changing date or session slot.');
      return;
    }

    try {
      const payload = {
        date: editForm.date,
        day: editForm.day,
        session: editForm.session,
        department: editForm.department,
        courseCode: editForm.courseCode,
        courseName: editForm.courseName,
        specialization: editForm.specialization,
        examType: editForm.examType || 'Regular',
      };

      if (changed) {
        payload.rescheduleType = rescheduleData.rescheduleType;
        payload.rescheduleReason = rescheduleData.rescheduleReason.trim();
      }

      await api.patch(`/api/exams/${editingId}`, payload);
      alert(changed
        ? 'Exam updated and assigned faculty notified about the schedule change.'
        : 'Exam updated successfully!');
      cancelEdit();
      fetchExams();
    } catch (error) {
      const msg = error.response?.data?.message || error.response?.data?.error || 'Failed to update exam.';
      alert(msg);
    }
  };

  const buildImpactMessage = (impact, actionLabel) => {
    const lines = [];
    if (impact.hasStudents) {
      lines.push(`- ${impact.studentInputCount} student input record(s) will be kept (not deleted)`);
    }
    if (impact.hasSeating) {
      lines.push(`- ${impact.seatingCount} seating arrangement(s) will be released`);
    }
    if (impact.hasDuties) {
      lines.push(`- ${impact.dutyCount} assigned duty(s) will be freed`);
    }
    if (lines.length === 0) return '';
    return ['', `This exam has linked allocations:`, ...lines, '', `Assigned faculty will be notified about the ${actionLabel}.`, '', 'Do you want to continue?'].join('\n');
  };

  const handleCancelExam = async (exam) => {
    let impact = { hasStudents: false, hasSeating: false, hasDuties: false, studentInputCount: 0 };
    try {
      const impactRes = await api.get(`/api/exams/${exam._id}/delete-impact`);
      impact = impactRes.data;
    } catch {
      // continue with basic confirmation
    }

    let confirmMessage = `Cancel exam for ${exam.courseCode} - ${exam.courseName}?`;
    confirmMessage += buildImpactMessage(impact, 'cancellation') || '\n\nAssigned faculty will be notified about the cancellation.';

    if (!window.confirm(confirmMessage)) return;

    const cancelReason = window.prompt('Enter cancellation reason (optional):') || '';

    try {
      const res = await api.post(`/api/exams/${exam._id}/cancel`, { cancelReason });
      const notified = res.data?.notified || 0;
      alert(`Exam cancelled and marked in red. ${notified} assigned person(s) notified.`);
      fetchExams();
    } catch (error) {
      const msg = error.response?.data?.message || 'Failed to cancel exam.';
      alert(msg);
    }
  };

  const handleDeleteExam = async (exam) => {
    let impact = { hasStudents: false, hasSeating: false, hasDuties: false, studentInputCount: 0 };
    try {
      const impactRes = await api.get(`/api/exams/${exam._id}/delete-impact`);
      impact = impactRes.data;
    } catch {
      // proceed with basic confirmation if impact check fails
    }

    let confirmMessage = `Delete exam for ${exam.courseCode} on ${toDateInputValue(exam.date)} (${exam.session})?`;
    confirmMessage += buildImpactMessage(impact, 'deletion') || '\n\nAssigned invigilators, QP setters, and faculty will be notified.';

    if (!window.confirm(confirmMessage)) return;

    try {
      const res = await api.delete(`/api/exams/${exam._id}`);
      const notified = res.data?.notified || 0;
      const cleanup = res.data?.cleanup;
      let successMsg = `Exam deleted. ${notified} assigned person(s) notified.`;
      if (cleanup) {
        if (cleanup.studentInputsPreserved > 0) {
          successMsg += ` ${cleanup.studentInputsPreserved} student input record(s) preserved.`;
        }
        if (cleanup.seatingDeleted > 0) {
          successMsg += ` ${cleanup.seatingDeleted} seating arrangement(s) released.`;
        }
        if (cleanup.dutiesDeleted > 0) {
          successMsg += ` ${cleanup.dutiesDeleted} duty assignment(s) freed.`;
        }
      }
      alert(successMsg);
      fetchExams();
    } catch (error) {
      const msg = error.response?.data?.message || 'Failed to delete exam.';
      alert(msg);
    }
  };

  const filteredExams = exams.filter((e) => matchesViewFilter(e, viewFilter)
    && (typeFilter === 'All' || (e.examType || 'Regular') === typeFilter));

  const renderRow = (e) => {
    const isEditing = editingId === e._id;
    const rowBg = isEditing ? 'bg-yellow-50' : getRowClassName(e);

    if (isEditing && editForm) {
      return (
        <tr key={e._id} className={rowBg}>
          <td className={stickyCellClass(rowBg)}>
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => submitEdit()}
                title="Save"
                className="p-1.5 rounded-md text-green-700 hover:bg-green-100"
              >
                ✓
              </button>
              <button
                type="button"
                onClick={cancelEdit}
                title="Cancel edit"
                className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
          </td>
          <td className="px-3 py-2">
            <input type="date" value={editForm.date} onChange={(el) => handleEditChange('date', el.target.value)} className="w-full p-1 border rounded text-sm" />
          </td>
          <td className="px-3 py-2">
            <input type="text" value={editForm.day} onChange={(el) => handleEditChange('day', el.target.value)} className="w-full p-1 border rounded text-sm" />
          </td>
          <td className="px-3 py-2">
            <select value={editForm.session} onChange={(el) => handleEditChange('session', el.target.value)} className="w-full p-1 border rounded text-sm">
              <option value="FN">FN</option>
              <option value="AN">AN</option>
            </select>
          </td>
          <td className="px-3 py-2">
            <DepartmentSelect value={editForm.department} onChange={(el) => handleEditChange('department', el.target.value)} className="w-full p-1 border rounded text-sm" />
          </td>
          <td className="px-3 py-2">
            <input type="text" value={editForm.courseCode} onChange={(el) => handleEditChange('courseCode', el.target.value)} className="w-full p-1 border rounded text-sm" />
          </td>
          <td className="px-3 py-2">
            <input type="text" value={editForm.courseName} onChange={(el) => handleEditChange('courseName', el.target.value)} className="w-full p-1 border rounded text-sm" />
          </td>
          <td className="px-3 py-2">
            <input type="text" value={editForm.specialization} onChange={(el) => handleEditChange('specialization', el.target.value)} className="w-full p-1 border rounded text-sm" />
            <select value={editForm.examType || 'Regular'} onChange={(el) => handleEditChange('examType', el.target.value)} className="w-full p-1 border rounded text-sm mt-1">
              {EXAM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </td>
          <td className="px-3 py-2 text-xs text-slate-500">Editing</td>
          <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-400">—</td>
        </tr>
      );
    }

    return (
      <tr key={e._id} className={`${rowBg} transition duration-200`}>
        <td className={stickyCellClass(rowBg)}>
          {e.status !== 'cancelled' && (
            <button
              type="button"
              onClick={() => startEdit(e)}
              title="Edit exam"
              className="inline-flex items-center justify-center p-2 rounded-md text-blue-700 hover:bg-blue-100 hover:text-blue-900"
            >
              <PencilIcon />
            </button>
          )}
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-900">
          {e.date ? new Date(e.date).toLocaleDateString('en-GB', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'UTC',
          }) : 'Invalid Date'}
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-900">{e.day}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm">
          <span className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">{e.session}</span>
        </td>
        <td className="px-6 py-4 text-sm text-slate-900 whitespace-normal min-w-[180px]">{e.department || 'Unassigned'}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-900">
          {e.courseCode}
          <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-semibold ${EXAM_TYPE_BADGE[e.examType || 'Regular'] || 'bg-slate-100 text-slate-700'}`}>{e.examType || 'Regular'}</span>
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-900">{e.courseName}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-900">{e.specialization}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm">
          <span className={`px-2 py-1 rounded-full text-xs font-medium ${
            getDisplayStatus(e) === 'cancelled' ? 'bg-red-200 text-red-900'
              : getDisplayStatus(e) === 'rescheduled' ? 'bg-blue-200 text-blue-900'
                : getDisplayStatus(e) === 'completed' ? 'bg-green-200 text-green-900'
                  : 'bg-slate-200 text-slate-800'
          }`}>
            {getStatusLabel(getDisplayStatus(e))}
          </span>
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium space-x-2">
          {e.status !== 'cancelled' && (
            <>
              <button
                onClick={() => navigate(`/faculty/coordinator/student-input?examId=${e._id}&specialization=${encodeURIComponent(e.specialization)}&courseCode=${encodeURIComponent(e.courseCode)}&courseName=${encodeURIComponent(e.courseName)}&date=${encodeURIComponent(e.date)}&session=${e.session}`)}
                className="text-green-600 hover:text-green-900"
              >
                Enter Students
              </button>
              <button
                onClick={() => navigate(`/faculty/coordinator/duties?date=${encodeURIComponent(e.date)}&session=${e.session}`)}
                className="text-indigo-600 hover:text-indigo-900"
              >
                Assign Duties
              </button>
              <button onClick={() => handleCancelExam(e)} className="text-orange-600 hover:text-orange-900">Cancel</button>
            </>
          )}
          <button onClick={() => handleDeleteExam(e)} className="text-red-600 hover:text-red-900">Delete</button>
        </td>
      </tr>
    );
  };

  return (
    <div className="min-h-screen bg-gradient-to-tr from-slate-100 to-blue-50 font-sans">
      <div className="max-w-7xl mx-auto p-6">
        <div className="bg-white shadow-xl rounded-2xl p-6 mb-8 transition-all duration-500 hover:shadow-2xl">
          <m.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }} className="text-center mb-8">
            <h1 className="text-3xl font-bold mb-2 tracking-wide text-slate-900">Exam Timetable</h1>
            <p className="text-slate-900 text-lg">Upload and manage examination timetables</p>
          </m.div>

          <m.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.5, ease: 'easeOut' }} className="bg-white shadow-xl rounded-2xl p-6 mb-8">
            <TimetableUpload onUploadSuccess={fetchExams} departmentOptions={DEPARTMENT_OPTIONS} />
          </m.div>

          <div className="mb-6 p-4 bg-white rounded-lg shadow">
            <h2 className="text-xl font-semibold mb-2">Add New Exam</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <input type="date" name="date" value={newExam.date} onChange={handleNewExamChange} className="p-2 border rounded-md" />
              <select name="session" value={newExam.session} onChange={handleNewExamChange} className="p-2 border rounded-md">
                <option value="FN">FN</option>
                <option value="AN">AN</option>
              </select>
              <DepartmentSelect value={newExam.department} onChange={(el) => setNewExam((prev) => ({ ...prev, department: el.target.value }))} className="p-2 border rounded-md w-full" />
              <select name="specialization" value={newExam.specialization} onChange={handleNewExamChange} className="p-2 border rounded-md">
                <option value="">Select Specialization</option>
                <option value="B.E">B.E</option>
                <option value="M.E">M.E</option>
              </select>
              <select
                name="courseCode"
                value={newExam.courseCode}
                onChange={(el) => {
                  const code = el.target.value;
                  const course = courses.find((c) => c.courseCode === code);
                  setNewExam((prev) => ({ ...prev, courseCode: code, courseName: course ? course.courseName : '' }));
                }}
                className="p-2 border rounded-md"
              >
                <option value="">Select Course</option>
                {courses.map((c) => (
                  <option key={c._id} value={c.courseCode}>{c.courseCode} - {c.courseName}</option>
                ))}
              </select>
              <input type="text" name="courseName" placeholder="Course Name" value={newExam.courseName} readOnly className="p-2 border rounded-md bg-gray-50" />
              <select name="examType" value={newExam.examType} onChange={handleNewExamChange} className="p-2 border rounded-md" aria-label="Exam type">
                {EXAM_TYPES.map((t) => <option key={t} value={t}>{t} exam</option>)}
              </select>
            </div>
            <button onClick={handleAddExam} className="mt-4 px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700">Add Exam</button>
          </div>

          <m.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.5, ease: 'easeOut' }} className="bg-white shadow-xl rounded-2xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
              <h2 className="text-xl font-semibold tracking-wide text-slate-900">Exam List</h2>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setReportModalOpen(true)} className="px-4 py-1.5 rounded-full text-sm font-medium bg-slate-800 text-white hover:bg-slate-900 shadow">Print / PDF Report</button>
                <select value={typeFilter} onChange={(el) => setTypeFilter(el.target.value)} className="px-3 py-1.5 rounded-full text-sm border border-slate-200 bg-white" aria-label="Exam type filter">
                  <option value="All">All exam types</option>
                  {EXAM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                {VIEW_FILTERS.map((option) => (
                  <button key={option.id} type="button" onClick={() => setViewFilter(option.id)} className={`px-3 py-1.5 rounded-full text-sm font-medium transition ${viewFilter === option.id ? 'bg-blue-600 text-white shadow' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                     {option.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-sm text-slate-600 mb-4">
              Showing {filteredExams.length} of {exams.length} exam(s)
              {viewFilter !== 'all' && ` — ${VIEW_FILTERS.find((f) => f.id === viewFilter)?.label} view`}
            </p>
            <div className="flex flex-wrap gap-4 mb-4 text-xs text-slate-700">
              <span className="inline-flex items-center gap-2"><span className="w-4 h-4 rounded bg-green-50 border border-green-200" /> Completed</span>
              <span className="inline-flex items-center gap-2"><span className="w-4 h-4 rounded bg-blue-50 border border-blue-200" /> Rescheduled</span>
              <span className="inline-flex items-center gap-2"><span className="w-4 h-4 rounded bg-white border border-slate-200" /> Scheduled</span>
              <span className="inline-flex items-center gap-2"><span className="w-4 h-4 rounded bg-red-50 border border-red-200" /> Cancelled</span>
            </div>
            {loading ? (
              <div className="flex justify-center items-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead>
                    <tr className="bg-blue-100">
                      <th className={`${STICKY_HEAD} px-2 py-3 text-center text-xs font-medium text-slate-900 uppercase tracking-wider w-[52px]`} aria-label="Edit" />
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Date</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Day</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Session</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Department</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Course Code</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Course Name</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Specialization</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-slate-900 uppercase tracking-wider">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {filteredExams.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-6 py-10 text-center text-sm text-slate-500">No exams match the selected view.</td>
                      </tr>
                    ) : (
                      filteredExams.map((e) => renderRow(e))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </m.div>
        </div>
      </div>

      <ExamReportModal isOpen={reportModalOpen} onClose={() => setReportModalOpen(false)} exams={exams} />

      {rescheduleModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="text-lg font-semibold text-slate-900 mb-2">Schedule Change</h3>
            <p className="text-sm text-slate-600 mb-4">Select pre-pone or postpone and provide a reason. Assigned faculty will be notified.</p>
            <div className="space-y-4">
              <div className="flex gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="rescheduleType" value="prepone" checked={rescheduleModal.rescheduleType === 'prepone'} onChange={() => setRescheduleModal((prev) => ({ ...prev, rescheduleType: 'prepone' }))} />
                  Pre-pone
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="rescheduleType" value="postpone" checked={rescheduleModal.rescheduleType === 'postpone'} onChange={() => setRescheduleModal((prev) => ({ ...prev, rescheduleType: 'postpone' }))} />
                  Postpone
                </label>
              </div>
              <textarea value={rescheduleModal.rescheduleReason} onChange={(el) => setRescheduleModal((prev) => ({ ...prev, rescheduleReason: el.target.value }))} placeholder="Enter reason (required)" className="w-full p-2 border rounded-md text-sm min-h-[100px]" />
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setRescheduleModal(null)} className="px-4 py-2 text-sm text-gray-700">Back</button>
              <button onClick={() => submitEdit(rescheduleModal)} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700">Confirm & Notify</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExamView;
