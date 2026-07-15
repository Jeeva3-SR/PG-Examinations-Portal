/* One-time helper - run from frontend/src/components */
const fs = require('fs');
const path = require('path');
const srcPath = path.join(__dirname, '..', 'RoomDesigner.jsx');
const lines = fs.readFileSync(srcPath, 'utf8').split(/\r?\n/);
const hookStart = lines.findIndex((l) => l.startsWith('const RoomDesigner ='));
const renderStart = lines.findIndex((l) => l.trim() === 'return (');
console.log('hookStart', hookStart, 'renderStart', renderStart, 'total', lines.length);
