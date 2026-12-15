/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { api } from '../services/api';
import { initAutoFlush, stopAutoFlush, flushOnLogout } from '../services/activityLogService';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

// Clear stale or corrupted Supabase refresh tokens from localStorage when 400 refresh_token occurs
const purgeCorruptSupabaseTokens = () => {
  if (typeof localStorage === 'undefined') return;
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
};

export const AuthProvider = ({ children }) => {
  const [activeUser, setActiveUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [tenantName, setTenantName] = useState('');
  const [loading, setLoading] = useState(true);
  const profileCheckRef = useRef(0);

  const applyProfile = useCallback((profile) => {
    if (!profile || profile.is_active === false) return;
    setActiveUser(profile);
    setTenantName(profile.tenant_name || '');
    setIsAuthenticated(true);
    setLoading(false);
    api.setSessionData(
      profile.tenant_id,
      profile.id,
      profile.overhead_pct,
      profile.whatsapp_number,
      profile.whatsapp_token,
      profile.whatsapp_enabled,
      profile.branch_id,
      profile.role
    );
    initAutoFlush();
  }, []);

  const clearAuth = useCallback(() => {
    profileCheckRef.current += 1;
    setIsAuthenticated(false);
    setActiveUser(null);
    setTenantName('');
    setLoading(false);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('bv_cached_profile');
    }
    api.setSessionData(null, null, null, null, null, false, null, null);
    stopAutoFlush();
  }, []);

  const checkCurrentAuth = useCallback(async () => {
    const request = ++profileCheckRef.current;
    try {
      const { data, error } = await supabase.auth.getSession();
      if (request !== profileCheckRef.current) return null;
      if (error) throw error;
      if (!data?.session?.user) {
        clearAuth();
        return null;
      }
      const profile = await api.revalidateProfile();
      if (request !== profileCheckRef.current) return null;
      applyProfile(profile);
      return profile;
    } catch (error) {
      if (request !== profileCheckRef.current) return null;
      const message = String(error.message || '').toLowerCase();
      const invalidSession = message.includes('refresh token') || error.status === 400;
      const deniedAccount = ['ACCOUNT_ACCESS_DENIED', '42501'].includes(error.code);
      if (invalidSession) purgeCorruptSupabaseTokens();
      clearAuth();
      if (invalidSession || deniedAccount) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
      return null;
    }
  }, [applyProfile, clearAuth]);

  useEffect(() => {
    void checkCurrentAuth();
    let refreshTimer;
    const refreshProfile = () => { void checkCurrentAuth(); };
    window.addEventListener('focus', refreshProfile);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        clearTimeout(refreshTimer);
        clearAuth();
      } else if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
        // Supabase auth callbacks must finish before querying the profile again.
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(refreshProfile, 0);
      }
    });

    return () => {
      clearTimeout(refreshTimer);
      window.removeEventListener('focus', refreshProfile);
      subscription.unsubscribe();
    };
  }, [clearAuth, checkCurrentAuth]);

  const logout = useCallback(async () => {
    try {
      await flushOnLogout();
      await api.logout();
      clearAuth();
    } catch (e) {
      console.warn('Logout error:', e);
      purgeCorruptSupabaseTokens();
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      clearAuth();
      window.location.reload();
    }
  }, [clearAuth]);

  const value = useMemo(() => ({
    isAuthenticated,
    activeUser,
    user: activeUser,
    profile: activeUser,
    tenantName,
    loading,
    logout,
    signOut: logout,
    checkCurrentAuth,
    applyProfile,
    clearAuth
  }), [isAuthenticated, activeUser, tenantName, loading, logout, checkCurrentAuth, applyProfile, clearAuth]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
