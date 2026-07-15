import React from 'react';
import { useRoomDesignerContext } from '../RoomDesignerContext';
import { Lock, ZoomIn, ZoomOut } from 'lucide-react';
import { STATUS_STYLES, SEAT_STATUSES } from '../constants';
import { fillSeries } from '../utils';

export default function RoomDesignerCanvas() {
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
            className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-auto print:border-none print:shadow-none print:overflow-visible print:max-h-none"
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
                        const isElSelected = el && selectedElementIds.includes(el.id);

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

                        // Drag selection highlight
                        const isDragSelection = isCellInDragSelection(ci, ri);

                        const startC = selectedRange ? Math.min(selectedRange.startCol, selectedRange.endCol) : -1;
                        const endC = selectedRange ? Math.max(selectedRange.startCol, selectedRange.endCol) : -1;
                        const startR = selectedRange ? Math.min(selectedRange.startRow, selectedRange.endRow) : -1;
                        const endR = selectedRange ? Math.max(selectedRange.startRow, selectedRange.endRow) : -1;
                        const isRangeSelected = selectedRange && ci >= startC && ci <= endC && ri >= startR && ri <= endR;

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
                              } : isDragSelection ? {
                                backgroundColor: 'rgba(59, 130, 246, 0.08)',
                                borderColor: '#3b82f6',
                                borderStyle: 'solid'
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
                              handleCellClick(e, ci, ri);
                            }}
                            onMouseDown={(e) => {
                              if (activeTool === 'pointer') {
                                handleDragSelectionStart(e, ci, ri);
                              } else {
                                handleDrawMouseDown(ci, ri);
                              }
                            }}
                            onMouseEnter={() => {
                              if (isDragSelecting) {
                                handleDragSelectionMove(ci, ri);
                              } else if (isDrawing) {
                                handleDrawMouseMove(ci, ri);
                              } else if (isFilling) {
                                handleFillMouseMove(ci, ri);
                              }
                            }}
                            onMouseMove={() => {
                              if (isDrawing) {
                                handleDrawMouseMove(ci, ri);
                              } else if (isFilling) {
                                handleFillMouseMove(ci, ri);
                              }
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (mode !== 'edit') return;
                              if (el && (el.type === 'Seat' || el.type === 'Bench')) {
                                const newLabel = window.prompt(`Edit label for ${el.type}:`, el.label);
                                if (newLabel !== null) {
                                  handlePropChange(el.id, 'label', newLabel);
                                }
                              }
                            }}
                            onContextMenu={(e) => handleContextMenu(e, ci, ri)}
                          >
                            {isRangeSelected && (
                              <div
                                className="absolute inset-0 pointer-events-none"
                                style={{
                                  backgroundColor: (ri === selectedRange.startRow && ci === selectedRange.startCol) ? 'transparent' : 'rgba(59, 130, 246, 0.08)',
                                  borderTop: ri === startR ? '2px solid #2563eb' : undefined,
                                  borderBottom: ri === endR ? '2px solid #2563eb' : undefined,
                                  borderLeft: ci === startC ? '2px solid #2563eb' : undefined,
                                  borderRight: ci === endC ? '2px solid #2563eb' : undefined,
                                  zIndex: 10
                                }}
                              />
                            )}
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
                                      {isFilling && fillOrigin && fillPreviewCells.some(fc => fc.col === el.x && fc.row === el.y) ? (
                                        (() => {
                                          const { el: srcEl, row: srcRow, col: srcCol } = fillOrigin;
                                          const dCol = fillTarget.col - srcCol;
                                          const dRow = fillTarget.row - srcRow;
                                          const pathCells = [];
                                          if (Math.abs(dCol) >= Math.abs(dRow) && dCol !== 0) {
                                            const step = dCol > 0 ? 1 : -1;
                                            for (let c = srcCol; step > 0 ? c <= fillTarget.col : c >= fillTarget.col; c += step) {
                                              pathCells.push({ row: srcRow, col: c });
                                            }
                                          } else if (dRow !== 0) {
                                            const step = dRow > 0 ? 1 : -1;
                                            for (let r = srcRow; step > 0 ? r <= fillTarget.row : r >= fillTarget.row; r += step) {
                                              pathCells.push({ row: r, col: srcCol });
                                            }
                                          }
                                          const pathSeats = [];
                                          pathCells.forEach(cell => {
                                            const found = getElementAt(cell.col, cell.row);
                                            if (found && (found.type === 'Seat' || found.type === 'Bench')) {
                                              if (!pathSeats.some(s => s.id === found.id)) pathSeats.push(found);
                                            }
                                          });
                                          if (Math.abs(dCol) >= Math.abs(dRow)) {
                                            pathSeats.sort((a, b) => (dCol > 0 ? a.x - b.x : b.x - a.x));
                                          } else {
                                            pathSeats.sort((a, b) => (dRow > 0 ? a.y - b.y : b.y - a.y));
                                          }
                                          const pathIdx = pathSeats.findIndex(s => s.id === el.id);
                                          if (pathIdx !== -1) {
                                            const seriesLabels = fillSeries(srcEl.label, pathSeats.length);
                                            return <span className="text-blue-600 font-extrabold animate-pulse">{seriesLabels[pathIdx] || el.label}</span>;
                                          }
                                          return el.label;
                                        })()
                                      ) : (
                                        el.label
                                      )}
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
          <div className="bg-white border border-gray-200 rounded-lg p-3 text-xs flex flex-wrap gap-4 items-center justify-center">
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

    </>
  );
}
