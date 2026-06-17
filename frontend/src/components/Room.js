import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import SimplePeer from "simple-peer";
import io from "socket.io-client";
import api from "../utils/axiosConfig";
import { useAuth } from "../contexts/AuthContext";

const SOCKET_SERVER_URL = process.env.REACT_APP_SOCKET_SERVER || "http://localhost:5000";

const ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:global.stun.twilio.com:3478?transport=udp" },
];

const SHARE_OPTIONS = [
    { id: "monitor", label: "Full screen" },
    { id: "window", label: "App window" },
    { id: "browser", label: "Browser tab" },
];

const REACTION_EMOJIS = ["👍", "🎉", "👏", "❤️", "🤔"];
const DRAW_COLOR = "#38bdf8";
const POLL_OPTION_LIMIT = 5;

function Room() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [participants, setParticipants] = useState([]);
    const [remoteStreams, setRemoteStreams] = useState({});
    const [mediaState, setMediaState] = useState({
        audio: true,
        video: true,
        sharingScreen: false,
    });
    const [chatMessages, setChatMessages] = useState([]);
    const [chatInput, setChatInput] = useState("");
    const [hostId, setHostId] = useState(null);
    const [poll, setPoll] = useState(null);
    const [pollFormOpen, setPollFormOpen] = useState(false);
    const [pollDraft, setPollDraft] = useState({ question: "", options: ["", ""] });
    const [notes, setNotes] = useState("");
    const [notesBy, setNotesBy] = useState("");
    const [reactionFeed, setReactionFeed] = useState([]);
    const [shareType, setShareType] = useState("monitor");
    const [socketId, setSocketId] = useState(null);
    const [fileUploading, setFileUploading] = useState(false);
    const [copyStatus, setCopyStatus] = useState("");
    const [connectionStatus, setConnectionStatus] = useState("good");
    const [autoVideoDisabled, setAutoVideoDisabled] = useState(false);
    const [isFullScreen, setIsFullScreen] = useState(false);

    const localVideoRef = useRef(null);
    const socketRef = useRef(null);
    const localStreamRef = useRef(null);
    const peersRef = useRef({});
    const screenStreamRef = useRef(null);
    const screenTrackRef = useRef(null);
    const chatEndRef = useRef(null);
    const fileInputRef = useRef(null);
    const canvasRef = useRef(null);
    const canvasCtxRef = useRef(null);
    const isDrawingRef = useRef(false);
    const lastPointRef = useRef(null);
    const remotePathsRef = useRef(new Map());
    const notesTimeoutRef = useRef(null);
    const reactionTimeoutsRef = useRef(new Map());

    const shareableLink = `${window.location.origin}/room/${id}`;
    const meetingCode = id?.slice(-8).toUpperCase();
    const remoteEntries = useMemo(() => Object.entries(remoteStreams), [remoteStreams]);
    const localParticipant = useMemo(() => participants.find(p => p.socketId === socketId), [
        participants,
        socketId,
    ]);
    const isHost = Boolean(socketId && hostId === socketId);
    const participantCount = participants.length;
    const videoEnabledCount = participants.filter(p => p.videoEnabled).length;
    const raisedHandsCount = participants.filter(p => p.handRaised).length;
    const connectionLabel = connectionStatus === "good" ? "Strong" : "Limited";
    const connectionPillClass = connectionStatus === "good" ? "bg-emerald-500" : "bg-amber-500";
    const addRemoteStream = useCallback((peerId, stream) => {
        setRemoteStreams(prev => ({ ...prev, [peerId]: stream }));
    }, []);

    const removePeer = useCallback(peerId => {
        setRemoteStreams(prev => {
            const copy = { ...prev };
            delete copy[peerId];
            return copy;
        });
        delete peersRef.current[peerId];
        remotePathsRef.current.delete(peerId);
    }, []);

    const createPeer = useCallback(
        (peerId, stream) => {
            const peer = new SimplePeer({
                initiator: true,
                trickle: false,
                stream,
                config: { iceServers: ICE_SERVERS },
            });

            peer.on("signal", signal => {
                socketRef.current?.emit("signal", { target: peerId, signal });
            });

            peer.on("stream", remoteStream => {
                addRemoteStream(peerId, remoteStream);
            });

            peer.on("error", () => removePeer(peerId));
            peer.on("close", () => removePeer(peerId));

            return peer;
        },
        [addRemoteStream, removePeer]
    );

    const addPeer = useCallback(
        (incomingSignal, peerId, stream) => {
            const peer = new SimplePeer({
                initiator: false,
                trickle: false,
                stream,
                config: { iceServers: ICE_SERVERS },
            });

            peer.on("signal", signal => {
                socketRef.current?.emit("signal", { target: peerId, signal });
            });

            peer.on("stream", remoteStream => {
                addRemoteStream(peerId, remoteStream);
            });

            peer.on("error", () => removePeer(peerId));
            peer.on("close", () => removePeer(peerId));

            peer.signal(incomingSignal);

            return peer;
        },
        [addRemoteStream, removePeer]
    );

    const emitDrawEvent = useCallback(payload => {
        socketRef.current?.emit("draw", payload);
    }, []);

    const resolveCanvasCtx = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        if (!canvasCtxRef.current) {
            const ctx = canvas.getContext("2d");
            if (!ctx) return null;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.lineWidth = 4;
            ctx.strokeStyle = DRAW_COLOR;
            canvasCtxRef.current = ctx;
        }
        return canvasCtxRef.current;
    }, []);

    const normalizedToPixels = useCallback(point => {
        const canvas = canvasRef.current;
        if (!canvas || !point) return null;
        return {
            x: point.x * canvas.width,
            y: point.y * canvas.height,
        };
    }, []);

    const drawLineOnCanvas = useCallback(
        (from, to, color = DRAW_COLOR) => {
            const ctx = resolveCanvasCtx();
            if (!ctx || !from || !to) return;
            const fromPixels = normalizedToPixels(from);
            const toPixels = normalizedToPixels(to);
            if (!fromPixels || !toPixels) return;
            ctx.strokeStyle = color;
            ctx.beginPath();
            ctx.moveTo(fromPixels.x, fromPixels.y);
            ctx.lineTo(toPixels.x, toPixels.y);
            ctx.stroke();
        },
        [normalizedToPixels, resolveCanvasCtx]
    );

    const clearCanvas = useCallback(() => {
        const ctx = resolveCanvasCtx();
        const canvas = canvasRef.current;
        if (!canvas || !ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        remotePathsRef.current.clear();
        lastPointRef.current = null;
    }, [resolveCanvasCtx]);

    const applyRemoteDraw = useCallback(
        data => {
            if (!data) return;
            if (data.action === "end") {
                remotePathsRef.current.delete(data.senderId);
                return;
            }
            const existing = remotePathsRef.current.get(data.senderId);
            const point = { x: data.x, y: data.y };
            if (data.action === "start" || !existing) {
                remotePathsRef.current.set(data.senderId, point);
                return;
            }
            drawLineOnCanvas(existing, point, data.color || DRAW_COLOR);
            remotePathsRef.current.set(data.senderId, point);
        },
        [drawLineOnCanvas]
    );

    const getNormalizedPoint = event => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        return {
            x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
            y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
        };
    };

    const handleCanvasPointerDown = event => {
        event.preventDefault();
        const point = getNormalizedPoint(event);
        if (!point) return;
        isDrawingRef.current = true;
        lastPointRef.current = point;
        emitDrawEvent({
            roomId: id,
            senderId: socketRef.current?.id,
            action: "start",
            x: point.x,
            y: point.y,
            color: DRAW_COLOR,
        });
    };

    const handleCanvasPointerMove = event => {
        if (!isDrawingRef.current) return;
        const point = getNormalizedPoint(event);
        if (!point || !lastPointRef.current) return;
        drawLineOnCanvas(lastPointRef.current, point);
        emitDrawEvent({
            roomId: id,
            senderId: socketRef.current?.id,
            action: "draw",
            x: point.x,
            y: point.y,
            color: DRAW_COLOR,
        });
        lastPointRef.current = point;
    };

    const handleCanvasPointerUp = () => {
        if (!isDrawingRef.current) return;
        isDrawingRef.current = false;
        lastPointRef.current = null;
        emitDrawEvent({
            roomId: id,
            senderId: socketRef.current?.id,
            action: "end",
        });
    };

    const handleClearBoard = () => {
        clearCanvas();
        socketRef.current?.emit("clear", { roomId: id });
    };
    const addReactionEntry = useCallback(reaction => {
        const entryId = `${Date.now()}-${Math.random()}`;
        setReactionFeed(prev => {
            const next = [...prev, { ...reaction, id: entryId }];
            return next.slice(-6);
        });
        const timeout = setTimeout(() => {
            setReactionFeed(prev => prev.filter(entry => entry.id !== entryId));
            reactionTimeoutsRef.current.delete(entryId);
        }, 3200);
        reactionTimeoutsRef.current.set(entryId, timeout);
    }, []);

    const handleAddReaction = emoji => {
        socketRef.current?.emit("reaction", { roomId: id, emoji });
    };

    const handleRaiseHand = () => {
        if (!localParticipant) return;
        if (localParticipant.handRaised) {
            socketRef.current?.emit("lower-hand", { roomId: id });
        } else {
            socketRef.current?.emit("raise-hand", { roomId: id });
        }
    };

    const handleMuteParticipant = targetId => {
        socketRef.current?.emit("mute-participant", { roomId: id, targetId });
    };

    const handleKickParticipant = targetId => {
        socketRef.current?.emit("kick-participant", { roomId: id, targetId });
    };

    const handleSendMessage = event => {
        event?.preventDefault();
        if (!chatInput.trim()) return;
        socketRef.current?.emit("message", { roomId: id, text: chatInput.trim() });
        setChatInput("");
    };

    const handleFileSelect = async event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setFileUploading(true);
        try {
            const formData = new FormData();
            formData.append("file", file);
            const { data } = await api.post("/api/files", formData);
            socketRef.current?.emit("message", {
                roomId: id,
                type: "file",
                fileUrl: data.fileUrl,
                fileName: data.fileName,
            });
        } catch (err) {
            console.error("Upload failed", err);
        } finally {
            setFileUploading(false);
        }
    };

    const handleNotesChange = value => {
        setNotes(value);
        if (notesTimeoutRef.current) clearTimeout(notesTimeoutRef.current);
        notesTimeoutRef.current = setTimeout(() => {
            socketRef.current?.emit("notes-update", { roomId: id, content: value });
        }, 900);
    };

    const handlePollOptionChange = (index, value) => {
        setPollDraft(prev => {
            const options = [...prev.options];
            options[index] = value;
            return { ...prev, options };
        });
    };

    const addPollOption = () => {
        setPollDraft(prev => {
            if (prev.options.length >= POLL_OPTION_LIMIT) return prev;
            return { ...prev, options: [...prev.options, ""] };
        });
    };

    const removePollOption = index => {
        setPollDraft(prev => {
            if (prev.options.length <= 2) return prev;
            const options = prev.options.filter((_, idx) => idx !== index);
            return { ...prev, options };
        });
    };

    const handlePollSubmit = event => {
        event.preventDefault();
        const question = pollDraft.question.trim();
        const options = pollDraft.options.map(option => option.trim()).filter(Boolean);
        if (!question || options.length < 2) return;
        socketRef.current?.emit("create-poll", { roomId: id, question, options });
        setPollFormOpen(false);
        setPollDraft({ question: "", options: ["", ""] });
    };

    const handleVote = optionIndex => {
        socketRef.current?.emit("vote-poll", { roomId: id, optionIndex });
    };

    const handleClosePoll = () => {
        if (isHost && poll) {
            socketRef.current?.emit("close-poll", { roomId: id });
        }
    };

    const copyMeetingLink = async () => {
        try {
            await navigator.clipboard.writeText(shareableLink);
            setCopyStatus("Copied!");
            setTimeout(() => setCopyStatus(""), 1200);
        } catch (err) {
            console.error("Copy failed", err);
            setCopyStatus("Unable to copy");
            setTimeout(() => setCopyStatus(""), 1200);
        }
    };

    const openCalendar = provider => {
        const title = encodeURIComponent("Google Meet Clone call");
        const description = encodeURIComponent(`Join via ${shareableLink}`);
        const start = new Date();
        const end = new Date(start.getTime() + 60 * 60 * 1000);
        const formatDate = date => date.toISOString().replace(/[-:]|\.\d{3}/g, "");
        const dates = `${formatDate(start)}/${formatDate(end)}`;
        let url = "";
        if (provider === "google") {
            url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${description}&dates=${dates}&location=${encodeURIComponent(
                shareableLink
            )}`;
        } else {
            url = `https://outlook.live.com/calendar/0/deeplink/compose?subject=${title}&body=${description}&startdt=${start.toISOString()}&enddt=${end.toISOString()}&location=${encodeURIComponent(
                shareableLink
            )}`;
        }
        window.open(url, "_blank", "noopener,noreferrer");
    };

    const handleShareTypeChange = value => {
        setShareType(value);
    };

    const toggleFullScreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        } else if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    };

    const stopScreenShare = useCallback(() => {
        const screenTrack = screenTrackRef.current;
        if (!screenTrack) return;
        const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
        Object.values(peersRef.current).forEach(peer => {
            if (cameraTrack) {
                peer.replaceTrack(screenTrack, cameraTrack, localStreamRef.current);
            }
        });
        screenTrack.stop();
        screenTrackRef.current = null;
        screenStreamRef.current?.getTracks().forEach(track => track.stop());
        screenStreamRef.current = null;
        if (localVideoRef.current && localStreamRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
        }
        setMediaState(prev => ({ ...prev, sharingScreen: false }));
    }, []);

    const shareScreen = useCallback(async () => {
        if (mediaState.sharingScreen) {
            stopScreenShare();
            return;
        }
        if (!navigator.mediaDevices?.getDisplayMedia) {
            alert("Screen sharing is not supported in this browser.");
            return;
        }
        try {
            const screenStream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    cursor: "always",
                    displaySurface: shareType,
                },
            });
            screenStreamRef.current = screenStream;
            const screenTrack = screenStream.getVideoTracks()[0];
            screenTrackRef.current = screenTrack;
            const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
            Object.values(peersRef.current).forEach(peer => {
                if (cameraTrack) {
                    peer.replaceTrack(cameraTrack, screenTrack, localStreamRef.current);
                }
            });
            if (localVideoRef.current) {
                localVideoRef.current.srcObject = screenStream;
            }
            screenTrack.onended = stopScreenShare;
            setMediaState(prev => ({ ...prev, sharingScreen: true }));
        } catch (err) {
            console.error("Screen share error", err);
            alert("Unable to share screen.");
        }
    }, [mediaState.sharingScreen, shareType, stopScreenShare]);

    const toggleAudio = () => {
        const track = localStreamRef.current?.getAudioTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        setMediaState(prev => ({ ...prev, audio: track.enabled }));
    };

    const toggleVideo = () => {
        const track = localStreamRef.current?.getVideoTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        setMediaState(prev => ({ ...prev, video: track.enabled }));
    };

    const handleLeave = () => {
        navigate("/");
    };
    useEffect(() => {
        const resizeCanvas = () => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const parent = canvas.parentElement;
            if (!parent) return;
            canvas.width = parent.clientWidth;
            canvas.height = 220;
            canvasCtxRef.current = null;
        };
        resizeCanvas();
        window.addEventListener("resize", resizeCanvas);
        return () => window.removeEventListener("resize", resizeCanvas);
    }, []);

    useEffect(() => {
        const handler = () => setIsFullScreen(Boolean(document.fullscreenElement));
        document.addEventListener("fullscreenchange", handler);
        return () => document.removeEventListener("fullscreenchange", handler);
    }, []);

    useEffect(() => {
        return () => {
            reactionTimeoutsRef.current.forEach(timeout => clearTimeout(timeout));
            if (notesTimeoutRef.current) clearTimeout(notesTimeoutRef.current);
        };
    }, []);

    useEffect(() => {
        const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (!connection) return undefined;
        const evaluate = () => {
            const type = connection.effectiveType || "";
            const isPoor = /(2g|3g|slow-2g)/.test(type);
            setConnectionStatus(isPoor ? "limited" : "good");
            const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
            if (!cameraTrack) return;
            if (isPoor && cameraTrack.enabled && !autoVideoDisabled) {
                cameraTrack.enabled = false;
                setMediaState(prev => ({ ...prev, video: false }));
                setAutoVideoDisabled(true);
            } else if (!isPoor && autoVideoDisabled) {
                cameraTrack.enabled = true;
                setMediaState(prev => ({ ...prev, video: true }));
                setAutoVideoDisabled(false);
            }
        };
        evaluate();
        connection.addEventListener("change", evaluate);
        return () => connection.removeEventListener("change", evaluate);
    }, [autoVideoDisabled]);

    useEffect(() => {
        let cancelled = false;
        const loadMessages = async () => {
            try {
                const { data } = await api.get(`/api/messages/${id}`);
                if (!cancelled) setChatMessages(data);
            } catch (err) {
                console.error("Unable to load chat history", err);
            }
        };
        loadMessages();
        return () => {
            cancelled = true;
        };
    }, [id]);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [chatMessages]);

    useEffect(() => {
        const init = async () => {
            const token = localStorage.getItem("token");
            if (!token) {
                navigate("/login");
                return;
            }
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
                localStreamRef.current = stream;
                if (localVideoRef.current) {
                    localVideoRef.current.srcObject = stream;
                }
            } catch (err) {
                alert("Camera/Mic permission required");
                navigate("/");
                return;
            }

            const socket = io(SOCKET_SERVER_URL, {
                auth: { token },
            });
            socketRef.current = socket;

            socket.on("connect", () => {
                setSocketId(socket.id);
                socket.emit("join-room", { roomId: id });
            });

            socket.on("connect_error", err => {
                console.error("Socket connect error", err);
                alert("Unable to join meeting. Please sign in again.");
                navigate("/login");
            });

            socket.on("user-connected", peerId => {
                const peer = createPeer(peerId, localStreamRef.current);
                peersRef.current[peerId] = peer;
            });

            socket.on("signal", ({ from, signal }) => {
                if (peersRef.current[from]) {
                    peersRef.current[from].signal(signal);
                } else {
                    const peer = addPeer(signal, from, localStreamRef.current);
                    peersRef.current[from] = peer;
                }
            });

            socket.on("user-disconnected", peerId => {
                peersRef.current[peerId]?.destroy();
                removePeer(peerId);
            });

            socket.on("room-update", payload => {
                setParticipants(payload?.participants || []);
                setHostId(payload?.hostId || null);
            });

            socket.on("message", message => {
                setChatMessages(prev => [...prev, message]);
            });

            socket.on("notes-update", payload => {
                setNotes(payload?.content || "");
                setNotesBy(payload?.updatedBy || "System");
            });

            socket.on("poll-update", payload => {
                setPoll(payload);
            });

            socket.on("reaction", reaction => {
                addReactionEntry(reaction);
            });

            socket.on("force-mute", () => {
                const track = localStreamRef.current?.getAudioTracks()[0];
                if (track) track.enabled = false;
                setMediaState(prev => ({ ...prev, audio: false }));
            });

            socket.on("force-leave", payload => {
                alert(payload?.message || "You were removed from the meeting.");
                navigate("/");
            });

            socket.on("draw", applyRemoteDraw);
            socket.on("clear", clearCanvas);
        };

        init();

        return () => {
            Object.values(peersRef.current).forEach(peer => peer.destroy());
            localStreamRef.current?.getTracks().forEach(track => track.stop());
            screenStreamRef.current?.getTracks().forEach(track => track.stop());
            socketRef.current?.disconnect();
        };
    }, [id, navigate, createPeer, addPeer, removePeer, addReactionEntry, applyRemoteDraw, clearCanvas]);

    const participantLabel = participant => participant?.name || "Guest";
    const videoGridClasses = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3";
    const chartBars = [42, 64, 54, 70, 60];
    return (
        <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
            <div className="flex flex-1 flex-col gap-4 p-4 lg:flex-row lg:p-6">
                <div className="flex flex-1 flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-4 shadow-2xl">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <p className="text-xs uppercase tracking-wider text-slate-500">Meeting code</p>
                            <p className="text-3xl font-semibold text-white">{meetingCode}</p>
                        </div>
                        <div className={`rounded-full px-3 py-1 text-xs font-semibold ${connectionPillClass}`}>
                            {connectionLabel} connection
                        </div>
                    </div>
                    <div className="relative flex-1 overflow-hidden rounded-3xl border border-slate-800 bg-slate-950/40 p-3">
                        <div className={`grid gap-3 ${videoGridClasses}`}>
                            <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-black">
                                <video
                                    ref={localVideoRef}
                                    autoPlay
                                    muted
                                    playsInline
                                    className="h-full w-full object-cover"
                                />
                                <div className="absolute bottom-3 left-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white">
                                    {user?.name || "You"} (You)
                                </div>
                            </div>
                            {remoteEntries.map(([peerId, stream]) => (
                                <div
                                    key={peerId}
                                    className={`relative overflow-hidden rounded-2xl border ${
                                        "border-slate-800"
                                    } bg-black`}
                                >
                                    <video
                                        ref={video => {
                                            if (video && stream) video.srcObject = stream;
                                        }}
                                        autoPlay
                                        playsInline
                                        className="h-full w-full object-cover"
                                    />
                                    <div className="absolute bottom-3 left-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white">
                                        {participantLabel(participants.find(p => p.socketId === peerId)) || "Guest"}
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-4">
                            <div className="flex gap-2">
                                {reactionFeed.map(reaction => (
                                    <span key={reaction.id} className="rounded-full bg-white/20 px-3 py-1 text-xs">
                                        {reaction.emoji} {reaction.userName}
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            onClick={toggleAudio}
                            className="flex-1 rounded-2xl border border-slate-800 bg-slate-800/80 px-4 py-2 text-sm font-semibold text-white transition hover:border-cyan-400"
                        >
                            {mediaState.audio ? "Mute" : "Unmute"}
                        </button>
                        <button
                            onClick={toggleVideo}
                            className="flex-1 rounded-2xl border border-slate-800 bg-slate-800/80 px-4 py-2 text-sm font-semibold text-white transition hover:border-cyan-400"
                        >
                            {mediaState.video ? "Stop video" : "Start video"}
                        </button>
                        <button
                            onClick={shareScreen}
                            className="flex-1 rounded-2xl border border-slate-800 bg-slate-800/80 px-4 py-2 text-sm font-semibold text-white transition hover:border-cyan-400"
                        >
                            {mediaState.sharingScreen ? "Stop share" : "Share screen"}
                        </button>
                        <button
                            onClick={handleRaiseHand}
                            className="flex-1 rounded-2xl border border-slate-800 bg-slate-800/80 px-4 py-2 text-sm font-semibold text-white transition hover:border-cyan-400"
                        >
                            {localParticipant?.handRaised ? "Lower hand" : "Raise hand"}
                        </button>
                        <button
                            onClick={toggleFullScreen}
                            className="rounded-2xl border border-slate-800 bg-slate-800/80 px-4 py-2 text-sm font-semibold text-white transition hover:border-cyan-400"
                        >
                            {isFullScreen ? "Exit full screen" : "Full screen"}
                        </button>
                        <button
                            onClick={handleLeave}
                            className="rounded-2xl bg-rose-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-400"
                        >
                            Leave
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-400">
                        {SHARE_OPTIONS.map(option => (
                            <button
                                key={option.id}
                                onClick={() => handleShareTypeChange(option.id)}
                                className={`rounded-full px-3 py-1 transition ${
                                    shareType === option.id
                                        ? "bg-slate-200 text-slate-950"
                                        : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
                                }`}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="flex w-full flex-col gap-4 lg:w-[360px]">
                    <section className="flex flex-col gap-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-4">
                        <div className="flex items-center justify-between text-xs uppercase tracking-widest text-slate-400">
                            <span>Participants ({participantCount})</span>
                            <span>{isHost ? "You are the host" : "You are a participant"}</span>
                        </div>
                        <div className="space-y-2 max-h-64 overflow-y-auto pr-2">
                            {participants.map(participant => (
                                <div
                                    key={participant.socketId}
                                    className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950/40 px-3 py-2"
                                >
                                    <div>
                                        <p className="text-sm font-semibold text-white">
                                            {participant.name || "Guest"}
                                            {participant.socketId === hostId && (
                                                <span className="ml-2 text-xs font-medium text-emerald-300">Host</span>
                                            )}
                                        </p>
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                                            <span>{participant.muted ? "Muted" : "Mic on"}</span>
                                            {!participant.videoEnabled && <span>Video off</span>}
                                            {participant.handRaised && <span>? Raised</span>}
                                        </div>
                                    </div>
                                    {isHost && participant.socketId !== socketId && (
                                        <div className="flex gap-2">
                                            <button
                                                onClick={() => handleMuteParticipant(participant.socketId)}
                                                className="rounded-full border border-slate-800 px-3 py-1 text-xs text-white"
                                            >
                                                Mute
                                            </button>
                                            <button
                                                onClick={() => handleKickParticipant(participant.socketId)}
                                                className="rounded-full border border-rose-500 px-3 py-1 text-xs text-rose-300"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                    <section className="flex flex-col gap-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-4">
                        <div className="flex items-center justify-between text-xs uppercase tracking-widest text-slate-400">
                            <span>Chat</span>
                            <span>{fileUploading ? "Uploading�" : "Real-time"}</span>
                        </div>
                        <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/60 p-3 text-sm">
                            {chatMessages.map(message => (
                                <div
                                    key={message._id}
                                    className="space-y-1 rounded-2xl border border-slate-800 bg-slate-900/70 px-3 py-2"
                                >
                                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                                        {message.userName || "System"}
                                    </p>
                                    {message.type === "file" ? (
                                        <a
                                            href={message.fileUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-sm text-cyan-300 underline"
                                        >
                                            {message.fileName || "Download attachment"}
                                        </a>
                                    ) : (
                                        <p className="text-white">{message.text}</p>
                                    )}
                                </div>
                            ))}
                            <div ref={chatEndRef} />
                        </div>
                        <form onSubmit={handleSendMessage} className="flex gap-2">
                            <textarea
                                value={chatInput}
                                onChange={e => setChatInput(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === "Enter" && !e.shiftKey) {
                                        handleSendMessage(e);
                                    }
                                }}
                                placeholder="Type a message or paste a link"
                                className="flex-1 rounded-2xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                                rows={1}
                            />
                            <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelect} />
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="rounded-2xl border border-slate-800 px-3 py-2 text-xs font-semibold text-slate-200"
                            >
                                Attach
                            </button>
                            <button
                                type="submit"
                                className="rounded-2xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
                            >
                                Send
                            </button>
                        </form>
                        <div className="flex flex-wrap gap-2 text-xs text-slate-400">
                            <span>Quick reactions</span>
                            {REACTION_EMOJIS.map(emoji => (
                                <button
                                    key={emoji}
                                    onClick={() => handleAddReaction(emoji)}
                                    className="rounded-full border border-slate-800 px-3 py-1 text-sm text-white"
                                >
                                    {emoji}
                                </button>
                            ))}
                        </div>
                    </section>
                </div>
            </div>
            <div className="flex flex-col gap-4 p-4 lg:flex-row lg:p-6">
                <section className="flex-1 rounded-3xl border border-slate-800 bg-slate-900/70 p-4">
                    <div className="flex items-center justify-between">
                        <span className="text-xs uppercase tracking-widest text-slate-400">Whiteboard</span>
                        <button
                            onClick={handleClearBoard}
                            className="text-xs font-semibold text-rose-400 hover:text-rose-300"
                        >
                            Clear board
                        </button>
                    </div>
                    <div className="mt-3 h-[280px] w-full max-w-full overflow-hidden rounded-2xl border border-slate-800 bg-black">
                        <canvas
                            ref={canvasRef}
                            className="h-full w-full block"
                            onPointerDown={handleCanvasPointerDown}
                            onPointerMove={handleCanvasPointerMove}
                            onPointerUp={handleCanvasPointerUp}
                            onPointerLeave={handleCanvasPointerUp}
                            style={{ display: "block", width: "100%", height: "100%" }}
                        />
                    </div>
                </section>
                <section className="flex w-full flex-col gap-4 lg:w-[360px]">
                    <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-4">
                        <div className="flex items-center justify-between text-xs uppercase tracking-widest text-slate-400">
                            <span>Polls & Q&A</span>
                            {isHost && (
                                <button
                                    onClick={() => setPollFormOpen(prev => !prev)}
                                    className="text-xs font-semibold text-cyan-300"
                                >
                                    {pollFormOpen ? "Close" : "Create poll"}
                                </button>
                            )}
                        </div>
                        {pollFormOpen && isHost && (
                            <form onSubmit={handlePollSubmit} className="mt-3 space-y-2">
                                <input
                                    value={pollDraft.question}
                                    onChange={e => setPollDraft(prev => ({ ...prev, question: e.target.value }))}
                                    placeholder="Poll question"
                                    className="w-full rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                                />
                                {pollDraft.options.map((option, index) => (
                                    <div key={`draft-${index}`} className="flex gap-2">
                                        <input
                                            value={option}
                                            onChange={e => handlePollOptionChange(index, e.target.value)}
                                            placeholder={`Option ${index + 1}`}
                                            className="flex-1 rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                                        />
                                        {pollDraft.options.length > 2 && (
                                            <button
                                                type="button"
                                                onClick={() => removePollOption(index)}
                                                className="text-xs font-semibold text-rose-400"
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                ))}
                                <div className="flex items-center justify-between text-xs text-slate-400">
                                    <button
                                        type="button"
                                        onClick={addPollOption}
                                        disabled={pollDraft.options.length >= POLL_OPTION_LIMIT}
                                        className="text-cyan-300 disabled:text-slate-500"
                                    >
                                        Add option
                                    </button>
                                    <button
                                        type="submit"
                                        className="rounded-2xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
                                    >
                                        Publish poll
                                    </button>
                                </div>
                            </form>
                        )}
                        {poll ? (
                            <div className="mt-4 space-y-2 text-sm">
                                <p className="text-white">{poll.question}</p>
                                {poll.options.map((option, index) => (
                                    <button
                                        key={`${option.label}-${index}`}
                                        type="button"
                                        onClick={() => handleVote(index)}
                                        className="w-full rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-left text-sm text-white"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span>{option.label}</span>
                                            <span className="text-xs text-slate-400">{option.votes} votes</span>
                                        </div>
                                        {poll.votesByUser?.[user?.id] === index && (
                                            <p className="mt-1 text-xs text-emerald-400">Your vote</p>
                                        )}
                                    </button>
                                ))}
                                <div className="flex items-center justify-between text-xs text-slate-400">
                                    <span>{Object.keys(poll.votesByUser || {}).length} participants voted</span>
                                    {isHost && (
                                        <button onClick={handleClosePoll} className="text-rose-400">
                                            Close poll
                                        </button>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <p className="mt-3 text-sm text-slate-400">No poll active.</p>
                        )}
                    </div>
                    <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-4">
                        <div className="flex items-center justify-between text-xs uppercase tracking-widest text-slate-400">
                            <span>Shared notes</span>
                            <span className="text-emerald-300">Live</span>
                        </div>
                        <textarea
                            value={notes}
                            onChange={e => handleNotesChange(e.target.value)}
                            rows={4}
                            className="mt-3 w-full rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                            placeholder="Capture decisions, action items, links..."
                        />
                        <p className="mt-2 text-xs text-slate-400">Last updated by {notesBy || "System"}.</p>
                    </div>
                    <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-4 text-sm">
                        <p className="text-xs uppercase tracking-widest text-slate-400">Meeting info</p>
                        <div className="mt-3 flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2">
                                <p className="truncate text-white">{shareableLink}</p>
                                <button
                                    onClick={copyMeetingLink}
                                    className="rounded-full border border-slate-800 px-3 py-1 text-xs text-white"
                                >
                                    Copy
                                </button>
                            </div>
                            {copyStatus && <p className="text-xs text-emerald-400">{copyStatus}</p>}
                            <div className="flex flex-wrap gap-2 text-xs">
                                <button
                                    onClick={() => openCalendar("google")}
                                    className="rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-white"
                                >
                                    Google Calendar
                                </button>
                                <button
                                    onClick={() => openCalendar("outlook")}
                                    className="rounded-2xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-white"
                                >
                                    Outlook
                                </button>
                            </div>
                            <div className="mt-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
                                <div className="text-xs uppercase tracking-widest text-slate-400">Usage chart</div>
                                <div className="mt-2 flex h-28 items-end gap-2">
                                    {chartBars.map((value, index) => (
                                        <div key={index} className="flex-1">
                                            <div
                                                className="h-full rounded-full bg-gradient-to-b from-cyan-400 to-sky-600"
                                                style={{ height: `${value}%`, minHeight: "12px" }}
                                            />
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-2 flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-slate-500">
                                    <span>Meeting</span>
                                    <span>Chat</span>
                                </div>
                            </div>
                            <div className="space-y-1 text-xs text-slate-400">
                                <p>Participants: {participantCount}</p>
                                <p>Video on: {videoEnabledCount}</p>
                                <p>Raised hands: {raisedHandsCount}</p>
                                <p>Security: DTLS/SRTP media encryption</p>
                            </div>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}

export default Room;

