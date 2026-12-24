import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { staffAccounts } from '../../services/modules/staffAccounts';
import { useAuth } from '../../contexts/AuthContext';
import { Lock, Building, User, Mail, ShieldAlert, CheckCircle2, ArrowRight, Eye, EyeOff } from 'lucide-react';
import barventisIcon from '../../assets/barventis-icon.png';
import cover from '../../assets/barventis-public-cover.webp';
import '../publicExperience.css';
import './AuthScreen.css';

const screenCopy = {
  login: { title: 'Masuk ke Barventis', description: 'Gunakan email kerja untuk membuka workspace outletmu.' },
  register: { title: 'Cara mendapat akses', description: 'Akun Barventis terhubung ke bisnis dan cabang tempat kamu bekerja.' },
  invite: { title: 'Terima undangan', description: 'Lengkapi profil untuk bergabung dengan tim outletmu.' },
};

function AuthField({ id, label, icon: Icon, passwordVisible, togglePassword, ...props }) {
  return (
    <div className="bv-auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="bv-auth-input">
        <Icon className="bv-auth-field-icon" size={17} aria-hidden="true" />
        <input id={id} name={id} required {...props} />
        {togglePassword && (
          <button
            type="button"
            className="bv-auth-password"
            onClick={togglePassword}
            aria-label={passwordVisible ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
          >
            {passwordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  );
}

export default function AuthScreen() {
  const { checkCurrentAuth } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const managedToken = params.get('managed_invite');
  const inviteToken = params.get('invite') || params.get('token') || '';
  const mode = managedToken || inviteToken ? 'invite' : location.pathname === '/register' ? 'register' : 'login';
  const [managedInvite, setManagedInvite] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showInvitePassword, setShowInvitePassword] = useState(false);

  const [loginData, setLoginData] = useState({ email: '', password: '' });
  const [inviteData, setInviteData] = useState({ name: '', email: '', password: '' });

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
      setManagedInvite({ ...invite, token: managedToken });
      setInviteData(data => ({ ...data, email: invite.email }));
    }).catch(() => {
      if (current) setError('Status undangan gagal diperiksa.');
    });
    return () => { current = false; };
  }, [managedToken]);

  const activeInvite = managedInvite?.token === managedToken ? managedInvite : null;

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
    if (managedToken && !activeInvite) return;
    setLoading(true);
    setError('');
    try {
      if (inviteData.password.length < 6) throw new Error('Kata sandi minimal 6 karakter.');
      const signedIn = managedToken
        ? await staffAccounts.register({ ...inviteData, email: activeInvite.email, token: managedToken })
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

  const { title, description } = screenCopy[mode];

  return (
    <div className="bv-auth">
      <header className="bv-auth-header">
        <Link className="bv-brand" to="/" aria-label="Beranda Barventis"><img src={barventisIcon} alt="" />Barventis</Link>
        <Link className="bv-auth-back" to="/"><ArrowRight size={16} aria-hidden="true" /> Beranda</Link>
      </header>

      <main className="bv-auth-frame" data-mode={mode} aria-labelledby="auth-title">
        <section className="bv-auth-content">
          <div className="bv-auth-form-area" key={mode}>
            <h1 id="auth-title">{title}</h1>
            <p className="bv-auth-description">{description}</p>

            {error && (
              <div className="bv-auth-alert bv-auth-alert--error" role="alert">
                <ShieldAlert size={18} aria-hidden="true" /><span>{error}</span>
              </div>
            )}
            {successMsg && (
              <div className="bv-auth-alert bv-auth-alert--success" role="status">
                <CheckCircle2 size={18} aria-hidden="true" /><span>{successMsg}</span>
              </div>
            )}

            {mode === 'login' && (
              <>
                <form className="bv-auth-form" onSubmit={handleLogin} aria-busy={loading}>
                  <AuthField id="login-email" label="Alamat email" icon={Mail} type="email" autoComplete="username"
                    spellCheck={false} autoCapitalize="none" autoCorrect="off" placeholder="nama@perusahaan.com"
                    value={loginData.email} onChange={event => setLoginData({ ...loginData, email: event.target.value })} />
                  <AuthField id="login-password" label="Kata sandi" icon={Lock} autoComplete="current-password"
                    type={showLoginPassword ? 'text' : 'password'} placeholder="Masukkan kata sandi"
                    value={loginData.password} onChange={event => setLoginData({ ...loginData, password: event.target.value })}
                    passwordVisible={showLoginPassword} togglePassword={() => setShowLoginPassword(value => !value)} />
                  <button className="bv-cta bv-cta--green bv-auth-submit" type="submit" disabled={loading}>
                    {loading ? 'Memverifikasi...' : <>Masuk Sekarang <ArrowRight size={17} aria-hidden="true" /></>}
                  </button>
                </form>
                <div className="bv-auth-next">Belum punya akses? <Link to="/register">Lihat cara mendapat akses</Link></div>
              </>
            )}

            {mode === 'register' && (
              <>
                <div className="bv-auth-invitation">
                  <Building size={20} aria-hidden="true" />
                  <div><h2>Pendaftaran melalui Superadmin</h2><p>Untuk bisnis baru, hubungi tim Barventis. Jika kamu bagian dari tim outlet, minta pengelola mengirim tautan undangan.</p></div>
                </div>
                <button type="button" className="bv-cta bv-cta--green bv-auth-submit"
                  onClick={() => { setError(''); navigate('/login', { replace: true }); }}>
                  Kembali ke Halaman Login <ArrowRight size={17} aria-hidden="true" />
                </button>
              </>
            )}

            {mode === 'invite' && (
              <form className="bv-auth-form" onSubmit={handleInviteRegister} aria-busy={loading}>
                {activeInvite?.role && <p className="bv-auth-invite-role">Undangan untuk role {activeInvite.role}.</p>}
                <AuthField id="invite-name" label="Nama lengkap staf" icon={User} type="text" autoComplete="name" placeholder="Andi Barista"
                  value={inviteData.name} onChange={event => setInviteData({ ...inviteData, name: event.target.value })} />
                <AuthField id="invite-email" label="Email staf" icon={Mail} type="email" autoComplete="email" placeholder="staf@restoran.com"
                  value={managedToken ? activeInvite?.email || '' : inviteData.email} readOnly={Boolean(managedToken)}
                  onChange={event => setInviteData({ ...inviteData, email: event.target.value })} />
                <AuthField id="invite-password" label="Buat kata sandi" icon={Lock} autoComplete="new-password"
                  type={showInvitePassword ? 'text' : 'password'} placeholder="Minimal 6 karakter" minLength={6}
                  value={inviteData.password} onChange={event => setInviteData({ ...inviteData, password: event.target.value })}
                  passwordVisible={showInvitePassword} togglePassword={() => setShowInvitePassword(value => !value)} />
                <button type="submit" className="bv-cta bv-cta--green bv-auth-submit" disabled={loading || Boolean(managedToken && !activeInvite)}>
                  {loading ? 'Bergabung...' : <>Selesaikan Pendaftaran <ArrowRight size={17} aria-hidden="true" /></>}
                </button>
                <Link className="bv-auth-invite-back" to="/login" onClick={() => setError('')}>Kembali ke halaman login</Link>
              </form>
            )}
          </div>
        </section>

        <aside className="bv-auth-editorial" key={mode}>
          <img src={cover} alt="" width={1200} height={800} />
          <div className="bv-auth-editorial-copy">
            <span>Inventaris &amp; cost control F&amp;B</span>
            <p>{mode === 'login' ? <>Siap untuk<br /> <em>shift berikutnya.</em></> : <>Satu workspace.<br /> <em>Satu tim.</em></>}</p>
          </div>
        </aside>
      </main>
    </div>
  );
}
