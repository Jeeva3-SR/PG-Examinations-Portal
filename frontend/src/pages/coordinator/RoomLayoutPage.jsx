import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import RoomDesigner from '../../components/RoomDesigner';
import { ArrowLeft, Building2 } from 'lucide-react';

const RoomLayoutPage = () => {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchRoomDetails();
  }, [roomId]);

  const fetchRoomDetails = async () => {
    try {
      setLoading(true);
      const res = await api.get(`/api/rooms/${roomId}`);
      setRoom(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.message || 'Failed to load room details');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header navigation bar */}
        <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200 room-layout-page-header print:hidden">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/faculty/coordinator/rooms')}
              className="p-2 hover:bg-slate-200 rounded-lg transition-colors text-gray-600 flex items-center justify-center"
              title="Back to Room List"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-indigo-600" />
                <h1 className="text-2xl font-bold text-slate-800">
                  Room Layout Planning
                </h1>
              </div>
              {room && (
                <p className="text-sm text-slate-500 mt-0.5">
                  {room.building || 'Main Block'} &bull; {room.floor} Floor &bull; {room.roomNumber} (Phys. Capacity: {room.capacity})
                </p>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-500">
            <div className="w-10 h-10 border-4 border-slate-200 border-t-indigo-600 rounded-full animate-spin mb-4" />
            <p className="font-medium">Loading room layout and configuration...</p>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl shadow-sm max-w-xl mx-auto my-10">
            <h3 className="font-bold text-lg mb-1">Error Loading Page</h3>
            <p className="text-sm">{error}</p>
            <button
              onClick={() => navigate('/faculty/coordinator/rooms')}
              className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 text-sm font-medium transition-colors"
            >
              Back to Room List
            </button>
          </div>
        ) : (
          <RoomDesigner room={room} onRoomUpdate={fetchRoomDetails} />
        )}
      </div>
    </div>
  );
};

export default RoomLayoutPage;
