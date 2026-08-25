import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';

export default function RoomDesignerSetupModal() {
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
      {/* ═══════ SETUP MODAL ═══════ */}
      {showSetupModal && (
        <div className="fixed inset-0 bg-black/40 z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-800 mb-1">Configure Grid Labels</h3>
            <p className="text-xs text-gray-500 mb-4">Set up row and column labels with auto-fill series.</p>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-gray-500 block mb-1">Number of Rows</label>
                <input type="number" min="3" max="30" value={setupRows}
                  onChange={(e) => setSetupRows(Math.max(3, Math.min(30, parseInt(e.target.value) || 3)))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-400 outline-none" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 block mb-1">Number of Columns</label>
                <input type="number" min="3" max="30" value={setupCols}
                  onChange={(e) => setSetupCols(Math.max(3, Math.min(30, parseInt(e.target.value) || 3)))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-400 outline-none" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 block mb-1">Starting Row Label</label>
                <input type="text" value={setupStartRow}
                  onChange={(e) => setSetupStartRow(e.target.value)}
                  placeholder="A, Front-1, Block-A"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-400 outline-none" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 block mb-1">Starting Column Label</label>
                <input type="text" value={setupStartCol}
                  onChange={(e) => setSetupStartCol(e.target.value)}
                  placeholder="1, Seat-1"
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-400 outline-none" />
              </div>
            </div>

            <div className="mt-3 bg-gray-50 rounded-lg p-3 text-xs text-gray-500">
              <span className="font-bold block mb-1">Fill Series Examples:</span>
              <span>A → A, B, C, D … | Front-1 → Front-1, Front-2, Front-3 … | Block-A → Block-A, Block-B …</span>
            </div>

            <div className="flex justify-end gap-2 mt-4">
              <button onClick={handleSetupApply}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700">
                Apply
              </button>
              <button onClick={() => setShowSetupModal(false)}
                className="px-4 py-2 bg-gray-100 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-200">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
