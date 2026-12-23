<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { downloadInventoryReportsExcel, fileToBase64Payload, rpc } from '../../lib/api';
import { colLabelId, fmtDateId, formatCellId, statusBadgeClass, statusLabelId, todayIso } from '../../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../../lib/print';
import SignaturePadModal from '../../components/SignaturePadModal.vue';

const auth = useAuthStore();
const route = useRoute();
const sigTarget = ref<{ entityId: string; title: string; subtitle: string; bodyHtml: string } | null>(null);
const ui = useUiStore();
const busy = ref(false);
const canEdit = computed(() => auth.isAdmin || auth.me?.inventoryRole === 'technician');
const canViewReports = computed(() => auth.isAdmin || auth.can('inventory_reports.view') || auth.can('inventory.view'));

const sub = ref<'devices' | 'points' | 'ipam' | 'incidents' | 'requests' | 'files' | 'reports'>('devices');
const net = ref<any>({ network_assets: [], ip_devices: [], points: [], allocations: [], incidents: [], requests: [], files: [], locations: [], units: [], technicians: [], stock_items: [], summary: {} });

// Network Reports (integrated into Jaringan hub)
const repFilters = ref({ from: `${todayIso().slice(0, 4)}-01-01`, to: todayIso(), unit: '', category: '' });
const repData = ref<any>(null);
const repLoading = ref(false);
const repTab = ref<'network_requests' | 'installations' | 'incidents' | 'ip_allocations' | 'ip_summary'>('network_requests');
const netRepTabs = [
  { k: 'network_requests' as const, l: 'Work Order' },
  { k: 'installations' as const, l: 'Pemasangan Selesai' },
  { k: 'incidents' as const, l: 'Insiden Jar.' },
  { k: 'ip_allocations' as const, l: 'IPAM' },
  { k: 'ip_summary' as const, l: 'Ringkasan Subnet' },
];
const activeNetRepRows = computed<any[]>(() => repData.value?.[repTab.value] || []);
const activeNetRepCols = computed(() => (activeNetRepRows.value.length ? Object.keys(activeNetRepRows.value[0]) : []));

async function loadNetReports() {
  if (!canViewReports.value) return;
  repLoading.value = true;
  try {
    repData.value = await rpc('inventoryGetReports', auth.token, repFilters.value);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    repLoading.value = false;
  }
}

