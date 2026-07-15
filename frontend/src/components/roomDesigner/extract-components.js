const fs = require('fs');
const path = require('path');

const srcPath = path.join(__dirname, 'RoomDesignerLayout.jsx');
const src = fs.readFileSync(srcPath, 'utf8').split(/\r?\n/);

const IMPORTS = {
  RoomDesignerToolbar: `import { Save, Printer, Undo2, Redo2, AlertTriangle } from 'lucide-react';`,
  RoomDesignerHistoryBar: `import { Info } from 'lucide-react';`,
  RoomDesignerFeedback: `import { X, Check } from 'lucide-react';`,
  RoomDesignerLeftSidebar: `import { Lock, Unlock, Square, RectangleHorizontal, PenLine, Trash2, Minus, Plus, Grid3X3, Layers } from 'lucide-react';`,
  RoomDesignerCanvas: `import { Lock, ZoomIn, ZoomOut } from 'lucide-react';
import { STATUS_STYLES, SEAT_STATUSES } from '../constants';
import { fillSeries } from '../utils';`,
  RoomDesignerRightSidebar: `import { Lock, Unlock, Copy, Trash2, Minus, Plus } from 'lucide-react';
import { SEAT_STATUSES } from '../constants';`,
  RoomDesignerContextMenu: `import { Plus, Trash2, Copy, Clipboard } from 'lucide-react';`,
  RoomDesignerSetupModal: '',
  RoomDesignerTemplateModal: '',
};

const sections = [
  { name: 'RoomDesignerToolbar', start: '{/* ─── TOOLBAR ─── */}', end: '{/* ─── HISTORY PREVIEW BAR ─── */}' },
  { name: 'RoomDesignerHistoryBar', start: '{/* ─── HISTORY PREVIEW BAR ─── */}', end: '{/* ─── FEEDBACK ─── */}' },
  { name: 'RoomDesignerFeedback', start: '{/* ─── FEEDBACK ─── */}', end: '{/* ─── MAIN LAYOUT: Sidebar + Canvas + Properties ─── */}' },
  { name: 'RoomDesignerLeftSidebar', start: '{/* ═══════ LEFT SIDEBAR (edit mode only) ═══════ */}', end: '{/* ═══════ CANVAS CENTER ═══════ */}' },
  { name: 'RoomDesignerCanvas', start: '{/* ═══════ CANVAS CENTER ═══════ */}', end: '{/* ═══════ RIGHT SIDEBAR ═══════ */}' },
  { name: 'RoomDesignerRightSidebar', start: '{/* ═══════ RIGHT SIDEBAR ═══════ */}', end: '{/* ═══════ CONTEXT MENU ═══════ */}' },
  { name: 'RoomDesignerContextMenu', start: '{/* ═══════ CONTEXT MENU ═══════ */}', end: '{/* ═══════ SETUP MODAL ═══════ */}' },
  { name: 'RoomDesignerSetupModal', start: '{/* ═══════ SETUP MODAL ═══════ */}', end: '{/* ═══════ SAVE TEMPLATE MODAL ═══════ */}' },
  { name: 'RoomDesignerTemplateModal', start: '{/* ═══════ SAVE TEMPLATE MODAL ═══════ */}', end: '{/* ═══════ PRINT STYLES ═══════ */}' },
];

const findLine = (needle) => src.findIndex((l) => l.includes(needle));

const destructuring = `  const d = useRoomDesignerContext();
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
    setSeatLock, setGridRows, setGridCols, setShowSetupModal, setShowTemplateModal, setTemplateName,
    setBenchSeats, setSetupRows, setSetupCols, setSetupStartRow, setSetupStartCol,
  } = d;`;

const outDir = path.join(__dirname, 'components');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);

for (const sec of sections) {
  const startIdx = findLine(sec.start);
  const endIdx = findLine(sec.end);
  if (startIdx < 0 || endIdx < 0) {
    console.error('Failed', sec.name, startIdx, endIdx);
    continue;
  }
  const body = src.slice(startIdx, endIdx).join('\n');
  const extraImports = IMPORTS[sec.name] ? `\n${IMPORTS[sec.name]}` : '';
  const content = `import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';${extraImports}

export default function ${sec.name}() {
${destructuring}

  return (
    <>
${body}
    </>
  );
}
`;
  fs.writeFileSync(path.join(outDir, `${sec.name}.jsx`), content);
  console.log('Wrote', sec.name, body.split('\n').length, 'lines');
}

console.log('Done');
