import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import api from '../lib/api';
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
  Merge,
  Split,
  MousePointer2,
  PenLine,
  Square,
  RectangleHorizontal
} from 'lucide-react';

/* ─── Helper: generate sequential labels ─── */
const generateLabels = (start, count) => {
  const labels = [];
  if (!start || count <= 0) return labels;

  const isNumeric = /^\d+$/.test(start);
  if (isNumeric) {
    const n = parseInt(start, 10);
    for (let i = 0; i < count; i++) labels.push(String(n + i));
    return labels;
  }

  // Support "Prefix-N" fill series e.g. Front-1, Front-2
  const prefixMatch = start.match(/^(.+?)(\d+)$/);
  if (prefixMatch) {
    const prefix = prefixMatch[1];
    const n = parseInt(prefixMatch[2], 10);
    for (let i = 0; i < count; i++) labels.push(`${prefix}${n + i}`);
    return labels;
  }

  // Alpha (A, B, C, …, Z, AA, AB, …)
  const charCode = start.toUpperCase().charCodeAt(0);
  for (let i = 0; i < count; i++) {
    const idx = charCode - 65 + i;
    if (idx < 26) {
      labels.push(String.fromCharCode(65 + idx));
    } else {
      labels.push(
        String.fromCharCode(65 + Math.floor(idx / 26) - 1) +
        String.fromCharCode(65 + (idx % 26))
      );
    }
  }
  return labels;
};

/* ─── Helper: compute next label in a fill series ─── */
const fillSeries = (startLabel, count) => {
  const labels = [startLabel];
  if (count <= 1) return labels;

  // Try "Prefix + Number" pattern  e.g. A1, Front-3, Seat12
  const m = startLabel.match(/^(.*?)(\d+)$/);
  if (m) {
    const prefix = m[1];
    const num = parseInt(m[2], 10);
    for (let i = 1; i < count; i++) labels.push(`${prefix}${num + i}`);
    return labels;
  }

  // Try single alpha  e.g. A → B → C
  if (/^[A-Z]$/i.test(startLabel)) {
    const code = startLabel.toUpperCase().charCodeAt(0);
    for (let i = 1; i < count; i++) {
      const idx = code - 65 + i;
      if (idx < 26) labels.push(String.fromCharCode(65 + idx));
      else labels.push(String.fromCharCode(65 + Math.floor(idx / 26) - 1) + String.fromCharCode(65 + (idx % 26)));
    }
    return labels;
  }

  // Fallback: just append index
  for (let i = 1; i < count; i++) labels.push(`${startLabel}${i + 1}`);
  return labels;
};

