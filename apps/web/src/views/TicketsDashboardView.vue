<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import type { TicketDto } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { downloadExcel, rpc, uploadEvidenceMultipart } from '../lib/api';
import {
  addDays,
  fmtDateId,
  fmtDurasi,
  initials,
  nowHm,
  priorityBadgeClass,
  statusBadgeClass,
  statusLabelId,
  todayIso,
} from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();
const router = useRouter();

// Widget customization persisted in localStorage
const WIDGET_KEY = 'simita_dash_widgets';
const widgetDefs = [
  { key: 'kpi', label: 'Kartu KPI Ringkasan' },
  { key: 'status', label: 'Distribusi Status & SLA' },
  { key: 'ranking', label: 'Ranking Performa Petugas' },
  { key: 'duration', label: 'Analisis Durasi Open → Close' },
  { key: 'trend', label: 'Grafik Tren Tiket Masuk' },
  { key: 'rooms', label: 'Top 10 Ruangan' },
  { key: 'categories', label: 'Rekap Jenis Kendala' },
  { key: 'reviews', label: 'Rekap Ulasan Kepuasan' },
];
const widgets = ref<Record<string, boolean>>({
  kpi: true, status: true, ranking: true, duration: true,
  trend: true, rooms: true, categories: true, reviews: true,
});
try {
  const saved = JSON.parse(localStorage.getItem(WIDGET_KEY) || 'null');
  if (saved && typeof saved === 'object') Object.assign(widgets.value, saved);
} catch { /* ignore */ }
const widgetModalOpen = ref(false);
function saveWidgets() {
  localStorage.setItem(WIDGET_KEY, JSON.stringify(widgets.value));
  widgetModalOpen.value = false;
  ui.toast('Tampilan dashboard disimpan.');
}

// Filters
const period = ref<'all' | 'today' | '7d' | '30d' | 'month'>('all');
const dateFrom = ref('');
const dateTo = ref('');
const fRuangan = ref('');
const fKategori = ref('');
const fPetugas = ref('');
const fStatus = ref('');
const search = ref('');
const trendMode = ref<'auto' | 'daily' | 'weekly' | 'monthly' | 'yearly'>('auto');

// Sort & pagination
const sortKey = ref<'tglLapor' | 'noTiket' | 'ruangan' | 'prioritas' | 'status' | 'durasiJam'>('tglLapor');
const sortDir = ref<'asc' | 'desc'>('desc');
const page = ref(1);
const pageSize = ref(15);

function applyPeriod(p: typeof period.value) {
  period.value = p;
  const today = auth.today || todayIso();
  if (p === 'all') { dateFrom.value = ''; dateTo.value = ''; }
  else if (p === 'today') { dateFrom.value = today; dateTo.value = today; }
  else if (p === '7d') { dateFrom.value = addDays(today, -6); dateTo.value = today; }
  else if (p === '30d') { dateFrom.value = addDays(today, -29); dateTo.value = today; }
  else if (p === 'month') { dateFrom.value = `${today.slice(0, 7)}-01`; dateTo.value = today; }
  page.value = 1;
}

