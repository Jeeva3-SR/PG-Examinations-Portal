import { memo } from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';
import { Lock, Unlock, Copy, Trash2, Minus, Plus } from 'lucide-react';
import { SEAT_STATUSES } from '../constants';

function RoomDesignerRightSidebar() {
  const d = useRoomDesignerContext();
  const {
    mode, viewerMode, selectedElement, selectedSeatStudent,
    selectedElementIds, handleLockUnlockGroup, handleShiftGroup,
    handleCopyGroup, handleCutGroup, handleDeleteGroup, handleDeleteElement,
    handlePropChange, gridCols, gridRows,
    versions, activeVersionNumber, handlePreviewVersion, handleRestoreVersion,
  } = d;

  return (
    <>
        {/* ═══════ RIGHT SIDEBAR ═══════ */}
        <div className="w-60 shrink-0 flex flex-col gap-3 print:hidden" onClick={(e) => e.stopPropagation()}>

          {mode === 'view' && viewerMode === 'layout' && selectedElement && (
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Element Info</h3>
              <div className="space-y-2 text-xs text-gray-700">
                <div><span className="font-semibold">Type:</span> {selectedElement.type}</div>
                <div><span className="font-semibold">Label:</span> {selectedElement.label}</div>
                {(selectedElement.type === 'Seat' || selectedElement.type === 'Bench') && (
                  <div><span className="font-semibold">Status:</span> {selectedElement.status}</div>
                )}
                <div><span className="font-semibold">Position:</span> Col {selectedElement.x}, Row {selectedElement.y}</div>
                {selectedElement.type !== 'Seat' && selectedElement.type !== 'Bench' && (
                  <div><span className="font-semibold">Size:</span> {selectedElement.width} × {selectedElement.height}</div>
                )}
                {selectedElement.type === 'Bench' && selectedElement.benchId && (
                  <div><span className="font-semibold">Bench seats:</span> {selectedElement.seatsPerBench}</div>
                )}
                <div><span className="font-semibold">Locked:</span> {selectedElement.locked ? 'Yes' : 'No'}</div>
              </div>
            </div>
          )}

          {mode === 'view' && viewerMode === 'allocated-students' && (
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Selected Seat</h3>
              {selectedSeatStudent ? (
                <div className="space-y-2 text-xs text-slate-600">
                  <div className="rounded-lg border border-indigo-100 bg-indigo-50 p-2">
                    <div className="font-bold text-indigo-700">{selectedSeatStudent.regNo}</div>
                    <div>{selectedSeatStudent.studentName || selectedSeatStudent.name}</div>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    <div><span className="font-semibold">Seat:</span> {selectedSeatStudent.seatNo}</div>
                    <div><span className="font-semibold">Category:</span> {selectedSeatStudent.category || 'N/A'}</div>
                    {selectedSeatStudent.courseCode && <div><span className="font-semibold">Course:</span> {selectedSeatStudent.courseCode}</div>}
                    {selectedSeatStudent.specialization && <div><span className="font-semibold">Specialization:</span> {selectedSeatStudent.specialization}</div>}
                  </div>
                </div>
              ) : (
                <p className="text-gray-400 text-center italic text-xs py-4">Click a seat to inspect the allocated student.</p>
              )}
            </div>
          )}

          {/* Properties Panel */}
          {mode === 'edit' && (
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Properties</h3>
              {selectedElementIds.length > 1 ? (
                <div className="space-y-3 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-extrabold text-blue-700 uppercase">Multi-Selection ({selectedElementIds.length})</span>
                  </div>
                  <div className="border-t border-gray-100 my-1" />
                  <div className="flex flex-col gap-2">
                    <button
                      onClick={() => handleLockUnlockGroup(true)}
                      className="w-full py-1.5 bg-gray-50 border border-gray-200 hover:bg-gray-100 text-gray-700 rounded-lg font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-gray-500" /> Lock Selected
                    </button>
                    <button
                      onClick={() => handleLockUnlockGroup(false)}
                      className="w-full py-1.5 bg-gray-50 border border-gray-200 hover:bg-gray-100 text-gray-700 rounded-lg font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Unlock className="w-3.5 h-3.5 text-gray-500" /> Unlock Selected
                    </button>
                    
                    <div className="border-t border-gray-100 my-1" />
                    
                    <div>
                      <span className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Shift Group</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button onClick={() => handleShiftGroup(0, -1)} className="py-1 bg-gray-50 hover:bg-gray-100 rounded text-xs font-semibold border border-gray-200">Up</button>
                        <button onClick={() => handleShiftGroup(0, 1)} className="py-1 bg-gray-50 hover:bg-gray-100 rounded text-xs font-semibold border border-gray-200">Down</button>
                        <button onClick={() => handleShiftGroup(-1, 0)} className="py-1 bg-gray-50 hover:bg-gray-100 rounded text-xs font-semibold border border-gray-200">Left</button>
                        <button onClick={() => handleShiftGroup(1, 0)} className="py-1 bg-gray-50 hover:bg-gray-100 rounded text-xs font-semibold border border-gray-200">Right</button>
                      </div>
                    </div>
                    
                    <div className="border-t border-gray-100 my-1" />
                    
                    <div className="flex gap-2">
                      <button onClick={handleCopyGroup} className="flex-1 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-semibold border border-blue-200 flex items-center justify-center gap-1">
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </button>
                      <button onClick={handleCutGroup} className="flex-1 py-1.5 bg-gray-50 hover:bg-gray-100 text-gray-700 rounded-lg font-semibold border border-gray-200 flex items-center justify-center gap-1">
                        Cut
                      </button>
                    </div>
                    
                    <button
                      onClick={handleDeleteGroup}
                      className="w-full py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-semibold flex items-center justify-center gap-1.5 border border-red-200"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-red-600" /> Delete Group
                    </button>
                  </div>
                </div>
              ) : selectedElement ? (
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-extrabold text-blue-700 uppercase">{selectedElement.type}</span>
                    <button
                      onClick={() => handlePropChange(selectedElement.id, 'locked', !selectedElement.locked)}
                      className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-semibold ${
                        selectedElement.locked
                          ? 'bg-red-50 border-red-200 text-red-600'
                          : 'bg-gray-50 border-gray-200 text-gray-500'
                      }`}
                    >
                      {selectedElement.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {selectedElement.locked ? 'Locked' : 'Unlocked'}
                    </button>
                  </div>

                  <div className="border-t border-gray-100 my-1" />

                  <fieldset disabled={selectedElement.locked} className="space-y-2 disabled:opacity-50">
                    {/* Label */}
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Label</label>
                      <input type="text" value={selectedElement.label}
                        onChange={(e) => handlePropChange(selectedElement.id, 'label', e.target.value)}
                        className="w-full px-2 py-1 border border-gray-200 rounded text-xs focus:ring-1 focus:ring-blue-400 outline-none" />
                    </div>

                    {/* Status (seats/benches only) */}
                    {(selectedElement.type === 'Seat' || selectedElement.type === 'Bench') && (
                      <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Status</label>
                        <select value={selectedElement.status}
                          onChange={(e) => handlePropChange(selectedElement.id, 'status', e.target.value)}
                          className="w-full px-2 py-1 border border-gray-200 rounded text-xs focus:ring-1 focus:ring-blue-400 outline-none">
                          {SEAT_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                    )}

                    {/* Position */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Column</label>
                        <div className="flex items-center gap-1">
                          <button onClick={() => handlePropChange(selectedElement.id, 'x', Math.max(0, selectedElement.x - 1))}
                            className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Minus className="w-3 h-3" /></button>
                          <span className="flex-1 text-center font-bold">{selectedElement.x}</span>
                          <button onClick={() => handlePropChange(selectedElement.id, 'x', Math.min(gridCols - selectedElement.width, selectedElement.x + 1))}
                            className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Plus className="w-3 h-3" /></button>
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Row</label>
                        <div className="flex items-center gap-1">
                          <button onClick={() => handlePropChange(selectedElement.id, 'y', Math.max(0, selectedElement.y - 1))}
                            className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Minus className="w-3 h-3" /></button>
                          <span className="flex-1 text-center font-bold">{selectedElement.y}</span>
                          <button onClick={() => handlePropChange(selectedElement.id, 'y', Math.min(gridRows - selectedElement.height, selectedElement.y + 1))}
                            className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Plus className="w-3 h-3" /></button>
                        </div>
                      </div>
                    </div>

                    {/* Size (non-seats) */}
                    {selectedElement.type !== 'Seat' && selectedElement.type !== 'Bench' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Width</label>
                          <div className="flex items-center gap-1">
                            <button onClick={() => handlePropChange(selectedElement.id, 'width', Math.max(1, selectedElement.width - 1))}
                              className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Minus className="w-3 h-3" /></button>
                            <span className="flex-1 text-center font-bold">{selectedElement.width}</span>
                            <button onClick={() => handlePropChange(selectedElement.id, 'width', Math.min(gridCols - selectedElement.x, selectedElement.width + 1))}
                              className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Plus className="w-3 h-3" /></button>
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-gray-400 uppercase block mb-0.5">Height</label>
                          <div className="flex items-center gap-1">
                            <button onClick={() => handlePropChange(selectedElement.id, 'height', Math.max(1, selectedElement.height - 1))}
                              className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Minus className="w-3 h-3" /></button>
                            <span className="flex-1 text-center font-bold">{selectedElement.height}</span>
                            <button onClick={() => handlePropChange(selectedElement.id, 'height', Math.min(gridRows - selectedElement.y, selectedElement.height + 1))}
                              className="p-0.5 bg-gray-100 rounded hover:bg-gray-200"><Plus className="w-3 h-3" /></button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Bench info */}
                    {selectedElement.type === 'Bench' && selectedElement.benchId && (
                      <div className="bg-teal-50 border border-teal-200 rounded p-2 text-teal-800">
                        <div className="font-bold text-[10px] uppercase">Bench Info</div>
                        <div>Seats: {selectedElement.seatsPerBench}</div>
                      </div>
                    )}
                  </fieldset>

                  <div className="border-t border-gray-100 my-1" />
                  <button onClick={() => handleDeleteElement(selectedElement.id)}
                    className="w-full py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-semibold flex items-center justify-center gap-1 border border-red-200">
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                </div>
              ) : (
                <p className="text-gray-400 text-center italic text-xs py-4">Click an element to view its properties.</p>
              )}
            </div>
          )}

          {/* Version History */}
          {mode === 'view' && (
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex-1 flex flex-col min-h-[300px]">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Version History</h3>
              {versions.length === 0 ? (
                <p className="text-gray-400 text-center italic text-xs py-6 flex-1 flex items-center justify-center">No versions found. Click "Edit Layout" to start.</p>
              ) : (
                <div className="flex-1 overflow-y-auto space-y-2 max-h-[450px] pr-1">
                  {versions.map(ver => {
                    const isActive = ver.version === activeVersionNumber;
                    return (
                      <div key={ver._id}
                        className={`p-2.5 rounded-lg border text-xs flex flex-col gap-1.5 transition-all ${
                          isActive ? 'border-blue-200 bg-blue-50/40' : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-gray-800">v{ver.version}</span>
                          {isActive && (
                            <span className="px-2 py-0.5 bg-blue-600 text-white rounded-full font-bold text-[9px] uppercase">Active</span>
                          )}
                        </div>
                        <div className="text-gray-400 leading-tight">
                          <p>Seats: <span className="font-bold text-gray-600">{ver.calculatedCapacity || 0}</span></p>
                          <p>{new Date(ver.createdAt).toLocaleString()}</p>
                          {ver.modifiedBy && (
                            <p className="mt-1 text-[10px] text-gray-500">
                              Modified by: <span className="font-semibold text-gray-600">{ver.modifiedBy}</span> {ver.modifiedByUserId ? `(${ver.modifiedByUserId})` : ''}
                            </p>
                          )}
                        </div>
                        <div className="flex gap-1.5 mt-0.5">
                          <button onClick={() => handlePreviewVersion(ver)}
                            className="flex-1 py-1 border border-gray-200 hover:bg-gray-50 text-gray-500 rounded font-semibold text-center">
                            View
                          </button>
                          {!isActive && (
                            <button onClick={() => handleRestoreVersion(ver.version)}
                              className="flex-1 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded font-semibold text-center">
                              Restore
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

    </>
  );
}

export default memo(RoomDesignerRightSidebar);
