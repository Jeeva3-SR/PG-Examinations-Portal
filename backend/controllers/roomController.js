const Room = require('../models/Room');
const RoomLayout = require('../models/RoomLayout');
const RoomLayoutTemplate = require('../models/RoomLayoutTemplate');

exports.getAllRooms = async (req, res) => {
  try {
    const rooms = await Room.find().sort({ floor: 1, roomNumber: 1 });
    res.json(rooms);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getRoom = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: 'Room not found' });
    res.json(room);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.addRoom = async (req, res) => {
  try {
    const { roomNumber, capacity, floor, building } = req.body;
    if (!roomNumber || !capacity || !floor) {
      return res.status(400).json({ message: 'roomNumber, capacity, and floor are required' });
    }
    const room = new Room({ roomNumber, capacity, floor, building: building || 'Main Block', calculatedCapacity: 0 });
    const saved = await room.save();
    res.status(201).json(saved);
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ message: 'Room number already exists' });
    res.status(400).json({ message: error.message });
  }
};

exports.updateRoom = async (req, res) => {
  try {
    const { roomNumber, capacity, floor, building } = req.body;
    const updated = await Room.findByIdAndUpdate(
      req.params.id, { roomNumber, capacity, floor, building: building || 'Main Block' }, { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ message: 'Room not found' });
    res.json(updated);
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ message: 'Room number already exists' });
    res.status(400).json({ message: error.message });
  }
};

