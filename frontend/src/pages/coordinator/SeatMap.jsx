import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../lib/api';

/**
 * Item 13 — BookMyShow / redBus style seat map.
 * Shows every seat of a room for an exam slot: free, taken (by which student / course) or blocked.
 * Click a student, then click any seat to move them there (or swap with whoever sits there).
 */
const CELL = 58;
const COURSE_COLORS = ['#dbeafe', '#dcfce7', '#fef3c7', '#fce7f3', '#ede9fe', '#cffafe', '#fee2e2', '#e0e7ff'];

const SeatMap = () => {
  const [params, setParams] = useSearchParams();
  const [dates, setDates] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [date, setDate] = useState(params.get('date') || '');
  const [session, setSession] = useState(params.get('session') || 'FN');
  const [room, setRoom] = useState(params.get('room') || '');
  const [map, setMap] = useState(null);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get('/api/exams').then((res) => {
      const unique = [...new Set(res.data.filter((e) => e.status !== 'cancelled').map((e) => String(e.date).slice(0, 10)))].sort();
      setDates(unique);
    }).catch(() => {});
    api.get('/api/rooms').then((res) => setRooms(res.data)).catch(() => {});
  }, []);

  const loadMap = useCallback(async () => {
    if (!date || !session || !room) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/api/seating-arrangement/room-map', { params: { date, session, room } });
      setMap(res.data);
    } catch (err) {
      setMap(null);
      setError(err.response?.data?.error || 'Could not load the seat map.');
    } finally {
      setLoading(false);
    }
  }, [date, session, room]);

  useEffect(() => {
    loadMap();
    if (date && session && room) setParams({ date, session, room }, { replace: true });
  }, [date, session, room, loadMap, setParams]);

  const courseColor = useMemo(() => {
    const colors = new Map();
    (map?.courses || []).forEach((c, i) => colors.set(c.courseCode, COURSE_COLORS[i % COURSE_COLORS.length]));
    return colors;
  }, [map]);

  const bounds = useMemo(() => {
    const seats = map?.seats || [];
    const minX = Math.min(0, ...seats.map((s) => s.x));
    const minY = Math.min(0, ...seats.map((s) => s.y));
    const maxX = Math.max(1, ...seats.map((s) => s.x + (s.width || 1)));
    const maxY = Math.max(1, ...seats.map((s) => s.y + (s.height || 1)));
    return { minX, minY, width: (maxX - minX) * CELL, height: (maxY - minY) * CELL };
  }, [map]);

  const handleSeatClick = async (seat) => {
    setMessage('');
    setError('');
    if (seat.status === 'blocked') return;
    if (!selected) {
      if (seat.status === 'occupied') setSelected(seat);
      return;
    }
    if (selected.seatId === seat.seatId) {
      setSelected(null);
      return;
    }
    try {
      const res = await api.put('/api/seating-arrangement/move-seat', {
        date, session, room, regNo: selected.occupant.regNo, targetSeatId: seat.seatId, targetLabel: seat.label,
      });
      setMessage(res.data.message);
      setSelected(null);
      loadMap();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not move the student.');
    }
  };

  const term = search.trim().toLowerCase();

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-800">Seat Map</h1>
        <p className="text-gray-500">See which seats are taken in a room and move students between seats. Click a student, then click the seat to move them to.</p>
      </div>

      <div className="bg-white rounded-xl shadow p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
        <label className="flex flex-col gap-1">Date
          <select value={date} onChange={(e) => setDate(e.target.value)} className="p-2 border rounded">
            <option value="">Select date</option>
            {[...new Set([date, ...dates].filter(Boolean))].sort().map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">Session
          <select value={session} onChange={(e) => setSession(e.target.value)} className="p-2 border rounded">
            <option value="FN">FN</option>
            <option value="AN">AN</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">Room
          <select value={room} onChange={(e) => setRoom(e.target.value)} className="p-2 border rounded">
            <option value="">Select room</option>
            {rooms.map((r) => <option key={r._id} value={r.roomNumber}>{r.roomNumber} (floor {r.floor})</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">Find register no.
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. 2025178001" className="p-2 border rounded" />
        </label>
      </div>

      {error && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}
      {message && <div className="p-3 bg-green-50 text-green-700 rounded-lg text-sm">{message}</div>}
      {loading && <p className="text-sm text-gray-500">Loading seat map…</p>}

      {map && (
        <div className="bg-white rounded-xl shadow p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="font-semibold">Room {map.room.roomNumber}</span>
            <span>Seats: {map.totals.seats}</span>
            <span className="text-emerald-700">Free: {map.totals.free}</span>
            <span className="text-blue-700">Taken: {map.totals.occupied}</span>
            {!map.room.hasLayout && <span className="text-amber-700">No layout drawn for this room — showing numbered seats.</span>}
          </div>

          <div className="flex flex-wrap gap-3 text-xs">
            <span className="flex items-center gap-1"><span className="w-4 h-4 rounded border-2 border-emerald-500 bg-white" /> Free</span>
            <span className="flex items-center gap-1"><span className="w-4 h-4 rounded bg-slate-300" /> Blocked</span>
            {(map.courses || []).map((c) => (
              <span key={c.arrangementId} className="flex items-center gap-1">
                <span className="w-4 h-4 rounded border border-slate-400" style={{ background: courseColor.get(c.courseCode) }} />
                {c.courseCode} ({c.count}{c.candidateType && c.candidateType !== 'Mixed' ? `, ${c.candidateType}` : ''})
              </span>
            ))}
          </div>

          {(map.needsRegeneration || map.orphanedStudents?.length > 0) && (
            <div className="p-2 bg-amber-50 border border-amber-200 rounded text-sm text-amber-800">
              This room's layout changed after the seating plan was made. Regenerate the seating plan for this exam.
              {map.orphanedStudents?.length > 0 && (
                <span> Students on seats that no longer exist: {map.orphanedStudents.map((s) => `${s.regNo} (was ${s.oldSeat})`).join(', ')}.</span>
              )}
            </div>
          )}

          {selected && (
            <div className="p-2 bg-indigo-50 border border-indigo-200 rounded text-sm text-indigo-800">
              Moving <b>{selected.occupant.regNo}</b> ({selected.occupant.studentName}) from seat {selected.label}. Click a free seat to move, or a taken seat to swap.
              <button type="button" onClick={() => setSelected(null)} className="ml-3 underline">Cancel</button>
            </div>
          )}

          <div className="overflow-auto border border-dashed border-slate-300 rounded-lg p-4 bg-slate-50">
            <div className="text-center text-xs text-slate-500 mb-2 tracking-widest">FRONT / BOARD</div>
            <div style={{ position: 'relative', width: bounds.width, height: bounds.height, margin: '0 auto' }}>
              {map.seats.map((seat) => {
                const isSelected = selected?.seatId === seat.seatId;
                const matches = term && seat.occupant && seat.occupant.regNo.toLowerCase().includes(term);
                const bg = seat.status === 'blocked' ? '#cbd5e1'
                  : seat.status === 'occupied' ? (courseColor.get(seat.occupant.courseCode) || '#e2e8f0') : '#ffffff';
                return (
                  <button
                    key={seat.seatId}
                    type="button"
                    onClick={() => handleSeatClick(seat)}
                    disabled={seat.status === 'blocked'}
                    title={seat.occupant ? `${seat.label}: ${seat.occupant.regNo} — ${seat.occupant.studentName} (${seat.occupant.courseCode})` : `Seat ${seat.label} (${seat.status})`}
                    style={{
                      position: 'absolute',
                      left: (seat.x - bounds.minX) * CELL + 2,
                      top: (seat.y - bounds.minY) * CELL + 2,
                      width: (seat.width || 1) * CELL - 4,
                      height: (seat.height || 1) * CELL - 4,
                      background: bg,
                      border: `2px solid ${isSelected ? '#4f46e5' : matches ? '#dc2626' : seat.status === 'free' ? '#10b981' : '#94a3b8'}`,
                      borderRadius: 6,
                      fontSize: 10,
                      lineHeight: 1.1,
                      cursor: seat.status === 'blocked' ? 'not-allowed' : 'pointer',
                      boxShadow: isSelected || matches ? '0 0 0 3px rgba(79,70,229,0.25)' : 'none',
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{ fontWeight: 700 }}>{seat.label}</div>
                    {seat.occupant && <div style={{ fontSize: 9 }}>{seat.occupant.regNo.slice(-6)}</div>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SeatMap;
