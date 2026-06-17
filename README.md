# Google Meet Clone

A full-stack video conferencing and collaboration app built with WebRTC and Socket.io, aiming to replicate core features of Google Meet.

## Features

- Video calling (multi-user)
- Screen sharing
- File sharing
- Whiteboard for drawing/writing
- Data encryption (TLS for signaling + optional end-to-end encryption for media)
- User authentication (JWT)

## Technologies

- Frontend: React, Simple-Peer (WebRTC wrapper), Socket.io-client
- Backend: Node.js, Express, Socket.io, MongoDB

## Setup

### Backend

```bash
cd backend
npm install
cp .env.example .env    # or create your own .env with MONGO_URI, JWT_SECRET, CLIENT_URL
npm run dev
```

### Frontend

```bash
cd frontend
npm install
cp .env .env.local      # ensure REACT_APP_SOCKET_SERVER and REACT_APP_API_URL are set
npm start
```

## Next Steps

1. **Screen sharing**: modify `Room` component to call `getDisplayMedia` and broadcast the track to peers.
2. **Whiteboard**: implement a `<canvas>` in `Room` and sync drawing events through Socket.io (`draw` event).
3. **File sharing**: upload files to server or use peer-to-peer data channels.
4. **Encryption**: leverage TLS on backend, configure `STUN/TURN` servers and consider end-to-end SRTP keys with `simple-peer`.
5. **User auth/UI flows**: protect routes, show logged-in user, logout.

## Security

- All API requests require JWT in `Authorization` header. The backend includes middleware (`middleware/auth.js`) to verify tokens.
- Socket.io connections verify tokens during the handshake, rejecting unauthenticated clients.
- For development use `HTTP`/`WS`. In production always deploy behind TLS/HTTPS and use `WSS` for Socket.io; you can supply your own SSL certificates or use a reverse proxy like NGINX.
- WebRTC media is encrypted with DTLS/SRTP by default; you don't need to add additional encryption for voice/video.
- Sensitive data (passwords) are hashed with bcrypt before storage. You can enable MongoDB at-rest encryption if needed.
- Configure TURN servers (and include credentials via environment variables) to support peers behind restrictive NATs.
- To set environment variables, copy `.env.example` in the backend and fill in values (e.g. `JWT_SECRET`).

## Additional Resources

- [WebRTC Samples](https://webrtc.github.io/samples/)
- [Socket.io Documentation](https://socket.io/docs/v4)

---

This project is intended for learning and experimentation. Develop features iteratively and test across multiple clients to replicate Google Meet functionality.