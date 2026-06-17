import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../utils/axiosConfig';
import { useAuth } from '../contexts/AuthContext';

function Login() {
    const [form, setForm] = useState({ email: '', password: '' });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();
    const { refreshUser } = useAuth();

    const handleChange = e => {
        setForm(prev => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handleSubmit = async e => {
        e.preventDefault();
        setLoading(true);
        setError('');
        try {
            const response = await api.post('/api/auth/login', form);
            const token = response.data.token;
            if (token) {
                localStorage.setItem('token', token);
                await refreshUser();
                navigate('/');
            }
        } catch (err) {
            setError(err?.response?.data?.msg || 'Login failed');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 px-4">
            <form
                className="w-full max-w-md space-y-6 rounded-3xl border border-slate-800 bg-slate-900/80 p-8 shadow-xl shadow-slate-950/40 backdrop-blur"
                onSubmit={handleSubmit}
            >
                <h1 className="text-center text-3xl font-semibold text-white">Welcome back</h1>
                {error && (
                    <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-red-300">
                        {error}
                    </div>
                )}
                <div className="space-y-2">
                    <label className="text-sm text-slate-400" htmlFor="email">
                        Email
                    </label>
                    <input
                        id="email"
                        name="email"
                        type="email"
                        value={form.email}
                        onChange={handleChange}
                        required
                        className="w-full rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-white focus:border-cyan-400 focus:outline-none"
                    />
                </div>
                <div className="space-y-2">
                    <label className="text-sm text-slate-400" htmlFor="password">
                        Password
                    </label>
                    <input
                        id="password"
                        name="password"
                        type="password"
                        value={form.password}
                        onChange={handleChange}
                        required
                        className="w-full rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3 text-white focus:border-cyan-400 focus:outline-none"
                    />
                </div>
                <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-2xl bg-cyan-500 px-4 py-3 text-base font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {loading ? 'Signing in…' : 'Sign in'}
                </button>
                <p className="text-center text-sm text-slate-400">
                    Don’t have an account?{' '}
                    <Link to="/register" className="font-semibold text-white underline-offset-4 hover:text-white/80">
                        Create one
                    </Link>
                </p>
            </form>
        </div>
    );
}

export default Login;
