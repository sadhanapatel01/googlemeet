import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import { useAuth } from '../contexts/AuthContext';

function Home() {
    const [roomId, setRoomId] = useState('');
    const navigate = useNavigate();
    const { user, logout } = useAuth();

    const createRoom = () => {
        const id = uuidv4();
        navigate(`/room/${id}`);
    };

    const joinRoom = () => {
        if (roomId.trim()) {
            navigate(`/room/${roomId.trim()}`);
        }
    };

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 px-4 py-10">
            <div className="mx-auto flex max-w-5xl flex-col gap-8 rounded-3xl border border-slate-800 bg-slate-900/80 p-8 shadow-2xl shadow-slate-950/40">
                <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <p className="text-sm uppercase tracking-widest text-cyan-400">Welcome back</p>
                        <h1 className="text-3xl font-semibold text-white">{user?.name || 'Participant'}</h1>
                        <p className="text-sm text-slate-400">{user?.email}</p>
                    </div>
                    <button
                        onClick={handleLogout}
                        className="rounded-2xl border border-slate-800 bg-slate-800/60 px-6 py-3 text-sm font-medium text-slate-100 transition hover:border-cyan-400 hover:text-white/80"
                    >
                        Logout
                    </button>
                </header>

                <section className="grid gap-6 md:grid-cols-[1.2fr,0.8fr]">
                    <div className="rounded-3xl border border-slate-800 bg-slate-950/50 p-6">
                        <h2 className="text-xl font-semibold text-white">Start or join a meeting</h2>
                        <p className="mt-1 text-sm text-slate-400">
                            Create a secure room instantly or enter someone&apos;s meeting ID to join their session.
                        </p>
                        <div className="mt-6 space-y-4">
                            <button
                                onClick={createRoom}
                                className="w-full rounded-2xl bg-cyan-500 px-4 py-3 text-base font-semibold text-slate-950 transition hover:bg-cyan-400"
                            >
                                Start a new meeting
                            </button>
                            <div className="space-y-2">
                                <label className="text-xs uppercase tracking-wider text-slate-400" htmlFor="room-id">
                                    Meeting ID
                                </label>
                                <div className="flex gap-3">
                                    <input
                                        id="room-id"
                                        value={roomId}
                                        onChange={e => setRoomId(e.target.value)}
                                        className="flex-1 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none"
                                        placeholder="paste or type id"
                                    />
                                    <button
                                        onClick={joinRoom}
                                        className="rounded-2xl border border-slate-800 bg-slate-800/60 px-4 py-3 text-sm font-medium text-white transition hover:border-cyan-400"
                                    >
                                        Join
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="rounded-3xl border border-slate-800 bg-slate-950/60 p-6">
                        <h3 className="text-lg font-semibold text-white">What you can do</h3>
                        <ul className="mt-4 space-y-3 text-sm text-slate-300">
                            <li>• Multi-user video with screen sharing and secure WebRTC transport.</li>
                            <li>• Persistent JWT auth + encrypted signaling.</li>
                            <li>• Chat, file sharing, and collaborative whiteboard synced via Socket.io.</li>
                            <li>• Host controls to mute or remove attendees.</li>
                        </ul>
                    </div>
                </section>
            </div>
        </div>
    );
}

export default Home;
