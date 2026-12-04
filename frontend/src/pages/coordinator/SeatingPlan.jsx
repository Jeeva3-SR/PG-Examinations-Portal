import React, { useState, useEffect, useRef } from 'react';
import api from '../../lib/api';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { downloadSeatingPdf } from '../../lib/seatingPdf';
import { m } from 'framer-motion';

const handlePrint = () => {
  window.print();
};

const CATEGORY_COLORS = {
  'CEG Regular': { bg: '#e0f2fe', border: '#0284c7', text: '#0369a1' },
  'CEG Arrear': { bg: '#fef3c7', border: '#d97706', text: '#92400e' },
  'MIT Regular': { bg: '#dcfce7', border: '#16a34a', text: '#166534' },
  'MIT Arrear': { bg: '#fce7f3', border: '#db2777', text: '#9d174d' },
};

const SeatCard = ({ student }) => {
  const colors = CATEGORY_COLORS[student.category] || { bg: '#f8fafc', border: '#cbd5e1', text: '#334155' };
  return (
    <div
      style={{
        width: 130, height: 56, border: `2px solid ${colors.border}`,
        borderRadius: 6, backgroundColor: colors.bg, display: 'flex',
        flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        padding: '2px 4px', fontSize: 12, position: 'relative',
      }}
    >
      <span style={{ position: 'absolute', top: 2, left: 4, fontSize: 12, color: '#94a3b8' }}>
        {student.seatNo}
      </span>
      <span style={{ fontWeight: 600, fontSize: 12, color: colors.text, lineHeight: 1.2 }}>
        {student.regNo}
      </span>
      {student.name && (
        <span style={{ fontSize: 12, color: '#64748b', lineHeight: 1.1, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {student.name}
        </span>
      )}
    </div>
  );
};

const SEATS_PER_ROW = 6;

const RoomPlan = ({ room, onOpenMap }) => {
  const rows = [];
  for (let i = 0; i < room.students.length; i += SEATS_PER_ROW) {
    rows.push(room.students.slice(i, i + SEATS_PER_ROW));
  }
  return (
    <div style={{ marginBottom: 32, pageBreakInside: 'avoid' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: '#1e293b', margin: 0 }}>
          Room: {room.roomName}
        </h2>
        <span style={{ fontSize: 13, color: '#64748b' }}>
          {room.candidateType && room.candidateType !== 'Mixed' ? `${room.candidateType} · ` : ''}{room.students.length} students
          {onOpenMap && (
            <button type="button" onClick={() => onOpenMap(room.roomName)} className="print:hidden" style={{ marginLeft: 12, color: '#047857', fontWeight: 600 }}>
              Open seat map →
            </button>
          )}
        </span>
      </div>
      <div style={{
        border: '2px dashed #cbd5e1', borderRadius: 12, padding: 16,
        backgroundColor: '#f8fafc',
      }}>
        {rows.map((row, ri) => (
          <div key={ri} style={{ display: 'flex', gap: 8, justifyContent: 'center', marginBottom: 8 }}>
            {row.map((student, si) => {
              return <SeatCard key={student.regNo} student={student} />;
            })}
          </div>
        ))}
      </div>
    </div>
  );
};

const SeatingPlan = () => {
  const [searchParams] = useSearchParams();
  const entryId = searchParams.get('entryId');
  const printRef = useRef();

  const [rooms, setRooms] = useState([]);
  const [roomName, setRoomName] = useState('');
  const [roomCapacity, setRoomCapacity] = useState('');
  const navigate = useNavigate();
  const [strategy, setStrategy] = useState('round-robin');
  // Item 9: keep Regular and Arrear candidates in separate rooms, or mix them
  const [candidateMode, setCandidateMode] = useState('mixed');
  const [availability, setAvailability] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [unplaced, setUnplaced] = useState([]);
  const [slot, setSlot] = useState(null);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [arrangements, setArrangements] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState('loading');

  useEffect(() => {
    if (!entryId) { setStep('configure'); return; }
    api.get(`/api/seating-arrangement/by-entry/${entryId}`)
      .then(res => {
        if (res.data.length) {
          const arr = res.data.map(r => ({ roomName: r.roomNumber, candidateType: r.candidateType, students: r.students.map(s => ({ regNo: s.regNo, name: s.studentName, category: s.category || '', seatNo: s.seatNo })) }));
          setSlot({ date: res.data[0].date, session: res.data[0].session, courseCode: res.data[0].courseCode });
          setArrangements(arr);
          setSummary({ totalStudents: arr.reduce((sum, r) => sum + r.students.length, 0), roomsUsed: arr.length });
          setStep('result');
        } else {
          setStep('configure');
        }
      })
      .catch(() => setStep('configure'));
  }, [entryId]);

  const addRoom = () => {
    const name = roomName.trim();
    const cap = parseInt(roomCapacity);
    if (!name || !cap || cap < 1) return;
    setRooms([...rooms, { name, capacity: cap }]);
    setRoomName('');
    setRoomCapacity('');
  };

  const removeRoom = (idx) => {
    setRooms(rooms.filter((_, i) => i !== idx));
  };

  const generatePlan = async () => {
    if (!entryId) { setError('No entry selected'); return; }
    if (!rooms.length) { setError('Add at least one room'); return; }
    setLoading(true);
    setError('');
    try {
      const res = await api.post('/api/seating-arrangement/generate-from-excel',
        { entryId, rooms, strategy, candidateMode }
      );
      setArrangements(res.data.arrangements);
      setSummary({ totalStudents: res.data.totalStudents, roomsUsed: res.data.roomsUsed, seated: res.data.seated });
      setWarnings(res.data.warnings || []);
      setUnplaced(res.data.unplaced || []);
      setSlot({ date: res.data.date, session: res.data.session, courseCode: res.data.courseCode });
      setStep('result');
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.details || 'Failed to generate');
    }
    setLoading(false);
  };

  // Item 10: load rooms with availability for this exam's date + session
  const loadSavedRooms = async () => {
    setLoadingRooms(true);
    setError('');
    try {
      const res = await api.get('/api/seating-arrangement/room-availability', { params: { entryId, strategy } });
      setAvailability(res.data);
      setSlot((prev) => prev || { date: res.data.date, session: res.data.session });
      const usable = res.data.rooms.filter((r) => r.available);
      if (!res.data.rooms.length) {
        setError('No saved rooms found. Add rooms in Room Management first.');
      } else if (!usable.length) {
        setError('All saved rooms are booked or full for this exam slot.');
      }
      setRooms(usable.map((r) => ({ name: r.roomNumber, capacity: r.strategyCapacity ?? r.seatsFree, status: r.status })));
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.message || 'Failed to load rooms');
    }
    setLoadingRooms(false);
  };

  // Free-seat figures depend on the strategy (one per bench halves a room): refresh them
  // (keeps the rooms the user picked; only their numbers change)
  useEffect(() => {
    if (!availability || !rooms.length) return;
    api.get('/api/seating-arrangement/room-availability', { params: { entryId, strategy } })
      .then((res) => {
        const byNumber = new Map(res.data.rooms.map((r) => [r.roomNumber, r]));
        setRooms((current) => current.map((room) => {
          const info = byNumber.get(room.name);
          return info ? { ...room, capacity: info.strategyCapacity ?? info.seatsFree, status: info.status } : room;
        }));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategy]);

  const downloadPdf = async () => {
    let info = {};
    const date = slot?.date ? String(slot.date).slice(0, 10) : '';
    try {
      const res = await api.get('/api/seating-arrangement/print-info', { params: { date, session: slot?.session } });
      info = res.data;
    } catch {
      info = {};
    }
    try {
      // Rooms can be shared with other courses in the same slot: print every course in those rooms
      const saved = await api.get(`/api/seating-arrangement/by-entry/${entryId}`);
      const myRooms = new Set(saved.data.map((a) => a.roomNumber));
      let all = saved.data;
      if (date && slot?.session) {
        const slotRes = await api.get('/api/seating-arrangement/by-date-session', { params: { date, session: slot.session } });
        all = (slotRes.data.arrangements || []).filter((a) => myRooms.has(a.roomNumber));
      }
      downloadSeatingPdf(all, info, `seating-${saved.data[0]?.courseCode || 'plan'}-${date}.pdf`);
    } catch (err) {
      setError('Could not build the PDF. Please try again.');
    }
  };

  const openSeatMap = (roomNumber) => {
    if (!slot) return;
    navigate(`/faculty/coordinator/seat-map?date=${String(slot.date).slice(0, 10)}&session=${slot.session}&room=${encodeURIComponent(roomNumber)}`);
  };

  if (!entryId) {
    return (
      <div className="max-w-2xl mx-auto p-6 text-center">
        <p className="text-red-600 text-lg">No entry selected. Please go back and try again.</p>
      </div>
    );
  }

  if (step === 'loading') {
    return (
      <div className="max-w-2xl mx-auto p-6 text-center">
        <p className="text-gray-500 text-lg">Checking for saved arrangement...</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-6">
      <m.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
        <h1 className="text-3xl font-bold text-gray-800 mb-2">Seating Plan</h1>
        <p className="text-gray-500 mb-6">Configure rooms and generate a visual seating plan from uploaded student lists</p>

        {step === 'configure' && (
          <div className="bg-white rounded-xl shadow-md p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4">Room Configuration</h2>

            <div className="flex gap-3 mb-4 items-end">
              <div className="flex-1">
                <label className="block text-sm font-medium text-gray-600 mb-1">Room Name</label>
                <input
                  type="text" value={roomName}
                  onChange={e => setRoomName(e.target.value)}
                  placeholder="e.g. Hall 1, Room 101"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  onKeyDown={e => e.key === 'Enter' && addRoom()}
                />
              </div>
              <div className="w-32">
                <label className="block text-sm font-medium text-gray-600 mb-1">Capacity</label>
                <input
                  type="number" value={roomCapacity} min="1"
                  onChange={e => setRoomCapacity(e.target.value)}
                  placeholder="30"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                  onKeyDown={e => e.key === 'Enter' && addRoom()}
                />
              </div>
              <button onClick={addRoom} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 h-[42px]">
                Add
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-600 mb-1">Seating Strategy</label>
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value)}
                className="w-full md:w-64 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
              >
                <option value="round-robin">Grid order (front to back)</option>
                <option value="two-students-per-bench">Two per bench</option>
                <option value="one-student-per-bench">One per bench</option>
                <option value="alternate-bench">Alternate benches</option>
                <option value="serial-lab">Serial (lab systems)</option>
                <option value="spread">Spread out (BookMyShow / redBus style)</option>
              </select>
              <p className="text-xs text-gray-500 mt-1">
                "One per bench" seats at most one student per bench. "Spread out" leaves gaps between students when the room has more seats than candidates.
              </p>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-600 mb-1">Regular and arrear candidates</label>
              <select
                value={candidateMode}
                onChange={(e) => setCandidateMode(e.target.value)}
                className="w-full md:w-64 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
              >
                <option value="mixed">Mix in the same rooms</option>
                <option value="separate">Separate rooms for regular and arrear</option>
              </select>
            </div>

            {rooms.length === 0 && (
              <p className="text-sm text-gray-400 italic mb-4">No rooms added yet. Add at least one room.</p>
            )}

            {rooms.length > 0 && (
              <div className="mb-4 space-y-2">
                {rooms.map((r, i) => (
                  <div key={r.name || i} className="flex items-center justify-between bg-gray-50 px-4 py-2 rounded-lg">
                    <span className="font-medium">{r.name}</span>
                    <div className="flex items-center gap-3">
                      {r.status === 'partially-used' && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">shared with another course</span>
                      )}
                      <span className="text-sm text-gray-500">Free seats: {r.capacity}</span>
                      <button onClick={() => removeRoom(i)} className="text-red-500 hover:text-red-700 text-sm font-medium">
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {availability && availability.rooms.some((r) => !r.available) && (
              <div className="mb-4 p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700">
                <p className="font-medium mb-1">Not available for this slot:</p>
                <ul className="list-disc ml-5">
                  {availability.rooms.filter((r) => !r.available).map((r) => (
                    <li key={r.roomNumber}>
                      {r.roomNumber} — {r.status === 'booked-external' ? `booked in the room booking module${r.booking?.purpose ? ` (${r.booking.purpose})` : ''}` : 'full'}
                    </li>
                  ))}
                </ul>
                {!availability.bookingModule.configured && (
                  <p className="text-xs text-slate-500 mt-2">Room booking module not connected — only rooms used by this portal are checked.</p>
                )}
              </div>
            )}

            {error && (
              <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-lg text-sm">{error}</div>
            )}

            <div className="flex flex-wrap gap-3 items-center">
              <button
                onClick={generatePlan}
                disabled={loading || !rooms.length}
                className="px-6 py-3 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-50"
              >
                {loading ? 'Generating...' : 'Generate Seating Plan'}
              </button>

              <button
                onClick={() => setRooms([])}
                className="px-4 py-3 text-gray-500 hover:text-gray-700"
              >
                Clear All
              </button>

              <button
                onClick={loadSavedRooms}
                disabled={loadingRooms}
                className="px-4 py-3 border border-gray-300 text-gray-600 rounded-lg hover:bg-gray-50"
              >
                {loadingRooms ? 'Loading...' : 'Load available rooms'}
              </button>
            </div>
          </div>
        )}

        {step === 'result' && (
          <>
            <div className="flex items-center justify-between mb-4 print:hidden">
              <div className="flex gap-4 text-sm text-gray-600">
                <span className="font-semibold">Total Students: {summary?.totalStudents}</span>
                {summary?.seated !== undefined && <span className="font-semibold">Seated: {summary.seated}</span>}
                <span className="font-semibold">Rooms Used: {summary?.roomsUsed}</span>
              </div>
              <div className="flex gap-3">
                <button onClick={downloadPdf} className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  Download PDF (with signatures)
                </button>
                <button onClick={() => setStep('configure')} className="px-4 py-2 border border-amber-300 text-amber-700 rounded-lg hover:bg-amber-50">
                  Regenerate
                </button>
                <button onClick={handlePrint} className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">
                  Print / PDF
                </button>
              </div>
            </div>

            {(warnings.length > 0 || unplaced.length > 0) && (
              <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800 print:hidden">
                {warnings.map((w) => <p key={w}>{w}</p>)}
                {unplaced.length > 0 && (
                  <p className="mt-1">Not seated: {unplaced.slice(0, 20).map((u) => u.regNo).join(', ')}{unplaced.length > 20 ? ' …' : ''}</p>
                )}
              </div>
            )}

            {/* Legend */}
            <div className="flex gap-4 mb-6 text-xs flex-wrap print:hidden">
              {Object.entries(CATEGORY_COLORS).map(([label, c]) => (
                <span key={label} className="flex items-center gap-1">
                  <span style={{ display: 'inline-block', width: 12, height: 12, backgroundColor: c.bg, border: `1px solid ${c.border}`, borderRadius: 2 }} />
                  {label}
                </span>
              ))}
            </div>

            <div ref={printRef}>
              {arrangements.map((room, i) => (
                <RoomPlan key={room.roomName || `room-${i}`} room={room} onOpenMap={slot ? openSeatMap : null} />
              ))}
            </div>
          </>
        )}

        <style>{`
          @media print {
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .max-w-5xl { max-width: 100% !important; padding: 0 !important; }
            .print\\:hidden { display: none !important; }
          }
        `}</style>
      </m.div>
    </div>
  );
};

export default SeatingPlan;