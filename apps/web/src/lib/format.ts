export function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nowHm(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function fmtDateId(iso: unknown): string {
  const s = String(iso ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '-';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

export function fmtDateLongId(iso: unknown): string {
  const s = String(iso ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '-';
  const [y, m, d] = s.split('-').map(Number);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return `${d} ${months[m - 1]} ${y}`;
}

export function fmtDurasi(jam: number | null | undefined): string {
  if (jam === null || jam === undefined || !Number.isFinite(Number(jam))) return '-';
  const h = Number(jam);
  if (h < 1) return `${Math.round(h * 60)} mnt`;
  if (h < 24) return `${h.toFixed(1)} jam`;
  const days = Math.floor(h / 24);
  const rem = Math.round(h - days * 24);
  return rem > 0 ? `${days}h ${rem}j` : `${days} hari`;
}

export function fmtRupiah(val: unknown): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 0 })}`;
}

export function statusBadgeClass(st: string): string {
  const x = (st || '').toLowerCase();
  if (['open', 'terbuka', 'aktif', 'active', 'baik', 'available', 'found', 'ditemukan', 'submitted', 'diajukan', 'tercapai'].includes(x)) return 'b-open';
  if (['in progress', 'in_progress', 'sedang dikerjakan', 'progress', 'sedang berjalan', 'processing', 'diproses', 'scheduled', 'dijadwalkan', 'perhatian', 'sedang', 'rusak ringan', 'sebagian', 'dasar'].includes(x)) return 'b-prog';
  if (['pending', 'menunggu', 'draft', 'draf', 'reserved', 'dicadangkan', 'dipinjam', 'cukup'].includes(x)) return 'b-pend';
  if (['selesai', 'done', 'approved', 'disetujui', 'completed', 'confirmed', 'terkonfirmasi', 'received', 'diterima', 'resolved', 'terselesaikan', 'returned', 'kembali', 'mahir', 'ya', 'tercukupi', 'success', 'berhasil', 'allocated', 'teralokasi'].includes(x)) return 'b-done';
  if (['rejected', 'ditolak', 'urgent', 'mendesak', 'problem', 'kendala', 'rusak berat', 'dihapus', 'faulty', 'bermasalah', 'missing', 'hilang', 'damaged', 'rusak', 'kurang', 'tidak', 'belum', 'nonaktif', 'inactive', 'closed', 'ditutup', 'failed', 'gagal'].includes(x)) return 'b-bad';
  if (['tinggi', 'high', 'dalam perbaikan', 'sent', 'dikirim'].includes(x)) return 'b-warn';
  return 'b-gray';
}

const STATUS_LABELS_ID: Record<string, string> = {
  // Status tiket / WO / pengajuan / KPI / logbook
  open: 'Terbuka',
  'in progress': 'Sedang Dikerjakan',
  in_progress: 'Sedang Dikerjakan',
  progress: 'Berjalan',
  pending: 'Menunggu',
  submitted: 'Diajukan',
  approved: 'Disetujui',
  scheduled: 'Dijadwalkan',
  processing: 'Diproses',
  completed: 'Selesai',
  received: 'Diterima',
  resolved: 'Terselesaikan',
  rejected: 'Ditolak',
  draft: 'Draf',
  active: 'Aktif',
  inactive: 'Nonaktif',
  closed: 'Ditutup',
  done: 'Selesai',
  problem: 'Kendala',
  confirmed: 'Terkonfirmasi',
  archived: 'Diarsipkan',
  disposed: 'Dihapus',
  // Jaringan & IPAM
  faulty: 'Bermasalah',
  allocated: 'Teralokasi',
  reserved: 'Dicadangkan',
  released: 'Dilepas',
  static: 'Statis',
  new_point: 'Titik Baru',
  add_point: 'Tambah Titik',
  relocation: 'Relokasi',
  data: 'Data (LAN)',
  voice: 'Telepon (Voice)',
  access_point: 'Access Point',
  cctv: 'CCTV',
  other: 'Lainnya',
  topology: 'Topologi',
  request: 'Work Order',
  work_photo: 'Foto Pekerjaan',
  connectivity_test: 'Tes Konektivitas',
  handover: 'Berita Acara',
  photo: 'Foto',
  // Prioritas
  low: 'Rendah',
  normal: 'Normal',
  high: 'Tinggi',
  urgent: 'Mendesak',
  // Stok & Maintenance & Aset
  receipt: 'Barang Masuk',
  issue: 'Barang Keluar',
  preventive: 'Preventif',
  corrective: 'Korektif',
  weekly: 'Mingguan',
  monthly: 'Bulanan',
  quarterly: 'Triwulan',
  semiannual: 'Semesteran',
  annual: 'Tahunan',
  sent: 'Dikirim',
  returned: 'Kembali',
  found: 'Ditemukan',
  damaged: 'Rusak',
  missing: 'Hilang',
  relocated: 'Dipindahkan',
  note: 'Catatan',
  move: 'Mutasi',
  repair: 'Perbaikan',
  upgrade: 'Peningkatan',
  maintenance: 'Pemeliharaan',
  // Master / Audit / Backup / KPI
  hardware: 'Perangkat Keras',
  network: 'Jaringan',
  pc: 'PC / Komputer',
  software: 'Perangkat Lunak',
  higher_better: 'Semakin Tinggi Lebih Baik',
  lower_better: 'Semakin Rendah Lebih Baik',
  success: 'Berhasil',
  failed: 'Gagal',
  running: 'Berjalan',
  create: 'Tambah',
  update: 'Ubah',
  delete: 'Hapus',
  archive: 'Arsip',
  approve: 'Setujui',
  reject: 'Tolak',
  login: 'Masuk',
  logout: 'Keluar',
  asset: 'Aset',
  network_request: 'Permintaan Jaringan',
  network_point: 'Titik Jaringan',
  network_incident: 'Insiden Jaringan',
  ip_allocation: 'Alokasi IP',
  stock_item: 'Barang Stok',
  stock_movement: 'Mutasi Stok',
  procurement_request: 'Pengadaan',
  disposal_request: 'Penghapusan',
};

export function statusLabelId(val: unknown): string {
  const raw = String(val ?? '').trim();
  if (!raw) return '-';
  const key = raw.toLowerCase();
  return STATUS_LABELS_ID[key] ?? raw;
}

const REPORT_COL_LABELS_ID: Record<string, string> = {
  request_no: 'No. Pengajuan / WO',
  status: 'Status',
  progress: 'Progres (%)',
  requested_date: 'Tgl. Pengajuan',
  requested_at: 'Waktu Pengajuan',
  scheduled_date: 'Jadwal Teknisi',
  completed_at: 'Waktu Selesai',
  unit_name: 'Unit',
  group_name: 'Unit / Kelompok',
  room_name: 'Ruangan',
  request_type: 'Jenis Permintaan',
  point_code: 'Kode Titik',
  point_type: 'Tipe Titik',
  technician_name: 'Teknisi',
  result: 'Hasil Pekerjaan',
  connectivity_test: 'Tes Konektivitas',
  materials_text: 'Material Terpakai',
  incident_no: 'No. Insiden',
  incident_at: 'Waktu Kejadian',
  cause: 'Penyebab',
  action_taken: 'Tindakan',
  downtime_minutes: 'Downtime (mnt)',
  asset_code: 'Kode Aset',
  asset_name: 'Nama Aset',
  asset_type: 'Kategori',
  ip_address: 'Alamat IP',
  subnet: 'Subnet',
  vlan: 'VLAN',
  device_name: 'Nama Perangkat',
  allocation_type: 'Tipe Alokasi',
  created_at: 'Dibuat Pada',
  allocated: 'Teralokasi',
  reserved: 'Dicadangkan',
  released: 'Dilepas',
  total_usable: 'Kapasitas Host',
  available: 'Tersedia',
  capacity_note: 'Catatan Kapasitas',
  responsible: 'Penanggung Jawab',
  manufacturer: 'Merek',
  model: 'Model',
  serial_no: 'No. Seri',
  hostname: 'Hostname',
  acquisition_date: 'Tgl. Perolehan',
  acquisition_year: 'Thn. Perolehan',
  acquired_on: 'Perolehan',
  age_years: 'Usia (Thn)',
  purchase_price: 'Harga Beli',
  condition_status: 'Kondisi',
  event_date: 'Tanggal',
  room_from: 'Dari Ruangan',
  room_to: 'Ke Ruangan',
  description: 'Keterangan',
  created_by: 'Dibuat Oleh',
  movement_date: 'Tgl. Transaksi',
  reference_no: 'No. Referensi',
  item_code: 'Kode Barang',
  item_name: 'Nama Barang',
  category: 'Kategori',
  quantity: 'Jumlah',
  unit: 'Satuan',
  unit_price: 'Harga Satuan',
  vendor_name: 'Vendor',
  purpose: 'Keperluan',
  name: 'Nama',
  current_stock: 'Stok Saat Ini',
  minimum_stock: 'Stok Minimum',
  notes: 'Catatan',
  maintenance_date: 'Tgl. Pemeliharaan',
  maintenance_type: 'Jenis',
  ticket_no: 'No. Tiket',
  diagnosis: 'Diagnosa',
  checklist_result: 'Hasil Checklist',
  duration_minutes: 'Durasi (mnt)',
  cost: 'Biaya',
  no_tiket: 'No. Tiket',
  tgl_lapor: 'Tgl. Lapor',
  waktu_open: 'Waktu Masuk',
  tgl_selesai: 'Tgl. Selesai',
  waktu_selesai: 'Waktu Selesai',
  prioritas: 'Prioritas',
  durasi_jam: 'Durasi (Jam)',
  petugas: 'Petugas',
  ruangan: 'Ruangan',
  response_minutes: 'Waktu Respon (mnt)',
  completion_minutes: 'Waktu Selesai (mnt)',
  sla_status: 'Status SLA',
  source: 'Sumber',
  warranty_end_date: 'Akhir Garansi',
  days_remaining: 'Sisa Hari',
  reason: 'Alasan',
  priority: 'Prioritas',
  requested_by: 'Pemohon',
  reviewed_by: 'Peninjau',
  reviewed_at: 'Waktu Tinjau',
  received_by: 'Penerima',
  final_status: 'Status Akhir',
};

export function colLabelId(col: string): string {
  return REPORT_COL_LABELS_ID[col] ?? col.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const TRANSLATED_COLS = new Set([
  'status', 'final_status', 'request_type', 'point_type', 'allocation_type',
  'priority', 'maintenance_type', 'asset_type', 'event_type',
]);
const MONEY_COLS = new Set(['purchase_price', 'unit_price', 'cost']);
const DATE_COLS = new Set([
  'requested_date', 'scheduled_date', 'acquisition_date', 'acquired_on',
  'event_date', 'movement_date', 'maintenance_date', 'tgl_lapor', 'tgl_selesai',
  'warranty_end_date',
]);

export function formatCellId(col: string, val: unknown): string {
  if (val === null || val === undefined || val === '') return '-';
  if (TRANSLATED_COLS.has(col)) return statusLabelId(val);
  if (MONEY_COLS.has(col)) return fmtRupiah(val);
  if (DATE_COLS.has(col)) return fmtDateId(val);
  if (col === 'progress') return `${val}%`;
  return String(val);
}

export function priorityBadgeClass(p: string): string {
  const x = (p || '').toLowerCase();
  if (x === 'urgent') return 'b-bad';
  if (x === 'tinggi' || x === 'high') return 'b-warn';
  if (x === 'sedang' || x === 'normal') return 'b-prog';
  return 'b-gray';
}

export function initials(name: string): string {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[1][0]).toUpperCase();
}

export function downloadCsvSemicolon(filename: string, headers: string[], rows: unknown[][]): void {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(q).join(';'), ...rows.map((r) => r.map(q).join(';'))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
