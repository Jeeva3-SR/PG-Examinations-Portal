const fs = require('fs');
const path = require('path');

const srcPath = path.join(__dirname, '..', 'RoomDesigner.jsx');
const lines = fs.readFileSync(srcPath, 'utf8').split(/\r?\n/);

const hookStart = lines.findIndex((l) => l.startsWith('const RoomDesigner ='));
const renderMarker = lines.findIndex((l) => l.includes('/*  RENDER'));
const renderStart = lines.findIndex((l, i) => i > renderMarker && l.trim() === 'return (');

if (hookStart < 0 || renderMarker < 0 || renderStart < 0) {
  console.error('Could not find split points', { hookStart, renderMarker, renderStart });
  process.exit(1);
}

const renderEnd = lines.findIndex((l, i) => i > renderStart && l.trim() === ');');
if (renderEnd < 0) {
  console.error('Could not find render end');
  process.exit(1);
}

const innerLines = lines.slice(hookStart + 1, renderStart);

const RETURN_KEYS = [
  'room',
  'elements', 'setElements',
  'gridRows', 'setGridRows',
  'gridCols', 'setGridCols',
  'rowLabels', 'setRowLabels',
  'colLabels', 'setColLabels',
  'startRowLabel', 'setStartRowLabel',
  'startColLabel', 'setStartColLabel',
  'mode', 'setMode',
  'activeTool', 'setActiveTool',
  'benchSeats', 'setBenchSeats',
  'selectedCell', 'setSelectedCell',
  'selectedRange', 'setSelectedRange',
  'selectedElementIds', 'setSelectedElementIds',
  'seatLock', 'setSeatLock',
  'rowLabelOrder', 'setRowLabelOrder',
  'colLabelOrder', 'setColLabelOrder',
  'isDragSelecting',
  'zoom', 'setZoom',
  'contextMenu', 'setContextMenu',
  'clipboard', 'setClipboard',
  'versions', 'setVersions',
  'customTemplates', 'setCustomTemplates',
  'activeVersionNumber', 'setActiveVersionNumber',
  'isViewingHistory', 'setIsViewingHistory',
  'loading', 'setLoading',
  'error', 'setError',
  'success', 'setSuccess',
  'showSetupModal', 'setShowSetupModal',
  'showTemplateModal', 'setShowTemplateModal',
  'templateName', 'setTemplateName',
  'setupRows', 'setSetupRows',
  'setupCols', 'setSetupCols',
  'setupStartRow', 'setSetupStartRow',
  'setupStartCol', 'setSetupStartCol',
  'history', 'setHistory',
  'historyIndex', 'setHistoryIndex',
  'canvasRef',
  'selectedElement',
  'calculatedCapacity',
  'hasCapacityWarning',
  'getElementAt',
  'getCellLabel',
  'fetchCurrentLayout',
  'updateElementsState',
  'handleUndo',
  'handleRedo',
  'handleCellClick',
  'handleDragSelectionStart',
  'handleDragSelectionMove',
  'handleDragSelectionEnd',
  'isCellInDragSelection',
  'handleFillMouseDown',
  'handleFillMouseMove',
  'handleFillMouseUp',
  'fillPreviewCells',
  'isFillPreviewCell',
  'handleDrawMouseDown',
  'handleDrawMouseMove',
  'handleDrawMouseUp',
  'drawPreview',
  'handleContextMenu',
  'closeContextMenu',
  'contextDeleteSeat',
  'contextCopy',
  'contextPaste',
  'contextDuplicate',
  'handlePropChange',
  'handleDeleteElement',
  'handleDeleteGroup',
  'handleLockUnlockGroup',
  'handleShiftGroup',
  'handleCopyGroup',
  'handleCutGroup',
  'handlePasteGroup',
  'insertRow',
  'deleteRowConfirm',
  'insertColumn',
  'deleteColumnConfirm',
  'insertCellShiftRight',
  'insertCellShiftDown',
  'deleteCellShiftLeft',
  'deleteCellShiftUp',
  'toggleRowLabelOrder',
  'toggleColLabelOrder',
  'handleRowLabelEdit',
  'handleColLabelEdit',
  'applyPredefinedTemplate',
  'applyCustomTemplate',
  'handleSetupApply',
  'handleSaveLayout',
  'handleRestoreVersion',
  'handleSaveAsTemplate',
  'handlePreviewVersion',
  'handleBackToCurrent',
  'handleZoomIn',
  'handleZoomOut',
  'handleZoomReset',
  'handleWheel',
  'handlePrint',
  'isFilling',
  'fillOrigin',
  'fillTarget',
  'isDrawing',
  'CELL_SIZE',
  'LABEL_SIZE',
];

const hookHeader = `import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import api from '../../lib/api';
import { generateLabels, fillSeries, uid } from './utils';

export function useRoomDesigner(room, onRoomUpdate) {
`;

const hookFooter = `
  return {
    ${RETURN_KEYS.join(',\n    ')},
  };
}
`;

fs.writeFileSync(
  path.join(__dirname, 'useRoomDesigner.js'),
  hookHeader + innerLines.join('\n') + hookFooter
);

const renderBody = lines.slice(renderStart, renderEnd + 1).join('\n');

const layoutHeader = `import React from 'react';
import {
  Save,
  Printer,
  Plus,
  Minus,
  Trash2,
  Undo2,
  Redo2,
  Lock,
  Unlock,
  Check,
  X,
  AlertTriangle,
  Info,
  Layers,
  ZoomIn,
  ZoomOut,
  Grid3X3,
  Copy,
  Clipboard,
  PenLine,
  Square,
  RectangleHorizontal
} from 'lucide-react';
import { STATUS_STYLES, SEAT_STATUSES } from './constants';
import { fillSeries } from './utils';
import { useRoomDesignerContext } from './RoomDesignerContext';

export default function RoomDesignerLayout() {
  const {
    ${RETURN_KEYS.join(',\n    ')},
  } = useRoomDesignerContext();

  ${renderBody}
}
`;

fs.writeFileSync(path.join(__dirname, 'RoomDesignerLayout.jsx'), layoutHeader);

const indexContent = `import { useRoomDesigner } from './useRoomDesigner';
import { RoomDesignerContext } from './RoomDesignerContext';
import RoomDesignerLayout from './RoomDesignerLayout';

export default function RoomDesigner({ room, onRoomUpdate }) {
  const designer = useRoomDesigner(room, onRoomUpdate);

  return (
    <RoomDesignerContext.Provider value={designer}>
      <RoomDesignerLayout />
    </RoomDesignerContext.Provider>
  );
}
`;

fs.writeFileSync(path.join(__dirname, 'index.jsx'), indexContent);

console.log('Generated useRoomDesigner.js:', innerLines.length, 'logic lines');
console.log('Generated RoomDesignerLayout.jsx:', renderBody.split('\n').length, 'render lines');
console.log('Generated index.jsx');