async function exportNetExcel() {
  try {
    ui.toast('Menyiapkan Workbook Excel (termasuk 4 lembar Jaringan)...');
    await downloadInventoryReportsExcel(repFilters.value);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

function printNetReportPdf() {
  const lbl = netRepTabs.find((t) => t.k === repTab.value)?.l || repTab.value;
  printWithLetterhead({
    title: `Laporan Jaringan — ${lbl}`,
    subtitle: `Periode: ${fmtDateId(repFilters.value.from)} s.d. ${fmtDateId(repFilters.value.to)}${repFilters.value.unit ? ` · Unit: ${repFilters.value.unit}` : ''}`,
    landscape: true,
    bodyHtml: buildHtmlTable(
      activeNetRepCols.value.map(colLabelId),
      activeNetRepRows.value.map((r) => activeNetRepCols.value.map((c) => formatCellId(c, r[c]))),
    ),
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

async function load() {
  try { net.value = await rpc('inventoryGetNetworkData', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Network Point modal
const ptModal = ref(false);
const ptForm = ref<any>({ id: '', point_code: '', room_name: '', point_type: 'data', cable_type: 'UTP Cat6', switch_asset_id: '', switch_port: '', vlan: '', status: 'active', notes: '' });
function openPt(p?: any) {
  ptForm.value = p ? { ...p } : { id: '', point_code: '', room_name: net.value.locations?.[0]?.name || '', point_type: 'data', cable_type: 'UTP Cat6', switch_asset_id: '', switch_port: '', vlan: '', status: 'active', notes: '' };
  ptModal.value = true;
}
async function savePt() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveNetworkPoint', auth.token, ptForm.value); ptModal.value = false; await load(); ui.toast('Titik jaringan disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// IPAM modal
const ipModal = ref(false);
const ipForm = ref<any>({ id: '', ip_address: '', subnet: '192.168.1.0/24', vlan: '', device_name: '', asset_id: '', point_id: '', room_name: '', allocation_type: 'static', status: 'allocated', notes: '' });
function openIp(x?: any) {
  ipForm.value = x ? { ...x } : { id: '', ip_address: '', subnet: '192.168.1.0/24', vlan: '', device_name: '', asset_id: '', point_id: '', room_name: net.value.locations?.[0]?.name || '', allocation_type: 'static', status: 'allocated', notes: '' };
  ipModal.value = true;
}
async function saveIp() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveIpAllocation', auth.token, ipForm.value); ipModal.value = false; await load(); ui.toast('Alokasi IP disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// Incident modal
const incModal = ref(false);
const incForm = ref<any>({ id: '', incident_at: `${todayIso()}T09:00`, room_name: '', asset_id: '', point_id: '', cause: '', action_taken: '', downtime_minutes: 0, status: 'open' });
function openInc(n?: any) {
  incForm.value = n ? { ...n } : { id: '', incident_at: `${todayIso()}T09:00`, room_name: net.value.locations?.[0]?.name || '', asset_id: '', point_id: '', cause: '', action_taken: '', downtime_minutes: 0, status: 'open' };
  incModal.value = true;
}
async function saveInc() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveNetworkIncident', auth.token, incForm.value); incModal.value = false; await load(); ui.toast('Insiden jaringan disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// Work order / Request modal
const WO_TRANSITIONS: Record<string, string[]> = {
  submitted: ['approved', 'rejected'],
  approved: ['scheduled', 'in_progress', 'completed', 'rejected'],
  scheduled: ['in_progress', 'completed', 'rejected'],
  in_progress: ['in_progress', 'completed'],
  completed: [],
  rejected: [],
};
const reqModal = ref(false);
const reqForm = ref<any>({ id: '', current_status: '', request_type: 'new_point', room_name: '', unit_name: '', reason: '', priority: 'normal', status: 'submitted', progress: 0, scheduled_date: '', technician_id: '', result: '', connectivity_test: '', point_code: '', point_type: 'data', point_id: '', switch_asset_id: '', switch_port: '', vlan: '', cable_type: '', parts: [] as any[] });
const pointSearch = ref('');
const pointDdOpen = ref(false);
const selectedPoint = computed(() => (net.value.points || []).find((p: any) => p.id === reqForm.value.point_id) || null);
const filteredNetPoints = computed(() => {
  const q = pointSearch.value.trim().toLowerCase();
  const list = net.value.points || [];
  if (!q) return list;
  return list.filter((p: any) =>
    [p.point_code, p.room_name, p.switch_code, p.switch_port, p.vlan, p.point_type, statusLabelId(p.point_type), statusLabelId(p.status)]
      .some((v) => String(v ?? '').toLowerCase().includes(q)),
  );
});
function pickNetPoint(p: any) {
  reqForm.value.point_id = p.id;
  reqForm.value.point_code = p.point_code;
  if (!reqForm.value.switch_asset_id && p.switch_asset_id) reqForm.value.switch_asset_id = p.switch_asset_id;
  if (!reqForm.value.switch_port && p.switch_port) reqForm.value.switch_port = p.switch_port;
  if (!reqForm.value.vlan && p.vlan) reqForm.value.vlan = p.vlan;
  if (p.point_type) reqForm.value.point_type = p.point_type;
  pointSearch.value = `${p.point_code} — ${p.room_name}`;
  pointDdOpen.value = false;
}
function clearNetPoint() {
  reqForm.value.point_id = '';
  reqForm.value.point_code = '';
  pointSearch.value = '';
  pointDdOpen.value = true;
}
const allowedWoStatuses = computed(() => {
  const next = WO_TRANSITIONS[reqForm.value.current_status] || ['approved', 'scheduled', 'in_progress', 'completed', 'rejected'];
  return next;
});
function openReq(r?: any) {
  pointDdOpen.value = false;
  if (r) {
    const allowed = WO_TRANSITIONS[r.status] || [];
    const defaultNext = allowed.includes(r.status) ? r.status : (allowed[0] || r.status);
    reqForm.value = { ...r, current_status: r.status, status: defaultNext, parts: [] };
    const existingPt = (net.value.points || []).find((p: any) => p.id === r.point_id);
    pointSearch.value = existingPt ? `${existingPt.point_code} — ${existingPt.room_name}` : '';
  } else {
    reqForm.value = { id: '', current_status: '', request_type: 'new_point', room_name: net.value.locations?.[0]?.name || '', unit_name: '', reason: '', priority: 'normal', status: 'submitted', progress: 0, scheduled_date: '', technician_id: '', result: '', connectivity_test: '', point_code: '', point_type: 'data', point_id: '', switch_asset_id: '', switch_port: '', vlan: '', cable_type: '', parts: [] };
    pointSearch.value = '';
  }
  reqModal.value = true;
}
async function saveReq() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveNetworkRequest', auth.token, reqForm.value); reqModal.value = false; await load(); ui.toast('Work order jaringan disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// Files upload
const uploadType = ref<'topology' | 'request'>('topology');
const uploadReqId = ref('');
const uploadKind = ref('work_photo');
const uploadNotes = ref('');
async function uploadNetFile(e: Event) {
  const inp = e.target as HTMLInputElement;
  const files = Array.from(inp.files || []);
  if (!files.length) return;
  try {
    const payloads = await Promise.all(files.map(fileToBase64Payload));
    await rpc('inventoryUploadNetworkFiles', auth.token, uploadType.value, uploadType.value === 'topology' ? 'main' : uploadReqId.value, payloads, uploadKind.value, uploadNotes.value);
    uploadNotes.value = '';
    await load();
    ui.toast('Berkas jaringan diunggah.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { inp.value = ''; }
}
async function deleteNetFile(id: string) {
  if (!(await ui.confirm('Hapus lampiran jaringan ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try { await rpc('inventoryDeleteNetworkFile', auth.token, id); await load(); ui.toast('Lampiran dihapus.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

function syncSubFromRoute() {
  const s = typeof route.query.sub === 'string' ? route.query.sub : '';
  const allowed = ['devices', 'points', 'ipam', 'incidents', 'requests', 'files', ...(canViewReports.value ? ['reports'] : [])];
  if (allowed.includes(s)) {
    sub.value = s as any;
    if (s === 'reports' && !repData.value) void loadNetReports();
  }
}

watch(sub, (val) => {
  if (val === 'reports' && !repData.value) void loadNetReports();
});
watch(() => route.query.sub, syncSubFromRoute);
onMounted(() => {
  syncSubFromRoute();
  void load();
});
</script>

<template>
  <div class="stack">
    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Perangkat Jaringan</div><div class="kv">{{ net.summary.devices || 0 }}</div></div>
      <div class="kpi k-open"><div class="kl">Titik Aktif</div><div class="kv">{{ net.summary.points || 0 }}</div></div>
      <div class="kpi k-pend"><div class="kl">IP Teralokasi</div><div class="kv">{{ net.summary.ip_allocated || 0 }}</div></div>
      <div class="kpi k-bad"><div class="kl">Insiden Terbuka</div><div class="kv">{{ net.summary.incidents_open || 0 }}</div></div>
      <div class="kpi k-prog"><div class="kl">Work Order Aktif</div><div class="kv">{{ net.summary.requests_open || 0 }}</div></div>
    </div>

    <div class="tabs-bar">
      <button class="tab-btn" :class="{ on: sub === 'devices' }" @click="sub = 'devices'">Perangkat ({{ net.network_assets.length }})</button>
      <button class="tab-btn" :class="{ on: sub === 'points' }" @click="sub = 'points'">Titik & Port ({{ net.points.length }})</button>
      <button class="tab-btn" :class="{ on: sub === 'ipam' }" @click="sub = 'ipam'">IPAM ({{ net.allocations.length }})</button>
      <button class="tab-btn" :class="{ on: sub === 'incidents' }" @click="sub = 'incidents'">Insiden ({{ net.incidents.length }})</button>
      <button class="tab-btn" :class="{ on: sub === 'requests' }" @click="sub = 'requests'">Work Order ({{ net.requests.length }})</button>
      <button class="tab-btn" :class="{ on: sub === 'files' }" @click="sub = 'files'">Topologi & Berkas ({{ net.files.length }})</button>
      <button v-if="canViewReports" class="tab-btn" :class="{ on: sub === 'reports' }" @click="sub = 'reports'">📊 Laporan Jaringan</button>
    </div>

    <!-- Perangkat -->
    <div v-if="sub === 'devices'" class="card">
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>Kategori</th><th>Ruangan</th><th>IP</th><th>Kondisi</th></tr></thead>
        <tbody><tr v-if="!net.network_assets.length"><td colspan="6" class="empty">Belum ada aset jaringan.</td></tr>
          <tr v-for="d in net.network_assets" :key="d.id"><td class="mono"><b>{{ d.asset_code }}</b></td><td>{{ d.asset_name }}</td><td>{{ d.asset_type }}</td><td>{{ d.room_name }}</td><td class="mono">{{ d.ip_address || '-' }}</td><td><span class="badge" :class="statusBadgeClass(d.condition_status)">{{ d.condition_status }}</span></td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- Titik & Port -->
    <div v-if="sub === 'points'" class="card stack">
      <div class="card-h" style="margin:0"><h3>Titik Jaringan / Port / VLAN</h3><button v-if="canEdit" class="btn pri sm" @click="openPt()">+ Tambah Titik</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode Titik</th><th>Ruangan</th><th>Tipe</th><th>Kabel</th><th>Switch / Port</th><th>VLAN</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!net.points.length"><td colspan="8" class="empty">Belum ada titik jaringan.</td></tr>
          <tr v-for="p in net.points" :key="p.id"><td class="mono"><b>{{ p.point_code }}</b></td><td>{{ p.room_name }}</td><td>{{ statusLabelId(p.point_type) }}</td><td>{{ p.cable_type || '-' }}</td><td>{{ p.switch_code || '-' }} / {{ p.switch_port || '-' }}</td><td>{{ p.vlan || '-' }}</td><td><span class="badge" :class="statusBadgeClass(p.status)">{{ statusLabelId(p.status) }}</span></td><td><button v-if="canEdit" class="btn sm" @click="openPt(p)">Ubah</button></td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- IPAM -->
    <div v-if="sub === 'ipam'" class="card stack">
      <div class="card-h" style="margin:0"><h3>Alokasi Alamat IP (IPAM)</h3><button v-if="canEdit" class="btn pri sm" @click="openIp()">+ Alokasi IP</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>IP Address</th><th>Subnet</th><th>VLAN</th><th>Perangkat</th><th>Ruangan</th><th>Tipe</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!net.allocations.length"><td colspan="8" class="empty">Belum ada alokasi IP.</td></tr>
          <tr v-for="x in net.allocations" :key="x.id"><td class="mono"><b>{{ x.ip_address }}</b></td><td class="mono">{{ x.subnet }}</td><td>{{ x.vlan || '-' }}</td><td>{{ x.device_name }}</td><td>{{ x.room_name }}</td><td>{{ statusLabelId(x.allocation_type) }}</td><td><span class="badge" :class="statusBadgeClass(x.status)">{{ statusLabelId(x.status) }}</span></td><td><button v-if="canEdit" class="btn sm" @click="openIp(x)">Ubah</button></td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- Insiden -->
    <div v-if="sub === 'incidents'" class="card stack">
      <div class="card-h" style="margin:0"><h3>Insiden & Downtime Jaringan</h3><button class="btn pri sm" @click="openInc()">+ Catat Insiden</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No Insiden</th><th>Waktu</th><th>Ruangan</th><th>Penyebab</th><th class="text-right">Downtime</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!net.incidents.length"><td colspan="7" class="empty">Belum ada insiden.</td></tr>
          <tr v-for="n in net.incidents" :key="n.id"><td class="mono"><b>{{ n.incident_no }}</b></td><td class="nowrap">{{ n.incident_at }}</td><td>{{ n.room_name }}</td><td>{{ n.cause }}</td><td class="text-right">{{ n.downtime_minutes }} mnt</td><td><span class="badge" :class="statusBadgeClass(n.status)">{{ statusLabelId(n.status) }}</span></td><td><button v-if="canEdit && n.status !== 'resolved'" class="btn sm" @click="openInc(n)">Tindak</button></td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- Work Order -->
    <div v-if="sub === 'requests'" class="card stack">
      <div class="card-h" style="margin:0"><h3>Work Order Pemasangan Jaringan</h3><button class="btn pri sm" @click="openReq()">+ Buat Work Order</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No WO</th><th>Tanggal</th><th>Ruangan</th><th>Jenis</th><th>Alasan</th><th>Progres</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!net.requests.length"><td colspan="8" class="empty">Belum ada work order.</td></tr>
          <tr v-for="r in net.requests" :key="r.id"><td class="mono"><b>{{ r.request_no }}</b></td><td class="nowrap">{{ fmtDateId(r.requested_date) }}</td><td>{{ r.room_name }}</td><td>{{ statusLabelId(r.request_type) }}</td><td>{{ r.reason }}<div v-if="r.materials_text" class="muted" style="font-size:10.5px">Material: {{ r.materials_text }}</div></td><td>{{ r.progress }}%</td><td><span class="badge" :class="statusBadgeClass(r.status)">{{ statusLabelId(r.status) }}</span></td><td class="nowrap"><button class="btn sm" style="margin-right:4px" @click="sigTarget = { entityId: r.id, title: `Berita Acara Jaringan — ${r.request_no}`, subtitle: `${statusLabelId(r.request_type)} · ${r.room_name}`, bodyHtml: `<p><b>No. WO:</b> ${r.request_no}<br><b>Jenis:</b> ${statusLabelId(r.request_type)}<br><b>Ruangan:</b> ${r.room_name}<br><b>Alasan:</b> ${r.reason}<br><b>Material:</b> ${r.materials_text || '-'}<br><b>Hasil / Uji Konektivitas:</b> ${r.result || '-'} / ${r.connectivity_test || '-'}</p>` }">✍️ TTD</button><button v-if="canEdit && !['completed','rejected'].includes(r.status)" class="btn sm" @click="openReq(r)">Proses</button></td></tr>
        </tbody>
      </table></div>
      <SignaturePadModal
        v-if="sigTarget"
        entity-type="network_ba"
        :entity-id="sigTarget.entityId"
        :doc-title="sigTarget.title"
        :doc-subtitle="sigTarget.subtitle"
        :doc-body-html="sigTarget.bodyHtml"
        @close="sigTarget = null"
      />
    </div>

    <!-- Files -->
    <div v-if="sub === 'files'" class="card stack">
      <div v-if="canEdit" class="f-row">
        <div class="fg"><label>Tipe</label><select v-model="uploadType"><option value="topology">Topologi Utama</option><option value="request">Work Order</option></select></div>
        <div v-if="uploadType === 'request'" class="fg"><label>Work Order</label><select v-model="uploadReqId"><option v-for="r in net.requests" :key="r.id" :value="r.id">{{ r.request_no }} — {{ r.room_name }}</option></select></div>
        <div v-if="uploadType === 'request'" class="fg"><label>Jenis Berkas</label><select v-model="uploadKind"><option value="work_photo">Foto Pekerjaan</option><option value="connectivity_test">Tes Konektivitas</option><option value="handover">Berita Acara</option></select></div>
        <div class="fg grow"><label>Catatan</label><input v-model="uploadNotes" type="text" /></div>
        <label class="btn pri sm" style="cursor:pointer">📤 Unggah<input type="file" multiple style="display:none" @change="uploadNetFile" /></label>
      </div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tipe</th><th>Jenis</th><th>Nama File</th><th>Catatan</th><th>Oleh</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!net.files.length"><td colspan="6" class="empty">Belum ada berkas jaringan.</td></tr>
          <tr v-for="f in net.files" :key="f.id"><td>{{ statusLabelId(f.entity_type) }}</td><td><span class="badge b-info">{{ statusLabelId(f.file_kind) }}</span></td><td>{{ f.file_name }}</td><td>{{ f.notes || '-' }}</td><td>{{ f.created_by }}</td><td class="nowrap"><a :href="f.url" target="_blank" class="btn sm">Buka</a><button v-if="canEdit" class="btn danger sm" style="margin-left:4px" @click="deleteNetFile(f.id)">×</button></td></tr>
        </tbody>
      </table></div>
    </div>

    <!-- Laporan Jaringan -->
    <div v-if="sub === 'reports'" class="stack">
      <div class="filter-bar">
        <div class="f-row">
          <div class="fg"><label>Dari</label><input v-model="repFilters.from" type="date" /></div>
          <div class="fg"><label>Sampai</label><input v-model="repFilters.to" type="date" /></div>
          <div class="fg">
            <label>Unit</label>
            <select v-model="repFilters.unit">
              <option value="">Semua Unit</option>
              <option v-for="u in repData?.options?.units || []" :key="u" :value="u">{{ u }}</option>
            </select>
          </div>
          <button class="btn pri sm" :disabled="repLoading" @click="loadNetReports">{{ repLoading ? 'Memuat...' : 'Tampilkan' }}</button>
          <span class="spacer" />
          <button class="btn xl sm" @click="exportNetExcel">📗 Export Excel</button>
          <button class="btn pdf sm" :disabled="!activeNetRepRows.length" @click="printNetReportPdf">📕 Cetak PDF</button>
        </div>
      </div>

      <div class="tabs-bar">
        <button
          v-for="rt in netRepTabs"
          :key="rt.k"
          class="tab-btn"
          :class="{ on: repTab === rt.k }"
          @click="repTab = rt.k"
        >
          {{ rt.l }} ({{ (repData?.[rt.k] || []).length }})
        </button>
      </div>

      <div class="card">
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th v-for="col in activeNetRepCols" :key="col">{{ colLabelId(col) }}</th></tr></thead>
          <tbody>
            <tr v-if="repLoading"><td class="empty">Memuat laporan jaringan...</td></tr>
            <tr v-else-if="!activeNetRepRows.length">
              <td class="empty">
                Tidak ada data pada lembar laporan ini.
                <div v-if="repTab === 'installations' && (repData?.network_requests || []).length" style="margin-top:6px;font-size:12px">
                  Catatan: lembar <b>Pemasangan Selesai</b> hanya menampilkan Work Order berstatus <b>Selesai</b>.
                  Work Order berstatus lain dapat dilihat di tab <b>Work Order ({{ repData.network_requests.length }})</b>.
                </div>
              </td>
            </tr>
            <tr v-for="(r, idx) in activeNetRepRows" :key="idx">
              <td v-for="col in activeNetRepCols" :key="col">
                <span v-if="col === 'status'" class="badge" :class="statusBadgeClass(r[col])">{{ statusLabelId(r[col]) }}</span>
                <template v-else>{{ formatCellId(col, r[col]) }}</template>
              </td>
            </tr>
          </tbody>
        </table></div>
      </div>
    </div>

    <!-- MODALS -->
    <div v-if="ptModal" class="overlay" @click.self="ptModal = false"><div class="modal"><div class="modal-h"><h3>Titik Jaringan</h3><button class="close-x" @click="ptModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">ID Titik</label><input v-model="ptForm.point_code" type="text" placeholder="LAN-IGD-01" /></div><div class="fg"><label class="req">Ruangan</label><select v-model="ptForm.room_name"><option v-for="l in net.locations" :key="l.name" :value="l.name">{{ l.name }}</option></select></div></div>
        <div class="f-grid3"><div class="fg"><label>Tipe</label><select v-model="ptForm.point_type"><option value="data">Data (LAN)</option><option value="voice">Telepon (Voice)</option><option value="access_point">Access Point</option><option value="cctv">CCTV</option><option value="other">Lainnya</option></select></div>
          <div class="fg"><label>Kabel</label><input v-model="ptForm.cable_type" type="text" /></div><div class="fg"><label>VLAN</label><input v-model="ptForm.vlan" type="text" /></div></div>
        <div class="f-grid3"><div class="fg"><label>Switch</label><select v-model="ptForm.switch_asset_id"><option value="">--</option><option v-for="sw in net.network_assets" :key="sw.id" :value="sw.id">{{ sw.asset_code }} — {{ sw.asset_name }}</option></select></div>
          <div class="fg"><label>Port</label><input v-model="ptForm.switch_port" type="text" /></div><div class="fg"><label>Status</label><select v-model="ptForm.status"><option value="active">Aktif</option><option value="inactive">Nonaktif</option><option value="faulty">Bermasalah</option></select></div></div>
      </div><div class="modal-f"><button class="btn" @click="ptModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="savePt">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>

    <div v-if="ipModal" class="overlay" @click.self="ipModal = false"><div class="modal"><div class="modal-h"><h3>Alokasi Alamat IP</h3><button class="close-x" @click="ipModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid3"><div class="fg"><label class="req">Alamat IP</label><input v-model="ipForm.ip_address" type="text" placeholder="192.168.1.10" /></div>
          <div class="fg"><label class="req">Subnet CIDR</label><input v-model="ipForm.subnet" type="text" placeholder="192.168.1.0/24" /></div><div class="fg"><label>VLAN</label><input v-model="ipForm.vlan" type="text" /></div></div>
        <div class="f-grid2"><div class="fg"><label class="req">Ruangan</label><select v-model="ipForm.room_name"><option v-for="l in net.locations" :key="l.name" :value="l.name">{{ l.name }}</option></select></div>
          <div class="fg"><label class="req">Nama Perangkat</label><input v-model="ipForm.device_name" type="text" /></div></div>
        <div class="f-grid2"><div class="fg"><label>Tipe</label><select v-model="ipForm.allocation_type"><option value="static">Statis</option><option value="reserved">Dicadangkan</option></select></div>
          <div class="fg"><label>Status</label><select v-model="ipForm.status"><option value="allocated">Teralokasi</option><option value="reserved">Dicadangkan</option><option value="released">Dilepas</option></select></div></div>
      </div><div class="modal-f"><button class="btn" @click="ipModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveIp">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>

    <div v-if="incModal" class="overlay" @click.self="incModal = false"><div class="modal"><div class="modal-h"><h3>Insiden Jaringan</h3><button class="close-x" @click="incModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">Ruangan</label><select v-model="incForm.room_name"><option v-for="l in net.locations" :key="l.name" :value="l.name">{{ l.name }}</option></select></div>
          <div v-if="!incForm.id" class="fg"><label class="req">Waktu Kejadian</label><input v-model="incForm.incident_at" type="datetime-local" /></div>
          <div v-else class="fg"><label>Status</label><select v-model="incForm.status"><option value="open">Terbuka</option><option value="in_progress">Sedang Dikerjakan</option><option value="resolved">Terselesaikan</option></select></div></div>
        <div class="fg"><label class="req">Penyebab / Keluhan</label><textarea v-model="incForm.cause" rows="2"></textarea></div>
        <div class="f-grid2"><div class="fg"><label>Downtime (menit)</label><input v-model.number="incForm.downtime_minutes" type="number" min="0" /></div><div class="fg"><label>Penanganan</label><input v-model="incForm.action_taken" type="text" /></div></div>
      </div><div class="modal-f"><button class="btn" @click="incModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveInc">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>

    <div v-if="reqModal" class="overlay" @click.self="reqModal = false"><div class="modal lg"><div class="modal-h"><h3>{{ reqForm.id ? `Proses Work Order ${reqForm.request_no} · ${statusLabelId(reqForm.request_type)}` : 'Buat Work Order Jaringan' }}</h3><button class="close-x" @click="reqModal = false">×</button></div>
      <div class="modal-b stack">
        <template v-if="!reqForm.id">
          <div class="f-grid3"><div class="fg"><label>Jenis</label><select v-model="reqForm.request_type"><option value="new_point">Titik Baru</option><option value="add_point">Tambah Titik</option><option value="relocation">Relokasi</option></select></div>
            <div class="fg"><label class="req">{{ reqForm.request_type === 'relocation' ? 'Ruangan Tujuan' : 'Ruangan' }}</label><select v-model="reqForm.room_name"><option v-for="l in net.locations" :key="l.name" :value="l.name">{{ l.name }}</option></select></div>
            <div class="fg"><label>Prioritas</label><select v-model="reqForm.priority"><option value="low">Rendah</option><option value="normal">Normal</option><option value="high">Tinggi</option><option value="urgent">Mendesak</option></select></div></div>
          <div v-if="reqForm.request_type === 'relocation'" class="fg" style="position:relative">
            <label>Titik Jaringan yang Dipindahkan (opsional saat pengajuan)</label>
            <div class="row-wrap" style="gap:6px">
              <input
                v-model="pointSearch"
                type="search"
                class="inp"
                style="flex:1"
                placeholder="🔎 Cari ID titik, ruangan, switch, port, atau VLAN..."
                @focus="pointDdOpen = true"
                @input="pointDdOpen = true"
                @blur="pointDdOpen = false"
              />
              <button v-if="reqForm.point_id" type="button" class="btn sm" @click="clearNetPoint">×</button>
            </div>
            <div v-if="selectedPoint" class="muted" style="font-size:11.5px;margin-top:3px">
              Terhubung ke: <b>{{ selectedPoint.point_code }}</b> · {{ selectedPoint.room_name }} · {{ statusLabelId(selectedPoint.point_type) }}<span v-if="selectedPoint.vlan"> · VLAN {{ selectedPoint.vlan }}</span>
            </div>
            <div v-if="pointDdOpen" class="pt-dd">
              <div v-if="!filteredNetPoints.length" class="empty" style="padding:12px;font-size:12px">
                {{ net.points.length ? 'Titik tidak ditemukan.' : 'Belum ada titik terdaftar di tab Titik & Port.' }}
              </div>
              <button
                v-for="p in filteredNetPoints"
                :key="p.id"
                type="button"
                class="pt-dd-item"
                :class="{ on: p.id === reqForm.point_id }"
                @mousedown.prevent="pickNetPoint(p)"
              >
                <div class="row-wrap" style="justify-content:space-between">
                  <span><b class="mono">{{ p.point_code }}</b> · {{ p.room_name }}</span>
                  <span class="badge" :class="statusBadgeClass(p.status)">{{ statusLabelId(p.status) }}</span>
                </div>
                <div class="muted" style="font-size:11px">
                  {{ statusLabelId(p.point_type) }}<span v-if="p.switch_code"> · {{ p.switch_code }}/{{ p.switch_port || '-' }}</span><span v-if="p.vlan"> · VLAN {{ p.vlan }}</span>
                </div>
              </button>
            </div>
          </div>
          <div class="fg"><label class="req">Alasan Kebutuhan</label><textarea v-model="reqForm.reason" rows="3"></textarea></div>
        </template>
        <template v-else>
          <div v-if="reqForm.request_type === 'relocation'" class="alert info" style="padding:7px 11px;font-size:12px">
            🔄 <b>Terhubung ke Titik &amp; Port + IPAM:</b> pilih titik yang sudah terdaftar. Saat status <b>Selesai</b>, ruangan, switch, port, VLAN, dan alokasi IP terkait akan berpindah otomatis.
          </div>
          <div v-else class="alert info" style="padding:7px 11px;font-size:12px">
            ➕ <b>Terhubung ke Titik &amp; Port:</b> isi <b>ID Titik Baru</b> yang unik. Saat status <b>Selesai</b>, titik otomatis terdaftar di tab <b>Titik &amp; Port</b>.
          </div>
          <div class="f-grid3"><div class="fg"><label>Status Baru</label><select v-model="reqForm.status"><option v-for="st in allowedWoStatuses" :key="st" :value="st">{{ statusLabelId(st) }}</option></select></div>
            <div class="fg"><label>Progres (%)</label><input v-model.number="reqForm.progress" type="number" min="0" max="100" /></div>
            <div class="fg"><label>Jadwal Teknisi</label><input v-model="reqForm.scheduled_date" type="date" /></div></div>
          <div v-if="reqForm.progress >= 100 && reqForm.status !== 'completed' && reqForm.status !== 'rejected'" class="alert info" style="padding:7px 11px;font-size:12px">
            ℹ️ Progres sudah 100%, pilih status <b>Selesai</b> agar tercatat di laporan <b>Pemasangan Selesai</b>.
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Teknisi</label><select v-model="reqForm.technician_id"><option value="">--</option><option v-for="t in net.technicians" :key="t.id" :value="t.id">{{ t.nama }}</option></select></div>
            <div v-if="reqForm.request_type === 'relocation'" class="fg" style="position:relative">
              <label :class="{ req: reqForm.status === 'completed' }">Cari &amp; Pilih Titik Jaringan</label>
              <div class="row-wrap" style="gap:6px">
                <input
                  v-model="pointSearch"
                  type="search"
                  class="inp"
                  style="flex:1"
                  placeholder="🔎 Cari ID titik, ruangan, switch, port, VLAN..."
                  @focus="pointDdOpen = true"
                  @input="pointDdOpen = true"
                  @blur="pointDdOpen = false"
                />
                <button v-if="reqForm.point_id" type="button" class="btn sm" title="Hapus pilihan" @click="clearNetPoint">×</button>
              </div>
              <div v-if="selectedPoint" class="muted" style="font-size:11.5px;margin-top:3px">
                Dipilih: <b class="mono">{{ selectedPoint.point_code }}</b> · dari <b>{{ selectedPoint.room_name }}</b> ({{ statusLabelId(selectedPoint.point_type) }})
              </div>
              <div v-if="pointDdOpen" class="pt-dd">
                <div v-if="!filteredNetPoints.length" class="empty" style="padding:12px;font-size:12px">
                  {{ net.points.length ? 'Titik tidak ditemukan.' : 'Belum ada titik terdaftar di tab Titik & Port.' }}
                </div>
                <button
                  v-for="p in filteredNetPoints"
                  :key="p.id"
                  type="button"
                  class="pt-dd-item"
                  :class="{ on: p.id === reqForm.point_id }"
                  @mousedown.prevent="pickNetPoint(p)"
                >
                  <div class="row-wrap" style="justify-content:space-between">
                    <span><b class="mono">{{ p.point_code }}</b> · {{ p.room_name }}</span>
                    <span class="badge" :class="statusBadgeClass(p.status)">{{ statusLabelId(p.status) }}</span>
                  </div>
                  <div class="muted" style="font-size:11px">
                    {{ statusLabelId(p.point_type) }}<span v-if="p.switch_code"> · {{ p.switch_code }}/{{ p.switch_port || '-' }}</span><span v-if="p.vlan"> · VLAN {{ p.vlan }}</span>
                  </div>
                </button>
              </div>
            </div>
            <div v-else class="fg">
              <label :class="{ req: reqForm.status === 'completed' }">ID Titik Baru</label>
              <input v-model="reqForm.point_code" type="text" placeholder="Contoh: LAN-IGD-02 (wajib saat selesai)" />
            </div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>{{ reqForm.request_type === 'relocation' ? 'Ruangan Tujuan' : 'Ruangan' }}</label><select v-model="reqForm.room_name"><option v-for="l in net.locations" :key="l.name" :value="l.name">{{ l.name }}</option></select></div>
            <div class="fg"><label>Switch</label><select v-model="reqForm.switch_asset_id"><option value="">--</option><option v-for="sw in net.network_assets" :key="sw.id" :value="sw.id">{{ sw.asset_code }} — {{ sw.asset_name }}</option></select></div>
            <div class="fg"><label>Port / VLAN</label><div class="row-wrap" style="gap:6px"><input v-model="reqForm.switch_port" type="text" placeholder="Port" style="flex:1;min-width:60px" /><input v-model="reqForm.vlan" type="text" placeholder="VLAN" style="flex:1;min-width:60px" /></div></div>
          </div>
          <div class="f-grid2"><div class="fg"><label>Hasil Pekerjaan</label><textarea v-model="reqForm.result" rows="2"></textarea></div>
            <div class="fg"><label>Hasil Tes Konektivitas</label><textarea v-model="reqForm.connectivity_test" rows="2"></textarea></div></div>
          <div v-if="reqForm.status === 'completed'" class="fg">
            <div class="row-wrap" style="justify-content:space-between"><label>Material dari Stok</label><button type="button" class="btn sm ghost" @click="reqForm.parts.push({ item_id: net.stock_items?.[0]?.id || '', quantity: 1 })">+ Material</button></div>
            <div v-for="(p, i) in reqForm.parts" :key="i" class="row-wrap" style="margin-top:4px">
              <select v-model="p.item_id" style="flex:1"><option v-for="si in net.stock_items" :key="si.id" :value="si.id">{{ si.item_code }} — {{ si.name }}</option></select>
              <input v-model.number="p.quantity" type="number" step="0.001" style="width:90px" />
              <button type="button" class="btn danger sm" @click="reqForm.parts.splice(i, 1)">×</button>
            </div>
          </div>
        </template>
      </div><div class="modal-f"><button class="btn" @click="reqModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveReq">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>
  </div>
</template>

<style scoped>
.pt-dd {
  position: absolute; top: 100%; left: 0; right: 0; z-index: 60;
  background: #fff; border: 1px solid #cbd5e1; border-radius: 9px;
  box-shadow: var(--shadow-lg); max-height: 220px; overflow-y: auto; margin-top: 3px;
}
.pt-dd-item {
  width: 100%; text-align: left; border: none; background: #fff; cursor: pointer;
  padding: 8px 11px; border-bottom: 1px solid #f1f5f9;
}
.pt-dd-item:last-child { border-bottom: none; }
.pt-dd-item:hover { background: #eef8f6; }
.pt-dd-item.on { background: #ddf2ee; }
</style>
