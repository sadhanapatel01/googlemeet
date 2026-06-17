const mongoose = require('mongoose');

const MessageSchema = new mongoose.Schema({
    roomId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, default: '' },
    type: { type: String, enum: ['text', 'file', 'system'], default: 'text' },
    fileName: { type: String },
    fileUrl: { type: String },
    date: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Message', MessageSchema);
