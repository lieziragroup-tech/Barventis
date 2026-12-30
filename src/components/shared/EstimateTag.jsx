// Penanda angka yang tidak sepenuhnya berasal dari hitungan fisik.
export default function EstimateTag() {
  return (
    <span
      data-testid="estimate-tag"
      style={{ marginLeft: '6px', padding: '1px 7px', borderRadius: '999px', background: 'var(--warning-glow)', border: '1px solid var(--warning)', color: 'var(--warning-text)', fontSize: '0.66rem', fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap', verticalAlign: 'middle' }}
    >
      perkiraan
    </span>
  );
}
