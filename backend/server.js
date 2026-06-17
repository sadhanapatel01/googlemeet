require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const connectDB = require('./config/db');
const Message = require('./models/Message');

const app = express();
const server = http.createServer(app);
const { Server } = require('socket.io');

const io = new Server(server, {
    cors: {
        origin: process.env.CLIENT_URL || 'http://localhost:3000',
        methods: ['GET', 'POST']
    }
});

connectDB();

app.use(cors({
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    credentials: true
}));
app.use(express.json());
app.use('/uploads', express.static('uploads'));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/files', require('./routes/files'));

const rooms = new Map();

const emitRoomUpdate = (roomId, room) => {
    if (!room) return;
    io.to(roomId).emit('room-update', {
        participants: getParticipants(room),
        hostId: room.hostId
    });
};

const serializePoll = poll => {
    if (!poll) return null;
    return {
        id: poll.id,
        question: poll.question,
        options: poll.options.map(option => ({
            label: option.label,
            votes: option.votes
        })),
        votesByUser: Object.fromEntries(poll.votesByUser.entries()),
        createdBy: poll.createdBy,
        isActive: poll.isActive
    };
};

const broadcastPollUpdate = (roomId, room) => {
    if (!room) return;
    io.to(roomId).emit('poll-update', serializePoll(room.activePoll));
};

const broadcastNotes = (roomId, room) => {
    if (!room) return;
    io.to(roomId).emit('notes-update', {
        content: room.notes || '',
        updatedBy: room.notesUpdatedBy || 'System'
    });
};

io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication error'));
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        socket.user = decoded.user;
        next();
    } catch (err) {
        next(new Error('Authentication error'));
    }
});

const getParticipants = room => {
    if (!room) return [];
    return Array.from(room.members.values()).map(participant => ({
        ...participant,
        isHost: room.hostId === participant.socketId
    }));
};

const leaveRoom = (roomId, socket) => {
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;

    room.members.delete(socket.id);
    socket.currentRoomId = null;
    socket.to(roomId).emit('user-disconnected', socket.id);

    if (room.hostId === socket.id) {
        const nextEntry = room.members.values().next();
        if (!nextEntry.done) {
            room.hostId = nextEntry.value.socketId;
        }
    }

    if (room.members.size === 0) {
        rooms.delete(roomId);
    } else {
        emitRoomUpdate(roomId, room);
    }
};

