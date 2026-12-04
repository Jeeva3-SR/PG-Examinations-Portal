import React, { useCallback, useEffect, useState } from 'react';
import api from '../../lib/api';

/**
 * HoD sign-off on remuneration claims. The coordinator signs off each claim with an
 * amount (Expense Claims page); the HoD then approves or rejects it here.
 * (This page used to show hard-coded demo evaluators.)
 */
const STATUS_STYLE = {
  'Signed Off': 'bg-amber-100 text-amber-800',
  Approved: 'bg-green-100 text-green-800',
  'Not Approved': 'bg-rose-100 text-rose-800',
  Pending: 'bg-slate-100 text-slate-700',
};

const SignOff = () => {
  const [claims, setClaims] = useState([]);
  const [filter, setFilter] = useState('Signed Off');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/claims');
      setClaims(res.data || []);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load claims.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const decide = async (claim, decision) => {
    setBusy(claim.claimId);
    setMessage('');
    setError('');
    try {
      await api.patch(`/api/claims/hod-decision/${encodeURIComponent(claim.claimId)}`, { decision });
      setMessage(`${claim.facultyName}'s ${claim.dutyType} claim: ${decision}.`);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the decision.');
    } finally {
      setBusy(null);
    }
  };

  const shown = claims.filter((c) => filter === 'All' || c.status === filter);
  const awaiting = claims.filter((c) => c.status === 'Signed Off');
  const awaitingTotal = awaiting.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Sign-Off on Remuneration Claims</h1>
        <p className="text-sm text-slate-500">
          Claims signed off by the coordinator wait here for your approval. {awaiting.length} awaiting · ₹{awaitingTotal.toLocaleString('en-IN')}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {['Signed Off', 'Approved', 'Not Approved', 'All'].map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-sm border ${filter === f ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200'}`}
          >
            {f === 'Signed Off' ? 'Awaiting my approval' : f}
          </button>
        ))}
      </div>

      {error && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}
      {message && <div className="p-3 bg-green-50 text-green-700 rounded-lg text-sm">{message}</div>}

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              {['Faculty', 'Faculty ID', 'Duty', 'Amount (₹)', 'Status', 'Action'].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {loading && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Loading…</td></tr>
            )}
            {!loading && shown.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No claims here.</td></tr>
            )}
            {!loading && shown.map((claim) => (
              <tr key={claim.claimId}>
                <td className="px-4 py-3">{claim.facultyName}</td>
                <td className="px-4 py-3 font-mono">{claim.facultyId}</td>
                <td className="px-4 py-3">{claim.dutyType}</td>
                <td className="px-4 py-3">{Number(claim.amount || 0).toLocaleString('en-IN')}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLE[claim.status] || ''}`}>
                    {claim.status === 'Signed Off' ? 'Awaiting HoD' : claim.status}
                  </span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {claim.status === 'Signed Off' ? (
                    <>
                      <button
                        type="button"
                        disabled={busy === claim.claimId}
                        onClick={() => decide(claim, 'Approved')}
                        className="px-3 py-1.5 rounded bg-green-600 text-white text-xs font-medium hover:bg-green-700 disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy === claim.claimId}
                        onClick={() => decide(claim, 'Not Approved')}
                        className="ml-2 px-3 py-1.5 rounded bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </>
                  ) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default SignOff;
