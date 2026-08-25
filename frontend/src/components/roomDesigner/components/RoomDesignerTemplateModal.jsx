import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';

export default function RoomDesignerTemplateModal() {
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
      {/* ═══════ SAVE TEMPLATE MODAL ═══════ */}
      {showTemplateModal && (
        <div className="fixed inset-0 bg-black/40 z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-800 mb-1">Save Custom Template</h3>
            <p className="text-xs text-gray-500 mb-4">Name your layout template for reuse in other rooms.</p>
            <input type="text" value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="e.g. Standard Lab Layout"
              className="w-full px-4 py-2 border border-gray-200 rounded-lg text-sm mb-4 focus:ring-2 focus:ring-blue-400 outline-none" />
            <div className="flex justify-end gap-2">
              <button onClick={handleSaveAsTemplate} disabled={loading || !templateName.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                {loading ? 'Saving...' : 'Save'}
              </button>
              <button onClick={() => { setShowTemplateModal(false); setTemplateName(''); }}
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
