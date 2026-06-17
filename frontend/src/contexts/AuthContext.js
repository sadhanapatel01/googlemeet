import { createContext, useContext, useEffect, useCallback, useMemo, useState } from 'react';
import api from '../utils/axiosConfig';

const AuthContext = createContext({
    user: null,
    loading: true,
    refreshUser: async () => {},
    logout: () => {}
});

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem('user'));
        } catch {
            return null;
        }
    });
    const [loading, setLoading] = useState(true);

    const refreshUser = useCallback(async () => {
        const token = localStorage.getItem('token');
        if (!token) {
            setUser(null);
            return null;
        }
        try {
            const { data } = await api.get('/api/auth/me');
            setUser(data);
            localStorage.setItem('user', JSON.stringify(data));
            return data;
        } catch (err) {
            console.error('Unable to refresh user', err);
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            setUser(null);
            return null;
        }
    }, []);

    const logout = useCallback(() => {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
    }, []);

    useEffect(() => {
        refreshUser().finally(() => setLoading(false));
    }, [refreshUser]);

    const value = useMemo(() => ({
        user,
        loading,
        refreshUser,
        logout
    }), [user, loading, refreshUser, logout]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
