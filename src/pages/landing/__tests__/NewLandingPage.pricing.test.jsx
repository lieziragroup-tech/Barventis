// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import NewLandingPage from '../NewLandingPage';

afterEach(cleanup);

const renderPage = () => render(<MemoryRouter><NewLandingPage /></MemoryRouter>);
const pageText = () => document.body.textContent;

// Klaim yang tidak didukung sistem (FR-P8 dan temuan 30 Des 2026).
const FORBIDDEN = [
  /Add-?Ons?/i, /AI Assistant/i, /\bAI\b/, /Tanpa Batas/i, /25K/, /299K/, /Langkah Awal/, /Tumbuh Bersama/,
  /ratusan pemilik/i, /Paling Banyak Dipilih/i, /indeks harga nasional/i, /Moka|Pawoon|Olsera/, /811 0000/,
];

describe('halaman landing: harga dan klaim', () => {
  it('menampilkan tiga kartu dari katalog paket', () => {
    renderPage();
    const umkm = screen.getByTestId('plan-card-UMKM');
    const resto = screen.getByTestId('plan-card-RESTO');
    const custom = screen.getByTestId('plan-card-CUSTOM');
    expect(within(umkm).getByText('Rp50.000')).toBeTruthy();
    expect(within(resto).getByText('Rp199.000')).toBeTruthy();
    expect(within(resto).getByText('500 resep menu')).toBeTruthy();
    expect(within(custom).getByText('Sesuai kontrak')).toBeTruthy();
    expect(within(umkm).queryByText(/Purchase Order/)).toBeNull();
  });

  it('tidak memuat klaim yang tidak didukung sistem', () => {
    renderPage();
    for (const pattern of FORBIDDEN) expect(pageText()).not.toMatch(pattern);
  });

  it('halaman simulator menyebut dirinya simulasi, bukan AI', () => {
    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: 'Simulator HPP' })[0]);
    return screen.findByText('Barventis Sandbox Playground', {}, { timeout: 3000 }).then(() => {
      expect(pageText()).toMatch(/Analisis Resep \(Simulasi\)/);
      expect(pageText()).not.toMatch(/\bAI\b/);
    });
  });
});
