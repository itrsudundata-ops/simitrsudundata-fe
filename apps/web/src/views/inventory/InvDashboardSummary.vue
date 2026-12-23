<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import type { InventoryTabId } from '@simita/shared';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { downloadExcel, rpc } from '../../lib/api';
import { esc, fmtDateId, fmtDateLongId, fmtRupiah, statusBadgeClass, statusLabelId, todayIso } from '../../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../../lib/print';

const props = defineProps<{ mode: 'dashboard' | 'summary'; invData: any }>();
const emit = defineEmits<{ (e: 'reload', year: number | string): void; (e: 'gotoTab', tab: InventoryTabId): void }>();

const auth = useAuthStore();
const ui = useUiStore();
const busy = ref(false);

const dash = ref<any>(null);
const loadingDash = ref(false);
const canEdit = computed(() => auth.isAdmin || auth.me?.inventoryRole === 'technician');

async function loadDash() {
  loadingDash.value = true;
  try { dash.value = await rpc('inventoryGetDashboard', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { loadingDash.value = false; }
}

const trendMax = computed(() => Math.max(1, ...(dash.value?.ticket_trend || []).map((x: any) => Number(x.quantity) || 0)));

// Summary filters
const sGroup = ref('');
const sStatus = ref('');
const sSearch = ref('');
const filteredRecords = computed(() => {
  const q = sSearch.value.trim().toLowerCase();
  return (props.invData.records || []).filter((r: any) => {
    if (sGroup.value && r.group_name !== sGroup.value) return false;
    if (sStatus.value && r.status !== sStatus.value) return false;
    if (q && !`${r.group_name} ${r.room_name} ${r.notes} ${r.hardware_notes}`.toLowerCase().includes(q)) return false;
    return true;
  });
});

// Create Year modal
const yearModal = ref(false);
const yForm = ref({ year: new Date().getFullYear() + 1, copyFrom: '' as string | number });
async function createYear() {
  if (busy.value) return; busy.value = true;
  try {
    await rpc('inventoryCreateYear', auth.token, yForm.value.year, yForm.value.copyFrom);
    yearModal.value = false;
    ui.toast(`Tahun inventaris ${yForm.value.year} berhasil dibuat.`);
    emit('reload', yForm.value.year);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// Add / Edit Room Record modal
const recModal = ref(false);
const rForm = ref<any>({});
function openRecord(rec?: any) {
  rForm.value = rec
    ? { ...rec }
    : {
        id: '', year: props.invData.year, group_name: '', room_name: '',
        pc_total: 0, pc_current_year: 0, pc_previous_year: 0, pc_older: 0,
        ram_below_8: 0, pc_minimum: 0, pc_shortage: 0, network_points_needed: 0, unallocated_need: 0,
        lan_info: '', wifi_info: '', pc_no_network: 0,
        upgrade_monitor: 0, upgrade_ssd: 0, upgrade_ram: 0, upgrade_mobo: 0, upgrade_processor: 0, upgrade_service: 0,
        notes: '', hardware_notes: '',
      };
  recModal.value = true;
}
async function saveRecord() {
  if (busy.value) return; busy.value = true;
  try {
    await rpc('inventorySaveRecord', auth.token, rForm.value);
    recModal.value = false;
    ui.toast('Data ruangan inventaris disimpan.');
    emit('reload', props.invData.year);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function requestArchiveRoom(rec: any) {
  if (!(await ui.confirm(`Ajukan arsip data ruangan "${rec.room_name}"?`, { danger: true, confirmText: 'Ajukan Arsip' }))) return;
  try {
    await rpc('inventoryDeleteRecord', auth.token, rec.id);
    ui.toast('Permintaan arsip diajukan ke Usulan & Persetujuan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Sync Ringkasan Tahunan -> Aset per Unit (with preview modal)
const syncModal = ref(false);
const syncLoading = ref(false);
const syncRunning = ref(false);
const syncPreview = ref<any | null>(null);

async function openSyncPreview(recordId = '') {
  syncLoading.value = true;
  syncModal.value = true;
  syncPreview.value = null;
  try {
    syncPreview.value = await rpc('inventoryPreviewSyncYearToAssets', auth.token, props.invData.year, recordId);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
    syncModal.value = false;
  } finally {
    syncLoading.value = false;
  }
}

async function runSyncToAssets() {
  if (!syncPreview.value || syncPreview.value.totalToCreate <= 0) return;
  syncRunning.value = true;
  try {
    const res = await rpc('inventorySyncYearToAssets', auth.token, syncPreview.value.year, syncPreview.value.recordId || '');
    syncModal.value = false;
    emit('reload', props.invData.year);
    ui.toast(`Berhasil membuat ${res.created} unit PC di Aset per Unit (${res.roomsAffected} ruangan)!`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    syncRunning.value = false;
  }
}

// ==================== INSIGHT: ESTIMASI UPGRADE & PENGADAAN + TTD 3 KOLOM ====================
interface EstRowDef {
  key: string;
  label: string;
  group: 'upgrade' | 'new';
  autoQty?: () => number;
  unitLabel?: string;
}
interface SignerEntry {
  jabatan: string;
  nama: string;
  nip: string;
}

const DEFAULT_SIGNERS: { kota: string; header: string; list: [SignerEntry, SignerEntry, SignerEntry] } = {
  kota: 'PALU',
  header: 'MENGETAHUI,',
  list: [
    { jabatan: 'KEPALA RUANGAN UNIT SIMRS', nama: 'IBNU HALIM, S.Kom', nip: 'NIP. 198604052014081002' },
    { jabatan: 'KEPALA BIDANG REKAM MEDIK & INFORMASI', nama: "dr. GRACE PATRICIA TAMPA'I", nip: 'NIP 198703292015032002' },
    { jabatan: 'KEPALA BIDANG PELAYANAN MEDIK', nama: 'dr. SUBHAN HABIBI', nip: 'NIP. 197803232011011004' },
  ],
};

const SIGNER_LS_KEY = 'simita_inv_signers_v1';
const signers = ref<{ kota: string; header: string; list: [SignerEntry, SignerEntry, SignerEntry] }>((() => {
  try {
    const raw = JSON.parse(localStorage.getItem(SIGNER_LS_KEY) || 'null');
    if (raw?.list?.length === 3) return raw;
  } catch { /* ignore */ }
  return JSON.parse(JSON.stringify(DEFAULT_SIGNERS));
})());
const signerModal = ref(false);
const signerDraft = ref<{ kota: string; header: string; list: [SignerEntry, SignerEntry, SignerEntry] }>(JSON.parse(JSON.stringify(signers.value)));

function openSignerModal() {
  signerDraft.value = JSON.parse(JSON.stringify(signers.value));
  signerModal.value = true;
}
function saveSigners() {
  signers.value = JSON.parse(JSON.stringify(signerDraft.value));
  localStorage.setItem(SIGNER_LS_KEY, JSON.stringify(signers.value));
  signerModal.value = false;
  ui.toast('Format penandatangan berhasil disimpan.');
}
function resetSigners() {
  signerDraft.value = JSON.parse(JSON.stringify(DEFAULT_SIGNERS));
}

const sumCol = (col: string) => filteredRecords.value.reduce((acc: number, r: any) => acc + (Number(r[col]) || 0), 0);
const networkPointsTotal = computed(() => {
  const needed = sumCol('network_points_needed');
  const noNet = sumCol('pc_no_network');
  return needed > 0 ? needed : noNet;
});

const EST_DEFS: EstRowDef[] = [
  { key: 'monitor_24', label: 'MONITOR 24"', group: 'upgrade', autoQty: () => sumCol('upgrade_monitor') },
  { key: 'ssd_256', label: 'SSD 256 GB', group: 'upgrade', autoQty: () => sumCol('upgrade_ssd') },
  { key: 'ram_8_ddr4', label: 'RAM 8 GB DDR4', group: 'upgrade', autoQty: () => sumCol('upgrade_ram') },
  { key: 'mobo', label: 'MOBO', group: 'upgrade', autoQty: () => sumCol('upgrade_mobo') },
  { key: 'proc_ci3', label: 'PROCESSOR Ci3', group: 'upgrade', autoQty: () => sumCol('upgrade_processor') },
  { key: 'jasa', label: 'JASA', group: 'upgrade', autoQty: () => sumCol('upgrade_service') },

  { key: 'pc_baru', label: 'PC UNIT BARU', group: 'new', autoQty: () => sumCol('pc_need') },
  { key: 'mini_pc', label: 'MINI PC', group: 'new' },
  { key: 'jaringan', label: 'JARINGAN', group: 'new', autoQty: () => networkPointsTotal.value, unitLabel: 'TITIK' },
  { key: 'printer_epson', label: 'PRINTER EPSON + SCAN', group: 'new' },
  { key: 'printer_thermal', label: 'PRINTER THERMAL RIBBON', group: 'new' },
  { key: 'display_monitor', label: 'DISPLAY MONITOR', group: 'new' },
  { key: 'hdmi', label: 'HDMI', group: 'new' },
  { key: 'server', label: 'SERVER', group: 'new' },
  { key: 'synology', label: 'SYNOLOGY', group: 'new' },
];

const estStorageKey = computed(() => `simita_inv_est_${props.invData.year || new Date().getFullYear()}`);
const estInputs = ref<Record<string, { price: number; qty: number }>>({});

function loadEstInputs() {
  try {
    const raw = JSON.parse(localStorage.getItem(estStorageKey.value) || '{}');
    estInputs.value = raw && typeof raw === 'object' ? raw : {};
  } catch {
    estInputs.value = {};
  }
}
function ensureEst(key: string) {
  if (!estInputs.value[key]) estInputs.value[key] = { price: 0, qty: 0 };
  return estInputs.value[key];
}
function saveEstInputs() {
  try { localStorage.setItem(estStorageKey.value, JSON.stringify(estInputs.value)); } catch { /* ignore */ }
}
function resetEstInputs() {
  estInputs.value = {};
  saveEstInputs();
  ui.toast('Input harga & jumlah tambahan direset.');
}
watch(() => props.invData.year, loadEstInputs, { immediate: true });

function mapEstRow(d: EstRowDef) {
  const input = estInputs.value[d.key] || { price: 0, qty: 0 };
  const qty = d.autoQty ? d.autoQty() : Math.max(0, Number(input.qty) || 0);
  const price = Math.max(0, Number(input.price) || 0);
  return {
    key: d.key,
    label: d.label,
    isAuto: Boolean(d.autoQty),
    unitLabel: d.unitLabel || '',
    qty,
    price,
    total: qty * price,
  };
}

const estUpgradeRows = computed(() => EST_DEFS.filter((d) => d.group === 'upgrade').map(mapEstRow));
const estNewRows = computed(() => EST_DEFS.filter((d) => d.group === 'new').map(mapEstRow));
const estUpgradeTotal = computed(() => estUpgradeRows.value.reduce((a, r) => a + r.total, 0));
const estNewTotal = computed(() => estNewRows.value.reduce((a, r) => a + r.total, 0));
const estGrandTotal = computed(() => estUpgradeTotal.value + estNewTotal.value);
const estUpgradeQtyTotal = computed(() => estUpgradeRows.value.reduce((a, r) => a + r.qty, 0));

const todayDateLine = computed(() => `${(signers.value.kota || 'PALU').toUpperCase()}, ${fmtDateLongId(todayIso()).toUpperCase()}`);

function buildThreeSignerHtml(): string {
  const [s1, s2, s3] = signers.value.list;
  return `
    <div style="margin-top:28px;page-break-inside:avoid;font-size:11px;color:#0f172a">
      <div style="text-align:center;font-weight:700;margin-bottom:4px">${esc(todayDateLine.value)}</div>
      <div style="text-align:center;font-weight:700;margin-bottom:14px">${esc(signers.value.header || 'MENGETAHUI,')}</div>
      <table style="width:100%;border-collapse:collapse;border:none;text-align:center">
        <tr>
          <td style="width:33.3%;border:none;vertical-align:top;padding:0 8px">
            <div style="font-weight:700;min-height:30px">${esc(s1.jabatan)}</div>
            <div style="height:64px"></div>
            <div style="font-weight:700;text-decoration:underline">${esc(s1.nama)}</div>
            <div style="font-size:10.5px">${esc(s1.nip)}</div>
          </td>
          <td style="width:33.3%;border:none;vertical-align:top;padding:0 8px">
            <div style="font-weight:700;min-height:30px">${esc(s2.jabatan)}</div>
            <div style="height:64px"></div>
            <div style="font-weight:700;text-decoration:underline">${esc(s2.nama)}</div>
            <div style="font-size:10.5px">${esc(s2.nip)}</div>
          </td>
          <td style="width:33.3%;border:none;vertical-align:top;padding:0 8px">
            <div style="font-weight:700;min-height:30px">${esc(s3.jabatan)}</div>
            <div style="height:64px"></div>
            <div style="font-weight:700;text-decoration:underline">${esc(s3.nama)}</div>
            <div style="font-size:10.5px">${esc(s3.nip)}</div>
          </td>
        </tr>
      </table>
    </div>
  `;
}

function buildEstPrintTable(rows: ReturnType<typeof mapEstRow>[], totalLabel: string, totalVal: number): string {
  const trs = rows
    .map((r) => `
      <tr>
        <td style="font-weight:700;background:#e8f3e3">${esc(r.label)}</td>
        <td style="text-align:right">${r.price > 0 ? esc(fmtRupiah(r.price)) : ''}</td>
        <td style="text-align:center;font-weight:700">${r.qty > 0 ? esc(`${r.qty}${r.unitLabel ? ` ${r.unitLabel}` : ''}`) : ''}</td>
        <td style="text-align:right;font-weight:600">${r.total > 0 ? esc(fmtRupiah(r.total)) : '-'}</td>
      </tr>
    `)
    .join('');
  return `
    <table class="p-tbl" style="margin-bottom:14px">
      <thead>
        <tr>
          <th style="background:#dbead4;color:#0f172a;text-align:center;width:36%">JENIS UPGRADE</th>
          <th style="background:#dbead4;color:#0f172a;text-align:center;width:22%">ESTIMASI HARGA SATUAN</th>
          <th style="background:#dbead4;color:#0f172a;text-align:center;width:14%">JUMLAH</th>
          <th style="background:#dbead4;color:#0f172a;text-align:center;width:28%">ESTIMASI HARGA UPGRADE</th>
        </tr>
      </thead>
      <tbody>
        ${trs}
        <tr>
          <td colspan="3" style="background:#dbead4;font-weight:800;text-align:center">${esc(totalLabel)}</td>
          <td style="background:#dbead4;font-weight:800;text-align:right">${totalVal > 0 ? esc(fmtRupiah(totalVal)) : '-'}</td>
        </tr>
      </tbody>
    </table>
  `;
}

function printInsightPdf() {
  const filterInfo = sGroup.value ? `Unit: ${sGroup.value}` : `Semua Unit (${filteredRecords.value.length} ruangan)`;
  printWithLetterhead({
    title: `Rekap Kebutuhan Upgrade & Pengadaan Perangkat Tahun ${props.invData.year}`,
    subtitle: filterInfo,
    landscape: false,
    bodyHtml:
      buildEstPrintTable(estUpgradeRows.value, 'TOTAL KEBUTUHAN UPGRADE', estUpgradeTotal.value) +
      buildEstPrintTable(estNewRows.value, 'TOTAL KEBUTUHAN UNIT BARU & PENDUKUNG', estNewTotal.value) +
      `<div style="margin:6px 0 12px;padding:8px 12px;border:1px solid #15514d;background:#eef8f6;display:flex;justify-content:space-between;font-weight:800;font-size:12px">
        <span>GRAND TOTAL ESTIMASI ANGGARAN</span>
        <span>${estGrandTotal.value > 0 ? esc(fmtRupiah(estGrandTotal.value)) : '-'}</span>
      </div>` +
      buildThreeSignerHtml(),
  });
}

async function exportSummaryExcel() {
  const estRowsForExcel: Array<Record<string, any>> = [
    ...estUpgradeRows.value.map((r) => ({
      jenis: r.label,
      harga_satuan: r.price || '',
      jumlah: r.unitLabel ? `${r.qty} ${r.unitLabel}` : (r.qty || ''),
      total: r.total || 0,
    })),
    { jenis: 'TOTAL KEBUTUHAN UPGRADE', harga_satuan: '', jumlah: estUpgradeQtyTotal.value, total: estUpgradeTotal.value },
    { jenis: '', harga_satuan: '', jumlah: '', total: '' },
    ...estNewRows.value.map((r) => ({
      jenis: r.label,
      harga_satuan: r.price || '',
      jumlah: r.unitLabel ? `${r.qty} ${r.unitLabel}` : (r.qty || ''),
      total: r.total || 0,
    })),
    { jenis: 'TOTAL KEBUTUHAN UNIT BARU & PENDUKUNG', harga_satuan: '', jumlah: '', total: estNewTotal.value },
    { jenis: 'GRAND TOTAL ESTIMASI ANGGARAN', harga_satuan: '', jumlah: '', total: estGrandTotal.value },
    { jenis: '', harga_satuan: '', jumlah: '', total: '' },
    { jenis: '', harga_satuan: todayDateLine.value, jumlah: '', total: '' },
    { jenis: '', harga_satuan: signers.value.header, jumlah: '', total: '' },
    { jenis: signers.value.list[0].jabatan, harga_satuan: signers.value.list[1].jabatan, jumlah: '', total: signers.value.list[2].jabatan },
    { jenis: '', harga_satuan: '', jumlah: '', total: '' },
    { jenis: signers.value.list[0].nama, harga_satuan: signers.value.list[1].nama, jumlah: '', total: signers.value.list[2].nama },
    { jenis: signers.value.list[0].nip, harga_satuan: signers.value.list[1].nip, jumlah: '', total: signers.value.list[2].nip },
  ];

  await downloadExcel(`Ringkasan-Inventaris-${props.invData.year}.xlsx`, [
    {
      name: `Inventaris ${props.invData.year}`,
      title: `Ringkasan Inventaris Tahunan ${props.invData.year}`,
      columns: [
        { header: 'Kelompok/Unit', key: 'group_name', width: 22 }, { header: 'Ruangan', key: 'room_name', width: 24 },
        { header: 'Total PC', key: 'pc_total', width: 10 }, { header: 'PC Thn Ini', key: 'pc_current_year', width: 11 },
        { header: 'PC Thn Lalu', key: 'pc_previous_year', width: 11 }, { header: 'PC Lama', key: 'pc_older', width: 10 },
        { header: 'RAM <8GB', key: 'ram_below_8', width: 10 }, { header: 'Minimal PC', key: 'pc_minimum', width: 11 },
        { header: 'Kekurangan PC', key: 'pc_shortage', width: 13 }, { header: 'Titik Jar.', key: 'network_points_needed', width: 11 },
        { header: 'Belum Dirinci', key: 'unallocated_need', width: 12 }, { header: 'Total Kebut.', key: 'pc_need', width: 12 },
        { header: 'Tanpa Jar.', key: 'pc_no_network', width: 11 }, { header: 'Monitor', key: 'upgrade_monitor', width: 9 },
        { header: 'SSD', key: 'upgrade_ssd', width: 8 }, { header: 'RAM', key: 'upgrade_ram', width: 8 },
        { header: 'Mobo', key: 'upgrade_mobo', width: 8 }, { header: 'Proc', key: 'upgrade_processor', width: 8 },
        { header: 'Jasa', key: 'upgrade_service', width: 8 }, { header: 'Status', key: 'status', width: 15 },
        { header: 'Catatan', key: 'notes', width: 26 },
      ],
      rows: filteredRecords.value,
    },
    {
      name: 'Estimasi Upgrade',
      title: `Rekap Kebutuhan Upgrade & Pengadaan Tahun ${props.invData.year}`,
      columns: [
        { header: 'JENIS UPGRADE', key: 'jenis', width: 36 },
        { header: 'ESTIMASI HARGA SATUAN', key: 'harga_satuan', width: 28 },
        { header: 'JUMLAH', key: 'jumlah', width: 16 },
        { header: 'ESTIMASI HARGA UPGRADE', key: 'total', width: 30 },
      ],
      rows: estRowsForExcel,
    },
  ]);
}
function exportSummaryPdf() {
  printWithLetterhead({
    title: `Ringkasan Inventaris Perangkat Tahun ${props.invData.year}`,
    subtitle: `${filteredRecords.value.length} ruangan tercatat`,
    landscape: true,
    kpis: [
      { label: 'Total Ruangan', value: invDataSummaryRooms.value },
      { label: 'Total PC', value: props.invData.summary.pc_total || 0 },
      { label: 'RAM < 8 GB', value: props.invData.summary.ram_below_8 || 0 },
      { label: 'Total Kebutuhan', value: props.invData.summary.pc_need || 0 },
    ],
    bodyHtml:
      buildHtmlTable(
        ['Kelompok/Unit', 'Ruangan', 'PC', 'Baru', 'Thn Lalu', 'Lama', 'RAM<8', 'Min', 'Butuh', 'Tanpa Jar', 'Status'],
        filteredRecords.value.map((r: any) => [r.group_name, r.room_name, r.pc_total, r.pc_current_year, r.pc_previous_year, r.pc_older, r.ram_below_8, r.pc_minimum, r.pc_need, r.pc_no_network, r.status]),
      ) + buildThreeSignerHtml(),
  });
}
const invDataSummaryRooms = computed(() => props.invData.summary?.rooms || filteredRecords.value.length);

watch(() => props.mode, (m) => { if (m === 'dashboard') loadDash(); });
onMounted(() => { if (props.mode === 'dashboard') loadDash(); });
</script>

<template>
  <!-- TAB 1: DASHBOARD -->
  <div v-if="mode === 'dashboard'" class="stack">
    <div v-if="loadingDash && !dash" class="card empty">Memuat dashboard inventaris...</div>
    <template v-else-if="dash">
      <div class="kpi-grid">
        <div class="kpi"><div class="kl">Aset Aktif</div><div class="kv">{{ dash.summary.assets }}</div></div>
        <div class="kpi k-bad"><div class="kl">Tiket Kerusakan Open</div><div class="kv">{{ dash.summary.open_tickets }}</div></div>
        <div class="kpi k-prog"><div class="kl">PM Jatuh Tempo (30h)</div><div class="kv">{{ dash.summary.maintenance_due }}</div></div>
        <div v-if="dash.summary.low_stock !== null" class="kpi k-bad"><div class="kl">Stok Minimum</div><div class="kv">{{ dash.summary.low_stock }}</div></div>
        <div class="kpi k-pend"><div class="kl">Garansi &lt; 30 Hari</div><div class="kv">{{ dash.summary.warranty_due }}</div></div>
        <div class="kpi k-bad"><div class="kl">Insiden Jaringan Open</div><div class="kv">{{ dash.summary.open_incidents }}</div></div>
      </div>

      <div class="grid2">
        <div class="card">
          <div class="card-h"><h3>Tren Kerusakan 12 Bulan</h3></div>
          <div class="trend-bars">
            <div v-for="t in dash.ticket_trend" :key="t.month" class="tb-col" :title="`${t.label}: ${t.quantity}`">
              <div class="tb-val">{{ t.quantity }}</div>
              <div class="tb-bg"><div class="tb-fill" :style="{ height: `${Math.max(4, (t.quantity / trendMax) * 100)}%` }" /></div>
              <div class="tb-lbl">{{ t.label }}</div>
            </div>
          </div>
        </div>
        <div class="card stack" style="gap:10px">
          <div>
            <div class="card-h" style="margin-bottom:6px"><h3>Aset per Kategori</h3></div>
            <div v-if="!dash.asset_categories.length" class="muted" style="font-size:12px">Belum ada aset terdaftar.</div>
            <div v-for="c in dash.asset_categories" :key="c.label" class="bar-row" style="grid-template-columns:120px 1fr 36px">
              <span class="bar-lbl">{{ c.label }}</span>
              <div class="bar-track"><div class="bar-fill" :style="{ width: `${(c.quantity / (dash.summary.assets || 1)) * 100}%` }" /></div>
              <span class="bar-val">{{ c.quantity }}</span>
            </div>
          </div>
          <div>
            <div class="card-h" style="margin-bottom:6px"><h3>Aset per Kondisi</h3></div>
            <div v-for="c in dash.asset_conditions" :key="c.label" class="bar-row" style="grid-template-columns:120px 1fr 36px">
              <span class="bar-lbl">{{ c.label }}</span>
              <div class="bar-track"><div class="bar-fill" :style="{ width: `${(c.quantity / (dash.summary.assets || 1)) * 100}%`, background: 'var(--accent)' }" /></div>
              <span class="bar-val">{{ c.quantity }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="grid2">
        <div class="card">
          <div class="card-h"><h3>Gangguan Jaringan Terbaru</h3><button class="btn sm ghost" @click="emit('gotoTab', 'network')">Buka Jaringan →</button></div>
          <div v-if="!dash.recent_incidents.length" class="empty">Tidak ada gangguan terbaru.</div>
          <div v-else class="tbl-wrap"><table class="tbl"><thead><tr><th>No</th><th>Ruangan</th><th>Penyebab</th><th>Status</th></tr></thead>
            <tbody><tr v-for="n in dash.recent_incidents" :key="n.incident_no"><td class="mono">{{ n.incident_no }}</td><td>{{ n.room_name }}</td><td>{{ n.cause }}</td><td><span class="badge" :class="statusBadgeClass(n.status)">{{ statusLabelId(n.status) }}</span></td></tr></tbody>
          </table></div>
        </div>
        <div class="card">
          <div class="card-h"><h3>Pemeliharaan Preventif Jatuh Tempo (30 Hari)</h3><button class="btn sm ghost" @click="emit('gotoTab', 'maintenance')">Buka Maintenance →</button></div>
          <div v-if="!dash.maintenance_due.length" class="empty">Tidak ada jadwal PM jatuh tempo.</div>
          <div v-else class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Ruangan</th><th>Jatuh Tempo</th><th>Teknisi</th></tr></thead>
            <tbody><tr v-for="m in dash.maintenance_due" :key="m.id"><td class="mono">{{ m.asset_code }}</td><td>{{ m.room_name }}</td><td>{{ fmtDateId(m.next_due_date) }}</td><td>{{ m.technician_name }}</td></tr></tbody>
          </table></div>
        </div>
      </div>

      <div class="grid2">
        <div v-if="dash.summary.low_stock !== null" class="card">
          <div class="card-h"><h3>Peringatan Stok Minimum</h3><button class="btn sm ghost" @click="emit('gotoTab', 'stock')">Buka Stok →</button></div>
          <div v-if="!dash.low_stock_items.length" class="empty">Semua stok di atas batas minimum.</div>
          <div v-else class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Barang</th><th class="text-right">Stok</th><th class="text-right">Minimum</th></tr></thead>
            <tbody><tr v-for="s in dash.low_stock_items" :key="s.id"><td class="mono">{{ s.item_code }}</td><td>{{ s.name }}</td><td class="text-right"><b style="color:var(--urgent)">{{ s.current_stock }} {{ s.unit }}</b></td><td class="text-right">{{ s.minimum_stock }}</td></tr></tbody>
          </table></div>
        </div>
        <div class="card">
          <div class="card-h"><h3>Garansi Berakhir &lt; 30 Hari</h3><button class="btn sm ghost" @click="emit('gotoTab', 'assets')">Buka Aset →</button></div>
          <div v-if="!dash.warranty_due.length" class="empty">Tidak ada garansi yang segera berakhir.</div>
          <div v-else class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Perangkat</th><th>Ruangan</th><th>Berakhir</th></tr></thead>
            <tbody><tr v-for="w in dash.warranty_due" :key="w.asset_code"><td class="mono">{{ w.asset_code }}</td><td>{{ w.asset_name }}</td><td>{{ w.room_name }}</td><td>{{ fmtDateId(w.warranty_end_date) }} ({{ w.days_remaining }}h)</td></tr></tbody>
          </table></div>
        </div>
      </div>
    </template>
  </div>

  <!-- TAB 2: RINGKASAN TAHUNAN -->
  <div v-else class="stack">
    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Ruangan</div><div class="kv">{{ invData.summary.rooms || 0 }}</div></div>
      <div class="kpi k-open"><div class="kl">Total PC</div><div class="kv">{{ invData.summary.pc_total || 0 }}</div></div>
      <div class="kpi"><div class="kl">PC Lama</div><div class="kv">{{ invData.summary.pc_older || 0 }}</div></div>
      <div class="kpi k-prog"><div class="kl">RAM &lt; 8 GB</div><div class="kv">{{ invData.summary.ram_below_8 || 0 }}</div></div>
      <div class="kpi k-bad"><div class="kl">Total Kebutuhan</div><div class="kv">{{ invData.summary.pc_need || 0 }}</div></div>
      <div class="kpi k-pend"><div class="kl">Tanpa Jaringan</div><div class="kv">{{ invData.summary.pc_no_network || 0 }}</div></div>
    </div>

    <div class="filter-bar">
      <div class="f-row">
        <div class="fg"><label>Kelompok / Unit</label><select v-model="sGroup"><option value="">Semua Unit</option><option v-for="g in invData.groups" :key="g" :value="g">{{ g }}</option></select></div>
        <div class="fg"><label>Status</label><select v-model="sStatus"><option value="">Semua</option><option>Baik</option><option>Perlu Perhatian</option></select></div>
        <div class="fg grow"><label>Cari Ruangan / Catatan</label><input v-model="sSearch" type="search" placeholder="Ketik ruangan..." /></div>
        <button class="btn xl sm" @click="exportSummaryExcel">📗 Excel</button>
        <button class="btn pdf sm" @click="exportSummaryPdf">📕 PDF</button>
        <button v-if="canEdit" class="btn warn sm" @click="openSyncPreview('')">⚡ Generate ke Aset per Unit</button>
        <button v-if="canEdit" class="btn sm" @click="yForm = { year: (invData.years?.[0] || 2026) + 1, copyFrom: invData.years?.[0] || '' }; yearModal = true">📅 Buat Tahun</button>
        <button v-if="canEdit" class="btn pri sm" @click="openRecord()">+ Tambah Ruangan</button>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h3>Ringkasan Ruangan Tahun {{ invData.year }} ({{ filteredRecords.length }})</h3></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th>Unit / Kelompok</th><th>Ruangan</th><th class="text-right">PC</th>
              <th class="text-right">Baru</th><th class="text-right">Thn Lalu</th><th class="text-right">Lama</th>
              <th class="text-right">RAM&lt;8</th><th class="text-right">Min</th><th class="text-right">Kebutuhan</th>
              <th class="text-right">Tanpa Jar</th><th>Upgrade (Mon/SSD/RAM/Mobo/Proc)</th><th>Status</th><th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!filteredRecords.length"><td colspan="13" class="empty">Tidak ada data ruangan.</td></tr>
            <tr v-for="r in filteredRecords" :key="r.id">
              <td>{{ r.group_name }}</td>
              <td><b>{{ r.room_name }}</b><div class="muted" style="font-size:10.5px">Aset unit: {{ r.unit_asset_count || 0 }}</div></td>
              <td class="text-right"><b>{{ r.pc_total }}</b></td>
              <td class="text-right">{{ r.pc_current_year }}</td>
              <td class="text-right">{{ r.pc_previous_year }}</td>
              <td class="text-right">{{ r.pc_older }}</td>
              <td class="text-right">{{ r.ram_below_8 }}</td>
              <td class="text-right">{{ r.pc_minimum }}</td>
              <td class="text-right"><b>{{ r.pc_need }}</b></td>
              <td class="text-right">{{ r.pc_no_network }}</td>
              <td class="mono" style="font-size:11px">{{ r.upgrade_monitor }}/{{ r.upgrade_ssd }}/{{ r.upgrade_ram }}/{{ r.upgrade_mobo }}/{{ r.upgrade_processor }}</td>
              <td><span class="badge" :class="r.status === 'Baik' ? 'b-done' : 'b-prog'">{{ r.status }}</span></td>
              <td class="nowrap">
                <button v-if="canEdit && r.pc_total > (r.unit_asset_count || 0)" class="btn warn sm" style="margin-right:4px" title="Generate PC ruangan ini ke Aset per Unit" @click="openSyncPreview(r.id)">⚡ PC</button>
                <button v-if="canEdit" class="btn sm" @click="openRecord(r)">Ubah</button>
                <button v-if="canEdit" class="btn danger sm" style="margin-left:4px" @click="requestArchiveRoom(r)">Arsip</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- INSIGHT REKAP ESTIMASI KEBUTUHAN UPGRADE & PENGADAAN + BLOK TTD 3 KOLOM -->
    <div class="card stack">
      <div class="card-h" style="margin:0;flex-wrap:wrap;gap:8px">
        <div>
          <h3>📊 Insight Rekap Kebutuhan Upgrade &amp; Pengadaan ({{ invData.year }})</h3>
          <small class="muted">
            Angka komponen upgrade, PC unit baru, dan jaringan dihitung otomatis dari {{ filteredRecords.length }} ruangan{{ sGroup ? ` (${sGroup})` : '' }}.
            Isi estimasi harga satuan &amp; item tambahan — tersimpan otomatis di browser.
          </small>
        </div>
        <div class="row-wrap" style="gap:6px">
          <button type="button" class="btn sm" @click="resetEstInputs">↺ Reset Harga</button>
          <button type="button" class="btn sm" @click="openSignerModal">✏️ Atur Penandatangan</button>
          <button type="button" class="btn pdf sm" @click="printInsightPdf">📕 Cetak Rekap &amp; TTD</button>
        </div>
      </div>

      <div class="est-grid">
        <!-- Tabel 1: Komponen Upgrade PC -->
        <div class="tbl-wrap">
          <table class="tbl est-tbl">
            <thead>
              <tr>
                <th>JENIS UPGRADE</th>
                <th class="text-right" style="width:155px">ESTIMASI HARGA SATUAN</th>
                <th class="text-center" style="width:92px">JUMLAH</th>
                <th class="text-right" style="width:165px">ESTIMASI HARGA UPGRADE</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in estUpgradeRows" :key="r.key">
                <td class="est-lbl">{{ r.label }}</td>
                <td>
                  <input
                    v-model.number="ensureEst(r.key).price"
                    type="number"
                    min="0"
                    step="10000"
                    class="est-inp"
                    placeholder="Rp 0"
                    @input="saveEstInputs"
                  />
                </td>
                <td class="text-center"><b>{{ r.qty }}</b></td>
                <td class="text-right"><b>{{ r.total > 0 ? fmtRupiah(r.total) : '-' }}</b></td>
              </tr>
              <tr class="est-total">
                <td colspan="2" class="text-center">TOTAL KEBUTUHAN UPGRADE</td>
                <td class="text-center">{{ estUpgradeQtyTotal }}</td>
                <td class="text-right">{{ estUpgradeTotal > 0 ? fmtRupiah(estUpgradeTotal) : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Tabel 2: Unit Baru & Perangkat Pendukung -->
        <div class="tbl-wrap">
          <table class="tbl est-tbl">
            <thead>
              <tr>
                <th>JENIS PENGADAAN</th>
                <th class="text-right" style="width:155px">ESTIMASI HARGA SATUAN</th>
                <th class="text-center" style="width:92px">JUMLAH</th>
                <th class="text-right" style="width:165px">ESTIMASI HARGA UPGRADE</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in estNewRows" :key="r.key">
                <td class="est-lbl">{{ r.label }}</td>
                <td>
                  <input
                    v-model.number="ensureEst(r.key).price"
                    type="number"
                    min="0"
                    step="10000"
                    class="est-inp"
                    placeholder="Rp 0"
                    @input="saveEstInputs"
                  />
                </td>
                <td class="text-center">
                  <template v-if="r.isAuto">
                    <b>{{ r.qty }}<span v-if="r.unitLabel"> {{ r.unitLabel }}</span></b>
                  </template>
                  <input
                    v-else
                    v-model.number="ensureEst(r.key).qty"
                    type="number"
                    min="0"
                    class="est-inp text-center"
                    placeholder="0"
                    @input="saveEstInputs"
                  />
                </td>
                <td class="text-right"><b>{{ r.total > 0 ? fmtRupiah(r.total) : '-' }}</b></td>
              </tr>
              <tr class="est-total">
                <td colspan="3" class="text-center">TOTAL KEBUTUHAN UNIT BARU &amp; PENDUKUNG</td>
                <td class="text-right">{{ estNewTotal > 0 ? fmtRupiah(estNewTotal) : '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="est-grand">
        <span>GRAND TOTAL ESTIMASI ANGGARAN ({{ invData.year }})</span>
        <strong>{{ estGrandTotal > 0 ? fmtRupiah(estGrandTotal) : 'Rp 0' }}</strong>
      </div>

      <!-- Preview Blok Tanda Tangan Resmi 3 Kolom -->
      <div class="sig-preview">
        <div class="sig-date">{{ todayDateLine }}</div>
        <div class="sig-hdr">{{ signers.header }}</div>
        <div class="sig-cols">
          <div v-for="(sg, idx) in signers.list" :key="idx" class="sig-col">
            <div class="sig-role">{{ sg.jabatan }}</div>
            <div class="sig-space" />
            <div class="sig-name">{{ sg.nama }}</div>
            <div class="sig-nip">{{ sg.nip }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Modal Atur Penandatangan 3 Kolom -->
    <div v-if="signerModal" class="overlay" @click.self="signerModal = false">
      <div class="modal lg">
        <div class="modal-h">
          <h3>Atur Format Tanda Tangan (3 Kolom)</h3>
          <button class="close-x" @click="signerModal = false">×</button>
        </div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label>Kota Tanggal</label><input v-model="signerDraft.kota" type="text" placeholder="PALU" /></div>
            <div class="fg"><label>Teks Atas</label><input v-model="signerDraft.header" type="text" placeholder="MENGETAHUI," /></div>
          </div>
          <div v-for="(sg, idx) in signerDraft.list" :key="idx" class="card" style="padding:11px;background:#f8fafc">
            <strong style="font-size:12px;color:var(--navy)">Kolom {{ idx + 1 }} ({{ idx === 0 ? 'Kiri' : idx === 1 ? 'Tengah' : 'Kanan' }})</strong>
            <div class="f-grid3" style="margin-top:6px">
              <div class="fg"><label>Jabatan</label><input v-model="sg.jabatan" type="text" /></div>
              <div class="fg"><label>Nama Lengkap</label><input v-model="sg.nama" type="text" /></div>
              <div class="fg"><label>NIP</label><input v-model="sg.nip" type="text" /></div>
            </div>
          </div>
        </div>
        <div class="modal-f">
          <button type="button" class="btn sm ghost" style="margin-right:auto" @click="resetSigners">↺ Kembalikan Default</button>
          <button type="button" class="btn" @click="signerModal = false">Batal</button>
          <button type="button" class="btn pri" @click="saveSigners">Simpan Format TTD</button>
        </div>
      </div>
    </div>

    <!-- Modal Buat Tahun -->
    <div v-if="yearModal" class="overlay" @click.self="yearModal = false">
      <div class="modal" style="max-width:440px"><div class="modal-h"><h3>Buat Tahun Inventaris Baru</h3><button class="close-x" @click="yearModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Tahun Baru</label><input v-model.number="yForm.year" type="number" min="2000" max="2100" /></div>
          <div class="fg"><label>Salin Ruangan dari Tahun Sebelumnya (opsional)</label><select v-model="yForm.copyFrom"><option value="">-- Kosong --</option><option v-for="y in invData.years" :key="y" :value="y">{{ y }} (usia PC otomatis bergeser)</option></select></div>
        </div>
        <div class="modal-f"><button class="btn" @click="yearModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="createYear">{{ busy ? 'Membuat...' : 'Buat Tahun' }}</button></div>
      </div>
    </div>

    <!-- Modal Tambah/Ubah Ruangan -->
    <div v-if="recModal" class="overlay" @click.self="recModal = false">
      <div class="modal lg"><div class="modal-h"><h3>{{ rForm.id ? 'Ubah Data Ruangan' : 'Tambah Data Ruangan' }} ({{ invData.year }})</h3><button class="close-x" @click="recModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Kelompok / Unit</label><input v-model="rForm.group_name" type="text" /></div>
            <div class="fg"><label class="req">Nama Ruangan</label><input v-model="rForm.room_name" type="text" /></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Total PC</label><input v-model.number="rForm.pc_total" type="number" min="0" /></div>
            <div class="fg"><label>PC Tahun Ini</label><input v-model.number="rForm.pc_current_year" type="number" min="0" /></div>
            <div class="fg"><label>PC Tahun Lalu</label><input v-model.number="rForm.pc_previous_year" type="number" min="0" /></div>
            <div class="fg"><label>PC Lama</label><input v-model.number="rForm.pc_older" type="number" min="0" /></div>
            <div class="fg"><label>RAM &lt; 8 GB</label><input v-model.number="rForm.ram_below_8" type="number" min="0" /></div>
            <div class="fg"><label>Minimum PC</label><input v-model.number="rForm.pc_minimum" type="number" min="0" /></div>
            <div class="fg"><label>Kekurangan PC</label><input v-model.number="rForm.pc_shortage" type="number" min="0" /></div>
            <div class="fg"><label>Kebut. Titik Jaringan</label><input v-model.number="rForm.network_points_needed" type="number" min="0" /></div>
            <div class="fg"><label>Kebut. Belum Dirinci</label><input v-model.number="rForm.unallocated_need" type="number" min="0" /></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Info LAN</label><input v-model="rForm.lan_info" type="text" /></div>
            <div class="fg"><label>Info WiFi</label><input v-model="rForm.wifi_info" type="text" /></div>
            <div class="fg"><label>PC Tanpa Jaringan</label><input v-model.number="rForm.pc_no_network" type="number" min="0" /></div>
          </div>
          <div style="font-weight:700;font-size:12px;color:var(--navy)">Rincian Kebutuhan Upgrade Hardware</div>
          <div class="f-grid3">
            <div class="fg"><label>Monitor</label><input v-model.number="rForm.upgrade_monitor" type="number" min="0" /></div>
            <div class="fg"><label>SSD</label><input v-model.number="rForm.upgrade_ssd" type="number" min="0" /></div>
            <div class="fg"><label>RAM</label><input v-model.number="rForm.upgrade_ram" type="number" min="0" /></div>
            <div class="fg"><label>Motherboard</label><input v-model.number="rForm.upgrade_mobo" type="number" min="0" /></div>
            <div class="fg"><label>Prosesor</label><input v-model.number="rForm.upgrade_processor" type="number" min="0" /></div>
            <div class="fg"><label>Jasa</label><input v-model.number="rForm.upgrade_service" type="number" min="0" /></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Catatan Umum</label><textarea v-model="rForm.notes" rows="2"></textarea></div>
            <div class="fg"><label>Catatan Hardware</label><textarea v-model="rForm.hardware_notes" rows="2"></textarea></div>
          </div>
        </div>
        <div class="modal-f"><button class="btn" @click="recModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveRecord">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div>
      </div>
    </div>
    <!-- Modal Preview Generate ke Aset per Unit -->
    <div v-if="syncModal" class="overlay" @click.self="syncModal = false">
      <div class="modal xl">
        <div class="modal-h">
          <h3>⚡ Generate Data PC Ringkasan Tahunan → Aset per Unit</h3>
          <button class="close-x" @click="syncModal = false">×</button>
        </div>
        <div class="modal-b stack">
          <div v-if="syncLoading" class="empty">Menghitung selisih PC per ruangan...</div>
          <template v-else-if="syncPreview">
            <div class="kpi-grid">
              <div class="kpi"><div class="kl">Total Rekap PC ({{ syncPreview.year }})</div><div class="kv">{{ syncPreview.totalRecap }}</div></div>
              <div class="kpi k-done"><div class="kl">Sudah Ada di Aset</div><div class="kv">{{ syncPreview.totalExisting }}</div></div>
              <div class="kpi k-pend"><div class="kl">Akan Dibuat Baru</div><div class="kv">{{ syncPreview.totalToCreate }}</div></div>
              <div class="kpi k-open"><div class="kl">Ruangan Terdampak</div><div class="kv">{{ syncPreview.roomsNeedSync }}</div></div>
            </div>
            <div class="alert info" style="font-size:12px">
              <b>Aman & anti-duplikat:</b> sistem hanya membuat selisih unit PC yang belum terdaftar di masing-masing ruangan dengan kode otomatis
              <code>AST-PC-{{ syncPreview.year }}-001</code> dst. Merek, Nomor Seri, Hostname &amp; IP dapat dilengkapi bertahap saat teknisi turun ruangan.
            </div>
            <div v-if="syncPreview.totalToCreate === 0" class="alert ok">
              ✅ Seluruh PC pada ruangan ini sudah terdaftar di tab <b>Aset per Unit</b>. Tidak ada data baru yang perlu dibuat.
            </div>
            <div v-else class="tbl-wrap" style="max-height:300px;overflow-y:auto">
              <table class="tbl">
                <thead><tr><th>Unit / Kelompok</th><th>Ruangan</th><th class="text-right">Rekap PC</th><th class="text-right">Sudah Ada</th><th class="text-right">Akan Dibuat</th><th>Estimasi Tahun</th></tr></thead>
                <tbody>
                  <tr v-for="it in syncPreview.items.filter((x: any) => x.to_create > 0)" :key="it.record_id">
                    <td>{{ it.group_name }}</td>
                    <td><b>{{ it.room_name }}</b><div v-if="it.ram_below_8 > 0" class="muted" style="font-size:10.5px">{{ it.ram_below_8 }} PC RAM &lt; 8 GB</div></td>
                    <td class="text-right">{{ it.pc_total }}</td>
                    <td class="text-right">{{ it.existing_pc }}</td>
                    <td class="text-right"><b style="color:var(--navy)">+{{ it.to_create }}</b></td>
                    <td style="font-size:11px">Baru: {{ it.pc_current_year }} · Thn Lalu: {{ it.pc_previous_year }} · Lama: {{ it.pc_older }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
        <div class="modal-f">
          <button class="btn" @click="syncModal = false">Batal</button>
          <button
            v-if="syncPreview && syncPreview.totalToCreate > 0"
            class="btn pri"
            :disabled="syncRunning"
            @click="runSyncToAssets"
          >
            {{ syncRunning ? 'Membuat Aset...' : `⚡ Buat ${syncPreview.totalToCreate} Unit PC Sekarang` }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.trend-bars { display: flex; align-items: flex-end; gap: 4px; height: 180px; padding-top: 12px; overflow-x: auto; }
.tb-col { flex: 1; min-width: 24px; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; }
.tb-val { font-size: 10px; font-weight: 700; color: var(--navy); }
.tb-bg { flex: 1; width: 100%; max-width: 22px; display: flex; align-items: flex-end; margin: 2px 0; }
.tb-fill { width: 100%; background: linear-gradient(180deg, var(--navy3), var(--navy2)); border-radius: 4px 4px 0 0; }
.tb-lbl { font-size: 9px; color: var(--mut); white-space: nowrap; }

.est-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(430px, 1fr)); gap: 14px; align-items: start; }
.est-tbl thead th { background: #dbead4; color: #0f172a; border-color: #b7cfb0; }
.est-tbl tbody td { border: 1px solid #d5e2d0; vertical-align: middle; padding: 5px 8px; font-size: 12px; }
.est-lbl { background: #eef6ea; font-weight: 700; color: #15362f; }
.est-inp {
  width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 7px;
  font-size: 12px; text-align: right; background: #fff;
}
.est-inp:focus { outline: none; border-color: var(--navy2); box-shadow: 0 0 0 2px rgba(38, 135, 126, 0.16); }
.est-total td { background: #dbead4; font-weight: 800; color: #0f172a; padding: 7px 9px; }
.est-grand {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 10px 14px; border-radius: 10px; background: #eef8f6; border: 1.5px solid var(--navy2);
  color: var(--navy); font-weight: 800; font-size: 13px;
}
.est-grand strong { font-size: 15.5px; }

.sig-preview {
  margin-top: 6px; padding: 18px 14px 12px; border: 1px dashed #cbd5e1; border-radius: 10px;
  background: #fcfefd; text-align: center; color: #0f172a;
}
.sig-date { font-size: 12px; font-weight: 700; letter-spacing: 0.02em; }
.sig-hdr { font-size: 12px; font-weight: 700; margin: 2px 0 14px; }
.sig-cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.sig-col { display: flex; flex-direction: column; align-items: center; }
.sig-role { font-size: 11.5px; font-weight: 700; min-height: 32px; display: flex; align-items: flex-start; justify-content: center; }
.sig-space { height: 58px; }
.sig-name { font-size: 12px; font-weight: 800; text-decoration: underline; }
.sig-nip { font-size: 11px; color: #334155; }
@media (max-width: 720px) {
  .est-grid { grid-template-columns: 1fr; }
  .sig-cols { grid-template-columns: 1fr; gap: 20px; }
  .sig-space { height: 40px; }
}
</style>
