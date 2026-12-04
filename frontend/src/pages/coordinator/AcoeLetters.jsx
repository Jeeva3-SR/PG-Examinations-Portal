import React, { useCallback, useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import api from '../../lib/api';

/**
 * Item 15 — separate letters to the ACoE for evaluation and for invigilation.
 * The coordinator previews the letter (built from the timetable, QP setters,
 * duties and seating), can edit the text, then saves / sends it.
 */
const TABS = [
  { value: 'evaluation', label: 'Evaluation letter' },
  { value: 'invigilation', label: 'Invigilation letter' },
];

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

function letterPdf(letter) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  const lines = doc.splitTextToSize(letter.letterText, 182);
  let y = 15;
  lines.forEach((line) => {
    if (y > 282) {
      doc.addPage();
      y = 15;
    }
    doc.text(line, 14, y);
    y += 4;
  });
  doc.save(`${letter.refNo.replace(/[^\w-]+/g, '_')}.pdf`);
}

// readOnly: HoD view — list and download letters the coordinators sent
const AcoeLetters = ({ readOnly = false }) => {
  const [type, setType] = useState('evaluation');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [examType, setExamType] = useState('All');
  const [email, setEmail] = useState('');
  const [preview, setPreview] = useState(null);
  const [text, setText] = useState('');
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadHistory = useCallback(() => {
    api.get('/api/acoe-letters', { params: { type } }).then((res) => setHistory(res.data)).catch(() => setHistory([]));
  }, [type]);

  useEffect(() => {
    setPreview(null);
    setText('');
    setMessage('');
    setError('');
    loadHistory();
  }, [type, loadHistory]);

  // Changing the period or exam type invalidates the previewed text
  useEffect(() => {
    setPreview(null);
    setText('');
  }, [from, to, examType]);

  const buildPreview = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const params = { type, from, to };
      if (type === 'evaluation') params.examType = examType;
      const res = await api.get('/api/acoe-letters/preview', { params });
      setPreview(res.data);
      setText(res.data.letterText);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not build the letter.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = { type, from, to, letterText: text, email: email.trim() || undefined };
      if (type === 'evaluation') body.examType = examType;
      const res = await api.post('/api/acoe-letters', body);
      if (res.data.emailError) setError(res.data.emailError);
      setMessage(res.data.emailedTo ? `Letter ${res.data.refNo} saved and emailed to ${res.data.emailedTo}.` : `Letter ${res.data.refNo} saved. Download the PDF to send it to the ACoE.`);
      setPreview(null);
      setText('');
      loadHistory();
      letterPdf(res.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save the letter.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-800">Letters to the ACoE</h1>
        <p className="text-gray-500">
          {readOnly
            ? 'Evaluation and invigilation letters sent to the ACoE by the coordinators.'
            : 'Evaluation and invigilation letters are generated separately. No HoD approval is needed.'}
        </p>
      </div>

      <div className="flex gap-2">
        {TABS.map((tab) => (
          <button key={tab.value} type="button" onClick={() => setType(tab.value)}
            className={`px-4 py-2 rounded-lg text-sm font-medium border ${type === tab.value ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200'}`}>
            {tab.label}
          </button>
        ))}
      </div>

      {!readOnly && (
      <div className="bg-white rounded-xl shadow p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
          <label className="flex flex-col gap-1">From date
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="p-2 border rounded" />
          </label>
          <label className="flex flex-col gap-1">To date
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="p-2 border rounded" />
          </label>
          {type === 'evaluation' && (
            <label className="flex flex-col gap-1">Exam type
              <select value={examType} onChange={(e) => setExamType(e.target.value)} className="p-2 border rounded">
                {['All', 'Regular', 'Arrear', 'Supplementary', 'Re-Exam'].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">Email to (optional)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="acoe@annauniv.edu" className="p-2 border rounded" />
          </label>
        </div>
        <button type="button" onClick={buildPreview} disabled={busy} className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
          {busy && !preview ? 'Building…' : 'Preview letter'}
        </button>

        {error && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}
        {message && <div className="p-3 bg-green-50 text-green-700 rounded-lg text-sm">{message}</div>}

        {preview && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              {preview.rows.length} {type === 'evaluation' ? 'exam(s)' : 'duty allotment(s)'} · Ref {preview.refNo}
              {type === 'evaluation' && preview.rows.some((r) => !r.evaluators.length) && (
                <span className="ml-2 text-amber-700">Some courses have no evaluator yet — they are marked "TO BE ASSIGNED".</span>
              )}
            </p>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={22} className="w-full p-3 border rounded font-mono text-xs" />
            <div className="flex gap-3">
              <button type="button" onClick={save} disabled={busy} className="px-4 py-2 rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                Save & download PDF{email.trim() ? ' & email' : ''}
              </button>
              <button type="button" onClick={() => setText(preview.letterText)} className="px-4 py-2 rounded-lg border">Reset text</button>
            </div>
          </div>
        )}
      </div>
      )}

      <div className="bg-white rounded-xl shadow p-4">
        <h2 className="text-lg font-semibold mb-3">Previous {type} letters</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">None yet.</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-2">Ref No</th><th>Period</th><th>Generated by</th><th>Created</th><th>Status</th><th />
              </tr>
            </thead>
            <tbody>
              {history.map((l) => (
                <tr key={l._id} className="border-t">
                  <td className="py-2 font-mono">{l.refNo}</td>
                  <td>{l.fromDate || l.toDate ? `${fmt(l.fromDate)} – ${fmt(l.toDate)}` : 'All dates'}</td>
                  <td>{l.generatedBy?.name} {l.generatedBy?.designation ? `(${l.generatedBy.designation})` : ''}</td>
                  <td>{fmt(l.createdAt)}</td>
                  <td>{l.status === 'sent' ? `Emailed to ${l.emailedTo}` : 'Generated'}</td>
                  <td><button type="button" onClick={() => letterPdf(l)} className="text-blue-700 underline">PDF</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AcoeLetters;
