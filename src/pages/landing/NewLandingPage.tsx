import { useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight, Calculator, Check, ClipboardList, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import brand from '../../assets/barventis-icon.png';
import cover from '../../assets/barventis-public-cover.webp';
import '../publicExperience.css';
import './NewLanding.css';

const workflows = [
  {
    key: 'stok', icon: ClipboardList, label: 'Stok harian', note: 'Catat pemakaian dan saldo akhir shift.',
    title: 'Buku stok', caption: 'Cabang Senja', columns: ['Bahan', 'Satuan', 'Saldo'],
    rows: [['Susu segar', 'liter', '12'], ['Espresso blend', 'kg', '3,5'], ['Gula aren', 'liter', '4']],
    status: 'Opname tercatat',
  },
  {
    key: 'mutasi', icon: Truck, label: 'Mutasi cabang', note: 'Ikuti kiriman dari pengajuan sampai diterima.',
    title: 'Mutasi gudang', caption: 'Central ke Cabang Senja', columns: ['Kiriman', 'Jumlah', 'Status'],
    rows: [['Susu segar', '6 liter', 'Diterima'], ['Biji kopi', '2 kg', 'Dikirim'], ['Paper cup', '3 pak', 'Diajukan']],
    status: 'Penerimaan tercatat',
  },
  {
    key: 'hpp', icon: Calculator, label: 'HPP per resep', note: 'Lihat biaya per porsi dari bahan dalam resep.',
    title: 'Biaya resep', caption: 'Kopi susu gula aren', columns: ['Bahan', 'Takaran', 'Biaya'],
    rows: [['Espresso blend', '18 g', 'Rp3.600'], ['Susu segar', '120 ml', 'Rp2.400'], ['Gula aren', '20 ml', 'Rp800']],
    status: 'HPP bahan Rp6.800',
  },
] as const;

export default function NewLandingPage() {
  const [selected, setSelected] = useState<(typeof workflows)[number]['key']>('stok');
  const workflow = workflows.find(item => item.key === selected) ?? workflows[0];

  return (
    <div className="bv-public">
      <a className="bv-public-skip" href="#isi-utama">Ke konten utama</a>
      <header className="bv-public-header">
        <div className="bv-public-wrap bv-public-header-inner">
          <Link className="bv-brand" to="/" aria-label="Beranda Barventis"><img src={brand} alt="" />Barventis</Link>
          <nav aria-label="Navigasi utama">
            <a className="bv-public-nav-link" href="#cara-kerja">Cara kerja</a>
            <Link className="bv-cta bv-cta--green" to="/login">Masuk <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </nav>
        </div>
      </header>

      <main id="isi-utama">
        <section className="bv-public-hero bv-public-wrap" aria-labelledby="public-title">
          <div className="bv-public-hero-copy">
            <p className="bv-public-category">Inventaris &amp; cost control F&amp;B</p>
            <h1 id="public-title">Stok tercatat.<br /><em>Margin terbaca.</em></h1>
            <p className="bv-public-hero-description">Catat stok tiap shift, pantau kiriman antar cabang, dan lihat biaya tiap resep dalam satu workspace untuk tim F&amp;B.</p>
            <div className="bv-public-hero-actions">
              <a className="bv-cta bv-cta--lime" href="#cara-kerja">Lihat cara kerja <ArrowDown size={16} aria-hidden="true" /></a>
              <Link className="bv-public-text-link" to="/login">Masuk ke workspace <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
          </div>
          <figure className="bv-public-hero-media">
            <img src={cover} alt="Barista mengecek perlengkapan di meja bar sebelum kedai buka" width={1200} height={800} fetchPriority="high" />
            <figcaption>
              <span className="bv-public-photo-icon"><ClipboardList size={19} aria-hidden="true" /></span>
              <span><strong>Stok akhir shift</strong><small>Contoh pencatatan Barventis</small></span>
              <Check size={17} aria-hidden="true" />
            </figcaption>
          </figure>
        </section>

        <section id="cara-kerja" className="bv-public-workflow bv-public-wrap" aria-labelledby="workflow-title">
          <div className="bv-public-workflow-intro">
            <h2 id="workflow-title">Dari bahan masuk hingga biaya per porsi.</h2>
            <p>Tiga pekerjaan rutin yang bisa diikuti tim dalam satu alur. Pilih satu langkah untuk melihat contohnya.</p>
          </div>
          <div className="bv-public-workflow-layout">
            <div className="bv-public-options" aria-label="Pilih alur operasional">
              {workflows.map(({ key, icon: Icon, label, note }) => (
                <button key={key} type="button" onClick={() => setSelected(key)} aria-pressed={selected === key} aria-controls="workflow-preview">
                  <span className="bv-public-option-icon"><Icon size={20} aria-hidden="true" /></span>
                  <span><strong>{label}</strong><small>{note}</small></span>
                  <ArrowUpRight size={17} className="bv-public-option-arrow" aria-hidden="true" />
                </button>
              ))}
            </div>
            <div id="workflow-preview" className="bv-public-preview" aria-live="polite">
              <div className="bv-public-preview-content" key={workflow.key}>
                <div className="bv-public-preview-head">
                  <div><h3>{workflow.title}</h3><span>{workflow.caption}</span></div>
                  <span className="bv-public-preview-note">Data ilustrasi</span>
                </div>
                <table>
                  <thead><tr>{workflow.columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
                  <tbody>{workflow.rows.map(row => <tr key={row[0]}>{row.map((value, i) => i === 0 ? <th scope="row" key={value}>{value}</th> : <td key={i}>{value}</td>)}</tr>)}</tbody>
                </table>
                <div className="bv-public-preview-status"><Check size={16} aria-hidden="true" />{workflow.status}</div>
              </div>
            </div>
          </div>
        </section>

        <section className="bv-public-final bv-public-wrap" aria-labelledby="access-title">
          <div><h2 id="access-title">Sudah punya akses Barventis?</h2><p>Masuk dengan akun yang diberikan pengelola outlet.</p></div>
          <div><Link className="bv-cta bv-cta--lime" to="/login">Masuk <ArrowUpRight size={17} aria-hidden="true" /></Link><Link className="bv-public-text-link" to="/register">Cara mendapat akses <ArrowRight size={16} aria-hidden="true" /></Link></div>
        </section>
      </main>

      <footer className="bv-public-wrap bv-public-footer">
        <Link className="bv-brand" to="/" aria-label="Beranda Barventis"><img src={brand} alt="" />Barventis</Link>
        <span>Inventaris &amp; cost control F&amp;B</span>
      </footer>
    </div>
  );
}
