import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';
import { Lock, Unlock, Square, RectangleHorizontal, PenLine, Trash2, Minus, Plus, Grid3X3, Layers } from 'lucide-react';

export default function RoomDesignerLeftSidebar() {
  const d = useRoomDesignerContext();
  const {
    room, elements, gridRows, gridCols, rowLabels, colLabels, startRowLabel, startColLabel,
    mode, setMode, activeTool, setActiveTool, benchSeats, setBenchSeats, selectedCell, selectedRange,
    selectedElementIds, setSelectedElementIds, seatLock, setSeatLock, rowLabelOrder, colLabelOrder,
    isDragSelecting, zoom, contextMenu, clipboard, versions, customTemplates, activeVersionNumber,
    isViewingHistory, loading, error, success, showSetupModal, setShowSetupModal,
    showTemplateModal, setShowTemplateModal, templateName, setTemplateName,
    setupRows, setSetupRows, setupCols, setSetupCols, setupStartRow, setSetupStartRow,
    setupStartCol, setSetupStartCol, history, setHistory, historyIndex, setHistoryIndex,
    canvasRef, selectedElement, calculatedCapacity, hasCapacityWarning, getElementAt, getCellLabel,
    fetchCurrentLayout, handleUndo, handleRedo, handleCellClick, handleDragSelectionStart,
    handleDragSelectionMove, handleFillMouseDown, handleFillMouseMove, handleFillMouseUp,
    fillPreviewCells, isFillPreviewCell, isCellInDragSelection, handleDrawMouseDown,
    handleDrawMouseMove, handleDrawMouseUp, drawPreview, handleContextMenu, closeContextMenu,
    contextDeleteSeat, contextCopy, contextPaste, contextDuplicate, handlePropChange,
    handleDeleteElement, handleDeleteGroup, handleLockUnlockGroup, handleShiftGroup,
    handleCopyGroup, handleCutGroup, insertRow, deleteRowConfirm, insertColumn, deleteColumnConfirm,
    insertCellShiftRight, insertCellShiftDown, deleteCellShiftLeft, deleteCellShiftUp,
    toggleRowLabelOrder, toggleColLabelOrder, handleRowLabelEdit, handleColLabelEdit,
    applyPredefinedTemplate, applyCustomTemplate, handleSetupApply, handleSaveLayout,
    handleRestoreVersion, handleSaveAsTemplate, handlePreviewVersion, handleBackToCurrent,
    handleZoomIn, handleZoomOut, handleZoomReset, handleWheel, handlePrint,
    isFilling, fillOrigin, fillTarget, isDrawing, CELL_SIZE, LABEL_SIZE, setSelectedRange,
    setGridRows, setGridCols,
  } = d;

  return (
    <>
        {/* ═══════ LEFT SIDEBAR (edit mode only) ═══════ */}
        {mode === 'edit' && (
          <div className="w-56 shrink-0 flex flex-col gap-3 print:hidden" onClick={(e) => e.stopPropagation()}>
            {/* Seat Lock Toggle */}
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex items-center justify-between">
              <span className="text-xs font-bold text-gray-700">Seat Lock Mode</span>
              <button
                onClick={() => {
                  const nextLock = !seatLock;
                  setSeatLock(nextLock);
                  if (nextLock) {
                    setActiveTool('pointer');
                  }
                }}
                className={`p-1.5 rounded-lg border transition-colors ${
                  seatLock 
                    ? 'bg-red-50 border-red-200 text-red-600' 
                    : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'
                }`}
                title={seatLock ? 'Unlock layout edits' : 'Lock elements, only allow label updates'}
              >
                {seatLock ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              </button>
            </div>

            {/* Tool Palette */}
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Tools</h3>
              <div className="flex flex-col gap-1">
                {[
                  { id: 'seat', label: 'Chair / Seat', icon: Square, color: 'emerald' },
                  { id: 'bench', label: 'Bench', icon: RectangleHorizontal, color: 'teal' },
                  { id: 'wall', label: 'Wall (Drag)', icon: PenLine, color: 'gray' },
                  { id: 'partition', label: 'Partition (Drag)', icon: PenLine, color: 'orange' },
                  { id: 'eraser', label: 'Eraser', icon: Trash2, color: 'red' }
                ].map(tool => {
                  const Icon = tool.icon;
                  const isActive = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      disabled={seatLock}
                      onClick={() => {
                        if (activeTool === tool.id) {
                          setActiveTool('pointer');
                        } else {
                          setActiveTool(tool.id);
                        }
                      }}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all text-left ${
                        seatLock ? 'opacity-40 cursor-not-allowed' : ''
                      } ${
                        isActive
                          ? `bg-${tool.color}-600 text-white shadow-md`
                          : `text-gray-600 hover:bg-gray-50`
                      }`}
                      style={isActive ? {
                        backgroundColor: tool.color === 'blue' ? '#2563eb' :
                          tool.color === 'emerald' ? '#059669' :
                          tool.color === 'teal' ? '#0d9488' :
                          tool.color === 'gray' ? '#4b5563' :
                          tool.color === 'orange' ? '#ea580c' :
                          tool.color === 'red' ? '#dc2626' : '#2563eb',
                        color: 'white'
                      } : {}}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tool.label}
                    </button>
                  );
                })}
              </div>

              {/* Bench seats selector */}
              {activeTool === 'bench' && (
                <div className="mt-2 pt-2 border-t border-gray-100">
                  <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Seats Per Bench</label>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map(n => (
                      <button key={n} onClick={() => setBenchSeats(n)}
                        className={`flex-1 py-1.5 rounded text-xs font-bold transition-all ${
                          benchSeats === n ? 'bg-teal-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                      >{n}</button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Grid Setup */}
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Grid Settings</h3>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-500">Rows</span>
                  <div className="flex items-center gap-1">
                    <button onClick={() => setGridRows(r => Math.max(3, r - 1))} className="p-1 bg-gray-100 rounded hover:bg-gray-200"><Minus className="w-3 h-3" /></button>
                    <span className="w-8 text-center text-xs font-bold">{gridRows}</span>
                    <button onClick={() => setGridRows(r => Math.min(30, r + 1))} className="p-1 bg-gray-100 rounded hover:bg-gray-200"><Plus className="w-3 h-3" /></button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-500">Columns</span>
                  <div className="flex items-center gap-1">
                    <button onClick={() => setGridCols(c => Math.max(3, c - 1))} className="p-1 bg-gray-100 rounded hover:bg-gray-200"><Minus className="w-3 h-3" /></button>
                    <span className="w-8 text-center text-xs font-bold">{gridCols}</span>
                    <button onClick={() => setGridCols(c => Math.min(30, c + 1))} className="p-1 bg-gray-100 rounded hover:bg-gray-200"><Plus className="w-3 h-3" /></button>
                  </div>
                </div>
                <button onClick={() => {
                  setSetupRows(gridRows);
                  setSetupCols(gridCols);
                  setSetupStartRow(startRowLabel);
                  setSetupStartCol(startColLabel);
                  setShowSetupModal(true);
                }}
                  className="w-full py-1.5 text-xs font-semibold bg-gray-50 border border-gray-200 rounded-lg hover:bg-gray-100 text-gray-600 flex items-center justify-center gap-1">
                  <Grid3X3 className="w-3 h-3" /> Configure Labels
                </button>
                <div className="flex gap-1.5 border-t border-gray-100 pt-2">
                  <button
                    onClick={toggleRowLabelOrder}
                    className="flex-1 py-1.5 text-[10px] font-bold bg-gray-50 border border-gray-200 rounded-lg hover:bg-gray-100 text-gray-600 text-center"
                    title="Reverse row label order (A-Z vs Z-A)"
                  >
                    Row: {rowLabelOrder === 'asc' ? 'A-Z' : 'Z-A'}
                  </button>
                  <button
                    onClick={toggleColLabelOrder}
                    className="flex-1 py-1.5 text-[10px] font-bold bg-gray-50 border border-gray-200 rounded-lg hover:bg-gray-100 text-gray-600 text-center"
                    title="Reverse column label order (1-N vs N-1)"
                  >
                    Col: {colLabelOrder === 'asc' ? '1-N' : 'N-1'}
                  </button>
                </div>
              </div>
            </div>

            {/* Templates */}
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Templates</h3>
              <div className="grid grid-cols-2 gap-1 text-xs">
                {['Blank', 'Classroom', 'Lab', 'Bench Layout'].map(t => (
                  <button key={t} onClick={() => applyPredefinedTemplate(t)}
                    className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded hover:bg-gray-100 text-gray-600 font-medium truncate">
                    {t}
                  </button>
                ))}
              </div>

              {customTemplates.length > 0 && (
                <>
                  <div className="border-t border-gray-100 my-2" />
                  <div className="text-[10px] font-bold text-gray-400 uppercase mb-1">Custom</div>
                  <div className="flex flex-col gap-1 max-h-24 overflow-y-auto">
                    {customTemplates.map(t => (
                      <button key={t._id} onClick={() => applyCustomTemplate(t)}
                        className="text-left px-2 py-1 text-xs border border-gray-100 hover:bg-blue-50 rounded font-medium text-gray-600 truncate">
                        {t.name}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="border-t border-gray-100 my-2" />
              <button onClick={() => setShowTemplateModal(true)}
                className="w-full py-1.5 text-xs font-semibold bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 text-blue-700 flex items-center justify-center gap-1">
                <Layers className="w-3 h-3" /> Save as Template
              </button>
            </div>
          </div>
        )}

    </>
  );
}
