import React, { useState, useRef, useEffect, useMemo } from 'react';
import api from '../lib/api';

const ACCEPTED_EXTENSIONS = ['xlsx', 'xls', 'csv'];
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const EXAM_TYPES = ['Regular', 'Arrear', 'Supplementary', 'Re-Exam'];

const todayPlus = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const emptyExam = () => ({
  date: '',
  day: '',
  session: 'FN',
  courseCode: '',
  courseName: '',
  specialization: '',
  department: '',
  examType: 'Regular',
  source: 'manual',
  needsReview: true,
});

const toDateInputValue = (isoDate) => {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const TimetableUpload = ({ onUploadSuccess, departmentOptions = [] }) => {
  const [file, setFile] = useState(null);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [previewExams, setPreviewExams] = useState([]);
  const [extractedCourses, setExtractedCourses] = useState([]);
  const [sourceType, setSourceType] = useState('');
  const fileInputRef = useRef(null);
  // 'replace' wipes the timetable on commit; 'append' only adds (items 6 & 8)
  const [commitMode, setCommitMode] = useState('replace');
  const [mode, setMode] = useState('upload'); // 'upload' | 'auto'
  const [generating, setGenerating] = useState(false);
  const [unscheduled, setUnscheduled] = useState([]);
  const [combinedStatus, setCombinedStatus] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [autoOptions, setAutoOptions] = useState({
    startDate: todayPlus(7),
    endDate: todayPlus(28),
    sessions: ['FN', 'AN'],
    excludeSaturdays: false,
    holidays: '',
    minGapDays: 1,
    maxStudentsPerSlot: '',
    examTypes: ['Regular', 'Arrear'],
    courseSource: 'local',
    onlyUnscheduled: true,
    defaultDepartment: departmentOptions[0] || '',
    arrearWithRegular: true,
    addArrearForRegular: false,
  });

  useEffect(() => {
    if (mode !== 'auto' || combinedStatus) return;
    api.get('/api/courses/combined/status')
      .then((res) => setCombinedStatus(res.data))
      .catch(() => setCombinedStatus({ configured: false }));
  }, [mode, combinedStatus]);

  const setAuto = (field, value) => setAutoOptions((prev) => ({ ...prev, [field]: value }));
  const toggleInList = (field, value) => setAutoOptions((prev) => ({
    ...prev,
    [field]: prev[field].includes(value) ? prev[field].filter((v) => v !== value) : [...prev[field], value],
  }));

  const handleSyncCombined = async () => {
    setSyncing(true);
    setError('');
    setSuccess('');
    try {
      const res = await api.post('/api/courses/sync-combined');
      setSuccess(`${res.data.message}: ${res.data.inserted} new, ${res.data.updated} updated.`);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not sync courses from the timetable module.');
    } finally {
      setSyncing(false);
    }
  };

  const handleAutoGenerate = async (e) => {
    e.preventDefault();
    setGenerating(true);
    setError('');
    setSuccess('');
    resetPreview();
    setUnscheduled([]);
    try {
      const payload = {
        ...autoOptions,
        holidays: autoOptions.holidays.split(/[\s,]+/).filter(Boolean),
        minGapDays: Number(autoOptions.minGapDays) || 1,
        maxStudentsPerSlot: Number(autoOptions.maxStudentsPerSlot) || 0,
      };
      const res = await api.post('/api/exams/auto-generate', payload);
      const exams = (res.data.sessions || []).map((exam) => ({
        ...exam,
        date: toDateInputValue(exam.date),
        needsReview: exam.needsReview || !exam.courseCode || !exam.courseName || !exam.department,
      }));
      setPreviewExams(exams);
      setSourceType(res.data.sourceType || 'course list');
      setCommitMode(res.data.commitMode || 'append');
      setUnscheduled(res.data.unscheduled || []);
      const already = res.data.alreadyScheduled?.length ? ` ${res.data.alreadyScheduled.length} course(s) were already scheduled and left alone.` : '';
      setSuccess(`Generated ${res.data.count} exam(s) from the ${res.data.sourceType}.${already} Review and edit below, then commit.`);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not generate a timetable.');
    } finally {
      setGenerating(false);
    }
  };

  const resetPreview = () => {
    setPreviewExams([]);
    setExtractedCourses([]);
    setSourceType('');
  };

  const validateFile = (selectedFile) => {
    const ext = selectedFile.name.split('.').pop().toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setError('Please upload only .xlsx or .csv files');
      return false;
    }
    if (selectedFile.size > MAX_FILE_SIZE) {
      setError('File size should not exceed 5MB');
      return false;
    }
    return true;
  };

  const handleFileChange = (e) => {
    const selectedFile = e.target.files[0];
    if (!selectedFile) return;
    if (!validateFile(selectedFile)) {
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFile(selectedFile);
    setSuccess('');
    setError('');
    resetPreview();
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const droppedFile = e.dataTransfer.files[0];
    if (!droppedFile) return;
    if (!validateFile(droppedFile)) return;
    setFile(droppedFile);
    setSuccess('');
    setError('');
    resetPreview();
  };

  const handleExtract = async (e) => {
    e.preventDefault();
    if (!file) {
      setError('Please select a file to upload');
      return;
    }

    setLoading(true);
    setSuccess('');
    setError('');
    resetPreview();

    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await api.post('/api/exams/upload/preview', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      });

      const exams = (response.data.sessions || []).map((exam) => ({
        ...exam,
        date: toDateInputValue(exam.date),
        department: exam.department || '',
        examType: exam.examType || 'Regular',
        source: 'upload',
        needsReview: exam.needsReview || !exam.courseCode || !exam.courseName || !exam.department,
      }));

      setCommitMode('replace');
      setPreviewExams(exams);
      setExtractedCourses(response.data.extractedCourses || []);
      setSourceType(response.data.sourceType || '');
      setSuccess(
        `Extracted ${response.data.count} exam(s) from ${response.data.sourceType || 'file'}. Review below and edit if needed before committing.`
      );
    } catch (err) {
      const errorMessage = err.response?.data?.error
        || err.response?.data?.message
        || (err.request ? 'No response from server. Please try again.' : 'Extraction failed. Please check your file format.');
      setError(errorMessage);
      if (err.response?.data?.extractedCourses) {
        setExtractedCourses(err.response.data.extractedCourses);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleExamChange = (index, field, value) => {
    setPreviewExams((prev) => {
      const updated = [...prev];
      updated[index] = {
        ...updated[index],
        [field]: value,
        // Keep the weekday in step with the date
        ...(field === 'date' && value ? { day: new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) } : {}),
        needsReview: field === 'courseCode' || field === 'courseName'
          ? !value || !updated[index][field === 'courseCode' ? 'courseName' : 'courseCode']
          : updated[index].needsReview,
      };
      if (['courseCode', 'courseName', 'department'].includes(field)) {
        const row = updated[index];
        updated[index].needsReview = !row.courseCode?.trim() || !row.courseName?.trim() || !row.department?.trim();
      }
      return updated;
    });
  };

  const handleAddRow = () => {
    setPreviewExams((prev) => [...prev, emptyExam()]);
  };

  const handleRemoveRow = (index) => {
    setPreviewExams((prev) => prev.filter((_, i) => i !== index));
  };

  // Warn (don't block) when an edit puts two papers of one specialization on the same day
  const sameDayClashes = useMemo(() => {
    const byKey = new Map();
    previewExams.forEach((exam) => {
      if (!exam.date || !exam.specialization) return;
      const key = `${exam.date}|${exam.specialization.trim().toLowerCase()}`;
      if (!byKey.has(key)) byKey.set(key, { date: exam.date, specialization: exam.specialization.trim(), codes: new Set() });
      byKey.get(key).codes.add(String(exam.courseCode || '').trim().toUpperCase());
    });
    return [...byKey.values()].filter((g) => g.codes.size > 1);
  }, [previewExams]);

  const handleCommit = async () => {
    if (previewExams.length === 0) {
      setError('No exams to commit. Extract a timetable first.');
      return;
    }

    const invalid = previewExams.find(
      (e) => !e.date || !e.session || !e.courseCode?.trim() || !e.courseName?.trim() || !e.specialization?.trim() || !e.department?.trim()
    );
    if (invalid) {
      setError('Please fill in date, session, course code, course name, specialization, and department for all rows before committing.');
      return;
    }

    const seen = new Set();
    const duplicateRow = previewExams.find((exam) => {
      const key = `${exam.date}|${exam.session}|${exam.courseCode.trim().toUpperCase()}|${exam.department.trim()}|${exam.examType || 'Regular'}`;
      if (seen.has(key)) return true;
      seen.add(key);
      return false;
    });
    if (duplicateRow) {
      setError('This exam entity is already present in the list. Same date, session slot, department, course code and exam type cannot be duplicated.');
      return;
    }

    setCommitting(true);
    setError('');
    setSuccess('');

    try {
      const payload = previewExams.map((exam) => ({
        date: new Date(exam.date).toISOString(),
        day: new Date(exam.date).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
        session: exam.session,
        courseCode: exam.courseCode.trim().toUpperCase(),
        courseName: exam.courseName.trim(),
        specialization: exam.specialization.trim(),
        department: exam.department.trim(),
        examType: exam.examType || 'Regular',
        source: exam.source || 'manual',
      }));

      const response = await api.post('/api/exams/upload/commit', { sessions: payload, mode: commitMode });
      const skipped = response.data.skippedExisting ? ` ${response.data.skippedExisting} already existed and were skipped.` : '';
      setSuccess(commitMode === 'append'
        ? `Added ${response.data.count} exam(s) to the timetable.${skipped}`
        : `Timetable committed successfully! ${response.data.count} exams saved.`);
      setUnscheduled([]);
      setFile(null);
      setPreviewExams([]);
      setExtractedCourses([]);
      setSourceType('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (onUploadSuccess) onUploadSuccess();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to commit timetable. Please review your entries.');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-center gap-2">
        {[
          { value: 'upload', label: 'Upload timetable file' },
          { value: 'auto', label: 'Auto-generate from courses' },
        ].map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => { setMode(opt.value); setError(''); setSuccess(''); resetPreview(); setUnscheduled([]); }}
            className={`px-4 py-2 rounded-lg text-sm font-medium border ${mode === opt.value ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {mode === 'auto' && (
        <form onSubmit={handleAutoGenerate} className="space-y-4 p-4 border border-slate-200 rounded-lg bg-slate-50 text-left">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Auto-generate timetable</h3>
            <p className="text-sm text-gray-600">
              Builds an editable timetable from the course list. Exams of the same specialization never fall on the same day,
              and arrear papers sit in the same slot as the regular paper of that course. Nothing is saved until you commit.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
            <label className="flex flex-col gap-1">Start date
              <input type="date" required value={autoOptions.startDate} onChange={(e) => setAuto('startDate', e.target.value)} className="p-2 border rounded" />
            </label>
            <label className="flex flex-col gap-1">End date
              <input type="date" value={autoOptions.endDate} onChange={(e) => setAuto('endDate', e.target.value)} className="p-2 border rounded" />
            </label>
            <label className="flex flex-col gap-1">Department (if a course has none)
              <select value={autoOptions.defaultDepartment} onChange={(e) => setAuto('defaultDepartment', e.target.value)} className="p-2 border rounded">
                <option value="">Select Department</option>
                {departmentOptions.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">Min. days between exams of a specialization
              <input type="number" min="1" value={autoOptions.minGapDays} onChange={(e) => setAuto('minGapDays', e.target.value)} className="p-2 border rounded" />
            </label>
            <label className="flex flex-col gap-1">Max. candidates per session (optional)
              <input type="number" min="0" value={autoOptions.maxStudentsPerSlot} onChange={(e) => setAuto('maxStudentsPerSlot', e.target.value)} className="p-2 border rounded" placeholder="No limit" />
            </label>
            <label className="flex flex-col gap-1">Holidays (dates, comma separated)
              <input type="text" value={autoOptions.holidays} onChange={(e) => setAuto('holidays', e.target.value)} className="p-2 border rounded" placeholder="2026-12-25, 2027-01-01" />
            </label>
          </div>

          <div className="flex flex-wrap gap-6 text-sm">
            <div className="flex items-center gap-3">
              <span className="font-medium">Sessions:</span>
              {['FN', 'AN'].map((s) => (
                <label key={s} className="flex items-center gap-1">
                  <input type="checkbox" checked={autoOptions.sessions.includes(s)} onChange={() => toggleInList('sessions', s)} /> {s}
                </label>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-medium">Exam types:</span>
              {/* Courses are stored as Regular or Arrear; supplementary / re-exams are added by hand */}
              {['Regular', 'Arrear'].map((t) => (
                <label key={t} className="flex items-center gap-1">
                  <input type="checkbox" checked={autoOptions.examTypes.includes(t)} onChange={() => toggleInList('examTypes', t)} /> {t} courses
                </label>
              ))}
            </div>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={autoOptions.excludeSaturdays} onChange={(e) => setAuto('excludeSaturdays', e.target.checked)} /> No exams on Saturdays
            </label>
            <label className="flex items-center gap-1" title="Adds an Arrear exam for each Regular course, in the same slot as its regular paper">
              <input type="checkbox" checked={autoOptions.addArrearForRegular} onChange={(e) => setAuto('addArrearForRegular', e.target.checked)} /> Also add an arrear paper for every regular course
            </label>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={autoOptions.arrearWithRegular} onChange={(e) => setAuto('arrearWithRegular', e.target.checked)} /> Arrear with its regular paper
            </label>
            <label className="flex items-center gap-1" title="Keep the current timetable and only schedule courses that have no exam yet">
              <input type="checkbox" checked={autoOptions.onlyUnscheduled} onChange={(e) => setAuto('onlyUnscheduled', e.target.checked)} /> Only courses not yet scheduled (keep existing timetable)
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">Course list from:</span>
            <select value={autoOptions.courseSource} onChange={(e) => setAuto('courseSource', e.target.value)} className="p-2 border rounded">
              <option value="local">This portal's course list</option>
              <option value="combined" disabled={!combinedStatus?.configured}>Timetable module (combined DB){combinedStatus && !combinedStatus.configured ? ' — not configured' : ''}</option>
            </select>
            <button
              type="button"
              onClick={handleSyncCombined}
              disabled={syncing || !combinedStatus?.configured}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50"
              title={combinedStatus?.configured ? 'Copy the timetable module courses into this portal' : 'Set COMBINED_DB_URI in backend/.env to enable'}
            >
              {syncing ? 'Syncing…' : 'Sync courses from timetable module'}
            </button>
          </div>

          {error && <p className="text-sm text-red-600 bg-red-50 p-2 rounded">{error}</p>}
          {success && <p className="text-sm text-green-600 bg-green-50 p-2 rounded">{success}</p>}

          <div className="flex justify-center">
            <button type="submit" disabled={generating || !autoOptions.sessions.length || !autoOptions.examTypes.length}
              className={`px-4 py-2 rounded-lg text-white font-medium ${generating ? 'bg-gray-400' : 'bg-blue-600 hover:bg-blue-700'}`}>
              {generating ? 'Generating…' : 'Generate timetable preview'}
            </button>
          </div>
        </form>
      )}

      {mode === 'upload' && (
      <>
      <div className="text-center">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">Upload Timetable</h3>
        <p className="text-sm text-gray-600 mb-4">
          Supported formats: .xlsx, .csv (max 5MB)
        </p>
      </div>

      <form onSubmit={handleExtract} className="space-y-4">
        <div
          className="flex items-center justify-center w-full"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-gray-300 border-dashed rounded-lg cursor-pointer bg-gray-50 hover:bg-gray-100">
            <div className="flex flex-col items-center justify-center pt-5 pb-6">
              <svg className="w-8 h-8 mb-4 text-gray-500" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 20 16">
                <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 13h3a3 3 0 0 0 0-6h-.025A5.56 5.56 0 0 0 16 6.5 5.5 5.5 0 0 0 5.207 5.021C5.137 5.017 5.071 5 5 5a4 4 0 0 0 0 8h2.167M10 15V6m0 0L8 8m2-2 2 2"/>
              </svg>
              <p className="mb-2 text-sm text-gray-500">
                <span className="font-semibold">Click to upload</span> or drag and drop
              </p>
              <p className="text-xs text-gray-500">XLSX or CSV</p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
            />
          </label>
        </div>

        {file && (
          <div className="text-center">
            <p className="text-sm text-gray-600">
              Selected file: {file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)
            </p>
          </div>
        )}

        {error && (
          <div className="text-center">
            <p className="text-sm text-red-600 bg-red-50 p-2 rounded">{error}</p>
          </div>
        )}

        {success && (
          <div className="text-center">
            <p className="text-sm text-green-600 bg-green-50 p-2 rounded">{success}</p>
          </div>
        )}

        <div className="flex justify-center gap-3">
          <button
            type="submit"
            disabled={!file || loading}
            className={`px-4 py-2 rounded-lg text-white font-medium ${
              !file || loading
                ? 'bg-gray-400 cursor-not-allowed'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {loading ? 'Extracting...' : 'Extract Timetable'}
          </button>
        </div>
      </form>
      </>
      )}

      {sameDayClashes.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800 text-left">
          <p className="font-semibold mb-1">Same specialization has more than one paper on a day:</p>
          <ul className="list-disc ml-5">
            {sameDayClashes.map((g) => (
              <li key={`${g.date}-${g.specialization}`}>{g.date} — {g.specialization}: {[...g.codes].join(', ')}</li>
            ))}
          </ul>
        </div>
      )}

      {unscheduled.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800 text-left">
          <p className="font-semibold mb-1">{unscheduled.length} course(s) could not be placed:</p>
          <ul className="list-disc ml-5">
            {unscheduled.map((u) => <li key={`${u.courseCode}-${u.examType}`}>{u.courseCode} ({u.examType}) — {u.reason}</li>)}
          </ul>
        </div>
      )}

      {extractedCourses.length > 0 && (
        <div className="mt-6 p-4 bg-slate-50 border border-slate-200 rounded-lg">
          <h4 className="text-md font-semibold text-slate-900 mb-3">
            Extracted Course Codes {sourceType && <span className="text-sm font-normal text-slate-500">(from {sourceType})</span>}
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {extractedCourses.map((course) => (
              <div
                key={course.courseCode}
                className={`p-3 rounded-md border ${
                  course.extracted ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'
                }`}
              >
                <p className="text-sm font-medium text-slate-900">{course.courseCode}</p>
                <p className="text-sm text-slate-700 mt-1">
                  {course.courseName || 'Course name not detected — edit in table below'}
                </p>
                <p className={`text-xs mt-1 ${course.extracted ? 'text-green-700' : 'text-amber-700'}`}>
                  {course.extracted ? 'Extracted successfully' : 'Needs manual review'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {previewExams.length > 0 && (
        <div className="mt-6 p-4 bg-white border border-gray-200 rounded-lg">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-md font-semibold text-slate-900">Review & Edit Before Commit</h4>
            <button
              type="button"
              onClick={handleAddRow}
              className="text-sm px-3 py-1 bg-gray-100 hover:bg-gray-200 rounded-md text-slate-800"
            >
              + Add Row
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm border border-gray-200">
              <thead className="bg-blue-50">
                <tr>
                  <th className="px-2 py-2 text-left">Date</th>
                  <th className="px-2 py-2 text-left">Day</th>
                  <th className="px-2 py-2 text-left">Session</th>
                  <th className="px-2 py-2 text-left">Department</th>
                  <th className="px-2 py-2 text-left">Course Code</th>
                  <th className="px-2 py-2 text-left">Course Name</th>
                  <th className="px-2 py-2 text-left">Specialization</th>
                  <th className="px-2 py-2 text-left">Exam Type</th>
                  <th className="px-2 py-2 text-left">Action</th>
                </tr>
              </thead>
              <tbody>
                {previewExams.map((exam, index) => (
                  <tr
                    key={`preview-${index}`}
                    className={exam.needsReview ? 'bg-amber-50' : 'bg-white'}
                  >
                    <td className="px-2 py-2">
                      <input
                        type="date"
                        value={exam.date}
                        onChange={(e) => handleExamChange(index, 'date', e.target.value)}
                        className="w-full p-1 border rounded"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={exam.day}
                        onChange={(e) => handleExamChange(index, 'day', e.target.value)}
                        className="w-full p-1 border rounded"
                        placeholder="Wednesday"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={exam.session}
                        onChange={(e) => handleExamChange(index, 'session', e.target.value)}
                        className="w-full p-1 border rounded"
                      >
                        <option value="FN">FN</option>
                        <option value="AN">AN</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={exam.department}
                        onChange={(e) => handleExamChange(index, 'department', e.target.value)}
                        className="w-full p-1 border rounded"
                      >
                        <option value="">Select Department</option>
                        {departmentOptions.map((dept) => (
                          <option key={dept} value={dept}>{dept}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={exam.courseCode}
                        onChange={(e) => handleExamChange(index, 'courseCode', e.target.value)}
                        className="w-full p-1 border rounded"
                        placeholder="CS101"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={exam.courseName}
                        onChange={(e) => handleExamChange(index, 'courseName', e.target.value)}
                        className="w-full p-1 border rounded"
                        placeholder="Course name"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        value={exam.specialization}
                        onChange={(e) => handleExamChange(index, 'specialization', e.target.value)}
                        className="w-full p-1 border rounded"
                        placeholder="Specialization"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        value={exam.examType || 'Regular'}
                        onChange={(e) => handleExamChange(index, 'examType', e.target.value)}
                        className="w-full p-1 border rounded"
                      >
                        {EXAM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(index)}
                        className="text-red-600 hover:text-red-800 text-xs"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-amber-700 mt-3">
            Rows highlighted in amber need course code, name, or department review before commit.
          </p>

          <div className="flex flex-col items-center gap-2 mt-4">
            <div className="flex items-center gap-4 text-sm">
              <label className="flex items-center gap-1">
                <input type="radio" name="commitMode" checked={commitMode === 'append'} onChange={() => setCommitMode('append')} />
                Add to the existing timetable
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="commitMode" checked={commitMode === 'replace'} onChange={() => setCommitMode('replace')} />
                Replace the whole timetable
              </label>
            </div>
            <button
              type="button"
              onClick={handleCommit}
              disabled={committing}
              className={`px-5 py-2 rounded-lg text-white font-medium ${
                committing ? 'bg-gray-400 cursor-not-allowed' : 'bg-green-600 hover:bg-green-700'
              }`}
            >
              {committing ? 'Committing...' : 'Commit to Database'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TimetableUpload;
