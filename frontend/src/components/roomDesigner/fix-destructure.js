const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'components');
const badBlock = `    isFilling, fillOrigin, fillTarget, isDrawing, CELL_SIZE, LABEL_SIZE, setSelectedRange,
    setSeatLock, setGridRows, setGridCols, setShowSetupModal, setShowTemplateModal, setTemplateName,
    setBenchSeats, setSetupRows, setSetupCols, setSetupStartRow, setSetupStartCol,
  } = d;`;

const goodBlock = `    isFilling, fillOrigin, fillTarget, isDrawing, CELL_SIZE, LABEL_SIZE, setSelectedRange,
    setGridRows, setGridCols,
  } = d;`;

for (const file of fs.readdirSync(dir)) {
  if (!file.endsWith('.jsx') || file === 'RoomDesignerPrintHeader.jsx' || file === 'RoomDesignerPrintStyles.jsx') continue;
  const fp = path.join(dir, file);
  let content = fs.readFileSync(fp, 'utf8');
  if (content.includes(badBlock)) {
    content = content.replace(badBlock, goodBlock);
    fs.writeFileSync(fp, content);
    console.log('Fixed', file);
  }
}
