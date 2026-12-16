// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import AuthScreen from '../AuthScreen';

const services = vi.hoisted(() => ({
  inspectInvite: vi.fn(),
  register: vi.fn(),
  checkCurrentAuth: vi.fn(),
}));
vi.mock('../../../services/modules/staffAccounts', () => ({ staffAccounts: services }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ checkCurrentAuth: services.checkCurrentAuth }) }));
vi.mock('../../../services/api', () => ({ api: {} }));

const invitePath = '/login?managed_invite=91000000-0000-4000-8000-000000000001';
const email = 'team@example.test';
const password = 'fixture-password';

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('fills the email from a valid managed invite and submits the token without client-supplied role', async () => {
  services.inspectInvite.mockResolvedValue({ email, role: 'Head Bar' });
  services.register.mockResolvedValue(false);
  render(<MemoryRouter initialEntries={[invitePath]}><AuthScreen /></MemoryRouter>);

  await screen.findByDisplayValue(email);
  const emailInput = screen.getByLabelText(/email staf/i);
  expect(emailInput.readOnly).toBe(true);
  fireEvent.change(screen.getByLabelText(/nama lengkap staf/i), { target: { value: 'Anggota QA' } });
  fireEvent.change(screen.getByLabelText(/buat kata sandi/i), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /selesaikan pendaftaran/i }));
  await waitFor(() => expect(services.register).toHaveBeenCalledExactlyOnceWith({
    name: 'Anggota QA', email, password, token: invitePath.split('=')[1],
  }));
  expect(await screen.findByText(/Periksa email verifikasi/)).toBeDefined();
});

it('disables signup when a managed invitation has expired or been consumed', async () => {
  services.inspectInvite.mockResolvedValue(null);
  render(<MemoryRouter initialEntries={[invitePath]}><AuthScreen /></MemoryRouter>);
  await screen.findByText(/Undangan sudah dipakai/);
  expect(screen.getByRole('button', { name: /selesaikan pendaftaran/i }).disabled).toBe(true);
  expect(services.register).not.toHaveBeenCalled();
});

function LocationProbe() {
  const location = useLocation();
  return <span>{location.pathname}</span>;
}

it('navigates back to the login URL and identifies both fields by their visible labels', async () => {
  render(<MemoryRouter initialEntries={['/register']}><AuthScreen /><LocationProbe /></MemoryRouter>);

  fireEvent.click(await screen.findByRole('button', { name: /kembali ke halaman login/i }));
  expect(await screen.findByText('/login')).toBeTruthy();
  expect(screen.getByRole('textbox', { name: /alamat email/i }).type).toBe('email');
  expect(screen.getByLabelText(/kata sandi/i, { selector: 'input' }).type).toBe('password');
});
