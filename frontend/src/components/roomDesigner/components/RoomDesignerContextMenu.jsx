import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';
import { Plus, Trash2, Copy, Clipboard } from 'lucide-react';

export default function RoomDesignerContextMenu() {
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
      {/* ═══════ CONTEXT MENU ═══════ */}
      {contextMenu && (
        <div
          className="fixed z-[999] bg-white border border-gray-200 rounded-xl shadow-xl py-1 min-w-[200px] max-h-[85vh] overflow-y-auto"
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button onClick={() => { insertCellShiftRight(contextMenu.col, contextMenu.row); closeContextMenu(); }} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Plus className="w-3.5 h-3.5 text-emerald-600" /> Insert Seat (Shift Right)
          </button>
          <button onClick={() => { insertCellShiftDown(contextMenu.col, contextMenu.row); closeContextMenu(); }} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Plus className="w-3.5 h-3.5 text-emerald-600" /> Insert Seat (Shift Down)
          </button>
          <button onClick={() => { deleteCellShiftLeft(contextMenu.col, contextMenu.row); closeContextMenu(); }} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-red-600 font-medium flex items-center gap-2">
            <Trash2 className="w-3.5 h-3.5 text-red-500" /> Delete Cell (Shift Left)
          </button>
          <button onClick={() => { deleteCellShiftUp(contextMenu.col, contextMenu.row); closeContextMenu(); }} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-red-600 font-medium flex items-center gap-2">
            <Trash2 className="w-3.5 h-3.5 text-red-500" /> Delete Cell (Shift Up)
          </button>
          <button onClick={contextDeleteSeat} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Trash2 className="w-3.5 h-3.5 text-gray-400" /> Clear Cell (No Shift)
          </button>

          <div className="border-t border-gray-100 my-0.5" />
          <div className="px-4 py-1 text-[10px] font-bold text-gray-400 uppercase">Row & Column</div>
          <button onClick={() => { insertRow(contextMenu.row); closeContextMenu(); }} className="w-full text-left px-4 py-1.5 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-1">
            Insert Row Here
          </button>
          <button onClick={() => { deleteRowConfirm(contextMenu.row); closeContextMenu(); }} className="w-full text-left px-4 py-1.5 text-xs hover:bg-blue-50 text-red-600 font-medium flex items-center gap-1">
            Delete Row
          </button>
          <button onClick={() => { insertColumn(contextMenu.col); closeContextMenu(); }} className="w-full text-left px-4 py-1.5 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-1">
            Insert Column Here
          </button>
          <button onClick={() => { deleteColumnConfirm(contextMenu.col); closeContextMenu(); }} className="w-full text-left px-4 py-1.5 text-xs hover:bg-blue-50 text-red-600 font-medium flex items-center gap-1">
            Delete Column
          </button>

          <div className="border-t border-gray-100 my-0.5" />
          <button onClick={contextCopy} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Copy className="w-3.5 h-3.5 text-blue-500" /> Copy
          </button>
          <button onClick={contextPaste} disabled={!clipboard}
            className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2 disabled:opacity-30">
            <Clipboard className="w-3.5 h-3.5 text-blue-500" /> Paste
          </button>
          <button onClick={contextDuplicate} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Copy className="w-3.5 h-3.5 text-gray-500" /> Duplicate
          </button>
        </div>
      )}

    </>
  );
}
