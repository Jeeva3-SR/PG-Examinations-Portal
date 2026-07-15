import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';
import { Save, Printer, Undo2, Redo2, AlertTriangle } from 'lucide-react';

export default function RoomDesignerToolbar() {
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
      {/* ─── TOOLBAR ─── */}
      <div className="bg-white border border-gray-200 rounded-xl px-5 py-3 flex items-center justify-between flex-wrap gap-3 shadow-sm print:hidden" onClick={(e) => e.stopPropagation()}>
        {/* Left: Capacity info */}
        <div className="flex items-center gap-5">
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Room</div>
            <div className="text-lg font-bold text-gray-800">{room.roomNumber}</div>
          </div>
          <div className="w-px h-8 bg-gray-200" />
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Capacity</div>
            <div className="text-lg font-extrabold text-emerald-700 flex items-center gap-2">
              {calculatedCapacity}
              {calculatedCapacity !== room.capacity && (
                <span className="text-xs font-normal text-gray-400">/ {room.capacity} physical</span>
              )}
            </div>
          </div>
          {hasCapacityWarning && (
            <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 text-amber-700 px-3 py-1.5 rounded-lg text-xs font-medium">
              <AlertTriangle className="w-3.5 h-3.5" />
              Exceeds physical capacity
            </div>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          {mode === 'view' ? (
            <>
              <button
                onClick={() => {
                  setMode('edit');
                  setHistory([elements]);
                  setHistoryIndex(0);
                }}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold transition-colors shadow-sm"
              >
                Edit Layout
              </button>
              <button onClick={handlePrint} className="p-2 border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-500" title="Print">
                <Printer className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button onClick={handleUndo} disabled={historyIndex <= 0}
                className="p-2 bg-gray-100 rounded-lg hover:bg-gray-200 text-gray-600 disabled:opacity-30" title="Undo (Ctrl+Z)">
                <Undo2 className="w-4 h-4" />
              </button>
              <button onClick={handleRedo} disabled={historyIndex >= history.length - 1}
                className="p-2 bg-gray-100 rounded-lg hover:bg-gray-200 text-gray-600 disabled:opacity-30" title="Redo (Ctrl+Y)">
                <Redo2 className="w-4 h-4" />
              </button>
              <div className="w-px h-6 bg-gray-200" />
              <button onClick={handleSaveLayout} disabled={loading}
                className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-semibold transition-colors shadow-sm disabled:opacity-50 flex items-center gap-1.5">
                <Save className="w-4 h-4" />
                {loading ? 'Saving...' : 'Save'}
              </button>
              <button onClick={() => { setMode('view'); fetchCurrentLayout(); setSelectedElementIds([]); }}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm font-medium">
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

    </>
  );
}