/* ─── Unique ID generator ─── */
const uid = () => `el_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

/* ─── Status colors (light, clean theme) ─── */
const STATUS_STYLES = {
  Available: { bg: '#e8f5e9', border: '#43a047', text: '#1b5e20' },
  Disabled: { bg: '#f5f5f5', border: '#bdbdbd', text: '#9e9e9e' },
  Reserved: { bg: '#fff8e1', border: '#ffa000', text: '#e65100' },
  Broken: { bg: '#ffebee', border: '#e53935', text: '#b71c1c' },
  Blocked: { bg: '#e3f2fd', border: '#1e88e5', text: '#0d47a1' }
};

const SEAT_STATUSES = ['Available', 'Disabled', 'Reserved', 'Broken', 'Blocked'];

/* ═══════════════════════════════════════════════════════════════════════ */
/*  ROOM DESIGNER – Excel-Inspired Layout Planner                        */
/* ═══════════════════════════════════════════════════════════════════════ */

const RoomDesigner = ({ room, onRoomUpdate }) => {
  /* ─── Core state ─── */
  const [elements, setElements] = useState([]);
  const [gridRows, setGridRows] = useState(10);
  const [gridCols, setGridCols] = useState(8);
  const [rowLabels, setRowLabels] = useState([]);
  const [colLabels, setColLabels] = useState([]);
  const [startRowLabel, setStartRowLabel] = useState('A');
  const [startColLabel, setStartColLabel] = useState('1');

  /* ─── Mode + tools ─── */
  const [mode, setMode] = useState('view'); // 'view' | 'edit'
  const [activeTool, setActiveTool] = useState('pointer'); // pointer | seat | bench | wall | partition | eraser
  const [benchSeats, setBenchSeats] = useState(3);

  /* ─── Selection ─── */
  const [selectedCell, setSelectedCell] = useState(null); // { row, col }
  const [selectedElementId, setSelectedElementId] = useState(null);

  /* ─── Drawing (drag) ─── */
  const [drawStart, setDrawStart] = useState(null);
  const [drawEnd, setDrawEnd] = useState(null);
  const [isDrawing, setIsDrawing] = useState(false);

  /* ─── Fill handle drag ─── */
  const [fillOrigin, setFillOrigin] = useState(null);   // { row, col, el }
  const [fillTarget, setFillTarget] = useState(null);   // { row, col }
  const [isFilling, setIsFilling] = useState(false);

  /* ─── History ─── */
  const [history, setHistory] = useState([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);

  /* ─── Zoom ─── */
  const [zoom, setZoom] = useState(1);

  /* ─── Context menu ─── */
  const [contextMenu, setContextMenu] = useState(null);
  const [clipboard, setClipboard] = useState(null);

  /* ─── Version / templates ─── */
  const [versions, setVersions] = useState([]);
  const [customTemplates, setCustomTemplates] = useState([]);
  const [activeVersionNumber, setActiveVersionNumber] = useState(null);
  const [isViewingHistory, setIsViewingHistory] = useState(false);

  /* ─── UI state ─── */
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateName, setTemplateName] = useState('');

  /* ─── Setup form state ─── */
  const [setupRows, setSetupRows] = useState(10);
  const [setupCols, setSetupCols] = useState(8);
  const [setupStartRow, setSetupStartRow] = useState('A');
  const [setupStartCol, setSetupStartCol] = useState('1');

  const canvasRef = useRef(null);

  /* ─── Derived ─── */
  const selectedElement = useMemo(() => {
    return elements.find(el => el.id === selectedElementId);
  }, [elements, selectedElementId]);

  const calculatedCapacity = useMemo(() => {
    return elements.filter(el =>
      (el.type === 'Seat' || el.type === 'Bench') && el.status === 'Available'
    ).length;
  }, [elements]);

  const hasCapacityWarning = useMemo(() => {
    return calculatedCapacity > room.capacity;
  }, [calculatedCapacity, room.capacity]);

  /* ═══════════════ DATA FETCHING ═══════════════ */

  useEffect(() => {
    fetchCurrentLayout();
    fetchVersionsList();
    fetchCustomTemplates();
  }, [room._id]);

  // Auto-generate labels when config changes
  useEffect(() => {
    setRowLabels(generateLabels(startRowLabel, gridRows));
    setColLabels(generateLabels(startColLabel, gridCols));
  }, [gridRows, gridCols, startRowLabel, startColLabel]);

  const fetchCurrentLayout = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/api/rooms/${room._id}/layout`);
      if (res.data) {
        setElements(res.data.elements || []);
        setGridRows(res.data.gridRows || 10);
        setGridCols(res.data.gridCols || 8);
        setActiveVersionNumber(res.data.version);
        if (res.data.rowLabels?.length) setRowLabels(res.data.rowLabels);
        if (res.data.colLabels?.length) setColLabels(res.data.colLabels);
        if (res.data.startRowLabel) setStartRowLabel(res.data.startRowLabel);
        if (res.data.startColLabel) setStartColLabel(res.data.startColLabel);
        setHistory([res.data.elements || []]);
        setHistoryIndex(0);
      }
    } catch (err) {
      if (err.response?.status !== 404) {
        setError(err.response?.data?.message || 'Failed to load layout');
      } else {
        setElements([]);
        setHistory([[]]);
        setHistoryIndex(0);
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchVersionsList = async () => {
    try {
      const res = await api.get(`/api/rooms/${room._id}/layout/versions`);
      setVersions(res.data || []);
    } catch (err) {
      console.warn('Failed to load version history:', err);
    }
  };

  const fetchCustomTemplates = async () => {
    try {
      const res = await api.get('/api/rooms/templates');
      setCustomTemplates(res.data || []);
    } catch (err) {
      console.warn('Failed to fetch templates:', err);
    }
  };

  /* ═══════════════ UNDO / REDO ═══════════════ */

  const updateElementsState = useCallback((newElements) => {
    const updatedHistory = history.slice(0, historyIndex + 1);
    updatedHistory.push(newElements);
    // Limit history to 50 states
    if (updatedHistory.length > 50) updatedHistory.shift();
    setHistory(updatedHistory);
    setHistoryIndex(updatedHistory.length - 1);
    setElements(newElements);
  }, [history, historyIndex]);

  const handleUndo = () => {
    if (historyIndex > 0) {
      const prevIndex = historyIndex - 1;
      setHistoryIndex(prevIndex);
      setElements(history[prevIndex]);
      setSelectedElementId(null);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const nextIndex = historyIndex + 1;
      setHistoryIndex(nextIndex);
      setElements(history[nextIndex]);
      setSelectedElementId(null);
    }
  };

  /* ═══════════════ CELL HELPERS ═══════════════ */

  const getElementAt = useCallback((col, row) => {
    return elements.find(el =>
      col >= el.x && col < el.x + el.width &&
      row >= el.y && row < el.y + el.height
    );
  }, [elements]);

  const getCellLabel = (row, col) => {
    const r = rowLabels[row] || String.fromCharCode(65 + row);
    const c = colLabels[col] || String(col + 1);
    return `${r}${c}`;
  };

  /* ═══════════════ PLACING OBJECTS ═══════════════ */

  const handleCellClick = (col, row) => {
    if (mode !== 'edit') return;
    setError('');
    setSelectedCell({ row, col });
    setContextMenu(null);

    const occupying = getElementAt(col, row);

    // Eraser tool
    if (activeTool === 'eraser') {
      if (occupying) {
        if (occupying.locked) {
          setError('This element is locked. Unlock it first.');
          return;
        }
        // If it's part of a bench, remove all bench members
        if (occupying.benchId) {
          const filtered = elements.filter(el => el.benchId !== occupying.benchId);
          updateElementsState(filtered);
        } else {
          updateElementsState(elements.filter(el => el.id !== occupying.id));
        }
        if (selectedElementId === occupying.id) setSelectedElementId(null);
      }
      return;
    }

    // Pointer — just select
    if (activeTool === 'pointer') {
      setSelectedElementId(occupying?.id || null);
      return;
    }

    // Don't place if occupied
    if (occupying) {
      setSelectedElementId(occupying.id);
      return;
    }

    // Place Seat
    if (activeTool === 'seat') {
      const newEl = {
        id: uid(),
        type: 'Seat',
        x: col,
        y: row,
        width: 1,
        height: 1,
        label: getCellLabel(row, col),
        status: 'Available',
        rotation: 0,
        locked: false,
        seatsPerBench: 1,
        benchId: ''
      };
      updateElementsState([...elements, newEl]);
      setSelectedElementId(newEl.id);
      return;
    }

    // Place Bench
    if (activeTool === 'bench') {
      const seats = benchSeats;
      // Check if the bench fits
      if (col + seats > gridCols) {
        setError(`Bench with ${seats} seats doesn't fit here. Not enough columns.`);
        return;
      }
      // Check no collisions for entire span
      for (let c = col; c < col + seats; c++) {
        if (getElementAt(c, row)) {
          setError('Cannot place bench: space is occupied.');
          return;
        }
      }
      const bId = `bench_${uid()}`;
      const newElements = [];
      for (let i = 0; i < seats; i++) {
        newElements.push({
          id: uid(),
          type: 'Bench',
          x: col + i,
          y: row,
          width: 1,
          height: 1,
          label: getCellLabel(row, col + i),
          status: 'Available',
          rotation: 0,
          locked: false,
          seatsPerBench: seats,
          benchId: bId
        });
      }
      updateElementsState([...elements, ...newElements]);
      setSelectedElementId(newElements[0].id);
      return;
    }

    // Wall and Partition use drag drawing (handled separately)
  };

  /* ═══════════════ FILL HANDLE DRAG ═══════════════ */

  const handleFillMouseDown = (e, el) => {
    e.stopPropagation();
    e.preventDefault();
    setFillOrigin({ row: el.y, col: el.x, el });
    setFillTarget({ row: el.y, col: el.x });
    setIsFilling(true);
  };

  const handleFillMouseMove = (col, row) => {
    if (!isFilling) return;
    setFillTarget({ row, col });
  };

  const handleFillMouseUp = () => {
    if (!isFilling || !fillOrigin || !fillTarget) {
      setIsFilling(false);
      return;
    }

    const { el: srcEl, row: srcRow, col: srcCol } = fillOrigin;
    const dstRow = fillTarget.row;
    const dstCol = fillTarget.col;

    // Determine direction: horizontal or vertical (whichever has larger delta)
    const dCol = dstCol - srcCol;
    const dRow = dstRow - srcRow;

    let cells = [];
    if (Math.abs(dCol) >= Math.abs(dRow) && dCol !== 0) {
      // Horizontal fill
      const step = dCol > 0 ? 1 : -1;
      for (let c = srcCol + step; step > 0 ? c <= dstCol : c >= dstCol; c += step) {
        cells.push({ row: srcRow, col: c });
      }
    } else if (dRow !== 0) {
      // Vertical fill
      const step = dRow > 0 ? 1 : -1;
      for (let r = srcRow + step; step > 0 ? r <= dstRow : r >= dstRow; r += step) {
        cells.push({ row: r, col: srcCol });
      }
    }

    if (cells.length > 0) {
      // Filter to only valid empty cells first
      const validCells = cells.filter(cell => {
        if (cell.col < 0 || cell.col >= gridCols || cell.row < 0 || cell.row >= gridRows) return false;
        if (getElementAt(cell.col, cell.row)) return false; // skip occupied
        return true;
      });

      if (validCells.length > 0) {
        // Generate exactly the right number of series labels (no gaps)
        const seriesLabels = fillSeries(srcEl.label, validCells.length + 1).slice(1);
        const newElements = [...elements];

        validCells.forEach((cell, idx) => {
          newElements.push({
            id: uid(),
            type: srcEl.type,
            x: cell.col,
            y: cell.row,
            width: 1,
            height: 1,
            label: seriesLabels[idx] || getCellLabel(cell.row, cell.col),
            status: srcEl.status || 'Available',
            rotation: 0,
            locked: false,
            seatsPerBench: srcEl.seatsPerBench || 1,
            benchId: ''
          });
        });

        updateElementsState(newElements);
      }
    }

    setIsFilling(false);
    setFillOrigin(null);
    setFillTarget(null);
  };

  /* ─── Fill preview cells ─── */
  const fillPreviewCells = useMemo(() => {
    if (!isFilling || !fillOrigin || !fillTarget) return [];
    const { row: srcRow, col: srcCol } = fillOrigin;
    const dCol = fillTarget.col - srcCol;
    const dRow = fillTarget.row - srcRow;
    const cells = [];

    if (Math.abs(dCol) >= Math.abs(dRow) && dCol !== 0) {
      const step = dCol > 0 ? 1 : -1;
      for (let c = srcCol + step; step > 0 ? c <= fillTarget.col : c >= fillTarget.col; c += step) {
        cells.push({ row: srcRow, col: c });
      }
    } else if (dRow !== 0) {
      const step = dRow > 0 ? 1 : -1;
      for (let r = srcRow + step; step > 0 ? r <= fillTarget.row : r >= fillTarget.row; r += step) {
        cells.push({ row: r, col: srcCol });
      }
    }
    return cells;
  }, [isFilling, fillOrigin, fillTarget]);

  const isFillPreviewCell = useCallback((col, row) => {
    return fillPreviewCells.some(c => c.col === col && c.row === row);
  }, [fillPreviewCells]);

  /* ═══════════════ DRAG DRAWING (Wall / Partition) ═══════════════ */

  const handleDrawMouseDown = (col, row) => {
    if (mode !== 'edit') return;
    if (isFilling) return; // Don't start draw while filling
    if (activeTool !== 'wall' && activeTool !== 'partition') return;
    setDrawStart({ col, row });
    setDrawEnd({ col, row });
    setIsDrawing(true);
  };

  const handleDrawMouseMove = (col, row) => {
    if (isFilling) {
      handleFillMouseMove(col, row);
      return;
    }
    if (!isDrawing || !drawStart) return;
    setDrawEnd({ col, row });
  };

  const handleDrawMouseUp = () => {
    if (isFilling) {
      handleFillMouseUp();
      return;
    }
    if (!isDrawing || !drawStart || !drawEnd) {
      setIsDrawing(false);
      return;
    }

    const startCol = Math.min(drawStart.col, drawEnd.col);
    const endCol = Math.max(drawStart.col, drawEnd.col);
    const startRow = Math.min(drawStart.row, drawEnd.row);
    const endRow = Math.max(drawStart.row, drawEnd.row);

    const w = endCol - startCol + 1;
    const h = endRow - startRow + 1;

    if (w === 0 && h === 0) {
      setIsDrawing(false);
      setDrawStart(null);
      setDrawEnd(null);
      return;
    }

    const type = activeTool === 'wall' ? 'Wall' : 'Partition';
    const newEl = {
      id: uid(),
      type,
      x: startCol,
      y: startRow,
      width: w,
      height: h,
      label: type,
      status: 'Available',
      rotation: 0,
      locked: false,
      seatsPerBench: 1,
      benchId: ''
    };

    updateElementsState([...elements, newEl]);
    setSelectedElementId(newEl.id);
    setIsDrawing(false);
    setDrawStart(null);
    setDrawEnd(null);
  };

  /* ─── Draw preview rectangle ─── */
  const drawPreview = useMemo(() => {
    if (!isDrawing || !drawStart || !drawEnd) return null;
    const startCol = Math.min(drawStart.col, drawEnd.col);
    const endCol = Math.max(drawStart.col, drawEnd.col);
    const startRow = Math.min(drawStart.row, drawEnd.row);
    const endRow = Math.max(drawStart.row, drawEnd.row);
    return { x: startCol, y: startRow, w: endCol - startCol + 1, h: endRow - startRow + 1 };
  }, [isDrawing, drawStart, drawEnd]);

  /* ═══════════════ CONTEXT MENU ═══════════════ */

  const handleContextMenu = (e, col, row) => {
    e.preventDefault();
    if (mode !== 'edit') return;
    setSelectedCell({ row, col });
    setContextMenu({ x: e.clientX, y: e.clientY, col, row });
  };

  const closeContextMenu = () => setContextMenu(null);

  const contextInsertSeat = () => {
    if (!contextMenu) return;
    const { col, row } = contextMenu;
    if (getElementAt(col, row)) {
      setError('Cell is already occupied.');
      closeContextMenu();
      return;
    }
    const newEl = {
      id: uid(), type: 'Seat', x: col, y: row,
      width: 1, height: 1, label: getCellLabel(row, col),
      status: 'Available', rotation: 0, locked: false,
      seatsPerBench: 1, benchId: ''
    };
    updateElementsState([...elements, newEl]);
    closeContextMenu();
  };

  const contextDeleteSeat = () => {
    if (!contextMenu) return;
    const { col, row } = contextMenu;
    const el = getElementAt(col, row);
    if (!el) { closeContextMenu(); return; }
    if (el.locked) { setError('Element is locked.'); closeContextMenu(); return; }
    if (el.benchId) {
      updateElementsState(elements.filter(e => e.benchId !== el.benchId));
    } else {
      updateElementsState(elements.filter(e => e.id !== el.id));
    }
    if (selectedElementId === el.id) setSelectedElementId(null);
    closeContextMenu();
  };

  const contextCopy = () => {
    if (!contextMenu) return;
    const { col, row } = contextMenu;
    const el = getElementAt(col, row);
    if (el) setClipboard({ ...el });
    closeContextMenu();
  };

  const contextPaste = () => {
    if (!contextMenu || !clipboard) return;
    const { col, row } = contextMenu;
    if (getElementAt(col, row)) {
      setError('Cannot paste: cell is occupied.');
      closeContextMenu();
      return;
    }
    const newEl = {
      ...clipboard,
      id: uid(),
      x: col,
      y: row,
      label: getCellLabel(row, col),
      benchId: clipboard.benchId ? `bench_${uid()}` : ''
    };
    updateElementsState([...elements, newEl]);
    closeContextMenu();
  };

  const contextDuplicate = () => {
    if (!contextMenu) return;
    const { col, row } = contextMenu;
    const el = getElementAt(col, row);
    if (!el) { closeContextMenu(); return; }
    // Find next available column
    let newCol = col + el.width;
    if (newCol >= gridCols) newCol = col;
    if (!getElementAt(newCol, row)) {
      const newEl = { ...el, id: uid(), x: newCol, label: getCellLabel(row, newCol), benchId: '' };
      updateElementsState([...elements, newEl]);
    }
    closeContextMenu();
  };

  /* ═══════════════ PROPERTY PANEL ═══════════════ */

  const handlePropChange = (id, propName, value) => {
    const target = elements.find(el => el.id === id);
    if (!target) return;
    if (target.locked && propName !== 'locked') {
      setError('Element is locked. Unlock it to edit.');
      return;
    }
    setError('');
    const updated = elements.map(el => {
      if (el.id === id) return { ...el, [propName]: value };
      return el;
    });
    updateElementsState(updated);
  };

  const handleDeleteElement = (id) => {
    const el = elements.find(e => e.id === id);
    if (el?.locked) { setError('Unlock first.'); return; }
    if (el?.benchId) {
      updateElementsState(elements.filter(e => e.benchId !== el.benchId));
    } else {
      updateElementsState(elements.filter(e => e.id !== id));
    }
    setSelectedElementId(null);
  };

  /* ═══════════════ LABEL EDITING ═══════════════ */

  const handleRowLabelEdit = (index, value) => {
    const newLabels = [...rowLabels];
    newLabels[index] = value;
    setRowLabels(newLabels);
  };

  const handleColLabelEdit = (index, value) => {
    const newLabels = [...colLabels];
    newLabels[index] = value;
    setColLabels(newLabels);
  };

  /* ═══════════════ TEMPLATES ═══════════════ */

  const applyPredefinedTemplate = (type) => {
    if (!window.confirm(`Replace current layout with "${type}" template?`)) return;
    setSelectedElementId(null);
    setError('');
    let tempElements = [];

    if (type === 'Blank') {
      tempElements = [];
    } else if (type === 'Classroom') {
      let seatIdx = 0;
      for (let r = 0; r < gridRows; r += 2) {
        for (let c = 0; c < gridCols; c += 2) {
          const lbl = getCellLabel(r, c);
          tempElements.push({
            id: uid(), type: 'Seat', x: c, y: r, width: 1, height: 1,
            label: lbl, status: 'Available', rotation: 0, locked: false,
            seatsPerBench: 1, benchId: ''
          });
          seatIdx++;
        }
      }
    } else if (type === 'Lab') {
      for (let r = 0; r < gridRows; r += 2) {
        for (let c = 0; c < gridCols; c++) {
          tempElements.push({
            id: uid(), type: 'Seat', x: c, y: r, width: 1, height: 1,
            label: getCellLabel(r, c), status: 'Available', rotation: 0,
            locked: false, seatsPerBench: 1, benchId: ''
          });
        }
      }
    } else if (type === 'Bench Layout') {
      for (let r = 0; r < gridRows; r += 2) {
        for (let c = 0; c + benchSeats <= gridCols; c += benchSeats + 1) {
          const bId = `bench_${uid()}`;
          for (let s = 0; s < benchSeats; s++) {
            tempElements.push({
              id: uid(), type: 'Bench', x: c + s, y: r, width: 1, height: 1,
              label: getCellLabel(r, c + s), status: 'Available', rotation: 0,
              locked: false, seatsPerBench: benchSeats, benchId: bId
            });
          }
        }
      }
    }

    updateElementsState(tempElements);
  };

  const applyCustomTemplate = (tmpl) => {
    if (!window.confirm(`Apply template "${tmpl.name}"?`)) return;
    setSelectedElementId(null);
    setGridCols(tmpl.gridCols || 8);
    setGridRows(tmpl.gridRows || 10);
    if (tmpl.rowLabels?.length) setRowLabels(tmpl.rowLabels);
    if (tmpl.colLabels?.length) setColLabels(tmpl.colLabels);
    if (tmpl.startRowLabel) setStartRowLabel(tmpl.startRowLabel);
    if (tmpl.startColLabel) setStartColLabel(tmpl.startColLabel);
    updateElementsState(tmpl.elements || []);
  };

  /* ═══════════════ SETUP MODAL ═══════════════ */

  const handleSetupApply = () => {
    setGridRows(setupRows);
    setGridCols(setupCols);
    setStartRowLabel(setupStartRow);
    setStartColLabel(setupStartCol);
    setShowSetupModal(false);
  };

  /* ═══════════════ SAVE / RESTORE ═══════════════ */

  const handleSaveLayout = async () => {
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const res = await api.post(`/api/rooms/${room._id}/layout`, {
        elements, gridRows, gridCols,
        rowLabels, colLabels, startRowLabel, startColLabel
      });
      setSuccess('Layout saved successfully!');
      setActiveVersionNumber(res.data.version);
      setMode('view');
      setIsViewingHistory(false);
      fetchVersionsList();
      if (onRoomUpdate) onRoomUpdate();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestoreVersion = async (vNum) => {
    if (!window.confirm(`Restore Version ${vNum} as current?`)) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.post(`/api/rooms/${room._id}/layout/restore/${vNum}`);
      setSuccess(`Version ${vNum} restored.`);
      setElements(res.data.elements || []);
      setGridRows(res.data.gridRows || 10);
      setGridCols(res.data.gridCols || 8);
      setActiveVersionNumber(res.data.version);
      if (res.data.rowLabels?.length) setRowLabels(res.data.rowLabels);
      if (res.data.colLabels?.length) setColLabels(res.data.colLabels);
      setMode('view');
      setIsViewingHistory(false);
      fetchVersionsList();
      if (onRoomUpdate) onRoomUpdate();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to restore.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAsTemplate = async () => {
    const name = templateName.trim();
    if (!name) return;
    setLoading(true);
    setError('');
    try {
      await api.post('/api/rooms/templates', {
        name, elements, gridRows, gridCols,
        rowLabels, colLabels, startRowLabel, startColLabel
      });
      setSuccess(`Template "${name}" saved!`);
      setShowTemplateModal(false);
      setTemplateName('');
      fetchCustomTemplates();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save template.');
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewVersion = (ver) => {
    setSelectedElementId(null);
    setElements(ver.elements || []);
    setGridRows(ver.gridRows || 10);
    setGridCols(ver.gridCols || 8);
    if (ver.rowLabels?.length) setRowLabels(ver.rowLabels);
    if (ver.colLabels?.length) setColLabels(ver.colLabels);
    setIsViewingHistory(true);
    setSuccess(`Previewing Version ${ver.version} (Read Only)`);
  };

  const handleBackToCurrent = () => {
    fetchCurrentLayout();
    setIsViewingHistory(false);
    setSuccess('');
  };

  /* ═══════════════ ZOOM ═══════════════ */
  const handleZoomIn = () => setZoom(z => Math.min(2, z + 0.1));
  const handleZoomOut = () => setZoom(z => Math.max(0.5, z - 0.1));
  const handleZoomReset = () => setZoom(1);

  // Mouse wheel zoom on canvas
  const handleWheel = (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      if (e.deltaY < 0) handleZoomIn();
      else handleZoomOut();
    }
  };

  /* ═══════════════ PRINT ═══════════════ */
  const handlePrint = () => window.print();

  /* ─── Close context menu on click outside ─── */
  useEffect(() => {
    const close = () => closeContextMenu();
    if (contextMenu) {
      window.addEventListener('click', close);
      return () => window.removeEventListener('click', close);
    }
  }, [contextMenu]);

  /* ─── Keyboard shortcuts ─── */
  useEffect(() => {
    const handler = (e) => {
      if (mode !== 'edit') return;
      if (e.ctrlKey && e.key === 'z') { e.preventDefault(); handleUndo(); }
      if (e.ctrlKey && e.key === 'y') { e.preventDefault(); handleRedo(); }
      if (e.key === 'Delete' && selectedElementId) { handleDeleteElement(selectedElementId); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [mode, selectedElementId, historyIndex, history]);

  /* ═══════════════════════════════════════════════════════════════ */
  /*  CELL SIZE COMPUTATION                                         */
  /* ═══════════════════════════════════════════════════════════════ */
  const CELL_SIZE = Math.round(48 * zoom);
  const LABEL_SIZE = 32;

  /* ═══════════════════════════════════════════════════════════════ */
  /*  RENDER                                                        */
  /* ═══════════════════════════════════════════════════════════════ */
  return (
    <div className="flex flex-col gap-4 print:p-0" onClick={() => { if (!contextMenu) setSelectedElementId(null); }}>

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
              <button onClick={() => { setMode('view'); fetchCurrentLayout(); setSelectedElementId(null); }}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm font-medium">
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {/* ─── HISTORY PREVIEW BAR ─── */}
      {isViewingHistory && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Info className="w-4 h-4" />
            Viewing Historical Layout (Read-Only)
          </div>
          <div className="flex gap-2">
            <button onClick={() => handleRestoreVersion(activeVersionNumber)}
              className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700">
              Restore
            </button>
            <button onClick={handleBackToCurrent}
              className="px-3 py-1.5 bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-300">
              Back to Current
            </button>
          </div>
        </div>
      )}

      {/* ─── FEEDBACK ─── */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-600 text-xs px-4 py-2.5 rounded-lg font-medium flex items-center gap-1.5 print:hidden">
          <X className="w-4 h-4 shrink-0" />{error}
        </div>
      )}
      {success && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs px-4 py-2.5 rounded-lg font-medium flex items-center gap-1.5 print:hidden">
          <Check className="w-4 h-4 shrink-0" />{success}
        </div>
      )}

      {/* ─── MAIN LAYOUT: Sidebar + Canvas + Properties ─── */}
      <div className="flex gap-4 print:block">

        {/* ═══════ LEFT SIDEBAR (edit mode only) ═══════ */}
        {mode === 'edit' && (
          <div className="w-56 shrink-0 flex flex-col gap-3 print:hidden" onClick={(e) => e.stopPropagation()}>

            {/* Tool Palette */}
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Tools</h3>
              <div className="flex flex-col gap-1">
                {[
                  { id: 'pointer', label: 'Select', icon: MousePointer2, color: 'blue' },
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
                      onClick={() => setActiveTool(tool.id)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all text-left ${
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

        {/* ═══════ CANVAS CENTER ═══════ */}
        <div className="flex-1 flex flex-col gap-3">

          {/* Zoom controls */}
          <div className="flex items-center gap-2 print:hidden">
            <button onClick={handleZoomOut} className="p-1.5 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-500" title="Zoom Out">
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-gray-500 w-12 text-center">{Math.round(zoom * 100)}%</span>
            <button onClick={handleZoomIn} className="p-1.5 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-500" title="Zoom In">
              <ZoomIn className="w-4 h-4" />
            </button>
            <button onClick={handleZoomReset} className="text-[10px] px-2 py-1 bg-white border border-gray-200 rounded hover:bg-gray-50 text-gray-400 font-semibold">
              Reset
            </button>
          </div>

          {/* Canvas Wrapper */}
          <div
            ref={canvasRef}
            className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-auto print:border-none print:shadow-none print:overflow-visible"
            style={{ maxHeight: '70vh' }}
            onWheel={handleWheel}
            onMouseUp={() => { handleDrawMouseUp(); handleFillMouseUp(); }}
            onMouseLeave={() => { if (isDrawing) handleDrawMouseUp(); if (isFilling) handleFillMouseUp(); }}
          >
            <div style={{ padding: '12px', display: 'inline-block', minWidth: '100%' }}>
              {/* The Excel-style grid */}
              <table
                className="border-collapse select-none"
                style={{ borderSpacing: 0 }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Column header row */}
                <thead>
                  <tr>
                    {/* Top-left corner cell (empty) */}
                    <th style={{ width: LABEL_SIZE, height: LABEL_SIZE, minWidth: LABEL_SIZE }} className="sticky left-0 z-10 bg-white" />
                    {/* Column labels */}
                    {Array.from({ length: gridCols }).map((_, ci) => (
                      <th
                        key={`col-${ci}`}
                        style={{ width: CELL_SIZE, height: LABEL_SIZE, minWidth: CELL_SIZE }}
                        className="bg-gray-50 border border-gray-200 text-center text-xs font-bold text-gray-500"
                      >
                        {mode === 'edit' ? (
                          <input
                            value={colLabels[ci] || ''}
                            onChange={(e) => handleColLabelEdit(ci, e.target.value)}
                            className="w-full text-center text-xs font-bold text-gray-600 bg-transparent outline-none border-none"
                            style={{ maxWidth: CELL_SIZE - 4 }}
                          />
                        ) : (
                          <span>{colLabels[ci] || ci + 1}</span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {Array.from({ length: gridRows }).map((_, ri) => (
                    <tr key={`row-${ri}`}>
                      {/* Row label */}
                      <td
                        style={{ width: LABEL_SIZE, height: CELL_SIZE, minWidth: LABEL_SIZE }}
                        className="bg-gray-50 border border-gray-200 text-center text-xs font-bold text-gray-500 sticky left-0 z-10"
                      >
                        {mode === 'edit' ? (
                          <input
                            value={rowLabels[ri] || ''}
                            onChange={(e) => handleRowLabelEdit(ri, e.target.value)}
                            className="w-full text-center text-xs font-bold text-gray-600 bg-transparent outline-none border-none"
                            style={{ maxWidth: LABEL_SIZE - 4 }}
                          />
                        ) : (
                          <span>{rowLabels[ri] || String.fromCharCode(65 + ri)}</span>
                        )}
                      </td>

                      {/* Data cells */}
                      {Array.from({ length: gridCols }).map((_, ci) => {
                        const el = getElementAt(ci, ri);
                        const isSelected = selectedCell?.row === ri && selectedCell?.col === ci;
                        const isElSelected = el && selectedElementId === el.id;

                        // Check if this cell is covered by a multi-cell element but isn't the origin
                        const isNonOriginCoveredCell = el && (el.x !== ci || el.y !== ri);
                        if (isNonOriginCoveredCell) return null; // Will be covered by colspan/rowspan

                        // Calculate span for multi-cell elements
                        let colSpan = 1;
                        let rowSpan = 1;
                        if (el && el.x === ci && el.y === ri) {
                          colSpan = Math.min(el.width, gridCols - ci);
                          rowSpan = Math.min(el.height, gridRows - ri);
                        }

                        // Draw preview highlight
                        const isInDrawPreview = drawPreview &&
                          ci >= drawPreview.x && ci < drawPreview.x + drawPreview.w &&
                          ri >= drawPreview.y && ri < drawPreview.y + drawPreview.h;

                        // Fill preview highlight
                        const isInFillPreview = isFillPreviewCell(ci, ri);

                        return (
                          <td
                            key={`cell-${ri}-${ci}`}
                            colSpan={colSpan > 1 ? colSpan : undefined}
                            rowSpan={rowSpan > 1 ? rowSpan : undefined}
                            style={{
                              width: CELL_SIZE * colSpan,
                              height: CELL_SIZE * rowSpan,
                              minWidth: CELL_SIZE,
                              minHeight: CELL_SIZE,
                              cursor: mode === 'edit' ? (
                                activeTool === 'wall' || activeTool === 'partition' ? 'crosshair' :
                                activeTool === 'eraser' ? 'pointer' :
                                'default'
                              ) : 'default',
                              ...(el ? {
                                backgroundColor: el.type === 'Wall' ? '#374151' :
                                  el.type === 'Partition' ? '#f3f4f6' :
                                  (el.type === 'Seat' || el.type === 'Bench')
                                    ? (STATUS_STYLES[el.status]?.bg || '#e8f5e9')
                                    : '#fff',
                                borderColor: el.type === 'Wall' ? '#1f2937' :
                                  el.type === 'Partition' ? '#9ca3af' :
                                  (el.type === 'Seat' || el.type === 'Bench')
                                    ? (STATUS_STYLES[el.status]?.border || '#43a047')
                                    : '#e5e7eb'
                              } : isInFillPreview ? {
                                backgroundColor: 'rgba(59, 130, 246, 0.12)',
                                borderColor: '#3b82f6',
                                borderStyle: 'dashed'
                              } : isInDrawPreview ? {
                                backgroundColor: activeTool === 'wall' ? 'rgba(55, 65, 81, 0.3)' : 'rgba(249, 115, 22, 0.15)',
                                borderColor: activeTool === 'wall' ? '#374151' : '#f97316'
                              } : {})
                            }}
                            className={`border border-gray-200 text-center relative transition-colors ${
                              !el && !isInDrawPreview && mode === 'edit' ? 'hover:bg-blue-50' : ''
                            } ${isSelected ? 'ring-2 ring-blue-400 ring-inset' : ''} ${
                              isElSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCellClick(ci, ri);
                            }}
                            onMouseDown={() => handleDrawMouseDown(ci, ri)}
                            onMouseMove={() => handleDrawMouseMove(ci, ri)}
                            onContextMenu={(e) => handleContextMenu(e, ci, ri)}
                          >
                            {el ? (
                              <div className="flex flex-col items-center justify-center h-full w-full relative select-none">
                                {/* Element rendering */}
                                {(el.type === 'Seat' || el.type === 'Bench') && (
                                  <>
                                    {/* Seat icon */}
                                    <div
                                      className="flex items-center justify-center"
                                      style={{
                                        width: Math.max(16, CELL_SIZE * 0.4),
                                        height: Math.max(16, CELL_SIZE * 0.4),
                                        borderRadius: 4,
                                        border: `2px solid ${STATUS_STYLES[el.status]?.border || '#43a047'}`,
                                        backgroundColor: 'white'
                                      }}
                                    >
                                      <span style={{
                                        fontSize: Math.max(8, CELL_SIZE * 0.18),
                                        color: STATUS_STYLES[el.status]?.text || '#1b5e20',
                                        fontWeight: 700
                                      }}>
                                        {el.type === 'Bench' ? '□' : '■'}
                                      </span>
                                    </div>
                                    <span style={{
                                      fontSize: Math.max(8, CELL_SIZE * 0.2),
                                      color: STATUS_STYLES[el.status]?.text || '#1b5e20',
                                      fontWeight: 700,
                                      marginTop: 2,
                                      lineHeight: 1
                                    }}>
                                      {el.label}
                                    </span>
                                  </>
                                )}

                                {el.type === 'Wall' && (
                                  <span style={{
                                    fontSize: Math.max(8, CELL_SIZE * 0.18),
                                    color: '#e5e7eb',
                                    fontWeight: 800,
                                    letterSpacing: '0.05em',
                                    textTransform: 'uppercase'
                                  }}>
                                    {colSpan > 2 || rowSpan > 2 ? 'WALL' : '█'}
                                  </span>
                                )}

                                {el.type === 'Partition' && (
                                  <div className="w-full h-full flex items-center justify-center" style={{
                                    backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(156,163,175,0.3) 4px, rgba(156,163,175,0.3) 8px)',
                                  }}>
                                    <span style={{
                                      fontSize: Math.max(7, CELL_SIZE * 0.16),
                                      color: '#6b7280',
                                      fontWeight: 600,
                                      textTransform: 'uppercase',
                                      letterSpacing: '0.05em'
                                    }}>
                                      {colSpan > 2 || rowSpan > 2 ? 'Partition' : '▒'}
                                    </span>
                                  </div>
                                )}

                                {/* Lock indicator */}
                                {el.locked && (
                                  <Lock className="absolute top-0.5 right-0.5 text-gray-400 print:hidden" style={{ width: 10, height: 10 }} />
                                )}

                                {/* Fill handle for seats/benches — Excel-style drag to fill series */}
                                {isElSelected && mode === 'edit' && (el.type === 'Seat' || el.type === 'Bench') && (
                                  <div
                                    className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-blue-600 border-2 border-white shadow-md cursor-crosshair z-20 hover:bg-blue-700 hover:scale-125 transition-transform"
                                    style={{ borderRadius: 1 }}
                                    title="Drag to fill series"
                                    onMouseDown={(e) => handleFillMouseDown(e, el)}
                                  />
                                )}

                                {/* Resize handles when selected (walls/partitions) */}
                                {isElSelected && mode === 'edit' && el.type !== 'Seat' && el.type !== 'Bench' && (
                                  <>
                                    <div className="absolute -top-1 -left-1 w-2.5 h-2.5 bg-blue-500 rounded-full border-2 border-white shadow cursor-nw-resize" />
                                    <div className="absolute -bottom-1 -right-1 w-2.5 h-2.5 bg-blue-500 rounded-full border-2 border-white shadow cursor-se-resize" />
                                  </>
                                )}
                              </div>
                            ) : (
                              /* Empty cell — show fill preview label or coordinate */
                              mode === 'edit' && (
                                isInFillPreview && fillOrigin ? (
                                  <span className="text-[10px] text-blue-500 font-bold select-none animate-pulse">
                                    {(() => {
                                      const srcEl = fillOrigin.el;
                                      // Count only empty cells before this one in the fill path
                                      let emptyBefore = 0;
                                      for (const fc of fillPreviewCells) {
                                        if (fc.col === ci && fc.row === ri) break;
                                        if (!getElementAt(fc.col, fc.row)) emptyBefore++;
                                      }
                                      const series = fillSeries(srcEl.label, emptyBefore + 2);
                                      return series[emptyBefore + 1] || getCellLabel(ri, ci);
                                    })()}
                                  </span>
                                ) : (
                                  <span className="text-[9px] text-gray-300 font-mono select-none">
                                    {getCellLabel(ri, ci)}
                                  </span>
                                )
                              )
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Selection info bar */}
          {selectedCell && mode === 'edit' && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-xs text-gray-500 flex items-center gap-3 print:hidden">
              <span className="font-bold text-gray-700">Selected Cell: {getCellLabel(selectedCell.row, selectedCell.col)}</span>
              {getElementAt(selectedCell.col, selectedCell.row) && (
                <span className="text-gray-400">
                  • {getElementAt(selectedCell.col, selectedCell.row).type}
                  {getElementAt(selectedCell.col, selectedCell.row).benchId && ` (Bench, ${getElementAt(selectedCell.col, selectedCell.row).seatsPerBench} seats)`}
                </span>
              )}
            </div>
          )}

          {/* Legend */}
          <div className="bg-white border border-gray-200 rounded-lg p-3 text-xs flex flex-wrap gap-4 items-center justify-center print:hidden">
            <span className="font-bold text-gray-400 uppercase text-[10px]">Legend:</span>
            {SEAT_STATUSES.map(st => (
              <span key={st} className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded border-2 flex items-center justify-center" style={{
                  backgroundColor: STATUS_STYLES[st].bg,
                  borderColor: STATUS_STYLES[st].border
                }}>
                  <span style={{ fontSize: 8, color: STATUS_STYLES[st].text, fontWeight: 800 }}>■</span>
                </span>
                <span className="font-semibold text-gray-600">{st}</span>
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded" style={{ backgroundColor: '#374151' }} />
              <span className="font-semibold text-gray-600">Wall</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded border-2 border-gray-400" style={{
                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 2px, rgba(156,163,175,0.3) 2px, rgba(156,163,175,0.3) 4px)',
              }} />
              <span className="font-semibold text-gray-600">Partition</span>
            </span>
          </div>
        </div>

        {/* ═══════ RIGHT SIDEBAR ═══════ */}
        <div className="w-60 shrink-0 flex flex-col gap-3 print:hidden" onClick={(e) => e.stopPropagation()}>

          {/* Properties Panel */}
          {mode === 'edit' && (
            <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Properties</h3>
              {selectedElement ? (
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
      </div>

      {/* ═══════ CONTEXT MENU ═══════ */}
      {contextMenu && (
        <div
          className="fixed z-[999] bg-white border border-gray-200 rounded-xl shadow-xl py-1 min-w-[180px]"
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button onClick={contextInsertSeat} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Plus className="w-3.5 h-3.5 text-emerald-600" /> Insert Seat
          </button>
          <button onClick={contextDeleteSeat} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Trash2 className="w-3.5 h-3.5 text-red-500" /> Delete
          </button>
          <div className="border-t border-gray-100 my-0.5" />
          <button onClick={contextCopy} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Copy className="w-3.5 h-3.5 text-blue-500" /> Copy
          </button>
          <button onClick={contextPaste} disabled={!clipboard}
            className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2 disabled:opacity-30">
            <Clipboard className="w-3.5 h-3.5 text-blue-500" /> Paste
          </button>
          <div className="border-t border-gray-100 my-0.5" />
          <button onClick={contextDuplicate} className="w-full text-left px-4 py-2 text-xs hover:bg-blue-50 text-gray-700 font-medium flex items-center gap-2">
            <Copy className="w-3.5 h-3.5 text-gray-500" /> Duplicate
          </button>
        </div>
      )}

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

      {/* ═══════ PRINT STYLES ═══════ */}
      <style>{`
        @media print {
          body { background: white !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .print\\:hidden { display: none !important; }
          header, aside, nav, footer { display: none !important; }
          .print\\:border-none { border: none !important; }
          .print\\:shadow-none { box-shadow: none !important; }
          .print\\:overflow-visible { overflow: visible !important; }
          .print\\:block { display: block !important; }
          .print\\:p-0 { padding: 0 !important; }
          table { page-break-inside: avoid; }
          td { border: 1px solid #d1d5db !important; }
          th { border: 1px solid #d1d5db !important; background: #f9fafb !important; }
        }
      `}</style>
    </div>
  );
};

export default RoomDesigner;
