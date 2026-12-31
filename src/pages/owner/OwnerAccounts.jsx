import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Pencil, UserPlus, UserRoundX } from 'lucide-react';
import { api } from '../../services/api';
import { eligibleBranches, OPERATIONAL_ROLES, staffAccounts } from '../../services/modules/staffAccounts';
import { confirmAction } from '../../utils/confirmDialog';
import { useEntitlements } from '../../hooks/useEntitlements';
import { inviteGate } from '../../services/planView';
import { describeDbError } from '../../services/planErrors';
import './ownerAccounts.css';

const INITIAL_FORM = { id: null, email: '', role: 'Bar', branchId: '' };

export default function OwnerAccounts() {
  const [accounts, setAccounts] = useState([]);
  const [invites, setInvites] = useState([]);
  const [branches, setBranches] = useState([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [form, setForm] = useState(null);
  const [invitationLink, setInvitationLink] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const { entitlements, refresh: refreshEntitlements } = useEntitlements();

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const [staff, pending, branchList] = await Promise.all([
        staffAccounts.list(), staffAccounts.listInvites(), api.getBranches({ throwOnError: true }),
      ]);
      setAccounts(staff || []);
      setInvites(pending || []);
      setBranches(branchList);
      return true;
    } catch (err) {
      setError(err.message || 'Daftar akun gagal dimuat.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAccounts(); }, [loadAccounts]);
  useEffect(() => { void refreshEntitlements(); }, [refreshEntitlements]);

  const branchNames = useMemo(() => new Map(branches.map(branch => [branch.id, branch.name])), [branches]);
  const visibleAccounts = accounts.filter(account => {
    const query = search.trim().toLowerCase();
    return (!roleFilter || account.role === roleFilter)
      && (!query || `${account.name || ''} ${account.email || ''}`.toLowerCase().includes(query));
  });
  const formBranches = form ? eligibleBranches(branches, form.role) : [];
  const formBranchAvailable = formBranches.some(branch => branch.id === form?.branchId);
  const activeAccounts = accounts.filter(account => account.is_active).length;
  const pendingInvites = invites.filter(invite => !invite.used_at && new Date(invite.expires_at) > new Date());
  // Pra-cek ramah (TP-4): server tetap yang menolak, ini hanya mencegah undangan yang pasti gagal didaftarkan.
  const gate = inviteGate(entitlements, pendingInvites.length);

  const showForm = (account) => {
    setError('');
    setStatus('');
    setInvitationLink('');
    setForm(account ? { id: account.id, email: account.email, role: account.role, branchId: account.branch_id || '' } : INITIAL_FORM);
  };

  const saveForm = async (event) => {
    event.preventDefault();
    if (!formBranchAvailable || busy) return;
    setBusy(true);
    setError('');
    try {
      if (form.id) {
        await staffAccounts.save({ ...form, isActive: true });
        setStatus('Penugasan akun diperbarui.');
      } else {
        const invite = await staffAccounts.invite(form);
        const link = new URL('/login', window.location.origin);
        link.searchParams.set('managed_invite', invite.token);
        setInvitationLink(link.href);
        setStatus('Undangan siap dibagikan kepada penerima.');
      }
      setForm(null);
      await loadAccounts();
      void refreshEntitlements();
    } catch (err) {
      setError(describeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async (account) => {
    if (busy || !(await confirmAction(`Nonaktifkan akun ${account.name || account.email}?`))) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await staffAccounts.save({ id: account.id, role: account.role, branchId: account.branch_id, isActive: false });
      setStatus('Akun dinonaktifkan.');
      if (form?.id === account.id) setForm(null);
      await loadAccounts();
      void refreshEntitlements();
    } catch (err) {
      setError(describeDbError(err));
    } finally {
      setBusy(false);
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(invitationLink);
      setStatus('Tautan undangan disalin.');
    } catch {
      setError('Salin tautan dari kolom undangan.');
    }
  };

  return (
    <div className="owner-accounts">
      <section className="owner-accounts__overview glass-card" aria-label="Ringkasan akun operasional">
        <div>
          <h2>Tim operasional</h2>
          <p>Undang anggota baru dan atur akses Head Bar, Bar, Central, serta Purchasing di restoran ini.</p>
        </div>
        <dl className="owner-accounts__metrics">
          <div><dt>Akun aktif</dt><dd>{loading ? '—' : activeAccounts}</dd></div>
          <div><dt>Akun nonaktif</dt><dd>{loading ? '—' : accounts.length - activeAccounts}</dd></div>
          <div><dt>Undangan aktif</dt><dd>{loading ? '—' : pendingInvites.length}</dd></div>
        </dl>
        <button type="button" className="btn btn-primary" disabled={loading || busy || gate.blocked} onClick={() => showForm()}>
          <UserPlus size={17} aria-hidden="true" /> Undang Akun
        </button>
      </section>

      {gate.blocked && <p className="owner-accounts__error" role="alert" data-testid="invite-gate">{gate.message}</p>}
      {!gate.blocked && gate.note && <p role="status" data-testid="invite-gate-note">{gate.note}</p>}
      {error && <p className="owner-accounts__error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}

      {invitationLink && (
        <section className="glass-card owner-accounts__panel">
          <h3>Tautan undangan</h3>
          <p>Undangan berlaku 24 jam untuk email yang kamu masukkan.</p>
          <label>
            <span>Tautan undangan sekali pakai</span>
            <input className="form-control" value={invitationLink} readOnly onFocus={event => event.target.select()} />
          </label>
          <button type="button" className="btn btn-secondary" onClick={copyInvite}>
            <Copy size={16} aria-hidden="true" /> Salin tautan
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setInvitationLink('')}>Tutup</button>
        </section>
      )}

      {form && (
        <form className="glass-card owner-accounts__panel" onSubmit={saveForm}>
          <h3>{form.id ? 'Ubah penugasan' : 'Undang akun operasional'}</h3>
          <div className="owner-accounts__fields">
            <label>
              <span>Email</span>
              <input type="email" autoComplete="email" className="form-control" required readOnly={Boolean(form.id)}
                value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} />
            </label>
            <label>
              <span>Role</span>
              <select className="form-control" value={form.role} onChange={event => {
                const role = event.target.value;
                const keepBranch = eligibleBranches(branches, role).some(branch => branch.id === form.branchId);
                setForm({ ...form, role, branchId: keepBranch ? form.branchId : '' });
              }}>
                {OPERATIONAL_ROLES.map(role => <option key={role}>{role}</option>)}
              </select>
            </label>
            <label>
              <span>Cabang tugas</span>
              <select className="form-control" required value={formBranchAvailable ? form.branchId : ''}
                onChange={event => setForm({ ...form, branchId: event.target.value })}>
                <option value="">Pilih cabang</option>
                {formBranches.map(branch => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
              </select>
            </label>
          </div>
          {!formBranches.length && <p>Role {form.role} belum memiliki cabang aktif yang sesuai.</p>}
          <button type="submit" className="btn btn-primary" disabled={busy || !formBranchAvailable}>
            {busy ? 'Menyimpan…' : form.id ? 'Simpan penugasan' : 'Buat undangan'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setForm(null)}>Batal</button>
        </form>
      )}

      <section className="glass-card owner-accounts__panel" aria-labelledby="account-list-title">
        <h3 id="account-list-title">Daftar akun</h3>
        <div className="owner-accounts__filters">
          <label>
            <span>Cari akun</span>
            <input type="search" className="form-control" placeholder="Nama atau email" value={search}
              onChange={event => setSearch(event.target.value)} />
          </label>
          <label>
            <span>Filter role</span>
            <select className="form-control" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}>
              <option value="">Semua role</option>
              {OPERATIONAL_ROLES.map(role => <option key={role}>{role}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-secondary" disabled={loading || busy} onClick={() => {
            setError('');
            void loadAccounts();
          }}>Muat ulang</button>
        </div>
        {loading ? <p role="status">Memuat daftar akun…</p> : visibleAccounts.length > 0 && (
          <div className="owner-accounts__table-scroll">
            <table>
              <thead><tr><th scope="col">Akun</th><th scope="col">Role</th><th scope="col">Cabang tugas</th><th scope="col">Status</th><th scope="col">Aksi</th></tr></thead>
              <tbody>
                {visibleAccounts.map(account => (
                  <tr key={account.id}>
                    <th scope="row"><strong>{account.name || '—'}</strong><span>{account.email}</span></th>
                    <td>{account.role}</td>
                    <td>{branchNames.get(account.branch_id) || 'Belum ditetapkan'}</td>
                    <td><span className={account.is_active ? 'owner-accounts__active' : 'owner-accounts__inactive'}>{account.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td>
                      {account.is_active ? (
                        <div className="owner-accounts__actions">
                          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => showForm(account)}>
                            <Pencil size={15} aria-hidden="true" /> Ubah
                          </button>
                          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void deactivate(account)}>
                            <UserRoundX size={15} aria-hidden="true" /> Nonaktifkan
                          </button>
                        </div>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !error && !visibleAccounts.length && <p>Tidak ada akun yang cocok dengan filter.</p>}
      </section>
    </div>
  );
}
