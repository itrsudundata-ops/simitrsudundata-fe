<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { calcKpiAchievement } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { downloadExcel, rpc } from '../lib/api';
import { downloadCsvSemicolon, fmtDateId, statusBadgeClass, statusLabelId, todayIso } from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();

const tab = ref<'dash' | 'real' | 'target' | 'ind' | 'period'>('dash');
const loading = ref(false);
const data = ref<any>({
  cfg: { cap: 120, tercapai: 100, perhatian: 70 },
  periods: [], indicators: [], targets: [], realizations: [], users: [],
  canReview: false, selfApprove: false,
});
const selectedPeriodId = ref('');
const dashboard = ref<any>(null);

async function loadData() {
  loading.value = true;
  try {
    const res = await rpc('kpiGetData', auth.token);
    data.value = res;
    if (!selectedPeriodId.value || !res.periods.some((p: any) => p.id === selectedPeriodId.value)) {
      const active = res.periods.find((p: any) => p.status === 'active');
      selectedPeriodId.value = active?.id || res.periods[0]?.id || '';
    }
    if (selectedPeriodId.value) await loadDashboard();
    else dashboard.value = null;
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    loading.value = false;
  }
}

async function loadDashboard() {
  if (!selectedPeriodId.value) { dashboard.value = null; return; }
  try {
    dashboard.value = await rpc('kpiGetDashboard', auth.token, selectedPeriodId.value);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

const currentPeriod = computed(() => data.value.periods.find((p: any) => p.id === selectedPeriodId.value) || null);
const periodTargets = computed(() => data.value.targets.filter((t: any) => t.period_id === selectedPeriodId.value));
const periodReals = computed(() => data.value.realizations.filter((r: any) => r.period_id === selectedPeriodId.value));
const indById = computed(() => Object.fromEntries(data.value.indicators.map((i: any) => [i.id, i])));
const targetById = computed(() => Object.fromEntries(data.value.targets.map((t: any) => [t.id, t])));

// Period form
const periodModal = ref(false);
const pForm = ref({ id: '', name: '', start_date: todayIso(), end_date: todayIso(), status: 'draft' });
function openPeriod(p?: any) {
  pForm.value = p ? { id: p.id, name: p.name, start_date: p.start_date, end_date: p.end_date, status: p.status } : { id: '', name: '', start_date: todayIso(), end_date: todayIso(), status: 'draft' };
  periodModal.value = true;
}
async function savePeriod() {
  try {
    await rpc('kpiSavePeriod', auth.token, pForm.value);
    periodModal.value = false;
    await loadData();
    ui.toast('Periode KPI disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function setPeriodStatus(id: string, status: string) {
  try {
    await rpc('kpiSetPeriodStatus', auth.token, id, status);
    await loadData();
    ui.toast(`Status periode diubah ke ${status}.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deletePeriod(id: string) {
  if (!(await ui.confirm('Hapus periode KPI ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('kpiDeletePeriod', auth.token, id);
    await loadData();
    ui.toast('Periode dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Indicator form
const indModal = ref(false);
const iForm = ref({ id: '', code: '', name: '', category: '', calculation_type: 'higher_better', unit: '%', default_weight: 20, description: '', is_active: true });
function openInd(i?: any) {
  iForm.value = i ? { ...i } : { id: '', code: '', name: '', category: '', calculation_type: 'higher_better', unit: '%', default_weight: 20, description: '', is_active: true };
  indModal.value = true;
}
async function saveInd() {
  try {
    await rpc('kpiSaveIndicator', auth.token, iForm.value);
    indModal.value = false;
    await loadData();
    ui.toast('Indikator KPI disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function recalcAll() {
  try {
    const res = await rpc('kpiRecalcAll', auth.token);
    await loadData();
    ui.toast(`Hitung ulang selesai (${res.updated} realisasi diperbarui).`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Target form
const tgtModal = ref(false);
const tForm = ref({ id: '', period_id: '', indicator_id: '', user_ids: [] as string[], team_name: '', target_value: 100, weight: 20, notes: '' });
function openTarget(t?: any) {
  if (t) {
    tForm.value = { id: t.id, period_id: t.period_id, indicator_id: t.indicator_id, user_ids: [t.user_id], team_name: t.team_name, target_value: t.target_value, weight: t.weight, notes: t.notes };
  } else {
    tForm.value = { id: '', period_id: selectedPeriodId.value, indicator_id: data.value.indicators[0]?.id || '', user_ids: [], team_name: '', target_value: 100, weight: data.value.indicators[0]?.default_weight || 20, notes: '' };
  }
  tgtModal.value = true;
}
function toggleUserInTarget(uid: string) {
  const idx = tForm.value.user_ids.indexOf(uid);
  if (idx === -1) tForm.value.user_ids.push(uid);
  else tForm.value.user_ids.splice(idx, 1);
}
async function saveTarget() {
  try {
    await rpc('kpiSaveTarget', auth.token, tForm.value);
    tgtModal.value = false;
    await loadData();
    ui.toast('Target KPI disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteTarget(id: string) {
  if (!(await ui.confirm('Hapus target KPI beserta realisasinya?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('kpiDeleteTarget', auth.token, id);
    await loadData();
    ui.toast('Target dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Realization form w/ live preview + auto ticket metrics
const realModal = ref(false);
const rForm = ref({ id: '', target_id: '', entry_date: todayIso(), actual_value: '' as string | number, notes: '', evidence_url: '', submit: false });
const ticketMetricsModal = ref(false);
const ticketMetricsLoading = ref(false);
const ticketMetrics = ref<any | null>(null);

async function loadTicketMetrics() {
  if (!selectedPeriodId.value) { ui.toast('Pilih periode KPI terlebih dahulu.', 'warn'); return; }
  ticketMetricsLoading.value = true;
  ticketMetricsModal.value = true;
  try {
    ticketMetrics.value = await rpc('kpiGetTicketMetrics', auth.token, selectedPeriodId.value, '');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    ticketMetricsLoading.value = false;
  }
}

function applyTicketMetricToReal(userId: string | null, metricKey: string, label: string, unit: string, val: number, summary: any) {
  const period = ticketMetrics.value?.period;
  const candidate = periodTargets.value.find((t: any) => !userId || t.user_id === userId) || periodTargets.value[0];
  ticketMetricsModal.value = false;
  rForm.value = {
    id: '',
    target_id: candidate?.id || '',
    entry_date: todayIso(),
    actual_value: val,
    notes: `[Auto dari Tiket ${period?.start_date} s.d. ${period?.end_date}] ${label}: ${val} ${unit} (Total: ${summary.totalTickets}, Selesai: ${summary.completedTickets}, SLA ≤24j: ${summary.sla24Pct}%, Avg Resolusi: ${summary.avgDurationHours} jam, Rating: ${summary.avgRating || '-'}★)`,
    evidence_url: '',
    submit: false,
  };
  realModal.value = true;
  ui.toast(`Nilai ${label} (${val} ${unit}) diisi otomatis dari data tiket.`);
}
const selectedTargetForReal = computed(() => targetById.value[rForm.value.target_id] || null);
const selectedIndForReal = computed(() => selectedTargetForReal.value ? indById.value[selectedTargetForReal.value.indicator_id] : null);
const livePreview = computed(() => {
  const t = selectedTargetForReal.value;
  const ind = selectedIndForReal.value;
  if (!t || !ind || rForm.value.actual_value === '') return null;
  const val = Number(String(rForm.value.actual_value).replace(',', '.'));
  if (!Number.isFinite(val) || val < 0) return null;
  return calcKpiAchievement(ind.calculation_type, t.target_value, val, t.weight, data.value.cfg.cap);
});

function openReal(r?: any, defaultTargetId = '') {
  if (r) {
    rForm.value = { id: r.id, target_id: r.target_id, entry_date: r.entry_date, actual_value: r.actual_value, notes: r.notes, evidence_url: r.evidence_url, submit: false };
  } else {
    rForm.value = { id: '', target_id: defaultTargetId || periodTargets.value[0]?.id || '', entry_date: todayIso(), actual_value: '', notes: '', evidence_url: '', submit: false };
  }
  realModal.value = true;
}
async function saveReal(submit = false) {
  try {
    await rpc('kpiSaveRealization', auth.token, { ...rForm.value, submit });
    realModal.value = false;
    await loadData();
    ui.toast(submit ? 'Realisasi diajukan untuk review.' : 'Realisasi disimpan sebagai Draft.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function submitReal(id: string) {
  try {
    await rpc('kpiSubmitRealization', auth.token, id);
    await loadData();
    ui.toast('Realisasi diajukan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteReal(id: string) {
  if (!(await ui.confirm('Hapus realisasi KPI ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('kpiDeleteRealization', auth.token, id);
    await loadData();
    ui.toast('Realisasi dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Review modal
const revModal = ref(false);
const revForm = ref({ id: '', decision: 'approved' as 'approved' | 'rejected', notes: '' });
function openReview(id: string, decision: 'approved' | 'rejected') {
  revForm.value = { id, decision, notes: '' };
  revModal.value = true;
}
async function submitReview() {
  try {
    await rpc('kpiReviewRealization', auth.token, revForm.value.id, revForm.value.decision, revForm.value.notes);
    revModal.value = false;
    await loadData();
    ui.toast(revForm.value.decision === 'approved' ? 'Realisasi disetujui.' : 'Realisasi ditolak.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Exports
async function exportExcel() {
  if (!dashboard.value) { ui.toast('Pilih periode KPI terlebih dahulu.', 'warn'); return; }
  await downloadExcel(`KPI-${dashboard.value.period.name}-${todayIso()}.xlsx`, [
    {
      name: 'Peringkat Personel',
      title: `Dashboard KPI — ${dashboard.value.period.name}`,
      columns: [
        { header: 'Rank', key: 'rank', width: 8 }, { header: 'Personel', key: 'user_name', width: 24 },
        { header: 'Tim', key: 'team_name', width: 18 }, { header: 'Total Bobot', key: 'weight_total', width: 12 },
        { header: 'Skor Akhir', key: 'score', width: 12 }, { header: 'Status', key: 'status', width: 14 },
      ],
      rows: dashboard.value.users,
    },
    {
      name: 'Rincian Target',
      title: `Rincian Target & Realisasi — ${dashboard.value.period.name}`,
      columns: [
        { header: 'Personel', key: 'user_name', width: 22 }, { header: 'Kode', key: 'code', width: 12 },
        { header: 'Indikator', key: 'name', width: 32 }, { header: 'Target', key: 'target_value', width: 10 },
        { header: 'Bobot', key: 'weight', width: 10 }, { header: 'Realisasi', key: 'actual_value', width: 12 },
        { header: 'Capaian (%)', key: 'achievement_pct', width: 12 }, { header: 'Skor', key: 'weighted_score', width: 10 },
        { header: 'Status', key: 'status', width: 12 },
      ],
      rows: dashboard.value.rows,
    },
  ]);
}
function exportCsv() {
  if (!dashboard.value) return;
  downloadCsvSemicolon(
    `KPI-${dashboard.value.period.name}.csv`,
    ['Personel', 'Kode', 'Indikator', 'Target', 'Bobot', 'Realisasi', 'Capaian %', 'Skor', 'Status'],
    dashboard.value.rows.map((r: any) => [r.user_name, r.code, r.name, r.target_value, r.weight, r.actual_value ?? '', r.achievement_pct ?? '', r.weighted_score, r.status]),
  );
}
function exportPdf() {
  if (!dashboard.value) return;
  printWithLetterhead({
    title: `Laporan Capaian KPI — ${dashboard.value.period.name}`,
    subtitle: `${fmtDateId(dashboard.value.period.start_date)} s.d. ${fmtDateId(dashboard.value.period.end_date)} · Status: ${dashboard.value.period.status}`,
    kpis: [
      { label: 'Personel', value: dashboard.value.overall.n_user },
      { label: 'Rata-rata Skor', value: dashboard.value.overall.avg_score ?? '-' },
      { label: 'Tercapai', value: dashboard.value.overall.tercapai },
      { label: 'Menunggu Review', value: dashboard.value.overall.pending },
    ],
    bodyHtml: buildHtmlTable(
      ['Rank', 'Personel', 'Tim', 'Bobot', 'Skor', 'Tercapai', 'Perhatian', 'Kurang', 'Status'],
      dashboard.value.users.map((u: any) => [u.rank, u.user_name, u.team_name, u.weight_total, u.score, u.tercapai, u.perhatian, u.kurang, u.status]),
    ),
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

onMounted(loadData);
</script>

<template>
  <div class="stack">
    <div class="card" style="padding:12px 16px">
      <div class="row-wrap" style="justify-content:space-between">
        <div class="row-wrap">
          <div class="fg" style="min-width:220px">
            <select v-model="selectedPeriodId" @change="loadDashboard">
              <option value="">-- Pilih Periode KPI --</option>
              <option v-for="p in data.periods" :key="p.id" :value="p.id">{{ p.name }} ({{ p.status }})</option>
            </select>
          </div>
          <span v-if="currentPeriod" class="badge" :class="statusBadgeClass(currentPeriod.status)">{{ statusLabelId(currentPeriod.status) }}</span>
        </div>
        <div class="row-wrap">
          <button class="btn xl sm" :disabled="!dashboard" @click="exportExcel">📗 Excel</button>
          <button class="btn sm" :disabled="!dashboard" @click="exportCsv">📄 CSV (;)</button>
          <button class="btn pdf sm" :disabled="!dashboard" @click="exportPdf">📕 Cetak / PDF</button>
          <button class="btn sm" :disabled="loading" @click="loadData">🔄 Segarkan</button>
        </div>
      </div>
    </div>

    <div class="tabs-bar">
      <button class="tab-btn" :class="{ on: tab === 'dash' }" @click="tab = 'dash'">📊 Dashboard</button>
      <button class="tab-btn" :class="{ on: tab === 'real' }" @click="tab = 'real'">📝 Realisasi</button>
      <button v-if="auth.isAdmin" class="tab-btn" :class="{ on: tab === 'target' }" @click="tab = 'target'">🎯 Target & Bobot</button>
      <button v-if="auth.isAdmin" class="tab-btn" :class="{ on: tab === 'ind' }" @click="tab = 'ind'">📐 Master Indikator</button>
      <button v-if="auth.isAdmin" class="tab-btn" :class="{ on: tab === 'period' }" @click="tab = 'period'">📅 Periode</button>
    </div>

    <!-- TAB DASHBOARD -->
    <div v-if="tab === 'dash'" class="stack">
      <div v-if="!dashboard" class="card empty">Belum ada periode KPI dipilih atau tersedia.</div>
      <template v-else>
        <div class="alert info">
          Aturan perhitungan: Batas Tercapai ≥ <b>{{ data.cfg.tercapai }}%</b> · Perhatian ≥ <b>{{ data.cfg.perhatian }}%</b> · Cap maks. <b>{{ data.cfg.cap }}%</b>
        </div>
        <div class="kpi-grid">
          <div class="kpi"><div class="kl">Rata-rata Skor</div><div class="kv">{{ dashboard.overall.avg_score ?? '-' }}</div></div>
          <div class="kpi k-done"><div class="kl">Tercapai</div><div class="kv">{{ dashboard.overall.tercapai }}</div></div>
          <div class="kpi k-prog"><div class="kl">Perhatian</div><div class="kv">{{ dashboard.overall.perhatian }}</div></div>
          <div class="kpi k-bad"><div class="kl">Kurang</div><div class="kv">{{ dashboard.overall.kurang }}</div></div>
          <div class="kpi k-pend"><div class="kl">Menunggu Review</div><div class="kv">{{ dashboard.overall.pending }}</div></div>
        </div>
        <div class="grid2">
          <div class="card">
            <div class="card-h"><h3>Peringkat Personel</h3></div>
            <div class="tbl-wrap">
              <table class="tbl">
                <thead><tr><th>#</th><th>Nama</th><th>Tim</th><th class="text-right">Bobot</th><th class="text-right">Skor</th><th>Status</th></tr></thead>
                <tbody>
                  <tr v-if="!dashboard.users.length"><td colspan="6" class="empty">Belum ada target.</td></tr>
                  <tr v-for="u in dashboard.users" :key="u.user_id">
                    <td><b>#{{ u.rank }}</b></td>
                    <td>{{ u.user_name }}</td>
                    <td>{{ u.team_name || '-' }}</td>
                    <td class="text-right">{{ u.weight_total }}</td>
                    <td class="text-right"><b>{{ u.score }}</b></td>
                    <td><span class="badge" :class="statusBadgeClass(u.status)">{{ u.status }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div class="card">
            <div class="card-h"><h3>Skor per Tim / Unit</h3></div>
            <div class="tbl-wrap">
              <table class="tbl">
                <thead><tr><th>Tim</th><th class="text-right">Personel</th><th class="text-right">Target</th><th class="text-right">Skor</th><th>Status</th></tr></thead>
                <tbody>
                  <tr v-if="!dashboard.teams.length"><td colspan="5" class="empty">Belum ada data.</td></tr>
                  <tr v-for="tm in dashboard.teams" :key="tm.team_name">
                    <td><b>{{ tm.team_name }}</b></td>
                    <td class="text-right">{{ tm.n_user }}</td>
                    <td class="text-right">{{ tm.n_target }}</td>
                    <td class="text-right"><b>{{ tm.score }}</b></td>
                    <td><span class="badge" :class="statusBadgeClass(tm.status)">{{ tm.status }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- TAB REALISASI -->
    <div v-if="tab === 'real'" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Daftar Realisasi KPI ({{ periodReals.length }})</h3>
        <div class="row-wrap" style="gap:6px">
          <button class="btn warn sm" :disabled="!selectedPeriodId" @click="loadTicketMetrics">⚡ Tarik Metrik Tiket</button>
          <button v-if="auth.can('kpi.create') && periodTargets.length && currentPeriod?.status !== 'closed'" class="btn pri sm" @click="openReal()">+ Input Realisasi</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Tanggal</th><th>Personel / Indikator</th><th class="text-right">Target</th><th class="text-right">Realisasi</th><th class="text-right">Capaian</th><th class="text-right">Skor</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-if="!periodReals.length"><td colspan="8" class="empty">Belum ada realisasi pada periode ini.</td></tr>
            <tr v-for="r in periodReals" :key="r.id">
              <td class="nowrap">{{ fmtDateId(r.entry_date) }}</td>
              <td>
                <b>{{ targetById[r.target_id]?.user_name || '-' }}</b>
                <div class="muted" style="font-size:11.5px">{{ indById[r.indicator_id]?.code }} · {{ indById[r.indicator_id]?.name }}</div>
                <div v-if="r.review_notes" style="font-size:11px;color:#b91c1c">Catatan review: {{ r.review_notes }}</div>
              </td>
              <td class="text-right">{{ targetById[r.target_id]?.target_value }}</td>
              <td class="text-right"><b>{{ r.actual_value }}</b></td>
              <td class="text-right">{{ r.achievement_pct }}%</td>
              <td class="text-right"><b>{{ r.weighted_score }}</b></td>
              <td><span class="badge" :class="statusBadgeClass(r.approval_status)">{{ statusLabelId(r.approval_status) }}</span></td>
              <td class="nowrap">
                <div class="row-wrap" style="gap:4px">
                  <button v-if="(r.approval_status === 'draft' || r.approval_status === 'rejected') && (auth.isAdmin || auth.can('kpi.edit'))" class="btn sm" @click="openReal(r)">Ubah</button>
                  <button v-if="r.approval_status === 'draft' || r.approval_status === 'rejected'" class="btn pri sm" @click="submitReal(r.id)">Ajukan</button>
                  <button v-if="r.approval_status === 'submitted' && data.canReview" class="btn ok sm" @click="openReview(r.id, 'approved')">Setujui</button>
                  <button v-if="r.approval_status === 'submitted' && data.canReview" class="btn danger sm" @click="openReview(r.id, 'rejected')">Tolak</button>
                  <button v-if="(auth.isAdmin || r.approval_status === 'draft' || r.approval_status === 'rejected') && currentPeriod?.status !== 'closed'" class="btn danger sm" @click="deleteReal(r.id)">×</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB TARGET & BOBOT (ADMIN) -->
    <div v-if="tab === 'target' && auth.isAdmin" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Target & Bobot KPI ({{ periodTargets.length }})</h3>
        <button class="btn pri sm" :disabled="!selectedPeriodId || currentPeriod?.status === 'closed'" @click="openTarget()">+ Tetapkan Target</button>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Personel</th><th>Tim</th><th>Indikator</th><th class="text-right">Target</th><th class="text-right">Bobot</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-if="!periodTargets.length"><td colspan="6" class="empty">Belum ada target pada periode ini.</td></tr>
            <tr v-for="t in periodTargets" :key="t.id">
              <td><b>{{ t.user_name }}</b></td>
              <td>{{ t.team_name || '-' }}</td>
              <td>{{ indById[t.indicator_id]?.code }} — {{ indById[t.indicator_id]?.name }}</td>
              <td class="text-right">{{ t.target_value }} {{ indById[t.indicator_id]?.unit }}</td>
              <td class="text-right"><b>{{ t.weight }}</b></td>
              <td class="nowrap">
                <button class="btn sm" @click="openTarget(t)">Ubah</button>
                <button class="btn danger sm" style="margin-left:4px" @click="deleteTarget(t.id)">Hapus</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB MASTER INDIKATOR (ADMIN) -->
    <div v-if="tab === 'ind' && auth.isAdmin" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Master Indikator KPI ({{ data.indicators.length }})</h3>
        <div class="row-wrap">
          <button class="btn sm" @click="recalcAll">🔁 Hitung Ulang Semua</button>
          <button class="btn pri sm" @click="openInd()">+ Tambah Indikator</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Kode</th><th>Nama Indikator</th><th>Kategori</th><th>Tipe</th><th>Satuan</th><th class="text-right">Bobot Default</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-for="i in data.indicators" :key="i.id">
              <td class="mono"><b>{{ i.code }}</b></td>
              <td>{{ i.name }}</td>
              <td>{{ i.category || '-' }}</td>
              <td><span class="badge b-info">{{ i.calculation_type === 'lower_better' ? 'Semakin Rendah Baik' : 'Semakin Tinggi Baik' }}</span></td>
              <td>{{ i.unit || '-' }}</td>
              <td class="text-right">{{ i.default_weight }}</td>
              <td><span class="badge" :class="i.is_active ? 'b-done' : 'b-bad'">{{ i.is_active ? 'Aktif' : 'Nonaktif' }}</span></td>
              <td><button class="btn sm" @click="openInd(i)">Ubah</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB PERIODE (ADMIN) -->
    <div v-if="tab === 'period' && auth.isAdmin" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Master Periode KPI ({{ data.periods.length }})</h3>
        <button class="btn pri sm" @click="openPeriod()">+ Tambah Periode</button>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Nama Periode</th><th>Mulai</th><th>Selesai</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-for="p in data.periods" :key="p.id">
              <td><b>{{ p.name }}</b></td>
              <td>{{ fmtDateId(p.start_date) }}</td>
              <td>{{ fmtDateId(p.end_date) }}</td>
              <td><span class="badge" :class="statusBadgeClass(p.status)">{{ statusLabelId(p.status) }}</span></td>
              <td class="nowrap">
                <div class="row-wrap" style="gap:4px">
                  <button class="btn sm" @click="openPeriod(p)">Ubah</button>
                  <button v-if="p.status !== 'active'" class="btn ok sm" @click="setPeriodStatus(p.id, 'active')">Aktifkan</button>
                  <button v-if="p.status !== 'closed'" class="btn warn sm" @click="setPeriodStatus(p.id, 'closed')">Tutup</button>
                  <button class="btn danger sm" @click="deletePeriod(p.id)">Hapus</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODALS -->
    <div v-if="periodModal" class="overlay" @click.self="periodModal = false">
      <div class="modal"><div class="modal-h"><h3>Periode KPI</h3><button class="close-x" @click="periodModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Nama Periode</label><input v-model="pForm.name" type="text" placeholder="Contoh: Semester 1 2026" /></div>
          <div class="f-grid2">
            <div class="fg"><label class="req">Tanggal Mulai</label><input v-model="pForm.start_date" type="date" /></div>
            <div class="fg"><label class="req">Tanggal Selesai</label><input v-model="pForm.end_date" type="date" /></div>
          </div>
          <div class="fg"><label>Status</label><select v-model="pForm.status"><option value="draft">Draf</option><option value="active">Aktif</option><option value="closed">Ditutup (terkunci)</option></select></div>
        </div>
        <div class="modal-f"><button class="btn" @click="periodModal = false">Batal</button><button class="btn pri" @click="savePeriod">Simpan</button></div>
      </div>
    </div>

    <div v-if="indModal" class="overlay" @click.self="indModal = false">
      <div class="modal"><div class="modal-h"><h3>Indikator KPI</h3><button class="close-x" @click="indModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Kode</label><input v-model="iForm.code" type="text" placeholder="SLA-01" /></div>
            <div class="fg"><label>Kategori</label><input v-model="iForm.category" type="text" placeholder="Layanan IT" /></div>
          </div>
          <div class="fg"><label class="req">Nama Indikator</label><input v-model="iForm.name" type="text" /></div>
          <div class="f-grid3">
            <div class="fg"><label>Tipe Perhitungan</label><select v-model="iForm.calculation_type"><option value="higher_better">Semakin Tinggi Lebih Baik</option><option value="lower_better">Semakin Rendah Lebih Baik</option></select></div>
            <div class="fg"><label>Satuan</label><input v-model="iForm.unit" type="text" /></div>
            <div class="fg"><label>Bobot Default</label><input v-model.number="iForm.default_weight" type="number" min="0" max="100" step="0.1" /></div>
          </div>
          <div class="fg"><label>Deskripsi</label><textarea v-model="iForm.description" rows="2"></textarea></div>
          <label class="row-wrap"><input v-model="iForm.is_active" type="checkbox" /> Indikator Aktif</label>
        </div>
        <div class="modal-f"><button class="btn" @click="indModal = false">Batal</button><button class="btn pri" @click="saveInd">Simpan</button></div>
      </div>
    </div>

    <div v-if="tgtModal" class="overlay" @click.self="tgtModal = false">
      <div class="modal"><div class="modal-h"><h3>Target & Bobot KPI</h3><button class="close-x" @click="tgtModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Indikator</label><select v-model="tForm.indicator_id" :disabled="Boolean(tForm.id)"><option v-for="i in data.indicators" :key="i.id" :value="i.id">{{ i.code }} — {{ i.name }}</option></select></div>
          <div class="f-grid2">
            <div class="fg"><label class="req">Nilai Target</label><input v-model.number="tForm.target_value" type="number" step="0.01" /></div>
            <div class="fg"><label class="req">Bobot (maks. total 100/personel)</label><input v-model.number="tForm.weight" type="number" min="0.1" max="100" step="0.1" /></div>
          </div>
          <div v-if="!tForm.id" class="fg">
            <label class="req">Assign Personel (Multi-user)</label>
            <div style="max-height:160px;overflow-y:auto;border:1px solid var(--line);border-radius:8px;padding:8px;display:grid;grid-template-columns:1fr 1fr;gap:5px">
              <label v-for="u in data.users" :key="u.id" class="row-wrap" style="font-size:12px;cursor:pointer">
                <input type="checkbox" :checked="tForm.user_ids.includes(u.id)" @change="toggleUserInTarget(u.id)" /> {{ u.nama }}
              </label>
            </div>
          </div>
          <div class="fg"><label>Tim / Unit</label><input v-model="tForm.team_name" type="text" placeholder="Kosongkan untuk pakai unit user" /></div>
          <div class="fg"><label>Catatan</label><textarea v-model="tForm.notes" rows="2"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="tgtModal = false">Batal</button><button class="btn pri" @click="saveTarget">Simpan</button></div>
      </div>
    </div>

    <div v-if="realModal" class="overlay" @click.self="realModal = false">
      <div class="modal"><div class="modal-h"><h3>Input Realisasi KPI</h3><button class="close-x" @click="realModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Target KPI</label><select v-model="rForm.target_id" :disabled="Boolean(rForm.id)"><option v-for="t in periodTargets" :key="t.id" :value="t.id">{{ t.user_name }} — {{ indById[t.indicator_id]?.code }} {{ indById[t.indicator_id]?.name }} (Target {{ t.target_value }})</option></select></div>
          <div class="f-grid2">
            <div class="fg"><label class="req">Tanggal Entri</label><input v-model="rForm.entry_date" type="date" /></div>
            <div class="fg"><label class="req">Nilai Realisasi</label><input v-model="rForm.actual_value" type="number" step="0.01" placeholder="Masukkan angka" /></div>
          </div>
          <div v-if="livePreview" class="alert info">
            <strong>Pratinjau Skor Real-time:</strong> Capaian <b>{{ livePreview.ach }}%</b> · Skor Berbobot <b>{{ livePreview.score }}</b> (Bobot {{ selectedTargetForReal?.weight }})
          </div>
          <div class="fg"><label>Link Bukti (https://...)</label><input v-model="rForm.evidence_url" type="url" placeholder="Opsional" /></div>
          <div class="fg"><label>Catatan</label><textarea v-model="rForm.notes" rows="2"></textarea></div>
        </div>
        <div class="modal-f">
          <button class="btn" @click="realModal = false">Batal</button>
          <button class="btn pri" @click="saveReal(false)">Simpan Draft</button>
          <button class="btn ok" @click="saveReal(true)">Simpan & Ajukan</button>
        </div>
      </div>
    </div>

    <div v-if="revModal" class="overlay" @click.self="revModal = false">
      <div class="modal" style="max-width:440px"><div class="modal-h"><h3>{{ revForm.decision === 'approved' ? 'Setujui Realisasi' : 'Tolak Realisasi' }}</h3><button class="close-x" @click="revModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label :class="{ req: revForm.decision === 'rejected' }">Catatan Review</label><textarea v-model="revForm.notes" rows="3" placeholder="Wajib diisi saat menolak realisasi..."></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="revModal = false">Batal</button><button class="btn" :class="revForm.decision === 'approved' ? 'ok' : 'danger'" @click="submitReview">{{ revForm.decision === 'approved' ? 'Setujui' : 'Tolak' }}</button></div>
      </div>
    </div>

    <!-- Modal Tarik Metrik Tiket Otomatis -->
    <div v-if="ticketMetricsModal" class="overlay" @click.self="ticketMetricsModal = false">
      <div class="modal xl">
        <div class="modal-h">
          <h3>⚡ Tarik Metrik Tiket Otomatis ke KPI</h3>
          <button class="close-x" @click="ticketMetricsModal = false">×</button>
        </div>
        <div class="modal-b stack">
          <div v-if="ticketMetricsLoading" class="empty">Menghitung metrik tiket periode ini...</div>
          <template v-else-if="ticketMetrics">
            <div class="alert info">
              Periode <b>{{ ticketMetrics.period.name }}</b> ({{ fmtDateId(ticketMetrics.period.start_date) }} s.d. {{ fmtDateId(ticketMetrics.period.end_date) }}) ·
              Memindai <b>{{ ticketMetrics.totalRowsScanned }}</b> tiket. Klik salah satu metrik untuk langsung mengisi form Realisasi KPI.
            </div>

            <div class="card" style="background:#f8fafc;padding:12px">
              <div class="row-wrap" style="justify-content:space-between;margin-bottom:8px">
                <strong style="color:var(--navy)">Ringkasan Tim (Seluruh Tiket Periode)</strong>
              </div>
              <div class="kpi-grid">
                <div class="kpi"><div class="kl">Tiket Selesai</div><div class="kv">{{ ticketMetrics.team.completedTickets }}</div><button class="btn pri sm" style="margin-top:6px" @click="applyTicketMetricToReal(null, 'completedTickets', 'Tiket Selesai', 'tiket', ticketMetrics.team.completedTickets, ticketMetrics.team)">Pakai</button></div>
                <div class="kpi k-done"><div class="kl">SLA ≤ 24 Jam</div><div class="kv">{{ ticketMetrics.team.sla24Pct }}%</div><button class="btn pri sm" style="margin-top:6px" @click="applyTicketMetricToReal(null, 'sla24Pct', 'Persentase SLA ≤ 24 Jam', '%', ticketMetrics.team.sla24Pct, ticketMetrics.team)">Pakai</button></div>
                <div class="kpi k-prog"><div class="kl">Avg Resolusi</div><div class="kv">{{ ticketMetrics.team.avgDurationHours }}j</div><button class="btn pri sm" style="margin-top:6px" @click="applyTicketMetricToReal(null, 'avgDurationHours', 'Rata-rata Resolusi', 'jam', ticketMetrics.team.avgDurationHours, ticketMetrics.team)">Pakai</button></div>
                <div class="kpi k-acc"><div class="kl">Avg Rating</div><div class="kv">{{ ticketMetrics.team.avgRating || '-' }}★</div><button class="btn pri sm" style="margin-top:6px" @click="applyTicketMetricToReal(null, 'avgRating', 'Rata-rata Rating User', 'bintang', ticketMetrics.team.avgRating, ticketMetrics.team)">Pakai</button></div>
              </div>
            </div>

            <div class="tbl-wrap">
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Personel</th>
                    <th class="text-right">Total</th>
                    <th class="text-right">Selesai</th>
                    <th class="text-right">SLA ≤24j</th>
                    <th class="text-right">Avg Resolusi</th>
                    <th class="text-right">Rating</th>
                    <th>Pakai ke Realisasi</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="!ticketMetrics.byUser?.length"><td colspan="7" class="empty">Belum ada personel KPI.</td></tr>
                  <tr v-for="u in ticketMetrics.byUser" :key="u.user_id">
                    <td><b>{{ u.user_name }}</b><div class="muted" style="font-size:11px">{{ u.unit }}</div></td>
                    <td class="text-right">{{ u.totalTickets }}</td>
                    <td class="text-right"><b>{{ u.completedTickets }}</b></td>
                    <td class="text-right">{{ u.sla24Pct }}%</td>
                    <td class="text-right">{{ u.avgDurationHours }} j</td>
                    <td class="text-right">{{ u.avgRating ? `${u.avgRating}★ (${u.ratedCount})` : '-' }}</td>
                    <td class="nowrap">
                      <div class="row-wrap" style="gap:3px">
                        <button class="btn sm" @click="applyTicketMetricToReal(u.user_id, 'completedTickets', 'Tiket Selesai', 'tiket', u.completedTickets, u)">Selesai</button>
                        <button class="btn ok sm" @click="applyTicketMetricToReal(u.user_id, 'sla24Pct', 'SLA ≤ 24 Jam', '%', u.sla24Pct, u)">SLA%</button>
                        <button class="btn sm" @click="applyTicketMetricToReal(u.user_id, 'avgDurationHours', 'Rata-rata Resolusi', 'jam', u.avgDurationHours, u)">Jam</button>
                        <button class="btn warn sm" @click="applyTicketMetricToReal(u.user_id, 'avgRating', 'Rating User', 'bintang', u.avgRating, u)">★</button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
        <div class="modal-f"><button class="btn" @click="ticketMetricsModal = false">Tutup</button></div>
      </div>
    </div>
  </div>
</template>