function resetFilters() {
  period.value = 'all'; dateFrom.value = ''; dateTo.value = '';
  fRuangan.value = ''; fKategori.value = ''; fPetugas.value = ''; fStatus.value = '';
  search.value = ''; page.value = 1;
}

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return auth.tickets.filter((t) => {
    if (dateFrom.value && t.tglLapor < dateFrom.value) return false;
    if (dateTo.value && t.tglLapor > dateTo.value) return false;
    if (fRuangan.value && t.ruangan !== fRuangan.value) return false;
    if (fKategori.value && t.kategori !== fKategori.value && t.kategoriInduk !== fKategori.value) return false;
    if (fPetugas.value && t.petugas !== fPetugas.value && !t.petugasLain.includes(fPetugas.value)) return false;
    if (fStatus.value && t.status !== fStatus.value) return false;
    if (q) {
      const hay = `${t.noTiket} ${t.ruangan} ${t.pelapor} ${t.kategori} ${t.deskripsi} ${t.petugas} ${t.petugasLain} ${t.status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
});

const sorted = computed(() => {
  const arr = [...filtered.value];
  const dir = sortDir.value === 'asc' ? 1 : -1;
  arr.sort((a, b) => {
    const ka = a[sortKey.value] ?? '';
    const kb = b[sortKey.value] ?? '';
    if (sortKey.value === 'durasiJam') return ((Number(ka) || 0) - (Number(kb) || 0)) * dir;
    return String(ka).localeCompare(String(kb)) * dir;
  });
  return arr;
});

const totalPages = computed(() => Math.max(1, Math.ceil(sorted.value.length / pageSize.value)));
const paged = computed(() => {
  const p = Math.min(page.value, totalPages.value);
  const start = (p - 1) * pageSize.value;
  return sorted.value.slice(start, start + pageSize.value);
});

function toggleSort(k: typeof sortKey.value) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
  else { sortKey.value = k; sortDir.value = 'asc'; }
}

// Analytics
const stats = computed(() => {
  const list = filtered.value;
  const total = list.length;
  const open = list.filter((t) => t.status === 'Open').length;
  const prog = list.filter((t) => t.status === 'In Progress').length;
  const pend = list.filter((t) => t.status === 'Pending').length;
  const done = list.filter((t) => t.status === 'Selesai').length;
  const urgent = list.filter((t) => t.prioritas === 'Urgent' || t.prioritas === 'Tinggi').length;
  const durations = list.filter((t) => t.durasiJam !== null).map((t) => Number(t.durasiJam));
  const avgDur = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
  const minDur = durations.length ? Math.min(...durations) : 0;
  const maxDur = durations.length ? Math.max(...durations) : 0;
  const medArr = [...durations].sort((a, b) => a - b);
  const medDur = medArr.length ? medArr[Math.floor(medArr.length / 2)] : 0;
  const under2h = durations.filter((d) => d <= 2).length;
  const h2to24 = durations.filter((d) => d > 2 && d <= 24).length;
  const over24h = durations.filter((d) => d > 24).length;
  const slaPct = durations.length ? Math.round((durations.filter((d) => d <= 24).length / durations.length) * 100) : 0;
  const donePct = total ? Math.round((done / total) * 100) : 0;

  const rated = list.filter((t) => t.rating >= 1);
  const avgRating = rated.length ? (rated.reduce((a, b) => a + b.rating, 0) / rated.length) : 0;

  return {
    total, open, prog, pend, done, urgent,
    avgDur, minDur, maxDur, medDur, under2h, h2to24, over24h, slaPct, donePct,
    ratedCount: rated.length, avgRating,
    durCount: durations.length,
  };
});

const staffRanking = computed(() => {
  const map = new Map<string, { name: string; total: number; done: number; durSum: number; durCnt: number; ratSum: number; ratCnt: number }>();
  for (const t of filtered.value) {
    const names = [t.petugas, ...t.petugasLain.split(',').map((s) => s.trim())].filter(Boolean);
    for (const nm of names) {
      if (!map.has(nm)) map.set(nm, { name: nm, total: 0, done: 0, durSum: 0, durCnt: 0, ratSum: 0, ratCnt: 0 });
      const r = map.get(nm)!;
      r.total++;
      if (t.status === 'Selesai') r.done++;
      if (t.durasiJam !== null) { r.durSum += t.durasiJam; r.durCnt++; }
      if (t.rating >= 1) { r.ratSum += t.rating; r.ratCnt++; }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.done - a.done || b.total - a.total);
});

const topRooms = computed(() => {
  const m = new Map<string, number>();
  for (const t of filtered.value) m.set(t.ruangan, (m.get(t.ruangan) || 0) + 1);
  return Array.from(m.entries()).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 10);
});

const catRecap = computed(() => {
  const m = new Map<string, number>();
  for (const t of filtered.value) m.set(t.kategori || '(Tanpa Kategori)', (m.get(t.kategori || '(Tanpa Kategori)') || 0) + 1);
  return Array.from(m.entries()).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 10);
});

const trendPoints = computed(() => {
  const m = new Map<string, number>();
  let mode = trendMode.value;
  if (mode === 'auto') {
    const dates = filtered.value.map((t) => t.tglLapor).filter(Boolean).sort();
    const spanDays = dates.length > 1 ? (new Date(dates[dates.length - 1]).getTime() - new Date(dates[0]).getTime()) / 86400000 : 1;
    mode = spanDays <= 45 ? 'daily' : spanDays <= 180 ? 'weekly' : spanDays <= 730 ? 'monthly' : 'yearly';
  }
  for (const t of filtered.value) {
    if (!t.tglLapor) continue;
    let key = t.tglLapor;
    if (mode === 'monthly') key = t.tglLapor.slice(0, 7);
    else if (mode === 'yearly') key = t.tglLapor.slice(0, 4);
    else if (mode === 'weekly') {
      const d = new Date(t.tglLapor + 'T00:00:00Z');
      const day = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() - day + 1);
      key = d.toISOString().slice(0, 10);
    }
    m.set(key, (m.get(key) || 0) + 1);
  }
  return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-24).map(([label, value]) => ({ label, value }));
});

const trendMax = computed(() => Math.max(1, ...trendPoints.value.map((p) => p.value)));
const donutStyle = computed(() => {
  const { total, open, prog, pend, done } = stats.value;
  if (!total) return { background: '#e2e8f0' };
  const p1 = (open / total) * 100;
  const p2 = p1 + (prog / total) * 100;
  const p3 = p2 + (pend / total) * 100;
  const p4 = p3 + (done / total) * 100;
  return {
    background: `conic-gradient(var(--open) 0% ${p1}%, var(--prog) ${p1}% ${p2}%, var(--pend) ${p2}% ${p3}%, var(--done) ${p3}% ${p4}%)`,
  };
});

// ==================== TICKET FORM MODAL ====================
const formOpen = ref(false);
const formSaving = ref(false);
const form = ref({
  noTiket: '', tglLapor: '', jamLapor: '', ruangan: '', pelapor: '', kontak: '',
  kategoriInduk: '', kategoriSub: '', deskripsi: '', tindakan: '',
  prioritas: 'Sedang', status: 'Open', tglSelesai: '', jamSelesai: '',
  petugas: '', petugasLainArr: [] as string[], catatan: '',
});
const catOptions = computed(() => auth.refs.kategoriOptions || []);
const activeRooms = computed(() => {
  const arr = auth.refs.ruangan.filter((r) => r.aktif).map((r) => r.nama);
  if (form.value.ruangan && !arr.includes(form.value.ruangan)) arr.push(form.value.ruangan);
  return arr;
});
const selectedCatKey = computed({
  get: () => (form.value.kategoriInduk && form.value.kategoriSub ? `${form.value.kategoriInduk}|||${form.value.kategoriSub}` : ''),
  set: (val: string) => {
    const [p, s] = val.split('|||');
    form.value.kategoriInduk = p || '';
    form.value.kategoriSub = s || '';
  },
});

function openNewTicket() {
  form.value = {
    noTiket: '', tglLapor: auth.today || todayIso(), jamLapor: nowHm(),
    ruangan: '', pelapor: '', kontak: '', kategoriInduk: '', kategoriSub: '',
    deskripsi: '', tindakan: '', prioritas: 'Sedang', status: 'Open',
    tglSelesai: '', jamSelesai: '', petugas: auth.config.petugasDefault || auth.me?.nama || '',
    petugasLainArr: [], catatan: '',
  };
  formOpen.value = true;
}

function openEditTicket(t: TicketDto) {
  form.value = {
    noTiket: t.noTiket, tglLapor: t.tglLapor, jamLapor: t.jamLapor,
    ruangan: t.ruangan, pelapor: t.pelapor, kontak: t.kontak,
    kategoriInduk: t.kategoriInduk, kategoriSub: t.kategoriSub,
    deskripsi: t.deskripsi, tindakan: t.tindakan,
    prioritas: t.prioritas, status: t.status,
    tglSelesai: t.tglSelesai, jamSelesai: t.jamSelesai,
    petugas: t.petugas,
    petugasLainArr: t.petugasLain ? t.petugasLain.split(',').map((s) => s.trim()).filter(Boolean) : [],
    catatan: t.catatan,
  };
  formOpen.value = true;
}

async function saveTicket(andEvidence = false) {
  formSaving.value = true;
  try {
    const saved = await rpc<TicketDto>('saveTicket', {
      noTiket: form.value.noTiket,
      tglLapor: form.value.tglLapor,
      jamLapor: form.value.jamLapor,
      ruangan: form.value.ruangan,
      pelapor: form.value.pelapor,
      kontak: form.value.kontak,
      kategoriInduk: form.value.kategoriInduk,
      kategoriSub: form.value.kategoriSub,
      deskripsi: form.value.deskripsi,
      tindakan: form.value.tindakan,
      prioritas: form.value.prioritas,
      status: form.value.status,
      tglSelesai: form.value.tglSelesai,
      jamSelesai: form.value.jamSelesai,
      petugas: form.value.petugas,
      petugasLain: form.value.petugasLainArr.filter(Boolean).join(', '),
      catatan: form.value.catatan,
    });
    await auth.refreshBootstrap();
    formOpen.value = false;
    ui.toast(`Tiket ${saved.noTiket} berhasil disimpan.`);
    if (andEvidence || drawerTicketNo.value === saved.noTiket) {
      openDrawer(saved.noTiket);
    }
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    formSaving.value = false;
  }
}

// ==================== DETAIL DRAWER ====================
const drawerTicketNo = ref('');
const drawerTicket = computed(() => auth.tickets.find((t) => t.noTiket === drawerTicketNo.value) || null);
const evidence = ref<Array<Record<string, any>>>([]);
const evLoading = ref(false);
const evNote = ref('');
const evUploading = ref(false);
const dragOver = ref(false);

// Cross-module integration state inside Ticket Drawer
const linkedAssets = ref<any[]>([]);
const assetCandidates = ref<any[]>([]);
const assetPickerOpen = ref(false);
const assetSearch = ref('');
const selectedAssetId = ref('');
const copyingLogbook = ref(false);
const savingSop = ref(false);

const filteredAssetCandidates = computed(() => {
  const q = assetSearch.value.trim().toLowerCase();
  return assetCandidates.value.filter((a) => !q || `${a.asset_code} ${a.asset_name} ${a.room_name} ${a.asset_type}`.toLowerCase().includes(q));
});

async function loadLinkedAssets(noTiket: string) {
  if (!auth.canAnyInventory && !auth.isAdmin) return;
  try {
    const res = await rpc('ticketGetLinkedAssets', auth.token, noTiket);
    linkedAssets.value = res.linked || [];
    assetCandidates.value = res.candidates || [];
    const same = assetCandidates.value.find((a) => a.sameRoom);
    selectedAssetId.value = same?.id || assetCandidates.value[0]?.id || '';
  } catch {
    linkedAssets.value = [];
  }
}

async function copyTicketToLogbook() {
  if (!drawerTicket.value) return;
  copyingLogbook.value = true;
  try {
    const res = await rpc('ticketCopyToLogbook', auth.token, drawerTicket.value.noTiket, { tanggal: todayIso() });
    ui.toast(
      res.duplicateWarning
        ? `Disalin lagi ke Logbook (${res.tanggal}).`
        : `Tiket ${drawerTicket.value.noTiket} disalin ke Logbook Harian (${res.tanggal}).`,
    );
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    copyingLogbook.value = false;
  }
}

async function linkSelectedAsset() {
  if (!drawerTicket.value || !selectedAssetId.value) { ui.toast('Pilih aset terlebih dahulu.', 'warn'); return; }
  try {
    const res = await rpc('ticketLinkAsset', auth.token, drawerTicket.value.noTiket, selectedAssetId.value, '');
    linkedAssets.value = res.linked || [];
    assetPickerOpen.value = false;
    ui.toast(res.alreadyLinked ? 'Aset ini sudah tertaut ke tiket.' : 'Tiket berhasil ditautkan ke aset & dicatat di riwayat maintenance.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function unlinkAsset(assetId: string) {
  if (!drawerTicket.value) return;
  try {
    const res = await rpc('ticketUnlinkAsset', auth.token, drawerTicket.value.noTiket, assetId);
    linkedAssets.value = res.linked || [];
    ui.toast('Tautan aset dilepas.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function promoteTicketToSop() {
  if (!drawerTicket.value) return;
  savingSop.value = true;
  try {
    const res = await rpc('kbPromoteFromTicket', auth.token, drawerTicket.value.noTiket, 'internal');
    ui.toast(`Tersimpan sebagai SOP: "${res.article.title}" (menu Knowledge Base).`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    savingSop.value = false;
  }
}

async function openDrawer(noTiket: string) {
  drawerTicketNo.value = noTiket;
  evLoading.value = true;
  evidence.value = [];
  linkedAssets.value = [];
  assetPickerOpen.value = false;
  void loadLinkedAssets(noTiket);
  try {
    evidence.value = await rpc('getEvidence', noTiket);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    evLoading.value = false;
  }
}

function closeDrawer() {
  drawerTicketNo.value = '';
  evidence.value = [];
}

async function quickChangeStatus(status: string) {
  if (!drawerTicket.value) return;
  try {
    await rpc('quickStatus', drawerTicket.value.noTiket, status, auth.me?.nama || '');
    await auth.refreshBootstrap();
    ui.toast(`Status ${drawerTicket.value.noTiket} diubah ke ${status}.`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function removeTicket(noTiket: string) {
  const ok = await ui.confirm(`Hapus tiket ${noTiket} beserta seluruh lampirannya?`, {
    title: 'Hapus Tiket', confirmText: 'Hapus', danger: true,
  });
  if (!ok) return;
  try {
    await rpc('deleteTicket', noTiket);
    await auth.refreshBootstrap();
    if (drawerTicketNo.value === noTiket) closeDrawer();
    ui.toast(`Tiket ${noTiket} dihapus.`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function uploadFiles(files: File[]) {
  if (!drawerTicket.value || !files.length) return;
  evUploading.value = true;
  try {
    for (const f of files) {
      await uploadEvidenceMultipart(drawerTicket.value.noTiket, f, evNote.value.trim());
    }
    evNote.value = '';
    evidence.value = await rpc('getEvidence', drawerTicket.value.noTiket);
    await auth.refreshBootstrap();
    ui.toast('Bukti lampiran berhasil diunggah.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    evUploading.value = false;
  }
}

function onEvPick(e: Event) {
  const inp = e.target as HTMLInputElement;
  uploadFiles(Array.from(inp.files || []));
  inp.value = '';
}
function onEvDrop(e: DragEvent) {
  dragOver.value = false;
  uploadFiles(Array.from(e.dataTransfer?.files || []));
}
function onPaste(e: ClipboardEvent) {
  if (!drawerTicket.value || !auth.can('tickets.edit')) return;
  const items = Array.from(e.clipboardData?.items || []);
  const imgs = items.filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean) as File[];
  if (imgs.length) {
    e.preventDefault();
    uploadFiles(imgs);
  }
}

async function saveEvNote(ev: Record<string, any>) {
  try {
    await rpc('updateEvidenceNote', ev.id, ev.keterangan);
    ui.toast('Keterangan bukti disimpan.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function removeEvidence(id: string) {
  const ok = await ui.confirm('Hapus berkas lampiran ini?', { title: 'Hapus Bukti', confirmText: 'Hapus', danger: true });
  if (!ok || !drawerTicket.value) return;
  try {
    await rpc('deleteEvidence', id);
    evidence.value = await rpc('getEvidence', drawerTicket.value.noTiket);
    await auth.refreshBootstrap();
    ui.toast('Lampiran dihapus.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

const missingEvIds = ref<Record<string, boolean>>({});

// ==================== EXPORTS ====================
async function exportExcel() {
  try {
    await downloadExcel(`Tiket-SIMITA-${todayIso()}.xlsx`, [{
      name: 'Tiket',
      title: 'Daftar Tiket Layanan IT RSUD Undata',
      subtitle: `Total: ${sorted.value.length} tiket | Diekspor: ${todayIso()}`,
      columns: [
        { header: 'No Tiket', key: 'noTiket', width: 16 },
        { header: 'Tgl Lapor', key: 'tglLapor', width: 12 },
        { header: 'Jam', key: 'jamLapor', width: 8 },
        { header: 'Ruangan', key: 'ruangan', width: 22 },
        { header: 'Pelapor', key: 'pelapor', width: 18 },
        { header: 'Jenis Kendala', key: 'kategori', width: 26 },
        { header: 'Deskripsi', key: 'deskripsi', width: 38 },
        { header: 'Tindakan', key: 'tindakan', width: 34 },
        { header: 'Prioritas', key: 'prioritas', width: 11 },
        { header: 'Status', key: 'status', width: 13 },
        { header: 'Tgl Selesai', key: 'tglSelesai', width: 12 },
        { header: 'Durasi (Jam)', key: 'durasiJam', width: 12 },
        { header: 'Petugas', key: 'petugas', width: 18 },
        { header: 'Petugas Lain', key: 'petugasLain', width: 20 },
        { header: 'Rating', key: 'rating', width: 8 },
        { header: 'Sumber', key: 'sumber', width: 10 },
      ],
      rows: sorted.value as any,
    }]);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

function exportPdf() {
  printWithLetterhead({
    title: 'Laporan Daftar Tiket Layanan IT',
    subtitle: `Periode: ${dateFrom.value || 'Semua'} s.d. ${dateTo.value || 'Sekarang'} · Total ${sorted.value.length} tiket`,
    landscape: true,
    kpis: [
      { label: 'Total Tiket', value: stats.value.total },
      { label: 'Selesai', value: `${stats.value.done} (${stats.value.donePct}%)` },
      { label: 'Rata-rata Durasi', value: fmtDurasi(stats.value.avgDur) },
      { label: 'SLA ≤ 24 Jam', value: `${stats.value.slaPct}%` },
    ],
    bodyHtml: buildHtmlTable(
      ['No Tiket', 'Tgl/Jam', 'Ruangan', 'Pelapor', 'Jenis Kendala', 'Deskripsi', 'Prioritas', 'Status', 'Petugas', 'Durasi'],
      sorted.value.map((t) => [
        t.noTiket, `${fmtDateId(t.tglLapor)} ${t.jamLapor}`, t.ruangan, t.pelapor,
        t.kategori, t.deskripsi, t.prioritas, t.status, t.petugas || '-', fmtDurasi(t.durasiJam),
      ]),
    ),
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

async function exportCollagePdf() {
  const nos = sorted.value.filter((t) => t.jumlahBukti > 0).map((t) => t.noTiket);
  if (!nos.length) {
    ui.toast('Tidak ada tiket terfilter yang memiliki bukti foto.', 'warn');
    return;
  }
  ui.toast('Menyiapkan kolase bukti foto...');
  try {
    const map = await rpc<Record<string, any[]>>('getReportAttachments', nos, true);
    const cards: string[] = [];
    for (const no of nos) {
      const t = sorted.value.find((x) => x.noTiket === no);
      for (const att of map[no] || []) {
        if (!att.thumb) continue;
        cards.push(`<div class="p-col-item">
          <img src="${att.thumb}" alt="${att.nama}" />
          <div class="p-col-meta"><b>${no}</b> · ${t?.ruangan || ''}<br/>${att.keterangan || att.nama}<br/>Oleh: ${att.oleh} · ${att.waktu}</div>
        </div>`);
      }
    }
    if (!cards.length) {
      ui.toast('Berkas fisik foto belum tersedia di lokal (salin storage/uploads dari produksi).', 'warn');
      return;
    }
    printWithLetterhead({
      title: 'Kolase Bukti Foto Penanganan Tiket',
      subtitle: `${cards.length} foto dari ${nos.length} tiket`,
      bodyHtml: `<div class="p-collage">${cards.join('')}</div>`,
      signerName: auth.me?.nama,
      signerRole: auth.me?.role,
    });
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

watch(() => auth.ticketPulse, () => { auth.refreshBootstrap(); });
onMounted(() => { window.addEventListener('paste', onPaste); });
onUnmounted(() => { window.removeEventListener('paste', onPaste); });
</script>

<template>
  <div class="stack">
    <!-- Action bar -->
    <div class="row-wrap" style="justify-content:space-between">
      <div class="row-wrap">
        <button class="btn sm" @click="widgetModalOpen = true">🎛 Atur Tampilan Dashboard</button>
        <button class="btn sm" @click="auth.refreshBootstrap()">🔄 Segarkan</button>
      </div>
      <div class="row-wrap">
        <button v-if="auth.can('tickets.export')" class="btn xl sm" @click="exportExcel">📗 Export Excel</button>
        <button v-if="auth.can('tickets.export')" class="btn pdf sm" @click="exportPdf">📕 Export PDF</button>
        <button v-if="auth.can('tickets.export')" class="btn sm" @click="exportCollagePdf">🖼 Kolase Foto</button>
        <button v-if="auth.can('tickets.create')" class="btn pri sm" @click="openNewTicket">+ Tiket Baru</button>
      </div>
    </div>

    <!-- Filter Bar -->
    <div class="filter-bar">
      <div class="row-wrap">
        <button v-for="p in [{k:'all',l:'Semua'},{k:'today',l:'Hari Ini'},{k:'7d',l:'7 Hari'},{k:'30d',l:'30 Hari'},{k:'month',l:'Bulan Ini'}]" :key="p.k" class="chip" :class="{ on: period === p.k }" @click="applyPeriod(p.k as any)">
          {{ p.l }}
        </button>
        <span class="spacer" />
        <button class="btn sm" @click="resetFilters">Reset Filter</button>
      </div>
      <div class="f-row">
        <div class="fg"><label>Dari</label><input v-model="dateFrom" type="date" @change="period = 'all'; page = 1" /></div>
        <div class="fg"><label>Sampai</label><input v-model="dateTo" type="date" @change="period = 'all'; page = 1" /></div>
        <div class="fg"><label>Ruangan</label><select v-model="fRuangan" @change="page = 1"><option value="">Semua Ruangan</option><option v-for="r in auth.refs.ruangan" :key="r.nama" :value="r.nama">{{ r.nama }}</option></select></div>
        <div class="fg"><label>Jenis Kendala</label><select v-model="fKategori" @change="page = 1"><option value="">Semua Kendala</option><option v-for="c in auth.refs.kategori" :key="c" :value="c">{{ c }}</option></select></div>
        <div class="fg"><label>Petugas</label><select v-model="fPetugas" @change="page = 1"><option value="">Semua Petugas</option><option v-for="p in auth.petugasList" :key="p" :value="p">{{ p }}</option></select></div>
        <div class="fg"><label>Status</label><select v-model="fStatus" @change="page = 1"><option value="">Semua Status</option><option v-for="st in auth.refs.status" :key="st" :value="st">{{ st }}</option></select></div>
      </div>
    </div>

    <!-- 1. KPI Strip -->
    <div v-if="widgets.kpi" class="kpi-grid">
      <div class="kpi"><div class="kl">Total Tiket</div><div class="kv">{{ stats.total }}</div><div class="ks">Selesai {{ stats.donePct }}%</div></div>
      <div class="kpi k-open"><div class="kl">Terbuka</div><div class="kv">{{ stats.open }}</div><div class="ks">Belum diproses</div></div>
      <div class="kpi k-prog"><div class="kl">Dikerjakan</div><div class="kv">{{ stats.prog }}</div><div class="ks">Sedang ditangani</div></div>
      <div class="kpi k-pend"><div class="kl">Menunggu</div><div class="kv">{{ stats.pend }}</div><div class="ks">Tertunda</div></div>
      <div class="kpi k-done"><div class="kl">Selesai</div><div class="kv">{{ stats.done }}</div><div class="ks">SLA ≤24j: {{ stats.slaPct }}%</div></div>
      <div class="kpi k-bad"><div class="kl">Tinggi/Mendesak</div><div class="kv">{{ stats.urgent }}</div><div class="ks">Prioritas atas</div></div>
      <div class="kpi k-acc"><div class="kl">Rating User</div><div class="kv">{{ stats.avgRating ? stats.avgRating.toFixed(1) : '-' }} ★</div><div class="ks">{{ stats.ratedCount }} ulasan</div></div>
    </div>

    <!-- 2. Status & SLA + 3. Staff Ranking -->
    <div v-if="widgets.status || widgets.ranking" class="grid2">
      <div v-if="widgets.status" class="card">
        <div class="card-h"><h3>Distribusi Status & SLA</h3><small>Target ≤ 24 jam</small></div>
        <div class="row-wrap" style="gap:20px;align-items:center">
          <div class="donut" :style="donutStyle"><div class="donut-in"><strong>{{ stats.total }}</strong><small>Tiket</small></div></div>
          <div class="stack" style="gap:7px;flex:1">
            <div class="row-wrap" style="justify-content:space-between"><span><i class="dot" style="background:var(--open)" /> Terbuka</span><b>{{ stats.open }}</b></div>
            <div class="row-wrap" style="justify-content:space-between"><span><i class="dot" style="background:var(--prog)" /> Sedang Dikerjakan</span><b>{{ stats.prog }}</b></div>
            <div class="row-wrap" style="justify-content:space-between"><span><i class="dot" style="background:var(--pend)" /> Menunggu</span><b>{{ stats.pend }}</b></div>
            <div class="row-wrap" style="justify-content:space-between"><span><i class="dot" style="background:var(--done)" /> Selesai</span><b>{{ stats.done }}</b></div>
            <div style="border-top:1px solid var(--line);padding-top:6px;font-size:12px" class="muted">
              SLA ≤ 24 Jam: <b style="color:var(--navy)">{{ stats.slaPct }}%</b> ({{ stats.durCount }} tiket selesai)
            </div>
          </div>
        </div>
      </div>

      <div v-if="widgets.ranking" class="card">
        <div class="card-h"><h3>Ranking Performa Petugas</h3><small>{{ staffRanking.length }} personel</small></div>
        <div v-if="!staffRanking.length" class="empty">Belum ada data petugas</div>
        <div v-else class="stack" style="gap:8px;max-height:220px;overflow-y:auto">
          <div v-for="(p, idx) in staffRanking.slice(0, 8)" :key="p.name" class="row-wrap" style="gap:10px">
            <span class="badge b-gray" style="min-width:26px;justify-content:center">#{{ idx + 1 }}</span>
            <img v-if="auth.profiles[p.name]" :src="auth.profiles[p.name]" class="av" style="width:30px;height:30px" />
            <div v-else class="av" style="width:30px;height:30px">{{ initials(p.name) }}</div>
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{ p.name }}</div>
              <div class="muted" style="font-size:11px">
                Selesai {{ p.done }}/{{ p.total }} · Rata2 {{ fmtDurasi(p.durCnt ? p.durSum / p.durCnt : null) }}
                <span v-if="p.ratCnt"> · {{ (p.ratSum / p.ratCnt).toFixed(1) }}★</span>
              </div>
            </div>
            <span class="badge b-done">{{ p.done }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 4. Duration Analysis + 5. Trend Chart -->
    <div v-if="widgets.duration || widgets.trend" class="grid2">
      <div v-if="widgets.duration" class="card">
        <div class="card-h"><h3>Analisis Durasi Open → Close</h3><small>{{ stats.durCount }} tiket selesai</small></div>
        <div class="grid2" style="gap:8px;margin-bottom:12px">
          <div class="mini-stat"><small>Rata-rata</small><strong>{{ fmtDurasi(stats.avgDur) }}</strong></div>
          <div class="mini-stat"><small>Median</small><strong>{{ fmtDurasi(stats.medDur) }}</strong></div>
          <div class="mini-stat"><small>Tercepat</small><strong>{{ fmtDurasi(stats.minDur) }}</strong></div>
          <div class="mini-stat"><small>Terlama</small><strong>{{ fmtDurasi(stats.maxDur) }}</strong></div>
        </div>
        <div class="bar-row"><span class="bar-lbl">≤ 2 Jam</span><div class="bar-track"><div class="bar-fill" :style="{ width: stats.durCount ? `${(stats.under2h / stats.durCount) * 100}%` : '0%', background: 'var(--done)' }" /></div><span class="bar-val">{{ stats.under2h }}</span></div>
        <div class="bar-row"><span class="bar-lbl">2 – 24 Jam</span><div class="bar-track"><div class="bar-fill" :style="{ width: stats.durCount ? `${(stats.h2to24 / stats.durCount) * 100}%` : '0%', background: 'var(--prog)' }" /></div><span class="bar-val">{{ stats.h2to24 }}</span></div>
        <div class="bar-row"><span class="bar-lbl">&gt; 24 Jam</span><div class="bar-track"><div class="bar-fill" :style="{ width: stats.durCount ? `${(stats.over24h / stats.durCount) * 100}%` : '0%', background: 'var(--urgent)' }" /></div><span class="bar-val">{{ stats.over24h }}</span></div>
      </div>

      <div v-if="widgets.trend" class="card">
        <div class="card-h">
          <h3>Tren Tiket Masuk</h3>
          <select v-model="trendMode" class="inp" style="width:auto;padding:4px 8px;font-size:12px">
            <option value="auto">Otomatis</option>
            <option value="daily">Harian</option>
            <option value="weekly">Mingguan</option>
            <option value="monthly">Bulanan</option>
            <option value="yearly">Tahunan</option>
          </select>
        </div>
        <div v-if="!trendPoints.length" class="empty">Tidak ada data tren</div>
        <div v-else class="trend-wrap">
          <div v-for="pt in trendPoints" :key="pt.label" class="t-col" :title="`${pt.label}: ${pt.value} tiket`">
            <div class="t-val">{{ pt.value }}</div>
            <div class="t-bar-bg"><div class="t-bar" :style="{ height: `${Math.max(4, (pt.value / trendMax) * 100)}%` }" /></div>
            <div class="t-lbl">{{ pt.label.slice(-5) }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 6. Top 10 Rooms + 7. Categories + 8. Reviews -->
    <div v-if="widgets.rooms || widgets.categories || widgets.reviews" class="grid3">
      <div v-if="widgets.rooms" class="card">
        <div class="card-h"><h3>Top 10 Ruangan</h3></div>
        <div v-if="!topRooms.length" class="empty">Tidak ada data</div>
        <div v-for="r in topRooms" :key="r.label" class="bar-row" style="grid-template-columns:1fr 90px 30px">
          <span class="bar-lbl" :title="r.label">{{ r.label }}</span>
          <div class="bar-track"><div class="bar-fill" :style="{ width: `${(r.count / (topRooms[0]?.count || 1)) * 100}%` }" /></div>
          <span class="bar-val">{{ r.count }}</span>
        </div>
      </div>

      <div v-if="widgets.categories" class="card">
        <div class="card-h"><h3>Rekap Jenis Kendala</h3></div>
        <div v-if="!catRecap.length" class="empty">Tidak ada data</div>
        <div v-for="c in catRecap" :key="c.label" class="bar-row" style="grid-template-columns:1fr 90px 30px">
          <span class="bar-lbl" :title="c.label">{{ c.label }}</span>
          <div class="bar-track"><div class="bar-fill" :style="{ width: `${(c.count / (catRecap[0]?.count || 1)) * 100}%`, background: 'var(--accent)' }" /></div>
          <span class="bar-val">{{ c.count }}</span>
        </div>
      </div>

      <div v-if="widgets.reviews" class="card">
        <div class="card-h"><h3>Rekap Ulasan Kepuasan</h3></div>
        <div style="text-align:center;margin:6px 0 12px">
          <div style="font-size:32px;font-weight:800;color:var(--navy)">{{ stats.avgRating ? stats.avgRating.toFixed(2) : '-' }} <span style="color:#f59e0b">★</span></div>
          <div class="muted" style="font-size:12px">dari {{ stats.ratedCount }} ulasan</div>
        </div>
        <div v-for="star in [5, 4, 3, 2, 1]" :key="star" class="bar-row" style="grid-template-columns:40px 1fr 30px">
          <span style="font-weight:700;color:#b45309">{{ star }} ★</span>
          <div class="bar-track"><div class="bar-fill" :style="{ width: stats.ratedCount ? `${(filtered.filter(t => t.rating === star).length / stats.ratedCount) * 100}%` : '0%', background: '#f59e0b' }" /></div>
          <span class="bar-val">{{ filtered.filter(t => t.rating === star).length }}</span>
        </div>
      </div>
    </div>

    <!-- Ticket Table -->
    <div class="card">
      <div class="card-h">
        <h3>Daftar Tiket ({{ sorted.length }})</h3>
        <div class="row-wrap">
          <input v-model="search" type="search" class="inp" style="width:240px" placeholder="Cari no tiket, ruangan, kendala..." @input="page = 1" />
          <select v-model.number="pageSize" class="inp" style="width:auto" @change="page = 1">
            <option :value="10">10 / hal</option>
            <option :value="15">15 / hal</option>
            <option :value="30">30 / hal</option>
            <option :value="100">100 / hal</option>
          </select>
        </div>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th class="sortable" @click="toggleSort('noTiket')">No Tiket</th>
              <th class="sortable" @click="toggleSort('tglLapor')">Tgl / Jam</th>
              <th class="sortable" @click="toggleSort('ruangan')">Ruangan</th>
              <th>Pelapor</th>
              <th>Jenis Kendala & Deskripsi</th>
              <th class="sortable" @click="toggleSort('prioritas')">Prioritas</th>
              <th class="sortable" @click="toggleSort('status')">Status</th>
              <th>Petugas</th>
              <th class="sortable" @click="toggleSort('durasiJam')">Durasi</th>
              <th>Bukti</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!paged.length"><td colspan="10" class="empty">Tidak ada tiket sesuai filter.</td></tr>
            <tr v-for="t in paged" :key="t.noTiket" class="clickable" @click="openDrawer(t.noTiket)">
              <td class="mono nowrap"><strong>{{ t.noTiket }}</strong><div v-if="t.sumber" class="muted" style="font-size:10px">{{ t.sumber }}</div></td>
              <td class="nowrap">{{ fmtDateId(t.tglLapor) }}<div class="muted" style="font-size:11px">{{ t.jamLapor }}</div></td>
              <td><strong>{{ t.ruangan }}</strong><div v-if="t.picGroupName" class="muted" style="font-size:10.5px">PIC: {{ t.picGroupName }}</div></td>
              <td>{{ t.pelapor || '-' }}</td>
              <td style="max-width:300px">
                <div style="font-weight:600;color:var(--navy);font-size:12px">{{ t.kategori }}</div>
                <div class="muted" style="font-size:11.5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">{{ t.deskripsi }}</div>
              </td>
              <td><span class="badge" :class="priorityBadgeClass(t.prioritas)">{{ statusLabelId(t.prioritas) }}</span></td>
              <td><span class="badge" :class="statusBadgeClass(t.status)">{{ statusLabelId(t.status) }}</span></td>
              <td>{{ t.petugas || '-' }}<div v-if="t.petugasLain" class="muted" style="font-size:10.5px">+ {{ t.petugasLain }}</div></td>
              <td class="nowrap">{{ fmtDurasi(t.durasiJam) }}</td>
              <td class="nowrap">{{ t.jumlahBukti ? `📎 ${t.jumlahBukti}` : '-' }}<div v-if="t.rating" style="color:#d97706;font-size:11px">{{ t.rating }}★</div></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="pager">
        <span>Halaman {{ page }} dari {{ totalPages }} ({{ sorted.length }} tiket)</span>
        <div class="row-wrap">
          <button class="btn sm" :disabled="page <= 1" @click="page--">‹ Sebelumnya</button>
          <button class="btn sm" :disabled="page >= totalPages" @click="page++">Berikutnya ›</button>
        </div>
      </div>
    </div>

    <!-- Modal Widget Customization -->
    <div v-if="widgetModalOpen" class="overlay" @click.self="widgetModalOpen = false">
      <div class="modal" style="max-width:420px">
        <div class="modal-h"><h3>Atur Tampilan Dashboard</h3><button class="close-x" @click="widgetModalOpen = false">×</button></div>
        <div class="modal-b stack" style="gap:9px">
          <label v-for="w in widgetDefs" :key="w.key" class="row-wrap" style="cursor:pointer">
            <input v-model="widgets[w.key]" type="checkbox" />
            <span>{{ w.label }}</span>
          </label>
        </div>
        <div class="modal-f">
          <button class="btn" @click="widgetModalOpen = false">Batal</button>
          <button class="btn pri" @click="saveWidgets">Simpan Tampilan</button>
        </div>
      </div>
    </div>

    <!-- Modal Tambah / Ubah Tiket -->
    <div v-if="formOpen" class="overlay" @click.self="formOpen = false">
      <div class="modal lg">
        <div class="modal-h">
          <h3>{{ form.noTiket ? `Ubah Tiket ${form.noTiket}` : 'Tiket Baru' }}</h3>
          <button class="close-x" @click="formOpen = false">×</button>
        </div>
        <div class="modal-b stack">
          <div class="f-grid3">
            <div class="fg"><label class="req">Tanggal Lapor</label><input v-model="form.tglLapor" type="date" /></div>
            <div class="fg"><label>Jam Lapor</label><input v-model="form.jamLapor" type="time" /></div>
            <div class="fg"><label class="req">Prioritas</label><select v-model="form.prioritas"><option v-for="p in auth.refs.prioritas" :key="p" :value="p">{{ p }}</option></select></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label class="req">Ruangan</label><select v-model="form.ruangan"><option value="">-- Pilih Ruangan --</option><option v-for="r in activeRooms" :key="r" :value="r">{{ r }}</option></select></div>
            <div class="fg"><label class="req">Jenis Kendala</label><select v-model="selectedCatKey"><option value="">-- Pilih Induk — Subjenis --</option><option v-for="c in catOptions" :key="`${c.parentId}-${c.id}`" :value="`${c.parent}|||${c.sub}`">{{ c.label }}</option></select></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Pelapor</label><input v-model="form.pelapor" type="text" placeholder="Nama pelapor" /></div>
            <div class="fg"><label>Kontak / Ext</label><input v-model="form.kontak" type="text" placeholder="No HP / Ext" /></div>
          </div>
          <div class="fg"><label class="req">Deskripsi Masalah</label><textarea v-model="form.deskripsi" rows="3" placeholder="Uraikan masalah..."></textarea></div>
          <div class="fg"><label>Tindakan / Solusi</label><textarea v-model="form.tindakan" rows="2" placeholder="Langkah penanganan..."></textarea></div>
          <div class="f-grid3">
            <div class="fg"><label class="req">Status</label><select v-model="form.status"><option v-for="st in auth.refs.status" :key="st" :value="st">{{ st }}</option></select></div>
            <div class="fg"><label>Tanggal Selesai</label><input v-model="form.tglSelesai" type="date" :disabled="form.status !== 'Selesai'" /></div>
            <div class="fg"><label>Jam Selesai</label><input v-model="form.jamSelesai" type="time" :disabled="form.status !== 'Selesai'" /></div>
          </div>
          <div class="fg">
            <label>Petugas Utama</label>
            <select v-model="form.petugas"><option value="">-- Belum Ditugaskan --</option><option v-for="p in auth.petugasList" :key="p" :value="p">{{ p }}</option></select>
          </div>
          <div class="fg">
            <div class="row-wrap" style="justify-content:space-between">
              <label>Petugas Pendamping</label>
              <button type="button" class="btn sm ghost" @click="form.petugasLainArr.push('')">+ Tambah petugas lain</button>
            </div>
            <div v-for="(_, i) in form.petugasLainArr" :key="i" class="row-wrap" style="margin-top:4px">
              <select v-model="form.petugasLainArr[i]" style="flex:1">
                <option value="">-- Pilih petugas --</option>
                <option v-for="p in auth.petugasList" :key="p" :value="p">{{ p }}</option>
              </select>
              <button type="button" class="btn danger sm" @click="form.petugasLainArr.splice(i, 1)">×</button>
            </div>
          </div>
          <div class="fg"><label>Catatan Internal</label><textarea v-model="form.catatan" rows="2"></textarea></div>
        </div>
        <div class="modal-f">
          <button class="btn" @click="formOpen = false">Batal</button>
          <button class="btn pri" :disabled="formSaving" @click="saveTicket(false)">{{ formSaving ? 'Menyimpan...' : 'Simpan' }}</button>
          <button class="btn ok" :disabled="formSaving" @click="saveTicket(true)">Simpan & Tambah Bukti</button>
        </div>
      </div>
    </div>

    <!-- Detail Drawer -->
    <div v-if="drawerTicket" class="drawer-ov" @click.self="closeDrawer">
      <div class="drawer">
        <div class="modal-h">
          <div>
            <h3 class="mono">{{ drawerTicket.noTiket }}</h3>
            <small class="muted">{{ drawerTicket.ruangan }} · {{ drawerTicket.sumber || 'Internal' }}</small>
          </div>
          <button class="close-x" @click="closeDrawer">×</button>
        </div>
        <div class="modal-b stack">
          <div class="row-wrap">
            <span class="badge" :class="statusBadgeClass(drawerTicket.status)">{{ statusLabelId(drawerTicket.status) }}</span>
            <span class="badge" :class="priorityBadgeClass(drawerTicket.prioritas)">{{ statusLabelId(drawerTicket.prioritas) }}</span>
            <span v-if="drawerTicket.picGroupName" class="badge b-info">PIC: {{ drawerTicket.picGroupName }}</span>
          </div>

          <div v-if="auth.can('tickets.edit') || auth.can('tickets.delete')" class="row-wrap">
            <button v-if="auth.can('tickets.edit')" class="btn sm" @click="openEditTicket(drawerTicket)">✏️ Ubah</button>
            <button v-if="auth.can('tickets.edit') && drawerTicket.status === 'Open'" class="btn warn sm" @click="quickChangeStatus('In Progress')">▶ Ambil & Proses</button>
            <button v-if="auth.can('tickets.edit') && drawerTicket.status !== 'Selesai'" class="btn ok sm" @click="quickChangeStatus('Selesai')">✓ Tandai Selesai</button>
            <button v-if="auth.can('tickets.edit') && drawerTicket.status === 'Selesai'" class="btn sm" @click="quickChangeStatus('Open')">↺ Buka Kembali</button>
            <button v-if="auth.can('tickets.delete')" class="btn danger sm" @click="removeTicket(drawerTicket.noTiket)">🗑 Hapus</button>
          </div>

          <!-- Integrasi Lintas Modul (1 Klik) -->
          <div class="row-wrap" style="gap:6px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:#f0faf8">
            <button
              v-if="auth.isAdmin || auth.can('logbook.create')"
              class="btn sm"
              :disabled="copyingLogbook"
              @click="copyTicketToLogbook"
            >
              {{ copyingLogbook ? 'Menyalin...' : '📒 Salin ke Logbook' }}
            </button>
            <button
              v-if="auth.isAdmin || auth.canAnyInventory"
              class="btn sm"
              @click="assetPickerOpen = !assetPickerOpen"
            >
              💻 Tautkan ke Aset ({{ linkedAssets.length }})
            </button>
            <button
              v-if="drawerTicket.status === 'Selesai' && drawerTicket.tindakan && (auth.isAdmin || auth.can('tickets.edit'))"
              class="btn sm"
              :disabled="savingSop"
              @click="promoteTicketToSop"
            >
              {{ savingSop ? 'Menyimpan...' : '📚 Simpan ke SOP' }}
            </button>
          </div>

          <!-- Daftar Aset Tertaut & Picker -->
          <div v-if="linkedAssets.length || assetPickerOpen" class="card" style="padding:10px;background:#f8fafc">
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:6px">
              <strong style="font-size:12px;color:var(--navy)">💻 Aset Inventaris Tertaut</strong>
              <button v-if="assetPickerOpen" class="btn ghost sm" @click="assetPickerOpen = false">Tutup</button>
            </div>
            <div v-if="linkedAssets.length" class="stack" style="gap:4px;margin-bottom:8px">
              <div v-for="la in linkedAssets" :key="la.id" class="row-wrap" style="justify-content:space-between;font-size:12px;background:#fff;border:1px solid var(--line);border-radius:7px;padding:5px 8px">
                <div>
                  <span class="mono" style="font-weight:700;color:var(--navy)">{{ la.asset_code }}</span>
                  — {{ la.asset_name }} <span class="muted">({{ la.room_name }})</span>
                </div>
                <div class="row-wrap" style="gap:4px">
                  <button class="btn sm" @click="router.push({ path: '/inventaris', query: { inventory_asset: la.id } })">Buka ↗</button>
                  <button class="btn danger sm" @click="unlinkAsset(la.id)">×</button>
                </div>
              </div>
            </div>
            <div v-if="assetPickerOpen" class="stack" style="gap:6px">
              <input v-model="assetSearch" type="search" class="inp" placeholder="Cari kode/nama/ruangan aset..." />
              <div class="row-wrap" style="gap:6px">
                <select v-model="selectedAssetId" class="inp" style="flex:1">
                  <option v-if="!filteredAssetCandidates.length" value="">Tidak ada aset cocok</option>
                  <option v-for="a in filteredAssetCandidates" :key="a.id" :value="a.id">
                    {{ a.sameRoom ? '★ ' : '' }}{{ a.asset_code }} — {{ a.asset_name }} ({{ a.room_name }})
                  </option>
                </select>
                <button class="btn pri sm" :disabled="!selectedAssetId" @click="linkSelectedAsset">Tautkan</button>
              </div>
              <small class="muted">Tautan akan otomatis mencatat entri riwayat maintenance/perbaikan pada aset tersebut.</small>
            </div>
          </div>

          <div class="card" style="padding:12px;background:#f8fafc">
            <div style="font-size:12px;display:grid;grid-template-columns:110px 1fr;gap:6px 10px">
              <span class="muted">Waktu Lapor</span><b>{{ fmtDateId(drawerTicket.tglLapor) }} {{ drawerTicket.jamLapor }}</b>
              <span class="muted">Pelapor</span><span>{{ drawerTicket.pelapor || '-' }} {{ drawerTicket.kontak ? `(${drawerTicket.kontak})` : '' }}</span>
              <span class="muted">Jenis Kendala</span><b>{{ drawerTicket.kategori }}</b>
              <span class="muted">Petugas</span><span>{{ drawerTicket.petugas || '-' }}<span v-if="drawerTicket.petugasLain">, {{ drawerTicket.petugasLain }}</span></span>
              <span class="muted">Waktu Selesai</span><span>{{ drawerTicket.tglSelesai ? `${fmtDateId(drawerTicket.tglSelesai)} ${drawerTicket.jamSelesai}` : '-' }} ({{ fmtDurasi(drawerTicket.durasiJam) }})</span>
            </div>
          </div>

          <div>
            <div class="muted" style="font-size:11.5px;font-weight:700">DESKRIPSI</div>
            <div style="white-space:pre-wrap;margin-top:3px">{{ drawerTicket.deskripsi }}</div>
          </div>
          <div v-if="drawerTicket.tindakan">
            <div class="muted" style="font-size:11.5px;font-weight:700">TINDAKAN / SOLUSI</div>
            <div style="white-space:pre-wrap;margin-top:3px">{{ drawerTicket.tindakan }}</div>
          </div>
          <div v-if="drawerTicket.rating >= 1" class="alert ok">
            <strong>Ulasan Pelapor: {{ '★'.repeat(drawerTicket.rating) }}{{ '☆'.repeat(5 - drawerTicket.rating) }}</strong>
            <div v-if="drawerTicket.ulasan" style="margin-top:3px">{{ drawerTicket.ulasan }}</div>
          </div>

          <!-- Bukti Lampiran -->
          <div>
            <div class="card-h" style="margin-bottom:8px">
              <h3>📎 Bukti Lampiran ({{ evidence.length }})</h3>
            </div>

            <div
              v-if="auth.can('tickets.edit')"
              class="ev-drop"
              :class="{ over: dragOver }"
              @dragover.prevent="dragOver = true"
              @dragleave="dragOver = false"
              @drop.prevent="onEvDrop"
            >
              <input v-model="evNote" type="text" class="inp" style="margin-bottom:8px" placeholder="Keterangan bukti (opsional)" />
              <label style="cursor:pointer;display:block">
                {{ evUploading ? 'Mengunggah...' : '📤 Klik pilih file, tarik & lepas, atau tempel screenshot (Ctrl+V)' }}
                <input type="file" multiple style="display:none" @change="onEvPick" />
              </label>
            </div>

            <div v-if="evLoading" class="muted" style="padding:10px">Memuat lampiran...</div>
            <div v-else-if="!evidence.length" class="muted" style="padding:10px;font-size:12px">Belum ada bukti lampiran.</div>
            <div v-else class="stack" style="gap:8px;margin-top:10px">
              <div v-for="ev in evidence" :key="ev.id" class="card" style="padding:9px;display:flex;gap:10px;align-items:flex-start">
                <img
                  v-if="String(ev.tipe).startsWith('image/') && !missingEvIds[ev.id]"
                  :src="ev.url"
                  style="width:62px;height:62px;object-fit:cover;border-radius:7px;border:1px solid var(--line);cursor:pointer;flex:none"
                  @click="ui.openLightbox(ev.url, ev.keterangan || ev.nama)"
                  @error="missingEvIds[ev.id] = true"
                />
                <div
                  v-else-if="String(ev.tipe).startsWith('image/') && missingEvIds[ev.id]"
                  title="File fisik belum disalin ke storage/uploads/"
                  style="width:62px;height:62px;border-radius:7px;border:1px dashed var(--line);display:flex;align-items:center;justify-content:center;text-align:center;font-size:10px;color:var(--muted);flex:none;padding:4px;background:#f8fafc"
                >Belum ada file</div>
                <div v-else style="width:62px;height:62px;border-radius:7px;background:#eef6f4;display:flex;align-items:center;justify-content:center;font-size:22px;flex:none">📄</div>
                <div style="flex:1;min-width:0">
                  <div style="font-weight:600;font-size:12px;word-break:break-all">{{ ev.nama }}</div>
                  <div class="muted" style="font-size:10.5px">{{ ev.ukuranKB }} KB · {{ ev.oleh }} · {{ ev.waktu }}</div>
                  <div class="row-wrap" style="margin-top:5px">
                    <input v-if="auth.can('tickets.edit')" v-model="ev.keterangan" type="text" class="inp" style="flex:1;padding:4px 7px;font-size:11.5px" placeholder="Keterangan" @blur="saveEvNote(ev)" />
                    <span v-else style="font-size:11.5px">{{ ev.keterangan }}</span>
                    <a :href="ev.url" target="_blank" class="btn sm">Buka</a>
                    <button v-if="auth.can('tickets.delete')" class="btn danger sm" @click="removeEvidence(ev.id)">×</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.donut { width: 132px; height: 132px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex: none; }
.donut-in { width: 82px; height: 82px; border-radius: 50%; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.donut-in strong { font-size: 20px; color: var(--navy); line-height: 1; }
.donut-in small { font-size: 11px; color: var(--mut); }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; }
.mini-stat { background: #f8fafc; border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; }
.mini-stat small { display: block; font-size: 10.5px; color: var(--mut); }
.mini-stat strong { font-size: 15px; color: var(--navy); }
.trend-wrap { display: flex; align-items: flex-end; gap: 4px; height: 175px; padding-top: 14px; overflow-x: auto; }
.t-col { flex: 1; min-width: 24px; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; }
.t-val { font-size: 10px; font-weight: 700; color: var(--navy); }
.t-bar-bg { flex: 1; width: 100%; max-width: 26px; display: flex; align-items: flex-end; margin: 2px 0; }
.t-bar { width: 100%; background: linear-gradient(180deg, var(--navy3), var(--navy2)); border-radius: 4px 4px 0 0; }
.t-lbl { font-size: 9px; color: var(--mut); white-space: nowrap; }
.ev-drop { border: 2px dashed #cbd5e1; border-radius: 10px; padding: 12px; text-align: center; background: #f8fafc; font-size: 12px; color: var(--mut); }
.ev-drop.over { border-color: var(--navy2); background: #eef8f6; color: var(--navy); }
</style>
