import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { staffAccounts } from '../../services/modules/staffAccounts';
import { useAuth } from '../../contexts/AuthContext';
import { Lock, Building, User, Mail, ShieldAlert, CheckCircle2, ArrowRight, Eye, EyeOff } from 'lucide-react';
import barventisIcon from '../../assets/barventis-icon.png';

export default function AuthScreen() {
  const { checkCurrentAuth } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const managedToken = new URLSearchParams(location.search).get('managed_invite');
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'invite'
  const [inviteToken, setInviteToken] = useState('');
  const [managedInvite, setManagedInvite] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showInvitePassword, setShowInvitePassword] = useState(false);

  const [loginData, setLoginData] = useState({ email: '', password: '' });
  const [inviteData, setInviteData] = useState({ name: '', email: '', password: '' });

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const token = params.get('invite') || params.get('token') || '';
    setInviteToken(token);
    setMode(managedToken || token ? 'invite' : location.pathname === '/register' ? 'register' : 'login');
  }, [location.pathname, location.search, managedToken]);

  useEffect(() => {
    if (!managedToken) return;
    let current = true;
    setManagedInvite(null);
    setError('');
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(managedToken)) {
      setError('Tautan undangan tidak valid.');
      return;
    }
    staffAccounts.inspectInvite(managedToken).then(invite => {
      if (!current) return;
      if (!invite?.email) {
        setError('Undangan sudah dipakai, kedaluwarsa, atau tidak tersedia.');
        return;
      }
      setManagedInvite(invite);
      setInviteData(data => ({ ...data, email: invite.email }));
    }).catch(() => {
      if (current) setError('Status undangan gagal diperiksa.');
    });
    return () => { current = false; };
  }, [managedToken]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      await api.login(loginData.email, loginData.password);
      await checkCurrentAuth();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleInviteRegister = async (event) => {
    event.preventDefault();
    if (managedToken && !managedInvite) return;
    setLoading(true);
    setError('');
    try {
      if (inviteData.password.length < 6) throw new Error('Kata sandi minimal 6 karakter.');
      const signedIn = managedToken
        ? await staffAccounts.register({ ...inviteData, email: managedInvite.email, token: managedToken })
        : await api.registerWithToken(inviteData.name, inviteData.email, inviteData.password, inviteToken);
      if (!signedIn) {
        setSuccessMsg('Registrasi berhasil. Periksa email verifikasi sebelum masuk.');
        setInviteData(data => ({ ...data, password: '' }));
        navigate('/login', { replace: true });
        return;
      }
      await checkCurrentAuth();
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--bg-primary)',
      padding: '20px',
      fontFamily: 'var(--font-sans)',
      color: 'var(--text-primary)'
    }}>
      <div className="glass-panel animate-fade-in p-5 sm:p-8" style={{
        maxWidth: mode === 'login' ? '520px' : '440px',
        width: '100%',
        borderRadius: 'var(--radius-xl)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--card-shadow)',
        position: 'relative',
        overflow: 'hidden',
        background: 'var(--bg-secondary)'
      }}>
        {/* Top Header */}
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{
            width: '56px', height: '56px',
            borderRadius: '16px',
            background: 'var(--accent-glow)',
            border: '1px solid var(--accent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 14px',
            color: 'var(--accent)',
            boxShadow: '0 8px 16px -4px rgba(0, 0, 0, 0.2)'
          }}>
            <img src={barventisIcon} alt="Barventis" style={{ width: '38px', height: '38px', objectFit: 'contain' }} />
          </div>
          <h1 style={{ fontSize: '1.65rem', fontWeight: '800', letterSpacing: '-0.02em', marginBottom: '6px' }}>
            BARVENTIS
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
            {mode === 'login' && 'Masuk ke Workspace Inventaris & Cost Control Barventis'}
            {mode === 'register' && 'Daftarkan Bisnis F&B / Restoran Baru'}
            {mode === 'invite' && 'Undangan Bergabung Staf Operasional'}
          </p>
        </div>

        {/* Alerts */}
        {error && (
          <div style={{
            padding: '12px 16px', background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: 'var(--radius-md)',
            color: '#ef4444', fontSize: '0.85rem', marginBottom: '20px',
            display: 'flex', alignItems: 'center', gap: '10px'
          }}>
            <ShieldAlert size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div style={{
            padding: '12px 16px', background: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: 'var(--radius-md)',
            color: '#10b981', fontSize: '0.85rem', marginBottom: '20px',
            display: 'flex', alignItems: 'center', gap: '10px'
          }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Forms */}
        {mode === 'login' && (
          <>
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label htmlFor="login-email" style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  ALAMAT EMAIL
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail size={18} style={{ position: 'absolute', left: '14px', top: '12px', color: 'var(--text-muted)' }} />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    required
                    placeholder="nama@perusahaan.com"
                    value={loginData.email}
                    onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                    style={{
                      width: '100%', padding: '10px 14px 10px 42px',
                      borderRadius: 'var(--radius-md)', border: '1px solid var(--border)',
                      background: 'var(--bg-primary)', color: 'var(--text-primary)',
                      fontSize: '0.92rem'
                    }}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" style={{ display: 'block', fontSize: '0.78rem', fontWeight: '600', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  KATA SANDI
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock size={18} style={{ position: 'absolute', left: '14px', top: '12px', color: 'var(--text-muted)' }} />
                  <input
                    id="login-password"
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={loginData.password}
                    onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                    style={{
                      width: '100%', padding: '10px 42px 10px 42px',
                      borderRadius: 'var(--radius-md)', border: '1px solid var(--border)',
                      background: 'var(--bg-primary)', color: 'var(--text-primary)',
                      fontSize: '0.92rem'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword(!showLoginPassword)}
                    aria-label={showLoginPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    style={{
                      position: 'absolute', right: '12px', top: '10px',
                      background: 'none', border: 'none', padding: '2px',
                      color: 'var(--text-muted)', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}
                  >
                    {showLoginPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  marginTop: '4px', width: '100%', padding: '11px',
                  background: 'var(--accent)', color: 'var(--text-inverse)',
                  border: 'none', borderRadius: 'var(--radius-md)',
                  fontSize: '0.92rem', fontWeight: '700', cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  transition: 'all 0.2s', opacity: loading ? 0.7 : 1
                }}
              >
                {loading ? 'Memverifikasi...' : <>Masuk Sekarang <ArrowRight size={18} /></>}
              </button>
            </form>

          </>
        )}

        {mode === 'register' && (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{
              padding: '20px',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)',
              marginBottom: '20px'
            }}>
              <Building size={32} style={{ color: 'var(--accent)', margin: '0 auto 12px', display: 'block' }} />
              <h3 style={{ fontSize: '1rem', fontWeight: '700', marginBottom: '8px', color: 'var(--text-primary)' }}>
                Pendaftaran Hanya Melalui Super Admin
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: '1.6', margin: 0 }}>
                Pembuatan akun bisnis / restoran baru dikelola langsung oleh tim Barventis.
                Hubungi pengelola restoran untuk menerima undangan akses.
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setError(''); navigate('/login', { replace: true }); }}
              style={{
                width: '100%', padding: '12px',
                background: 'var(--accent)', color: 'var(--text-inverse)',
                border: 'none', borderRadius: 'var(--radius-md)',
                fontSize: '0.95rem', fontWeight: '700', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
              }}
            >
              Kembali ke Halaman Login <ArrowRight size={18} />
            </button>
          </div>
        )}

        {mode === 'invite' && (
          <form onSubmit={handleInviteRegister} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ padding: '12px', background: 'var(--bg-primary)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--accent)', fontSize: '0.8rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
              {managedInvite?.role ? `Undangan untuk role ${managedInvite.role}. Lengkapi nama dan kata sandi.` : 'Lengkapi profil untuk menerima undangan operasional.'}
            </div>

            <div>
              <label htmlFor="invite-name" style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                NAMA LENGKAP STAF
              </label>
              <div style={{ position: 'relative' }}>
                <User size={18} style={{ position: 'absolute', left: '14px', top: '12px', color: 'var(--text-muted)' }} />
                <input
                  id="invite-name"
                  type="text"
                  required
                  placeholder="Andi Barista"
                  value={inviteData.name}
                  onChange={(e) => setInviteData({ ...inviteData, name: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 14px 10px 42px',
                    borderRadius: 'var(--radius-md)', border: '1px solid var(--border)',
                    background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.95rem'
                  }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="invite-email" style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                EMAIL STAF
              </label>
              <div style={{ position: 'relative' }}>
                <Mail size={18} style={{ position: 'absolute', left: '14px', top: '12px', color: 'var(--text-muted)' }} />
                <input
                  id="invite-email"
                  type="email"
                  required
                  placeholder="staf@restoran.com"
                  value={inviteData.email}
                  readOnly={Boolean(managedToken)}
                  onChange={(e) => setInviteData({ ...inviteData, email: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 14px 10px 42px',
                    borderRadius: 'var(--radius-md)', border: '1px solid var(--border)',
                    background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.95rem'
                  }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="invite-password" style={{ display: 'block', fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                BUAT KATA SANDI
              </label>
              <div style={{ position: 'relative' }}>
                <Lock size={18} style={{ position: 'absolute', left: '14px', top: '12px', color: 'var(--text-muted)' }} />
                <input
                  id="invite-password"
                  type={showInvitePassword ? 'text' : 'password'}
                  required
                  placeholder="Minimal 6 karakter"
                  value={inviteData.password}
                  onChange={(e) => setInviteData({ ...inviteData, password: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 42px 10px 42px',
                    borderRadius: 'var(--radius-md)', border: '1px solid var(--border)',
                    background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.95rem'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowInvitePassword(!showInvitePassword)}
                  aria-label={showInvitePassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  style={{
                    position: 'absolute', right: '12px', top: '10px',
                    background: 'none', border: 'none', padding: '2px',
                    color: 'var(--text-muted)', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}
                >
                  {showInvitePassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || Boolean(managedToken && !managedInvite)}
              style={{
                marginTop: '8px', width: '100%', padding: '12px',
                background: 'var(--accent)', color: 'var(--text-inverse)',
                border: 'none', borderRadius: 'var(--radius-md)',
                fontSize: '0.95rem', fontWeight: '700', cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                transition: 'all 0.2s', opacity: loading ? 0.7 : 1
              }}
            >
              {loading ? 'Bergabung...' : <>Selesaikan Pendaftaran <ArrowRight size={18} /></>}
            </button>
          </form>
        )}

      </div>
    </div>
  );
}