exports.deleteRoom = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: 'Room not found' });
    // Don't delete a room that an upcoming seating plan still uses
    const today = new Date(new Date().toISOString().slice(0, 10));
    const inUse = await require('../models/SeatingArrangement').countDocuments({ roomNumber: room.roomNumber, date: { $gte: today } });
    if (inUse) {
      return res.status(409).json({ message: `Room ${room.roomNumber} is used by ${inUse} upcoming seating plan(s). Regenerate those plans without this room first.` });
    }
    const deleted = await Room.findByIdAndDelete(req.params.id);
    
    // Cascading delete: Remove all layout versions associated with this room
    await RoomLayout.deleteMany({ room: req.params.id });
    
    res.json({ message: 'Room and its layouts deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Layout APIs

// Get current active layout for a room
exports.getRoomLayout = async (req, res) => {
  try {
    const layout = await RoomLayout.findOne({ room: req.params.id, isCurrent: true });
    if (!layout) {
      return res.status(404).json({ message: 'No layout has been created for this room.' });
    }
    res.json(layout);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Save a new layout version (and update Room's calculated capacity)
exports.saveRoomLayout = async (req, res) => {
  try {
    const { elements, gridRows, gridCols, rowLabels, colLabels, startRowLabel, startColLabel, rowLabelOrder, colLabelOrder } = req.body;
    const roomId = req.params.id;

    const room = await Room.findById(roomId);
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    if (!Array.isArray(elements)) return res.status(400).json({ message: 'elements must be an array' });
    // Seats without a status are available by default
    elements.forEach((el) => {
      if ((el.type === 'Seat' || el.type === 'Bench') && !el.status) el.status = 'Available';
    });

    // Calculate calculatedCapacity from seats/benches with status 'Available'
    const calculatedCapacity = elements.filter(
      el => (el.type === 'Seat' || el.type === 'Bench') && el.status === 'Available'
    ).length;

    // One save per room at a time (version numbers), and validate BEFORE touching the
    // current version — a rejected save used to leave the room with no current layout.
    return await require('../utils/locks').withLock(`layout|${roomId}`, async () => {
    const latestLayout = await RoomLayout.findOne({ room: roomId }).sort({ version: -1 });
    const nextVersion = latestLayout ? latestLayout.version + 1 : 1;

    const newLayout = new RoomLayout({
      room: roomId,
      version: nextVersion,
      elements,
      gridRows: gridRows || 15,
      gridCols: gridCols || 15,
      calculatedCapacity,
      isCurrent: true,
      rowLabels: rowLabels || [],
      colLabels: colLabels || [],
      startRowLabel: startRowLabel || 'A',
      startColLabel: startColLabel || '1',
      rowLabelOrder: rowLabelOrder || 'asc',
      colLabelOrder: colLabelOrder || 'asc',
      modifiedBy: req.user ? req.user.name : 'System',
      modifiedByUserId: req.user ? req.user.userId : 'System'
    });

    const validationError = newLayout.validateSync();
    if (validationError) return res.status(400).json({ message: validationError.message });

    const savedLayout = await newLayout.save();
    // Only now retire the previous versions
    await RoomLayout.updateMany({ room: roomId, _id: { $ne: savedLayout._id } }, { isCurrent: false });

    // Update corresponding room capacity information
    room.calculatedCapacity = calculatedCapacity;
    await room.save();

    // Upcoming seating plans in this room whose seats no longer exist must be regenerated
    const SeatingArrangement = require('../models/SeatingArrangement');
    const available = elements.filter((el) => (el.type === 'Seat' || el.type === 'Bench') && el.status === 'Available');
    const seatIds = new Set(available.map((el) => String(el.id)));
    const labels = new Set(available.map((el, i) => String(el.label || '').trim() || String(i + 1)));
    const today = new Date(new Date().toISOString().slice(0, 10));
    const plans = await SeatingArrangement.find({ roomNumber: room.roomNumber, date: { $gte: today } }, 'students.seatId students.seatNo').lean();
    const affected = plans.filter((p) => p.students.some((s) => (s.seatId ? !seatIds.has(String(s.seatId)) : !labels.has(String(s.seatNo)))));
    if (affected.length) {
      await SeatingArrangement.updateMany({ _id: { $in: affected.map((p) => p._id) } }, { $set: { needsRegeneration: true } });
    }

    const body = savedLayout.toObject ? savedLayout.toObject() : savedLayout;
    if (affected.length) {
      body.warning = `${affected.length} upcoming seating plan(s) in room ${room.roomNumber} use seats that are no longer in this layout. Regenerate them.`;
      body.affectedSeatingPlans = affected.length;
    }
    return res.status(201).json(body);
    });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get layout version history
exports.getRoomLayoutVersions = async (req, res) => {
  try {
    const versions = await RoomLayout.find({ room: req.params.id }).sort({ version: -1 });
    res.json(versions);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Restore a layout version
exports.restoreRoomLayoutVersion = async (req, res) => {
  try {
    const roomId = req.params.id;
    const version = parseInt(req.params.version);

    const layout = await RoomLayout.findOne({ room: roomId, version });
    if (!layout) {
      return res.status(404).json({ message: 'Layout version not found' });
    }

    // Make the restored version current first, then retire the others
    // (restoring the already-current version used to leave none current)
    layout.isCurrent = true;
    layout.markModified('isCurrent');
    layout.modifiedBy = req.user ? req.user.name : 'System';
    layout.modifiedByUserId = req.user ? req.user.userId : 'System';
    const savedLayout = await layout.save();
    await RoomLayout.updateMany({ room: roomId, _id: { $ne: layout._id } }, { isCurrent: false });

    // Update room calculated capacity
    await Room.findByIdAndUpdate(roomId, { calculatedCapacity: layout.calculatedCapacity });

    res.json(savedLayout);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get all reusable layout templates
exports.getTemplates = async (req, res) => {
  try {
    const templates = await RoomLayoutTemplate.find().sort({ name: 1 });
    res.json(templates);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Save layout elements as a reusable template
exports.saveTemplate = async (req, res) => {
  try {
    const { name, elements, gridRows, gridCols, rowLabels, colLabels, startRowLabel, startColLabel, rowLabelOrder, colLabelOrder } = req.body;
    if (!name) {
      return res.status(400).json({ message: 'Template name is required' });
    }

    // Overwrite if it exists, otherwise create new
    let template = await RoomLayoutTemplate.findOne({ name });
    if (template) {
      template.elements = elements;
      template.gridRows = gridRows || 15;
      template.gridCols = gridCols || 15;
      template.rowLabels = rowLabels || [];
      template.colLabels = colLabels || [];
      template.startRowLabel = startRowLabel || 'A';
      template.startColLabel = startColLabel || '1';
      template.rowLabelOrder = rowLabelOrder || 'asc';
      template.colLabelOrder = colLabelOrder || 'asc';
      await template.save();
      return res.json(template);
    }

    const newTemplate = new RoomLayoutTemplate({
      name,
      elements,
      gridRows: gridRows || 15,
      gridCols: gridCols || 15,
      rowLabels: rowLabels || [],
      colLabels: colLabels || [],
      startRowLabel: startRowLabel || 'A',
      startColLabel: startColLabel || '1',
      rowLabelOrder: rowLabelOrder || 'asc',
      colLabelOrder: colLabelOrder || 'asc'
    });

    const savedTemplate = await newTemplate.save();
    res.status(201).json(savedTemplate);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};
