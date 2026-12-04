import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import api from '../../lib/api';
import { generateLabels, fillSeries, uid } from './utils';
import { SEAT_STATUSES } from './constants';

export function useRoomDesigner(room, onRoomUpdate) {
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
  const [viewerMode, setViewerMode] = useState('layout'); // 'layout' | 'allocated-students'
  const [activeTool, setActiveTool] = useState('pointer'); // pointer | seat | bench | wall | partition | eraser
  const [benchSeats, setBenchSeats] = useState(3);
  const [allocatedStudents, setAllocatedStudents] = useState([]);
  const [seatingArrangement, setSeatingArrangement] = useState(null);

  /* ─── Selection ─── */
  const [selectedCell, setSelectedCell] = useState(null); // { row, col }
  const [selectedRange, setSelectedRange] = useState(null); // { startRow, startCol, endRow, endCol }
  const [selectedElementIds, setSelectedElementIds] = useState([]);
  const [seatLock, setSeatLock] = useState(false);
  const [rowLabelOrder, setRowLabelOrder] = useState('asc');
  const [colLabelOrder, setColLabelOrder] = useState('asc');

  /* ─── Bounding Box Drag Selection ─── */
  const [isDragSelecting, setIsDragSelecting] = useState(false);
  const [dragStartCell, setDragStartCell] = useState(null); // { col, row }
  const [dragEndCell, setDragEndCell] = useState(null); // { col, row }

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
  const [clipboard, setClipboard] = useState(null); // Array of copied elements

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
    if (selectedElementIds.length === 1) {
      return elements.find(el => el.id === selectedElementIds[0]);
    }
    if (selectedCell) {
      return elements.find(el =>
        selectedCell.col >= el.x && selectedCell.col < el.x + el.width &&
        selectedCell.row >= el.y && selectedCell.row < el.y + el.height
      );
    }
    return null;
  }, [elements, selectedElementIds, selectedCell]);

  const calculatedCapacity = useMemo(() => {
    return elements.filter(el =>
      (el.type === 'Seat' || el.type === 'Bench') && el.status === 'Available'
    ).length;
  }, [elements]);

  const hasCapacityWarning = useMemo(() => {
    return calculatedCapacity > room.capacity;
  }, [calculatedCapacity, room.capacity]);

  const totalSeatCount = useMemo(() => {
    return elements.filter(el => el.type === 'Seat' || el.type === 'Bench').length;
  }, [elements]);

  const seatStatusCounts = useMemo(() => {
    const counts = Object.fromEntries(SEAT_STATUSES.map((status) => [status, 0]));
    elements
      .filter(el => el.type === 'Seat' || el.type === 'Bench')
      .forEach(el => {
        if (counts[el.status] !== undefined) counts[el.status] += 1;
      });
    return counts;
  }, [elements]);

  const getElementAt = useCallback((col, row) => {
    return elements.find(el => col >= el.x && col < el.x + el.width && row >= el.y && row < el.y + el.height);
  }, [elements]);

  const getCellLabel = useCallback((row, col) => {
    const r = rowLabels[row] || String.fromCharCode(65 + row);
    const c = colLabels[col] || String(col + 1);
    return `${r}${c}`;
  }, [rowLabels, colLabels]);

  const getStudentForSeatLabel = useCallback((seatLabel) => {
    if (!seatLabel) return null;
    const normalizedLabel = String(seatLabel).trim();
    return allocatedStudents.find((student) => String(student.seatNo || '').trim() === normalizedLabel) || null;
  }, [allocatedStudents]);

  const selectedSeatStudent = useMemo(() => {
    if (!selectedElement || !['Seat', 'Bench'].includes(selectedElement.type)) return null;
    return getStudentForSeatLabel(selectedElement.label);
  }, [selectedElement, getStudentForSeatLabel]);

  /* ═══════════════ DATA FETCHING ═══════════════ */

  useEffect(() => {
    fetchCurrentLayout();
    fetchVersionsList();
    fetchCustomTemplates();
    fetchAllocatedStudentsForRoom();
  }, [room?._id, room?.roomNumber]);

  // Auto-generate labels when config changes
  useEffect(() => {
    let rows = generateLabels(startRowLabel, gridRows);
    if (rowLabelOrder === 'desc') rows.reverse();
    setRowLabels(rows);

    let cols = generateLabels(startColLabel, gridCols);
    if (colLabelOrder === 'desc') cols.reverse();
    setColLabels(cols);
  }, [gridRows, gridCols, startRowLabel, startColLabel, rowLabelOrder, colLabelOrder]);

  // Clear selectedRange when tool is changed to something other than pointer
  useEffect(() => {
    if (activeTool !== 'pointer') {
      setSelectedRange(null);
    }
  }, [activeTool]);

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
        setRowLabelOrder(res.data.rowLabelOrder || 'asc');
        setColLabelOrder(res.data.colLabelOrder || 'asc');
        setSeatLock(false);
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

  const fetchAllocatedStudentsForRoom = async () => {
    if (!room?.roomNumber) {
      setAllocatedStudents([]);
      setSeatingArrangement(null);
      return;
    }

    try {
      const res = await api.get(`/api/seating-arrangement/by-room/${encodeURIComponent(room.roomNumber)}`);
      const arrangements = res.data?.arrangements || [];
      const latest = arrangements[0] || null;
      const normalizedStudents = (latest?.students || []).map((student) => ({
        ...student,
        seatNo: String(student.seatNo || '').trim(),
      }));
      setAllocatedStudents(normalizedStudents);
      setSeatingArrangement(latest);
    } catch (err) {
      setAllocatedStudents([]);
      setSeatingArrangement(null);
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
      setSelectedElementIds([]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const nextIndex = historyIndex + 1;
      setHistoryIndex(nextIndex);
      setElements(history[nextIndex]);
      setSelectedElementIds([]);
    }
  };

  /* ═══════════════ PLACING OBJECTS ═══════════════ */
  
  const handleCellClick = (e, col, row) => {
    if (mode === 'view' && viewerMode === 'allocated-students') {
      const occupying = getElementAt(col, row);
      setSelectedCell({ row, col });
      setSelectedRange({ startRow: row, startCol: col, endRow: row, endCol: col });
      setContextMenu(null);
      if (occupying && (occupying.type === 'Seat' || occupying.type === 'Bench')) {
        setSelectedElementIds([occupying.id]);
      } else {
        setSelectedElementIds([]);
      }
      return;
    }

    if (mode === 'view' && viewerMode === 'layout') {
      const occupying = getElementAt(col, row);
      setSelectedCell({ row, col });
      setSelectedRange({ startRow: row, startCol: col, endRow: row, endCol: col });
      setContextMenu(null);
      if (occupying) {
        setSelectedElementIds([occupying.id]);
      } else if (!e?.shiftKey) {
        setSelectedElementIds([]);
      }
      return;
    }

    if (mode !== 'edit') return;
    if (isDragSelecting) return;
    setError('');
    setSelectedCell({ row, col });
    setSelectedRange({ startRow: row, startCol: col, endRow: row, endCol: col });
    setContextMenu(null);

    const occupying = getElementAt(col, row);

    // If seatLock is active, we cannot perform placing/erasing operations
    const isDrawingTool = ['seat', 'bench', 'wall', 'partition', 'eraser'].includes(activeTool);
    if (seatLock && isDrawingTool) {
      setError('Layout edits are locked. Unlock seats to modify components.');
      // Fallback selection behavior
      if (occupying) {
        if (e && e.shiftKey) {
          if (selectedElementIds.includes(occupying.id)) {
            setSelectedElementIds(selectedElementIds.filter(id => id !== occupying.id));
          } else {
            setSelectedElementIds([...selectedElementIds, occupying.id]);
          }
        } else {
          setSelectedElementIds([occupying.id]);
        }
      } else {
        if (e && !e.shiftKey) setSelectedElementIds([]);
      }
      return;
    }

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
        setSelectedElementIds([]);
      }
      return;
    }

    // Pointer — select cells/elements
    if (activeTool === 'pointer') {
      if (occupying) {
        if (e && e.shiftKey) {
          if (selectedElementIds.includes(occupying.id)) {
            setSelectedElementIds(selectedElementIds.filter(id => id !== occupying.id));
          } else {
            setSelectedElementIds([...selectedElementIds, occupying.id]);
          }
        } else {
          setSelectedElementIds([occupying.id]);
        }
      } else {
        if (e && !e.shiftKey) {
          setSelectedElementIds([]);
        }
      }
      return;
    }

    // Don't place if occupied
    if (occupying) {
      setSelectedElementIds([occupying.id]);
      return;
    }

    // Place Seat
    if (activeTool === 'seat') {
      const lbl = getCellLabel(row, col);
      if (elements.some(el => (el.type === 'Seat' || el.type === 'Bench') && el.label.toUpperCase() === lbl.toUpperCase())) {
        setError(`Cannot place seat: label '${lbl}' already exists.`);
        return;
      }
      const newEl = {
        id: uid(),
        type: 'Seat',
        x: col,
        y: row,
        width: 1,
        height: 1,
        label: lbl,
        status: 'Available',
        rotation: 0,
        locked: false,
        seatsPerBench: 1,
        benchId: ''
      };
      updateElementsState([...elements, newEl]);
      setSelectedElementIds([newEl.id]);
      return;
    }

    // Place Bench
    if (activeTool === 'bench') {
      const seats = benchSeats;
      if (col + seats > gridCols) {
        setError(`Bench with ${seats} seats doesn't fit here. Not enough columns.`);
        return;
      }
      for (let c = col; c < col + seats; c++) {
        if (getElementAt(c, row)) {
          setError('Cannot place bench: space is occupied.');
          return;
        }
        const lbl = getCellLabel(row, c);
        if (elements.some(el => (el.type === 'Seat' || el.type === 'Bench') && el.label.toUpperCase() === lbl.toUpperCase())) {
          setError(`Cannot place bench: label '${lbl}' already exists.`);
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
      setSelectedElementIds([newElements[0].id]);
      return;
    }
  };

  const handleDragSelectionStart = useCallback((e, col, row) => {
    if (mode !== 'edit') return;
    if (activeTool !== 'pointer') return;
    if (e.button !== 0) return;
    if (e.target.closest('.cursor-crosshair')) return;

    const occupying = getElementAt(col, row);

    setIsDragSelecting(true);
    setDragStartCell({ col, row });
    setDragEndCell({ col, row });
    setSelectedCell({ row, col });
    setSelectedRange({ startRow: row, startCol: col, endRow: row, endCol: col });

    if (e.shiftKey) {
      return;
    }
    if (occupying) {
      setSelectedElementIds([occupying.id]);
    } else {
      setSelectedElementIds([]);
    }
  }, [mode, activeTool, getElementAt]);
 
  const handleDragSelectionMove = useCallback((col, row) => {
    if (!isDragSelecting || !dragStartCell) return;
    setDragEndCell({ col, row });
    setSelectedRange(prev => prev ? { ...prev, endRow: row, endCol: col } : { startRow: dragStartCell.row, startCol: dragStartCell.col, endRow: row, endCol: col });
  }, [isDragSelecting, dragStartCell]);

  const handleDragSelectionEnd = useCallback((e) => {
    if (!isDragSelecting) return;
    setIsDragSelecting(false);

    if (!dragStartCell || !dragEndCell) {
      setDragStartCell(null);
      setDragEndCell(null);
      return;
    }

    const startC = Math.min(dragStartCell.col, dragEndCell.col);
    const endC = Math.max(dragStartCell.col, dragEndCell.col);
    const startR = Math.min(dragStartCell.row, dragEndCell.row);
    const endR = Math.max(dragStartCell.row, dragEndCell.row);

    const isSingleCell = startC === endC && startR === endR;

    if (isSingleCell) {
      // It's a single click! Call the existing handleCellClick logic
      handleCellClick(e, startC, startR);
    } else {
      // Find all elements within the bounding box
      const foundIds = [];
      elements.forEach(el => {
        const elStartC = el.x;
        const elEndC = el.x + el.width - 1;
        const elStartR = el.y;
        const elEndR = el.y + el.height - 1;

        const overlap = (
          elStartC <= endC && elEndC >= startC &&
          elStartR <= endR && elEndR >= startR
        );
        if (overlap) {
          foundIds.push(el.id);
        }
      });

      if (e && e.shiftKey) {
        setSelectedElementIds(prev => {
          const next = [...prev];
          foundIds.forEach(id => {
            if (!next.includes(id)) next.push(id);
          });
          return next;
        });
      } else {
        setSelectedElementIds(foundIds);
      }
    }

    setDragStartCell(null);
    setDragEndCell(null);
  }, [isDragSelecting, dragStartCell, dragEndCell, elements, handleCellClick]);

  const isCellInDragSelection = useCallback((col, row) => {
    if (!isDragSelecting || !dragStartCell || !dragEndCell) return false;
    const startC = Math.min(dragStartCell.col, dragEndCell.col);
    const endC = Math.max(dragStartCell.col, dragEndCell.col);
    const startR = Math.min(dragStartCell.row, dragEndCell.row);
    const endR = Math.max(dragStartCell.row, dragEndCell.row);
    return col >= startC && col <= endC && row >= startR && row <= endR;
  }, [isDragSelecting, dragStartCell, dragEndCell]);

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

    const dCol = dstCol - srcCol;
    const dRow = dstRow - srcRow;

    let pathCells = [];
    if (Math.abs(dCol) >= Math.abs(dRow) && dCol !== 0) {
      // Horizontal fill path
      const step = dCol > 0 ? 1 : -1;
      for (let c = srcCol; step > 0 ? c <= dstCol : c >= dstCol; c += step) {
        pathCells.push({ row: srcRow, col: c });
      }
    } else if (dRow !== 0) {
      const step = dRow > 0 ? 1 : -1;
      for (let r = srcRow; step > 0 ? r <= dstRow : r >= dstRow; r += step) {
        pathCells.push({ row: r, col: srcCol });
      }
    }

    if (pathCells.length > 0) {
      const pathSeats = [];
      pathCells.forEach(cell => {
        const found = getElementAt(cell.col, cell.row);
        if (found && (found.type === 'Seat' || found.type === 'Bench')) {
          if (!pathSeats.some(s => s.id === found.id)) {
            pathSeats.push(found);
          }
        }
      });

      if (Math.abs(dCol) >= Math.abs(dRow)) {
        pathSeats.sort((a, b) => (dCol > 0 ? a.x - b.x : b.x - a.x));
      } else {
        pathSeats.sort((a, b) => (dRow > 0 ? a.y - b.y : b.y - a.y));
      }

      if (pathSeats.length > 1) {
        if (pathSeats.some(s => s.locked)) {
          setError('Cannot autofill: one or more seats on the path are locked.');
          setIsFilling(false);
          setFillOrigin(null);
          setFillTarget(null);
          return;
        }

        const seriesLabels = fillSeries(srcEl.label, pathSeats.length);
        const pathSeatIds = pathSeats.map(s => s.id);
        const existingLabels = elements
          .filter(el => !pathSeatIds.includes(el.id) && (el.type === 'Seat' || el.type === 'Bench'))
          .map(el => el.label.toUpperCase());

        let hasDuplicateError = false;
        let duplicateLabelName = '';

        for (let label of seriesLabels) {
          if (existingLabels.includes(label.toUpperCase())) {
            hasDuplicateError = true;
            duplicateLabelName = label;
            break;
          }
        }

        if (hasDuplicateError) {
          setError(`Cannot autofill: label '${duplicateLabelName}' already exists in another cell.`);
          setIsFilling(false);
          setFillOrigin(null);
          setFillTarget(null);
          return;
        }

        const updated = elements.map(el => {
          const pathIdx = pathSeats.findIndex(s => s.id === el.id);
          if (pathIdx !== -1) {
            return { ...el, label: seriesLabels[pathIdx] };
          }
          return el;
        });

        updateElementsState(updated);
        setSuccess('Seat labels updated via autofill series.');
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
    setSelectedElementIds([newEl.id]);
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
    
    // Select cell and context Menu coords
    setSelectedCell({ row, col });
    
    const occupying = getElementAt(col, row);
    if (occupying) {
      // If right-clicked item is not already selected, select it as single element
      if (!selectedElementIds.includes(occupying.id)) {
        setSelectedElementIds([occupying.id]);
      }
    } else {
      setSelectedElementIds([]);
    }
    
    setContextMenu({ x: e.clientX, y: e.clientY, col, row });
  };

  const closeContextMenu = () => setContextMenu(null);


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
    setSelectedElementIds([]);
    closeContextMenu();
  };

  const contextCopy = () => {
    if (selectedElementIds.length > 1) {
      handleCopyGroup();
    } else if (contextMenu) {
      const { col, row } = contextMenu;
      const el = getElementAt(col, row);
      if (el) {
        setClipboard([{ ...el }]);
        setSuccess('Item copied to clipboard.');
      }
    }
    closeContextMenu();
  };

  const contextPaste = () => {
    if (contextMenu && clipboard && clipboard.length > 0) {
      handlePasteGroup(contextMenu.col, contextMenu.row);
    }
    closeContextMenu();
  };

  const contextDuplicate = () => {
    if (!contextMenu) return;
    const { col, row } = contextMenu;
    const el = getElementAt(col, row);
    if (!el) { closeContextMenu(); return; }
    
    let newCol = col + el.width;
    if (newCol >= gridCols) newCol = col;
    if (!getElementAt(newCol, row)) {
      const lbl = getCellLabel(row, newCol);
      if (elements.some(other => (other.type === 'Seat' || other.type === 'Bench') && other.label.toUpperCase() === lbl.toUpperCase())) {
        setError(`Cannot duplicate: label '${lbl}' already exists.`);
        closeContextMenu();
        return;
      }
      const newEl = { ...el, id: uid(), x: newCol, label: lbl, benchId: '' };
      updateElementsState([...elements, newEl]);
      setSelectedElementIds([newEl.id]);
    }
    closeContextMenu();
  };

  /* ═══════════════ PROPERTY & GROUP PANELS ═══════════════ */

  const handlePropChange = useCallback((id, propName, value) => {
    const target = elements.find(el => el.id === id);
    if (!target) return;
    if (target.locked && propName !== 'locked') {
      setError('Element is locked. Unlock it to edit.');
      return;
    }

    if (propName === 'label') {
      const val = String(value).trim();
      if (!val) {
        setError('Label cannot be empty.');
        return;
      }
      const isDuplicate = elements.some(el =>
        el.id !== id &&
        (el.type === 'Seat' || el.type === 'Bench') &&
        el.label.toLowerCase() === val.toLowerCase()
      );
      if (isDuplicate) {
        setError(`Label '${val}' already exists in layout.`);
        return;
      }
    }

    setError('');
    const updated = elements.map(el => {
      if (el.id === id) return { ...el, [propName]: value };
      return el;
    });
    updateElementsState(updated);
  }, [elements, updateElementsState]);

  const handleDeleteElement = (id) => {
    const el = elements.find(e => e.id === id);
    if (el?.locked) { setError('Unlock first.'); return; }
    if (el?.benchId) {
      updateElementsState(elements.filter(e => e.benchId !== el.benchId));
    } else {
      updateElementsState(elements.filter(e => e.id !== id));
    }
    setSelectedElementIds([]);
  };

  const handleDeleteGroup = () => {
    const selected = elements.filter(el => selectedElementIds.includes(el.id));
    if (selected.some(el => el.locked)) {
      setError('Delete aborted: some selected items are locked. Please unlock them first.');
      return;
    }
    const remaining = elements.filter(el => !selectedElementIds.includes(el.id));
    updateElementsState(remaining);
    setSelectedElementIds([]);
    setSuccess(`Deleted ${selected.length} items.`);
  };

  const handleLockUnlockGroup = (lockState) => {
    const updated = elements.map(el => {
      if (selectedElementIds.includes(el.id)) {
        return { ...el, locked: lockState };
      }
      return el;
    });
    updateElementsState(updated);
    setSuccess(lockState ? 'Group locked.' : 'Group unlocked.');
  };

  /* ═══════════════ GROUP SHIFTING & CLIPBOARD ═══════════════ */

  const handleShiftGroup = (dx, dy) => {
    if (selectedElementIds.length === 0) return;
    setError('');

    const selected = elements.filter(el => selectedElementIds.includes(el.id));

    // Bounds check
    const outOfBounds = selected.some(el => {
      const nx = el.x + dx;
      const ny = el.y + dy;
      return nx < 0 || nx + el.width > gridCols || ny < 0 || ny + el.height > gridRows;
    });

    if (outOfBounds) {
      setError('Shift aborted: elements would exceed grid boundaries.');
      return;
    }

    // Collision check
    const collides = selected.some(el => {
      const nx = el.x + dx;
      const ny = el.y + dy;
      return elements.some(other => {
        if (selectedElementIds.includes(other.id)) return false;
        return (
          nx < other.x + other.width &&
          nx + el.width > other.x &&
          ny < other.y + other.height &&
          ny + el.height > other.y
        );
      });
    });

    if (collides) {
      setError('Shift aborted: destination space is occupied.');
      return;
    }

    const updated = elements.map(el => {
      if (selectedElementIds.includes(el.id)) {
        return { ...el, x: el.x + dx, y: el.y + dy };
      }
      return el;
    });

    updateElementsState(updated);
  };

  const handleCopyGroup = () => {
    const selected = elements.filter(el => selectedElementIds.includes(el.id));
    if (selected.length > 0) {
      setClipboard(selected.map(el => ({ ...el })));
      setSuccess(`Copied ${selected.length} items to clipboard.`);
    }
  };

  const handleCutGroup = () => {
    const selected = elements.filter(el => selectedElementIds.includes(el.id));
    if (selected.length > 0) {
      const lockedCount = selected.filter(el => el.locked).length;
      if (lockedCount > 0) {
        setError(`Cut aborted: ${lockedCount} elements are locked. Unlock them first.`);
        return;
      }
      setClipboard(selected.map(el => ({ ...el })));
      const remaining = elements.filter(el => !selectedElementIds.includes(el.id));
      updateElementsState(remaining);
      setSelectedElementIds([]);
      setSuccess(`Cut ${selected.length} items to clipboard.`);
    }
  };

  const handlePasteGroup = (targetCol, targetRow) => {
    if (!clipboard || clipboard.length === 0) return;
    setError('');

    let dx = 1;
    let dy = 1;

    if (targetCol !== undefined && targetRow !== undefined) {
      const minX = Math.min(...clipboard.map(el => el.x));
      const minY = Math.min(...clipboard.map(el => el.y));
      dx = targetCol - minX;
      dy = targetRow - minY;
    }

    const newElements = clipboard.map(el => {
      const newId = uid();
      const targetX = el.x + dx;
      const targetY = el.y + dy;
      const lbl = (el.type === 'Seat' || el.type === 'Bench') ? getCellLabel(Math.min(gridRows - 1, targetY), Math.min(gridCols - 1, targetX)) : el.label;
      return {
        ...el,
        id: newId,
        x: targetX,
        y: targetY,
        label: lbl,
        locked: false,
        benchId: el.benchId ? `bench_${uid()}` : ''
      };
    });

    const outOfBounds = newElements.some(el => {
      return el.x < 0 || el.x + el.width > gridCols || el.y < 0 || el.y + el.height > gridRows;
    });

    if (outOfBounds) {
      setError('Paste aborted: elements would fall out of grid bounds.');
      return;
    }

    const collides = newElements.some(el => {
      return elements.some(other => {
        return (
          el.x < other.x + other.width &&
          el.x + el.width > other.x &&
          el.y < other.y + other.height &&
          el.y + el.height > other.y
        );
      });
    });

    if (collides) {
      setError('Paste aborted: destination space is occupied.');
      return;
    }

    let hasDuplicateLabel = false;
    let duplicateLabelName = '';
    for (let el of newElements) {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const dup = elements.some(other => 
          (other.type === 'Seat' || other.type === 'Bench') && 
          other.label.toLowerCase() === el.label.toLowerCase()
        );
        if (dup) {
          hasDuplicateLabel = true;
          duplicateLabelName = el.label;
          break;
        }
      }
    }

    if (hasDuplicateLabel) {
      setError(`Paste aborted: label '${duplicateLabelName}' already exists on another seat.`);
      return;
    }

    updateElementsState([...elements, ...newElements]);
    setSelectedElementIds(newElements.map(el => el.id));
    setSuccess(`Pasted ${newElements.length} items successfully.`);
  };

  /* ═══════════════ CELL & ROW / COL OPERATIONS ═══════════════ */

  const insertRow = (idx) => {
    setError('');
    const updated = elements.map(el => {
      if (el.y >= idx) return { ...el, y: el.y + 1 };
      return el;
    });
    setGridRows(r => r + 1);

    const newLabels = [...rowLabels];
    const baseLabels = generateLabels(startRowLabel, gridRows + 1);
    if (rowLabelOrder === 'desc') baseLabels.reverse();
    newLabels.splice(idx, 0, baseLabels[idx]);
    setRowLabels(newLabels);

    const renamed = updated.map(el => {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const r = newLabels[el.y] || String.fromCharCode(65 + el.y);
        const c = colLabels[el.x] || String(el.x + 1);
        return { ...el, label: `${r}${c}` };
      }
      return el;
    });

    updateElementsState(renamed);
    setSuccess(`Inserted row at index ${idx + 1}.`);
  };

  const deleteRowConfirm = (idx) => {
    setError('');
    const rowElements = elements.filter(el => idx >= el.y && idx < el.y + el.height);

    if (rowElements.length > 0) {
      const ok = window.confirm(
        `Warning: Deleting this row will permanently delete all ${rowElements.length} elements placed within it. Do you want to proceed?`
      );
      if (!ok) return;
    }

    const remaining = elements.filter(el => !(idx >= el.y && idx < el.y + el.height));
    const shifted = remaining.map(el => {
      if (el.y > idx) return { ...el, y: el.y - 1 };
      return el;
    });

    setGridRows(r => Math.max(3, r - 1));
    const newLabels = [...rowLabels];
    newLabels.splice(idx, 1);
    setRowLabels(newLabels);

    const renamed = shifted.map(el => {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const r = newLabels[el.y] || String.fromCharCode(65 + el.y);
        const c = colLabels[el.x] || String(el.x + 1);
        return { ...el, label: `${r}${c}` };
      }
      return el;
    });

    updateElementsState(renamed);
    setSelectedElementIds([]);
    setSuccess(`Deleted row at index ${idx + 1}.`);
  };

  const insertColumn = (idx) => {
    setError('');
    const updated = elements.map(el => {
      if (el.x >= idx) return { ...el, x: el.x + 1 };
      return el;
    });
    setGridCols(c => c + 1);

    const newLabels = [...colLabels];
    const baseLabels = generateLabels(startColLabel, gridCols + 1);
    if (colLabelOrder === 'desc') baseLabels.reverse();
    newLabels.splice(idx, 0, baseLabels[idx]);
    setColLabels(newLabels);

    const renamed = updated.map(el => {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const r = rowLabels[el.y] || String.fromCharCode(65 + el.y);
        const c = newLabels[el.x] || String(el.x + 1);
        return { ...el, label: `${r}${c}` };
      }
      return el;
    });

    updateElementsState(renamed);
    setSuccess(`Inserted column at index ${idx + 1}.`);
  };

  const deleteColumnConfirm = (idx) => {
    setError('');
    const colElements = elements.filter(el => idx >= el.x && idx < el.x + el.width);

    if (colElements.length > 0) {
      const ok = window.confirm(
        `Warning: Deleting this column will permanently delete all ${colElements.length} elements placed within it. Do you want to proceed?`
      );
      if (!ok) return;
    }

    const remaining = elements.filter(el => !(idx >= el.x && idx < el.x + el.width));
    const shifted = remaining.map(el => {
      if (el.x > idx) return { ...el, x: el.x - 1 };
      return el;
    });

    setGridCols(c => Math.max(3, c - 1));
    const newLabels = [...colLabels];
    newLabels.splice(idx, 1);
    setColLabels(newLabels);

    const renamed = shifted.map(el => {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const r = rowLabels[el.y] || String.fromCharCode(65 + el.y);
        const c = newLabels[el.x] || String(el.x + 1);
        return { ...el, label: `${r}${c}` };
      }
      return el;
    });

    updateElementsState(renamed);
    setSelectedElementIds([]);
    setSuccess(`Deleted column at index ${idx + 1}.`);
  };

  const insertCellShiftRight = (col, row) => {
    setError('');
    const affected = elements.filter(el => el.y === row && el.x >= col);
    if (affected.some(el => el.locked)) {
      setError('Cannot insert: shifting cells are locked.');
      return;
    }

    const updated = elements.map(el => {
      if (el.y === row && el.x >= col) {
        const targetX = el.x + 1;
        const lbl = (el.type === 'Seat' || el.type === 'Bench') ? getCellLabel(row, targetX) : el.label;
        return { ...el, x: targetX, label: lbl };
      }
      return el;
    });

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

    const nextElements = [...updated, newEl];

    const maxCol = Math.max(...nextElements.map(el => el.x + el.width), gridCols);
    if (maxCol > gridCols) setGridCols(maxCol);

    updateElementsState(nextElements);
    setSelectedElementIds([newEl.id]);
    setSuccess('Seat inserted shifting right.');
  };

  const insertCellShiftDown = (col, row) => {
    setError('');
    const affected = elements.filter(el => el.x === col && el.y >= row);
    if (affected.some(el => el.locked)) {
      setError('Cannot insert: shifting cells are locked.');
      return;
    }

    const updated = elements.map(el => {
      if (el.x === col && el.y >= row) {
        const targetY = el.y + 1;
        const lbl = (el.type === 'Seat' || el.type === 'Bench') ? getCellLabel(targetY, col) : el.label;
        return { ...el, y: targetY, label: lbl };
      }
      return el;
    });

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

    const nextElements = [...updated, newEl];

    const maxRow = Math.max(...nextElements.map(el => el.y + el.height), gridRows);
    if (maxRow > gridRows) setGridRows(maxRow);

    updateElementsState(nextElements);
    setSelectedElementIds([newEl.id]);
    setSuccess('Seat inserted shifting down.');
  };

  const deleteCellShiftLeft = (col, row) => {
    setError('');
    const occupying = getElementAt(col, row);
    if (occupying) {
      if (occupying.locked) {
        setError('This cell is locked.');
        return;
      }
      const ok = window.confirm('Are you sure you want to delete the element at this cell and shift cells left?');
      if (!ok) return;
    }

    let nextElements = elements;
    if (occupying) {
      if (occupying.benchId) {
        nextElements = elements.filter(el => el.benchId !== occupying.benchId);
      } else {
        nextElements = elements.filter(el => el.id !== occupying.id);
      }
    }

    const updated = nextElements.map(el => {
      if (el.y === row && el.x > col) {
        const targetX = el.x - 1;
        const lbl = (el.type === 'Seat' || el.type === 'Bench') ? getCellLabel(row, targetX) : el.label;
        return { ...el, x: targetX, label: lbl };
      }
      return el;
    });

    updateElementsState(updated);
    setSelectedElementIds([]);
    setSuccess('Cell deleted shifting left.');
  };

  const deleteCellShiftUp = (col, row) => {
    setError('');
    const occupying = getElementAt(col, row);
    if (occupying) {
      if (occupying.locked) {
        setError('This cell is locked.');
        return;
      }
      const ok = window.confirm('Are you sure you want to delete the element at this cell and shift cells up?');
      if (!ok) return;
    }

    let nextElements = elements;
    if (occupying) {
      if (occupying.benchId) {
        nextElements = elements.filter(el => el.benchId !== occupying.benchId);
      } else {
        nextElements = elements.filter(el => el.id !== occupying.id);
      }
    }

    const updated = nextElements.map(el => {
      if (el.x === col && el.y > row) {
        const targetY = el.y - 1;
        const lbl = (el.type === 'Seat' || el.type === 'Bench') ? getCellLabel(targetY, col) : el.label;
        return { ...el, y: targetY, label: lbl };
      }
      return el;
    });

    updateElementsState(updated);
    setSelectedElementIds([]);
    setSuccess('Cell deleted shifting up.');
  };

  const toggleRowLabelOrder = () => {
    const newOrder = rowLabelOrder === 'asc' ? 'desc' : 'asc';
    setRowLabelOrder(newOrder);

    let tempRows = generateLabels(startRowLabel, gridRows);
    if (newOrder === 'desc') tempRows.reverse();

    const updated = elements.map(el => {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const r = tempRows[el.y] || String.fromCharCode(65 + el.y);
        const c = colLabels[el.x] || String(el.x + 1);
        return { ...el, label: `${r}${c}` };
      }
      return el;
    });
    updateElementsState(updated);
    setSuccess(`Row labels reversed to ${newOrder === 'desc' ? 'descending' : 'ascending'}.`);
  };

  const toggleColLabelOrder = () => {
    const newOrder = colLabelOrder === 'asc' ? 'desc' : 'asc';
    setColLabelOrder(newOrder);

    let tempCols = generateLabels(startColLabel, gridCols);
    if (newOrder === 'desc') tempCols.reverse();

    const updated = elements.map(el => {
      if (el.type === 'Seat' || el.type === 'Bench') {
        const r = rowLabels[el.y] || String.fromCharCode(65 + el.y);
        const c = tempCols[el.x] || String(el.x + 1);
        return { ...el, label: `${r}${c}` };
      }
      return el;
    });
    updateElementsState(updated);
    setSuccess(`Column labels reversed to ${newOrder === 'desc' ? 'descending' : 'ascending'}.`);
  };

  /* ═══════════════ ROW & COLUMN LABELS ═══════════════ */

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
    setSelectedElementIds([]);
    setError('');
    let tempElements = [];

    if (type === 'Blank') {
      tempElements = [];
    } else if (type === 'Classroom') {
      for (let r = 0; r < gridRows; r += 2) {
        for (let c = 0; c < gridCols; c += 2) {
          const lbl = getCellLabel(r, c);
          tempElements.push({
            id: uid(), type: 'Seat', x: c, y: r, width: 1, height: 1,
            label: lbl, status: 'Available', rotation: 0, locked: false,
            seatsPerBench: 1, benchId: ''
          });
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
    setSelectedElementIds([]);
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
        rowLabels, colLabels, startRowLabel, startColLabel,
        rowLabelOrder, colLabelOrder
      });
      setSuccess(res.data.warning ? `Layout saved. ${res.data.warning}` : 'Layout saved successfully!');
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
        rowLabels, colLabels, startRowLabel, startColLabel,
        rowLabelOrder, colLabelOrder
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
    setSelectedElementIds([]);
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
      
      const isInputActive = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if (isInputActive) return;

      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); handleUndo(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); handleRedo(); }
      if (e.key === 'Delete' && selectedElementIds.length > 0) { e.preventDefault(); handleDeleteGroup(); }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        let dx = 0, dy = 0;
        if (e.key === 'ArrowUp') dy = -1;
        if (e.key === 'ArrowDown') dy = 1;
        if (e.key === 'ArrowLeft') dx = -1;
        if (e.key === 'ArrowRight') dx = 1;
        handleShiftGroup(dx, dy);
      }

      if (e.ctrlKey && e.key.toLowerCase() === 'c') { e.preventDefault(); handleCopyGroup(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'x') { e.preventDefault(); handleCutGroup(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'v') { e.preventDefault(); handlePasteGroup(selectedCell?.col, selectedCell?.row); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [mode, selectedElementIds, selectedCell, historyIndex, history, clipboard, elements]);

  // Click+Drag selection cleanup listener
  useEffect(() => {
    if (isDragSelecting) {
      const upHandler = (e) => {
        handleDragSelectionEnd(e);
      };
      window.addEventListener('mouseup', upHandler);
      return () => window.removeEventListener('mouseup', upHandler);
    }
  }, [isDragSelecting, dragStartCell, dragEndCell, elements, handleDragSelectionEnd]);

  /* ═══════════════════════════════════════════════════════════════ */
  /*  CELL SIZE COMPUTATION                                         */
  /* ═══════════════════════════════════════════════════════════════ */
  const CELL_SIZE = Math.round(48 * zoom);
  const LABEL_SIZE = 32;

  /* ═══════════════════════════════════════════════════════════════ */
  /*  RENDER                                                        */
  /* ═══════════════════════════════════════════════════════════════ */
  return {
    room,
    elements,
    setElements,
    gridRows,
    setGridRows,
    gridCols,
    setGridCols,
    rowLabels,
    setRowLabels,
    colLabels,
    setColLabels,
    startRowLabel,
    setStartRowLabel,
    startColLabel,
    setStartColLabel,
    mode,
    setMode,
    viewerMode,
    setViewerMode,
    activeTool,
    setActiveTool,
    benchSeats,
    setBenchSeats,
    selectedCell,
    setSelectedCell,
    selectedRange,
    setSelectedRange,
    selectedElementIds,
    setSelectedElementIds,
    seatLock,
    setSeatLock,
    rowLabelOrder,
    setRowLabelOrder,
    colLabelOrder,
    setColLabelOrder,
    isDragSelecting,
    zoom,
    setZoom,
    contextMenu,
    setContextMenu,
    clipboard,
    setClipboard,
    versions,
    setVersions,
    customTemplates,
    setCustomTemplates,
    activeVersionNumber,
    setActiveVersionNumber,
    isViewingHistory,
    setIsViewingHistory,
    loading,
    setLoading,
    error,
    setError,
    success,
    setSuccess,
    showSetupModal,
    setShowSetupModal,
    showTemplateModal,
    setShowTemplateModal,
    templateName,
    setTemplateName,
    setupRows,
    setSetupRows,
    setupCols,
    setSetupCols,
    setupStartRow,
    setSetupStartRow,
    setupStartCol,
    setSetupStartCol,
    history,
    setHistory,
    historyIndex,
    setHistoryIndex,
    canvasRef,
    selectedElement,
    selectedSeatStudent,
    calculatedCapacity,
    hasCapacityWarning,
    totalSeatCount,
    seatStatusCounts,
    getElementAt,
    getCellLabel,
    getStudentForSeatLabel,
    allocatedStudents,
    seatingArrangement,
    fetchCurrentLayout,
    updateElementsState,
    handleUndo,
    handleRedo,
    handleCellClick,
    handleDragSelectionStart,
    handleDragSelectionMove,
    handleDragSelectionEnd,
    isCellInDragSelection,
    handleFillMouseDown,
    handleFillMouseMove,
    handleFillMouseUp,
    fillPreviewCells,
    isFillPreviewCell,
    handleDrawMouseDown,
    handleDrawMouseMove,
    handleDrawMouseUp,
    drawPreview,
    handleContextMenu,
    closeContextMenu,
    contextDeleteSeat,
    contextCopy,
    contextPaste,
    contextDuplicate,
    handlePropChange,
    handleDeleteElement,
    handleDeleteGroup,
    handleLockUnlockGroup,
    handleShiftGroup,
    handleCopyGroup,
    handleCutGroup,
    handlePasteGroup,
    insertRow,
    deleteRowConfirm,
    insertColumn,
    deleteColumnConfirm,
    insertCellShiftRight,
    insertCellShiftDown,
    deleteCellShiftLeft,
    deleteCellShiftUp,
    toggleRowLabelOrder,
    toggleColLabelOrder,
    handleRowLabelEdit,
    handleColLabelEdit,
    applyPredefinedTemplate,
    applyCustomTemplate,
    handleSetupApply,
    handleSaveLayout,
    handleRestoreVersion,
    handleSaveAsTemplate,
    handlePreviewVersion,
    handleBackToCurrent,
    handleZoomIn,
    handleZoomOut,
    handleZoomReset,
    handleWheel,
    handlePrint,
    isFilling,
    fillOrigin,
    fillTarget,
    isDrawing,
    CELL_SIZE,
    LABEL_SIZE,
  };
}
