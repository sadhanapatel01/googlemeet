const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Message = require('../models/Message');

// GET messages for a room
router.get('/:roomId', auth, async (req, res) => {
    try {
        const messages = await Message.find({ roomId: req.params.roomId })
            .sort('date')
            .populate('userId', 'name');

        const formatted = messages.map(m => ({
            _id: m._id,
            roomId: m.roomId,
            text: m.text,
            fileName: m.fileName,
            fileUrl: m.fileUrl,
            type: m.type,
            date: m.date,
            userId: m.userId._id,
            userName: m.userId.name
        }));

        res.json(formatted);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server error');
    }
});

module.exports = router;