io.on('connection', socket => {
    console.log('socket connected', socket.id, socket.user?.id);

    socket.on('join-room', ({ roomId }) => {
        if (!roomId) return;
        socket.currentRoomId = roomId;

        let room = rooms.get(roomId);
        if (!room) {
            room = {
                hostId: socket.id,
                members: new Map(),
                activePoll: null,
                notes: '',
                notesUpdatedBy: 'System'
            };
            rooms.set(roomId, room);
        }

        room.members.set(socket.id, {
            socketId: socket.id,
            userId: socket.user?.id,
            name: socket.user?.name,
            muted: false,
            videoEnabled: true,
            handRaised: false
        });

        socket.join(roomId);
        socket.to(roomId).emit('user-connected', socket.id);

        emitRoomUpdate(roomId, room);
        socket.emit('notes-update', {
            content: room.notes || '',
            updatedBy: room.notesUpdatedBy || 'System'
        });
        socket.emit('poll-update', serializePoll(room.activePoll));
    });

    socket.on('leave-room', ({ roomId }) => leaveRoom(roomId, socket));

    socket.on('signal', ({ target, signal }) => {
        if (!target) return;
        io.to(target).emit('signal', { from: socket.id, signal });
    });

    socket.on('message', async data => {
        try {
            const { roomId, text = '', type = 'text', fileName, fileUrl } = data;
            if (!roomId) return;
            const message = new Message({
                roomId,
                userId: socket.user.id,
                text: text.trim(),
                type,
                fileName,
                fileUrl
            });
            await message.save();

            const payload = {
                _id: message._id,
                roomId: message.roomId,
                text: message.text,
                fileName: message.fileName,
                fileUrl: message.fileUrl,
                type: message.type,
                date: message.date,
                userId: socket.user.id,
                userName: socket.user.name
            };
            io.to(roomId).emit('message', payload);
        } catch (err) {
            console.error('message error', err);
        }
    });

    socket.on('draw', data => {
        socket.to(data.roomId).emit('draw', data);
    });

    socket.on('clear', data => {
        socket.to(data.roomId).emit('clear');
    });

    socket.on('reaction', ({ roomId, emoji }) => {
        if (!roomId || typeof emoji !== 'string') return;
        const room = rooms.get(roomId);
        if (!room) return;
        io.to(roomId).emit('reaction', {
            emoji: emoji.slice(0, 4),
            userId: socket.user?.id,
            userName: socket.user?.name,
            timestamp: Date.now()
        });
    });

    socket.on('raise-hand', ({ roomId }) => {
        const room = rooms.get(roomId);
        if (!room) return;
        const participant = room.members.get(socket.id);
        if (!participant || participant.handRaised) return;
        participant.handRaised = true;
        emitRoomUpdate(roomId, room);
    });

    socket.on('lower-hand', ({ roomId, targetId }) => {
        const room = rooms.get(roomId);
        if (!room) return;
        const targetSocketId = targetId || socket.id;
        if (targetId && room.hostId !== socket.id) return;
        const participant = room.members.get(targetSocketId);
        if (!participant) return;
        participant.handRaised = false;
        emitRoomUpdate(roomId, room);
    });

    socket.on('create-poll', ({ roomId, question, options }) => {
        const room = rooms.get(roomId);
        if (!room || room.hostId !== socket.id) return;
        if (!question?.trim() || !Array.isArray(options) || options.length < 2) return;
        const sanitized = options.map(option => option?.toString()?.trim()).filter(Boolean);
        if (sanitized.length < 2) return;
        const pollId = crypto.randomUUID ? crypto.randomUUID() : `${roomId}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        room.activePoll = {
            id: pollId,
            question: question.trim(),
            options: sanitized.map(label => ({ label, votes: 0 })),
            votesByUser: new Map(),
            createdBy: socket.user?.id,
            isActive: true
        };
        broadcastPollUpdate(roomId, room);
    });

    socket.on('vote-poll', ({ roomId, optionIndex }) => {
        const room = rooms.get(roomId);
        const poll = room?.activePoll;
        if (!poll) return;
        const index = Number(optionIndex);
        if (!Number.isInteger(index) || index < 0 || index >= poll.options.length) return;
        const previous = poll.votesByUser.get(socket.user?.id);
        if (typeof previous === 'number') {
            poll.options[previous].votes = Math.max(0, poll.options[previous].votes - 1);
        }
        poll.options[index].votes += 1;
        poll.votesByUser.set(socket.user?.id, index);
        broadcastPollUpdate(roomId, room);
    });

    socket.on('close-poll', ({ roomId }) => {
        const room = rooms.get(roomId);
        if (!room || room.hostId !== socket.id || !room.activePoll) return;
        room.activePoll = null;
        broadcastPollUpdate(roomId, room);
    });

    socket.on('notes-update', ({ roomId, content }) => {
        const room = rooms.get(roomId);
        if (!room) return;
        room.notes = typeof content === 'string' ? content : '';
        room.notesUpdatedBy = socket.user?.name || 'Unknown';
        broadcastNotes(roomId, room);
    });

    socket.on('media-update', ({ roomId, muted, videoEnabled }) => {
        const room = rooms.get(roomId);
        if (!room) return;
        const participant = room.members.get(socket.id);
        if (!participant) return;
        if (typeof muted === 'boolean') participant.muted = muted;
        if (typeof videoEnabled === 'boolean') participant.videoEnabled = videoEnabled;
        emitRoomUpdate(roomId, room);
    });

    socket.on('mute-participant', ({ roomId, targetId }) => {
        const room = rooms.get(roomId);
        if (!room || room.hostId !== socket.id) return;
        const target = room.members.get(targetId);
        if (!target) return;
        target.muted = true;
        emitRoomUpdate(roomId, room);
        io.to(targetId).emit('force-mute');
    });

    socket.on('kick-participant', ({ roomId, targetId }) => {
        const room = rooms.get(roomId);
        if (!room || room.hostId !== socket.id) return;
        const targetSocket = io.sockets.sockets.get(targetId);
        if (targetSocket) {
            targetSocket.emit('force-leave', { message: 'Removed from meeting by host' });
            targetSocket.leave(roomId);
            targetSocket.disconnect(true);
        }
    });

    socket.on('disconnect', () => {
        leaveRoom(socket.currentRoomId, socket);
    });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
