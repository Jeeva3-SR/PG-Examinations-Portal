import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';
import { SEAT_STATUSES } from '../constants';

export default function RoomDesignerPrintHeader() {
  const {
    room,
    calculatedCapacity,
    totalSeatCount,
    seatStatusCounts,
    gridRows,
    gridCols,
    activeVersionNumber,
    isViewingHistory,
  } = useRoomDesignerContext();

  const printedAt = new Date().toLocaleString();
  const statusBreakdown = SEAT_STATUSES.filter((status) => seatStatusCounts[status] > 0);

  return (
    <div className="hidden print:block mb-6 border-b-2 border-gray-400 pb-4">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Room Layout Plan</h1>
      <p className="text-sm text-gray-600 mb-4">PG Examinations Portal — Seating Layout Report</p>

      <div className="grid grid-cols-2 gap-x-10 gap-y-2 text-sm text-gray-900">
        <div><span className="font-semibold">Room Number:</span> {room.roomNumber}</div>
        <div><span className="font-semibold">Building:</span> {room.building || 'Main Block'}</div>
        <div><span className="font-semibold">Floor:</span> {room.floor}</div>
        <div><span className="font-semibold">Physical Capacity:</span> {room.capacity}</div>
        <div><span className="font-semibold">Available Seats (Layout):</span> {calculatedCapacity}</div>
        <div><span className="font-semibold">Total Seat Positions:</span> {totalSeatCount}</div>
        <div><span className="font-semibold">Grid Size:</span> {gridRows} rows × {gridCols} columns</div>
        <div>
          <span className="font-semibold">Layout Version:</span>{' '}
          {activeVersionNumber ? `v${activeVersionNumber}` : 'Current'}
          {isViewingHistory ? ' (Historical Preview)' : ''}
        </div>
        <div className="col-span-2">
          <span className="font-semibold">Printed On:</span> {printedAt}
        </div>
      </div>

      {statusBreakdown.length > 0 && (
        <div className="mt-4 pt-3 border-t border-gray-300">
          <p className="text-sm font-semibold text-gray-900 mb-1">Seat Status Breakdown</p>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-800">
            {statusBreakdown.map((status) => (
              <span key={status}>{status}: {seatStatusCounts[status]}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
