<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { downloadInventoryReportsExcel, fileToBase64Payload, rpc } from '../../lib/api';
import { colLabelId, fmtDateId, formatCellId, statusBadgeClass, statusLabelId, todayIso } from '../../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../../lib/print';
import SignaturePadModal from '../../components/SignaturePadModal.vue';

const props = defineProps<{ mode: 'procurement' | 'disposal' | 'reports' }>();
const sigTarget = ref<{ entityId: string; title: string; subtitle: string; bodyHtml: string } | null>(null);
const auth = useAuthStore();
const router = useRouter();
const ui = useUiStore();
const busy = ref(false);
const canEdit = computed(() => auth.isAdmin || auth.me?.inventoryRole === 'technician');

// PROCUREMENT
const proc = ref<any>({ requests: [], availability: [], categories: [], locations: [], summary: {} });
const pModal = ref(false);
const pForm = ref({ room_name: '', group_name: '', asset_type: '', quantity: 1, priority: 'normal', reason: '' });
async function loadProc() {
  try { proc.value = await rpc('inventoryGetProcurementData', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function saveProc() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveProcurementRequest', auth.token, pForm.value); pModal.value = false; await loadProc(); ui.toast('Usulan pengadaan diajukan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function transProc(id: string, status: string) {
  if (busy.value) return;
  let note = '';
  if (status === 'rejected') {
    const raw = window.prompt('Alasan penolakan (batal untuk membatalkan aksi):');
    if (raw === null) return;
    note = raw.trim();
  }
  busy.value = true;
  try { await rpc('inventoryTransitionProcurementRequest', auth.token, id, status, note); await loadProc(); ui.toast(`Status diubah ke ${statusLabelId(status)}.`); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// DISPOSAL
const disp = ref<any>({ assets: [], requests: [], files: [], conditions: [], summary: {} });
const dModal = ref(false);
const dForm = ref({ asset_id: '', condition_status: '', reason: '' });
async function loadDisp() {
  try { disp.value = await rpc('inventoryGetDisposalData', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function saveDisp() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveDisposalRequest', auth.token, dForm.value); dModal.value = false; await loadDisp(); ui.toast('Usulan penghapusan dibuat. Lampirkan foto & berita acara.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function uploadDispFile(reqId: string, kind: 'photo' | 'handover', e: Event) {
  const inp = e.target as HTMLInputElement;
  const files = Array.from(inp.files || []);
  if (!files.length) return;
  try {
    const payloads = await Promise.all(files.map(fileToBase64Payload));
    await rpc('inventoryUploadDisposalFiles', auth.token, reqId, kind, payloads);
    await loadDisp();
    ui.toast(`Berkas ${kind === 'photo' ? 'foto' : 'berita acara'} diunggah.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { inp.value = ''; }
}
async function reviewDisp(id: string, decision: 'approved' | 'rejected') {
  if (busy.value) return;
  let note = '';
  if (decision === 'rejected') {
    const raw = window.prompt('Alasan penolakan (batal untuk membatalkan aksi):');
    if (raw === null) return;
    note = raw.trim();
  }
  busy.value = true;
  try { await rpc('inventoryReviewDisposalRequest', auth.token, id, decision, note); await loadDisp(); ui.toast(`Penghapusan ${statusLabelId(decision)}.`); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// REPORTS (11+ report types + Multi-Sheet ExcelJS Workbook)
const repFilters = ref({ from: `${todayIso().slice(0, 4)}-01-01`, to: todayIso(), unit: '', category: '' });
const repData = ref<any>(null);
const repTab = ref('inventory');
const repTabs = [
  { k: 'inventory', l: 'Inventaris' }, { k: 'placements', l: 'Penempatan' }, { k: 'mutations', l: 'Mutasi' },
  { k: 'receipts', l: 'Barang Masuk' }, { k: 'issues', l: 'Barang Keluar' }, { k: 'stock', l: 'Stok' },
  { k: 'maintenance', l: 'Maintenance' }, { k: 'tickets', l: 'Tiket & SLA' },
  { k: 'repairs', l: 'Perbaikan & Biaya' }, { k: 'warranties', l: 'Garansi' },
  { k: 'procurement', l: 'Pengadaan' }, { k: 'disposals', l: 'Penghapusan' },
];
async function loadReports() {
  try { repData.value = await rpc('inventoryGetReports', auth.token, repFilters.value); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
const activeRepRows = computed<any[]>(() => repData.value?.[repTab.value] || []);
const activeRepCols = computed(() => activeRepRows.value.length ? Object.keys(activeRepRows.value[0]) : []);

async function exportMultiSheetExcel() {
  try {
    ui.toast('Menyiapkan Workbook Excel Multi-Sheet...');
    await downloadInventoryReportsExcel(repFilters.value);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
function printReportPdf() {
  const lbl = repTabs.find((t) => t.k === repTab.value)?.l || repTab.value;
  printWithLetterhead({
    title: `Laporan Inventaris — ${lbl}`,
    subtitle: `Periode: ${fmtDateId(repFilters.value.from)} s.d. ${fmtDateId(repFilters.value.to)}`,
    landscape: true,
    bodyHtml: buildHtmlTable(
      activeRepCols.value.map(colLabelId),
      activeRepRows.value.map((r) => activeRepCols.value.map((c) => formatCellId(c, r[c]))),
    ),
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

function loadCurrent() {
  if (props.mode === 'procurement') loadProc();
  else if (props.mode === 'disposal') loadDisp();
  else loadReports();
}
watch(() => props.mode, loadCurrent);
onMounted(loadCurrent);
</script>

<template>
  <!-- TAB 7: PENGADAAN -->
  <div v-if="mode === 'procurement'" class="stack">
    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Diajukan</div><div class="kv">{{ proc.summary.submitted || 0 }}</div></div>
      <div class="kpi k-open"><div class="kl">Disetujui</div><div class="kv">{{ proc.summary.approved || 0 }}</div></div>
      <div class="kpi k-prog"><div class="kl">Diproses</div><div class="kv">{{ proc.summary.processing || 0 }}</div></div>
      <div class="kpi k-bad"><div class="kl">Kekurangan Unit</div><div class="kv">{{ proc.summary.shortage || 0 }}</div></div>
    </div>
    <div class="card stack">
      <div class="card-h" style="margin:0"><h3>Usulan Pengadaan</h3><button class="btn pri sm" @click="pForm = { room_name: proc.locations.find((l: any) => l.subtype === 'ruangan')?.name || '', group_name: '', asset_type: proc.categories[0]?.name || '', quantity: 1, priority: 'normal', reason: '' }; pModal = true">+ Usulan Baru</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No</th><th>Unit / Ruangan</th><th>Kategori</th><th class="text-right">Jumlah</th><th>Alasan</th><th>Prioritas</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!proc.requests.length"><td colspan="8" class="empty">Belum ada usulan pengadaan.</td></tr>
          <tr v-for="r in proc.requests" :key="r.id"><td class="mono"><b>{{ r.request_no }}</b></td><td>{{ r.group_name }} / {{ r.room_name }}</td><td>{{ r.asset_type }}</td><td class="text-right">{{ r.quantity }}</td><td>{{ r.reason }}</td><td>{{ statusLabelId(r.priority) }}</td><td><span class="badge" :class="statusBadgeClass(r.status)">{{ statusLabelId(r.status) }}</span></td>
            <td class="nowrap">
              <button v-if="r.status === 'submitted' && auth.isAdmin" class="btn ok sm" @click="transProc(r.id, 'approved')">Setujui</button>
              <button v-if="r.status === 'submitted' && auth.isAdmin" class="btn danger sm" style="margin-left:4px" @click="transProc(r.id, 'rejected')">Tolak</button>
              <button v-if="r.status === 'approved' && canEdit" class="btn pri sm" @click="transProc(r.id, 'processing')">Proses</button>
              <button v-if="r.status === 'processing' && canEdit" class="btn ok sm" @click="transProc(r.id, 'received')">Diterima</button>
            </td></tr>
        </tbody>
      </table></div>
    </div>
    <div class="card">
      <div class="card-h"><h3>Rekap Kebutuhan vs Ketersediaan Aset Aktif</h3></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Unit</th><th>Ruangan</th><th>Kategori</th><th class="text-right">Dibutuhkan</th><th class="text-right">Tersedia</th><th class="text-right">Kurang</th></tr></thead>
        <tbody><tr v-for="(a, i) in proc.availability" :key="i"><td>{{ a.group_name }}</td><td>{{ a.room_name }}</td><td>{{ a.asset_type }}</td><td class="text-right">{{ a.required_quantity }}</td><td class="text-right">{{ a.available_quantity }}</td><td class="text-right"><b>{{ a.shortage }}</b></td></tr></tbody>
      </table></div>
    </div>

    <div v-if="pModal" class="overlay" @click.self="pModal = false"><div class="modal"><div class="modal-h"><h3>Usulan Pengadaan Baru</h3><button class="close-x" @click="pModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">Ruangan</label><select v-model="pForm.room_name"><option v-for="l in proc.locations.filter((x: any) => x.subtype === 'ruangan')" :key="l.name" :value="l.name">{{ l.name }}</option></select></div>
          <div class="fg"><label class="req">Kategori</label><select v-model="pForm.asset_type"><option v-for="c in proc.categories" :key="c.name" :value="c.name">{{ c.name }}</option></select></div></div>
        <div class="f-grid2"><div class="fg"><label class="req">Jumlah</label><input v-model.number="pForm.quantity" type="number" min="1" /></div>
          <div class="fg"><label>Prioritas</label><select v-model="pForm.priority"><option value="low">Rendah</option><option value="normal">Normal</option><option value="high">Tinggi</option><option value="urgent">Mendesak</option></select></div></div>
        <div class="fg"><label class="req">Alasan Kebutuhan</label><textarea v-model="pForm.reason" rows="3"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="pModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveProc">{{ busy ? 'Mengajukan...' : 'Ajukan' }}</button></div></div></div>
  </div>

  <!-- TAB 8: PENGHAPUSAN ASET -->
  <div v-else-if="mode === 'disposal'" class="stack">
    <div class="kpi-grid">
      <div class="kpi k-prog"><div class="kl">Menunggu</div><div class="kv">{{ disp.summary.pending || 0 }}</div></div>
      <div class="kpi k-done"><div class="kl">Disetujui</div><div class="kv">{{ disp.summary.approved || 0 }}</div></div>
      <div class="kpi k-bad"><div class="kl">Status Dihapus</div><div class="kv">{{ disp.summary.disposed || 0 }}</div></div>
    </div>
    <div class="card stack">
      <div class="card-h" style="margin:0"><h3>Pengajuan Penghapusan Aset</h3><button class="btn pri sm" @click="dForm = { asset_id: disp.assets?.[0]?.id || '', condition_status: disp.conditions?.[0]?.name || '', reason: '' }; dModal = true">+ Ajukan Penghapusan</button></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No</th><th>Aset</th><th>Kondisi</th><th>Alasan</th><th>Lampiran</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!disp.requests.length"><td colspan="7" class="empty">Belum ada usulan penghapusan.</td></tr>
          <tr v-for="r in disp.requests" :key="r.id"><td class="mono"><b>{{ r.request_no }}</b></td><td>{{ r.asset_code }} · {{ r.asset_name }}<div class="muted" style="font-size:10.5px">{{ r.room_name }}</div></td><td>{{ r.condition_status }}</td><td>{{ r.reason }}</td>
            <td>
              <div class="row-wrap" style="gap:4px">
                <a v-for="f in disp.files.filter((x: any) => x.request_id === r.id)" :key="f.id" :href="f.url" target="_blank" class="badge b-info">{{ statusLabelId(f.file_kind) }}</a>
                <template v-if="r.status === 'pending'">
                  <label class="btn sm" style="cursor:pointer">📷 Foto<input type="file" accept="image/*" style="display:none" @change="uploadDispFile(r.id, 'photo', $event)" /></label>
                  <label class="btn sm" style="cursor:pointer">📄 BA<input type="file" accept="application/pdf,image/*" style="display:none" @change="uploadDispFile(r.id, 'handover', $event)" /></label>
                </template>
              </div>
            </td>
            <td><span class="badge" :class="statusBadgeClass(r.status)">{{ statusLabelId(r.final_status || r.status) }}</span></td>
            <td class="nowrap">
              <button class="btn sm" style="margin-right:4px" @click="sigTarget = { entityId: r.id, title: `BA Penghapusan Aset — ${r.request_no}`, subtitle: `${r.asset_code} ${r.asset_name} (${r.room_name})`, bodyHtml: `<p><b>No. Pengajuan:</b> ${r.request_no}<br><b>Aset:</b> ${r.asset_code} — ${r.asset_name}<br><b>Ruangan:</b> ${r.room_name}<br><b>Kondisi:</b> ${r.condition_status}<br><b>Alasan:</b> ${r.reason}</p>` }">✍️ TTD</button>
              <template v-if="r.status === 'pending' && auth.isAdmin">
                <button class="btn ok sm" @click="reviewDisp(r.id, 'approved')">Setujui</button>
                <button class="btn danger sm" style="margin-left:4px" @click="reviewDisp(r.id, 'rejected')">Tolak</button>
              </template>
            </td></tr>
        </tbody>
      </table></div>
    </div>
    <SignaturePadModal
      v-if="sigTarget"
      entity-type="disposal"
      :entity-id="sigTarget.entityId"
      :doc-title="sigTarget.title"
      :doc-subtitle="sigTarget.subtitle"
      :doc-body-html="sigTarget.bodyHtml"
      @close="sigTarget = null"
    />

    <div v-if="dModal" class="overlay" @click.self="dModal = false"><div class="modal"><div class="modal-h"><h3>Ajukan Penghapusan Aset</h3><button class="close-x" @click="dModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="alert info">Setelah diajukan, wajib lampirkan <b>Foto Kondisi</b> dan <b>Berita Acara</b> sebelum Admin SIMRS dapat menyetujui penghapusan (status akhir: <b>Dihapus</b>).</div>
        <div class="fg"><label class="req">Aset</label><select v-model="dForm.asset_id"><option v-for="a in disp.assets" :key="a.id" :value="a.id">{{ a.asset_code }} — {{ a.asset_name }} ({{ a.room_name }})</option></select></div>
        <div class="fg"><label class="req">Kondisi Saat Usulan</label><select v-model="dForm.condition_status"><option v-for="c in disp.conditions" :key="c.name" :value="c.name">{{ c.name }}</option></select></div>
        <div class="fg"><label class="req">Alasan Penghapusan</label><textarea v-model="dForm.reason" rows="3"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="dModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveDisp">{{ busy ? 'Mengajukan...' : 'Ajukan' }}</button></div></div></div>
  </div>

  <!-- TAB 9: LAPORAN (MULTI-SHEET EXCEL WORKBOOK + PDF) -->
  <div v-else class="stack">
    <div class="filter-bar">
      <div class="f-row">
        <div class="fg"><label>Dari</label><input v-model="repFilters.from" type="date" /></div>
        <div class="fg"><label>Sampai</label><input v-model="repFilters.to" type="date" /></div>
        <div class="fg"><label>Unit</label><select v-model="repFilters.unit"><option value="">Semua Unit</option><option v-for="u in repData?.options?.units || []" :key="u" :value="u">{{ u }}</option></select></div>
        <div class="fg"><label>Kategori</label><select v-model="repFilters.category"><option value="">Semua</option><option v-for="c in repData?.options?.categories || []" :key="c" :value="c">{{ c }}</option></select></div>
        <button class="btn pri sm" @click="loadReports">Tampilkan</button>
        <span class="spacer" />
        <button
          v-if="auth.isAdmin || auth.can('inventory_network.view') || auth.can('inventory.view')"
          type="button"
          class="btn sm"
          @click="router.push('/inventaris/network?sub=reports')"
        >
          🌐 Laporan Jaringan →
        </button>
        <button class="btn xl sm" @click="exportMultiSheetExcel">📗 Export Excel Multi-Sheet</button>
        <button class="btn pdf sm" :disabled="!activeRepRows.length" @click="printReportPdf">📕 Cetak PDF</button>
      </div>
    </div>

    <div class="tabs-bar">
      <button v-for="rt in repTabs.filter(t => t.k !== 'stock' || repData?.options?.stock_available !== false)" :key="rt.k" class="tab-btn" :class="{ on: repTab === rt.k }" @click="repTab = rt.k">
        {{ rt.l }} ({{ (repData?.[rt.k] || []).length }})
      </button>
    </div>

    <div class="card">
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th v-for="col in activeRepCols" :key="col">{{ colLabelId(col) }}</th></tr></thead>
        <tbody>
          <tr v-if="!activeRepRows.length"><td class="empty">Tidak ada data pada lembar laporan ini.</td></tr>
          <tr v-for="(r, idx) in activeRepRows" :key="idx">
            <td v-for="col in activeRepCols" :key="col">
              <span v-if="col === 'status' || col === 'final_status'" class="badge" :class="statusBadgeClass(r[col])">{{ statusLabelId(r[col]) }}</span>
              <template v-else>{{ formatCellId(col, r[col]) }}</template>
            </td>
          </tr>
        </tbody>
      </table></div>
    </div>
  </div>
</template>
