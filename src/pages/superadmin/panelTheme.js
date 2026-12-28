// Tema panel Superadmin (dipindahkan dari SuperAdminPanel.jsx agar dipakai bersama SubscriptionManager.jsx tanpa impor melingkar).
// Landing Page Inspired Theme Palette & CSS Variables (No Tailwind)
export const colors = {
  primary: '#00685f', // Emerald Green-Teal
  primaryHover: '#005049',
  primaryLight: '#eceef0',
  cream: '#FDFBF7',
  warmWhite: '#FAFAF8',
  accent: '#ffb95f', // Golden Amber Accent
  tertiary: '#825100', // Deep Amber / Golden Brown
  textPrimary: '#2d2a26',
  textSecondary: '#5a554f',
  textMuted: '#8a8580',
  border: 'rgba(109, 122, 119, 0.12)',
  borderLight: 'rgba(109, 122, 119, 0.06)',
  success: '#059669',
  successGlow: 'rgba(5, 150, 105, 0.08)',
  danger: '#dc2626',
  dangerGlow: 'rgba(220, 38, 38, 0.08)',
  warning: '#d97706',
  warningGlow: 'rgba(217, 119, 6, 0.08)',
};

export const glassCardStyle = {
  background: 'rgba(255, 253, 250, 0.85)',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  border: `1px solid ${colors.border}`,
  borderRadius: '12px',
  boxShadow: '0 8px 32px 0 rgba(45, 42, 38, 0.05)',
  padding: '16px 20px',
};

export const inputStyle = {
  width: '100%',
  padding: '8px 12px',
  background: 'rgba(255, 255, 255, 0.95)',
  border: `1px solid ${colors.border}`,
  borderRadius: '8px',
  color: colors.textPrimary,
  fontFamily: 'inherit',
  fontSize: '0.8rem',
  outline: 'none',
  transition: 'all 0.2s ease',
};
