import React, { useCallback, useEffect, useState } from 'react';
import api from '../../lib/api';

/**
 * Faculty: see your remuneration claims (QP setting, invigilation, arrear evaluation)
 * and ask the coordinator to release the pending ones.
 * (This page used to show a success message without sending anything.)
 */
const STATUS_LABEL = {
  Pending: 'Pending',
  'Signed Off': 'Signed off by coordinator',
  Approved: 'Approved by HoD',
  'Not Approved': 'Not approved',
};

const ReleaseClaim = () => {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/claims/mine');
      setClaims(res.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load your claims.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const requestRelease = async () => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const res = await api.post('/api/claims/request-release');
      setMessage(res.data.message);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  };

  const requestable = claims.filter((c) => c.status === 'Pending' && !c.releaseRequestedAt);

  return (
    <div className="bg-white rounded-lg shadow p-6 max-w-3xl mx-auto space-y-5">
      <div>
        <h2 className="text-2xl font-bold">Request Release Claim</h2>
        <p className="text-gray-600 text-sm mt-1">Your claims for exam duties. Pending claims can be sent to the coordinator for release.</p>
      </div>

      {error && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}
      {message && <div className="p-3 bg-green-50 text-green-700 rounded-lg text-sm">{message}</div>}

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500 border-b">
              <th className="py-2 pr-4">Duty</th>
              <th className="py-2 pr-4">Amount (₹)</th>
              <th className="py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={3} className="py-4 text-slate-500">Loading…</td></tr>}
            {!loading && claims.length === 0 && <tr><td colSpan={3} className="py-4 text-slate-500">You have no claims yet.</td></tr>}
            {!loading && claims.map((c) => (
              <tr key={c.claimId} className="border-b last:border-0">
                <td className="py-2 pr-4">{c.dutyType}</td>
                <td className="py-2 pr-4">{c.amount ? Number(c.amount).toLocaleString('en-IN') : '—'}</td>
                <td className="py-2">
                  {STATUS_LABEL[c.status] || c.status}
                  {c.status === 'Pending' && c.releaseRequestedAt && <span className="ml-2 text-xs text-blue-700">(release requested)</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="text-center">
        <button
          type="button"
          onClick={requestRelease}
          disabled={busy || requestable.length === 0}
          className="bg-blue-600 text-white py-3 px-8 rounded-md hover:bg-blue-700 transition-colors text-lg font-medium disabled:opacity-50"
        >
          {busy ? 'Sending…' : `Request release${requestable.length ? ` (${requestable.length})` : ''}`}
        </button>
      </div>
    </div>
  );
};

export default ReleaseClaim;
