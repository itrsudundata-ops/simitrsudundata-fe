<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { downloadExcel, rpc } from '../../lib/api';
import { fmtDateId, fmtRupiah, statusBadgeClass, statusLabelId, todayIso } from '../../lib/format';
import { printWithLetterhead } from '../../lib/print';

const props = defineProps<{ deepLinkId?: string }>();
const emit = defineEmits<{ (e: 'clearDeepLink'): void }>();

const auth = useAuthStore();
const ui = useUiStore();
const busy = ref(false);

const data = ref<any>({ role: 'viewer', assets: [], catalogs: { location: [], category: [], brand: [], model: [], vendor: [], status: [] } });
const showArchived = ref(false);
const search = ref('');
const fType = ref('');
const fCond = ref('');
const canEdit = computed(() => auth.isAdmin || auth.me?.inventoryRole === 'technician');

async function load() {
  try {
    data.value = await rpc('inventoryListAssets', auth.token, showArchived.value);
    if (props.deepLinkId) {
      await openDetail(props.deepLinkId);
      emit('clearDeepLink');
    }
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return (data.value.assets || []).filter((a: any) => {
    if (fType.value && a.asset_type !== fType.value) return false;
    if (fCond.value && a.condition_status !== fCond.value) return false;
    if (q && !`${a.asset_code} ${a.asset_name} ${a.room_name} ${a.serial_no} ${a.hostname} ${a.ip_address}`.toLowerCase().includes(q)) return false;
    return true;
  });
});

const rooms = computed(() => (data.value.catalogs?.location || []).filter((l: any) => l.subtype === 'ruangan'));
const units = computed(() => (data.value.catalogs?.location || []).filter((l: any) => ['unit', 'instalasi', 'depo', 'gedung'].includes(l.subtype)));
const categories = computed(() => data.value.catalogs?.category || []);
const brands = computed(() => data.value.catalogs?.brand || []);
const models = computed(() => data.value.catalogs?.model || []);
const vendors = computed(() => data.value.catalogs?.vendor || []);
const statuses = computed(() => data.value.catalogs?.status || []);

// Form modal
const formModal = ref(false);
const form = ref<any>({});
function openForm(a?: any) {
  form.value = a ? { ...a } : {
    id: '', asset_code: '', serial_no: '', asset_type: categories.value[0]?.name || 'PC', asset_name: '',
    group_name: '', room_name: rooms.value[0]?.name || '', hostname: '', responsible: '',
    manufacturer: '', model: '', processor: '', ram_gb: '', storage_type: 'SSD', storage_gb: '',
    os_name: '', ip_address: '', acquisition_date: '', acquisition_year: new Date().getFullYear(),
    purchase_price: 0, vendor_name: '', warranty_start_date: '', warranty_end_date: '',
    condition_status: statuses.value[0]?.name || 'Baik', accessories: '', next_maintenance_date: '',
  };
  formModal.value = true;
}
async function saveAsset() {
  if (busy.value) return; busy.value = true;
  try {
    await rpc('inventorySaveAsset', auth.token, form.value);
    formModal.value = false;
    await load();
    ui.toast('Aset berhasil disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// Detail + QR + History + Verification + Damage Ticket
const detail = ref<any | null>(null);
const qrDataUrl = ref('');
const histForm = ref({ event_type: 'note', event_date: todayIso(), description: '', room_to: '', cost: 0 });
const verForm = ref({ result: 'found', notes: '' });
const dmgDesc = ref('');

async function openDetail(id: string) {
  try {
    detail.value = await rpc('inventoryGetAsset', auth.token, id);
    const link = `${window.location.origin}/inventaris?inventory_asset=${encodeURIComponent(id)}`;
    qrDataUrl.value = await QRCode.toDataURL(link, { width: 180, margin: 1 });
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
function printQrLabel() {
  if (!detail.value || !qrDataUrl.value) return;
  printWithLetterhead({
    title: `Label QR Aset — ${detail.value.asset_code}`,
    bodyHtml: `<div style="text-align:center;border:2px solid #15514d;border-radius:10px;padding:18px;max-width:300px;margin:18px auto">
      <img src="${qrDataUrl.value}" style="width:170px;height:170px" />
      <div style="font-family:Consolas,monospace;font-size:16px;font-weight:800;color:#15514d;margin-top:8px">${detail.value.asset_code}</div>
      <div style="font-size:12px;font-weight:700">${detail.value.asset_name}</div>
      <div style="font-size:11px;color:#475569">${detail.value.room_name}</div>
    </div>`,
  });
}
async function addHistory() {
  if (!detail.value || busy.value) return; busy.value = true;
  try {
    await rpc('inventorySaveAssetHistory', auth.token, { asset_id: detail.value.id, ...histForm.value });
    histForm.value = { event_type: 'note', event_date: todayIso(), description: '', room_to: '', cost: 0 };
    await openDetail(detail.value.id);
    await load();
    ui.toast('Riwayat/mutasi aset dicatat.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function requestVerification() {
  if (!detail.value || busy.value) return; busy.value = true;
  try {
    await rpc('inventoryRequestVerification', auth.token, { asset_id: detail.value.id, ...verForm.value });
    verForm.value = { result: 'found', notes: '' };
    await openDetail(detail.value.id);
    ui.toast('Verifikasi fisik diajukan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function confirmVer(vid: string, decision: 'confirmed' | 'rejected') {
  if (busy.value) return;
  let note = '';
  if (decision === 'rejected') {
    const raw = window.prompt('Alasan penolakan verifikasi (batal untuk membatalkan aksi):');
    if (raw === null) return;
    note = raw.trim();
  }
  busy.value = true;
  try {
    await rpc('inventoryConfirmVerification', auth.token, vid, decision, note);
    if (detail.value) await openDetail(detail.value.id);
    ui.toast(`Verifikasi ${statusLabelId(decision)}.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function createDamage() {
  if (!detail.value || !dmgDesc.value.trim()) { ui.toast('Jelaskan kerusakan terlebih dahulu.', 'warn'); return; }
  if (busy.value) return; busy.value = true;
  try {
    const res = await rpc('inventoryCreateDamageTicket', auth.token, detail.value.id, dmgDesc.value.trim());
    dmgDesc.value = '';
    await openDetail(detail.value.id);
    await auth.refreshBootstrap();
    ui.toast(`Tiket kerusakan dibuat: ${res.ticket_no}`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// Excel export / template / import
async function exportExcel() {
  await downloadExcel(`Aset-Inventaris-${todayIso()}.xlsx`, [{
    name: 'Aset',
    title: 'Daftar Aset Per Unit RSUD Undata',
    columns: [
      { header: 'Kode Aset', key: 'asset_code', width: 18 }, { header: 'Nama', key: 'asset_name', width: 26 },
      { header: 'Kategori', key: 'asset_type', width: 14 }, { header: 'Unit', key: 'group_name', width: 18 },
      { header: 'Ruangan', key: 'room_name', width: 22 }, { header: 'Merek', key: 'manufacturer', width: 14 },
      { header: 'Model', key: 'model', width: 16 }, { header: 'Serial', key: 'serial_no', width: 18 },
      { header: 'IP', key: 'ip_address', width: 14 }, { header: 'Thn', key: 'acquisition_year', width: 8 },
      { header: 'Harga', key: 'purchase_price', width: 14 }, { header: 'Kondisi', key: 'condition_status', width: 14 },
    ],
    rows: filtered.value,
  }]);
}
async function downloadTemplate() {
  await downloadExcel('Template-Import-Aset.xlsx', [{
    name: 'Template',
    columns: [
      { header: 'asset_code', key: 'asset_code', width: 16 }, { header: 'asset_name', key: 'asset_name', width: 24 },
      { header: 'asset_type', key: 'asset_type', width: 14 }, { header: 'group_name', key: 'group_name', width: 18 },
      { header: 'room_name', key: 'room_name', width: 20 }, { header: 'manufacturer', key: 'manufacturer', width: 14 },
      { header: 'model', key: 'model', width: 16 }, { header: 'serial_no', key: 'serial_no', width: 16 },
      { header: 'acquisition_year', key: 'acquisition_year', width: 16 }, { header: 'condition_status', key: 'condition_status', width: 16 },
    ],
    rows: [{ asset_code: '', asset_name: 'PC Contoh', asset_type: 'PC', group_name: '', room_name: rooms.value[0]?.name || '', manufacturer: '', model: '', serial_no: '', acquisition_year: 2026, condition_status: 'Baik' }],
  }]);
}
async function importExcel(e: Event) {
  const inp = e.target as HTMLInputElement;
  const f = inp.files?.[0];
  if (!f) return;
  try {
    const ab = await f.arrayBuffer();
    const wb = XLSX.read(ab);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    const res = await rpc('inventoryImportAssets', auth.token, rows);
    await load();
    ui.toast(`Berhasil mengimpor ${res.imported} aset.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { inp.value = ''; }
}

watch(() => props.deepLinkId, (id) => { if (id) openDetail(id); });
onMounted(load);
</script>

<template>
  <div class="stack">
    <div class="filter-bar">
      <div class="f-row">
        <div class="fg grow"><label>Cari Aset</label><input v-model="search" type="search" placeholder="Kode aset, nama, serial, hostname, IP, ruangan..." /></div>
        <div class="fg"><label>Kategori</label><select v-model="fType"><option value="">Semua</option><option v-for="c in categories" :key="c.id" :value="c.name">{{ c.name }}</option></select></div>
        <div class="fg"><label>Kondisi</label><select v-model="fCond"><option value="">Semua</option><option v-for="s in statuses" :key="s.id" :value="s.name">{{ s.name }}</option></select></div>
        <label v-if="auth.isAdmin" class="row-wrap" style="font-size:12px;padding-bottom:6px"><input v-model="showArchived" type="checkbox" @change="load" /> Tampilkan Arsip</label>
      </div>
      <div class="row-wrap" style="justify-content:flex-end">
        <button class="btn sm" @click="downloadTemplate">📄 Template Impor</button>
        <label v-if="canEdit" class="btn sm" style="cursor:pointer">📥 Impor Excel<input type="file" accept=".xlsx,.xls,.csv" style="display:none" @change="importExcel" /></label>
        <button class="btn xl sm" @click="exportExcel">📗 Export Excel</button>
        <button v-if="canEdit" class="btn pri sm" @click="openForm()">+ Registrasi Aset</button>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h3>Daftar Aset Per Unit ({{ filtered.length }})</h3></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Kode Aset</th><th>Nama Perangkat</th><th>Kategori</th><th>Unit / Ruangan</th><th>Merek / Serial</th><th>IP</th><th>Kondisi</th><th>Garansi</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-if="!filtered.length"><td colspan="9" class="empty">Belum ada aset terdaftar.</td></tr>
            <tr v-for="a in filtered" :key="a.id">
              <td class="mono nowrap"><b>{{ a.asset_code }}</b></td>
              <td><b>{{ a.asset_name }}</b><div class="muted" style="font-size:11px">{{ a.hostname || '' }}</div></td>
              <td>{{ a.asset_type }}</td>
              <td><b>{{ a.room_name }}</b><div class="muted" style="font-size:10.5px">{{ a.group_name }}</div></td>
              <td>{{ a.manufacturer }} {{ a.model }}<div class="mono muted" style="font-size:10.5px">{{ a.serial_no || '-' }}</div></td>
              <td class="mono">{{ a.ip_address || '-' }}</td>
              <td><span class="badge" :class="statusBadgeClass(a.condition_status)">{{ a.condition_status }}</span></td>
              <td class="nowrap">{{ a.warranty_end_date ? fmtDateId(a.warranty_end_date) : '-' }}</td>
              <td class="nowrap">
                <button class="btn pri sm" @click="openDetail(a.id)">Detail / QR</button>
                <button v-if="canEdit && a.status === 'active'" class="btn sm" style="margin-left:4px" @click="openForm(a)">Ubah</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal Form Aset -->
    <div v-if="formModal" class="overlay" @click.self="formModal = false">
      <div class="modal xl"><div class="modal-h"><h3>{{ form.id ? `Ubah Aset ${form.asset_code}` : 'Registrasi Aset Baru' }}</h3><button class="close-x" @click="formModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid3">
            <div class="fg"><label>Kode Aset (kosongkan = otomatis)</label><input v-model="form.asset_code" type="text" placeholder="AST-..." /></div>
            <div class="fg"><label class="req">Nama Perangkat</label><input v-model="form.asset_name" type="text" /></div>
            <div class="fg"><label class="req">Kategori</label><select v-model="form.asset_type"><option v-for="c in categories" :key="c.id" :value="c.name">{{ c.name }}</option></select></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Unit / Instalasi</label><select v-model="form.group_name"><option value="">-- Pilih --</option><option v-for="u in units" :key="u.id" :value="u.name">{{ u.name }}</option></select></div>
            <div class="fg"><label class="req">Ruangan</label><select v-model="form.room_name"><option v-for="r in rooms" :key="r.id" :value="r.name">{{ r.name }}</option></select></div>
            <div class="fg"><label>Kondisi</label><select v-model="form.condition_status"><option v-for="s in statuses" :key="s.id" :value="s.name">{{ s.name }}</option></select></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Merek</label><select v-model="form.manufacturer"><option value="">--</option><option v-for="b in brands" :key="b.id" :value="b.name">{{ b.name }}</option></select></div>
            <div class="fg"><label>Model</label><select v-model="form.model"><option value="">--</option><option v-for="m in models" :key="m.id" :value="m.name">{{ m.name }}</option></select></div>
            <div class="fg"><label>Nomor Seri</label><input v-model="form.serial_no" type="text" /></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Prosesor</label><input v-model="form.processor" type="text" /></div>
            <div class="fg"><label>RAM (GB)</label><input v-model="form.ram_gb" type="number" step="0.5" /></div>
            <div class="fg"><label>Penyimpanan (GB)</label><input v-model="form.storage_gb" type="number" /></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Hostname</label><input v-model="form.hostname" type="text" /></div>
            <div class="fg"><label>Alamat IP</label><input v-model="form.ip_address" type="text" /></div>
            <div class="fg"><label>OS</label><input v-model="form.os_name" type="text" /></div>
          </div>
          <div class="f-grid3">
            <div class="fg"><label>Vendor</label><select v-model="form.vendor_name"><option value="">--</option><option v-for="v in vendors" :key="v.id" :value="v.name">{{ v.name }}</option></select></div>
            <div class="fg"><label>Tahun Perolehan</label><input v-model="form.acquisition_year" type="number" /></div>
            <div class="fg"><label>Harga Perolehan</label><input v-model="form.purchase_price" type="number" /></div>
            <div class="fg"><label>Tgl Perolehan</label><input v-model="form.acquisition_date" type="date" /></div>
            <div class="fg"><label>Garansi Mulai</label><input v-model="form.warranty_start_date" type="date" /></div>
            <div class="fg"><label>Garansi Berakhir</label><input v-model="form.warranty_end_date" type="date" /></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Penanggung Jawab</label><input v-model="form.responsible" type="text" /></div>
            <div class="fg"><label>Aksesoris</label><input v-model="form.accessories" type="text" /></div>
          </div>
        </div>
        <div class="modal-f"><button class="btn" @click="formModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveAsset">{{ busy ? 'Menyimpan...' : 'Simpan Aset' }}</button></div>
      </div>
    </div>

    <!-- Modal Detail & QR Code -->
    <div v-if="detail" class="overlay" @click.self="detail = null">
      <div class="modal xl"><div class="modal-h"><h3 class="mono">{{ detail.asset_code }} — {{ detail.asset_name }}</h3><button class="close-x" @click="detail = null">×</button></div>
        <div class="modal-b stack">
          <div class="row-wrap" style="gap:18px;align-items:flex-start">
            <div style="text-align:center;flex:none">
              <img v-if="qrDataUrl" :src="qrDataUrl" style="width:150px;height:150px;border:1px solid var(--line);border-radius:10px;padding:6px;background:#fff" />
              <div style="margin-top:6px"><button class="btn sm" @click="printQrLabel">🖨 Cetak Label QR</button></div>
            </div>
            <div style="flex:1;display:grid;grid-template-columns:repeat(2,1fr);gap:7px 14px;font-size:12.5px">
              <div><span class="muted">Kategori:</span> <b>{{ detail.asset_type }}</b></div>
              <div><span class="muted">Kondisi:</span> <span class="badge" :class="statusBadgeClass(detail.condition_status)">{{ detail.condition_status }}</span></div>
              <div><span class="muted">Unit / Ruangan:</span> <b>{{ detail.group_name }} / {{ detail.room_name }}</b></div>
              <div><span class="muted">Merek / Model:</span> {{ detail.manufacturer }} {{ detail.model }}</div>
              <div><span class="muted">Serial No:</span> <span class="mono">{{ detail.serial_no || '-' }}</span></div>
              <div><span class="muted">IP / Hostname:</span> <span class="mono">{{ detail.ip_address || '-' }} / {{ detail.hostname || '-' }}</span></div>
              <div><span class="muted">Harga:</span> {{ fmtRupiah(detail.purchase_price) }}</div>
              <div><span class="muted">Garansi:</span> {{ fmtDateId(detail.warranty_end_date) }}</div>
            </div>
          </div>

          <div class="grid2">
            <!-- Buat tiket kerusakan -->
            <div class="card" style="padding:11px;background:#f8fafc">
              <strong style="font-size:12.5px;color:var(--navy)">🎫 Laporkan Kerusakan Aset</strong>
              <div class="row-wrap" style="margin-top:6px">
                <input v-model="dmgDesc" type="text" class="inp" style="flex:1" placeholder="Jelaskan kerusakan..." />
                <button class="btn warn sm" :disabled="busy" @click="createDamage">Buat Tiket</button>
              </div>
            </div>
            <!-- Verifikasi Fisik -->
            <div v-if="canEdit" class="card" style="padding:11px;background:#f8fafc">
              <strong style="font-size:12.5px;color:var(--navy)">✅ Ajukan Verifikasi Fisik</strong>
              <div class="row-wrap" style="margin-top:6px">
                <select v-model="verForm.result" class="inp" style="width:auto"><option value="found">Ditemukan</option><option value="damaged">Rusak</option><option value="missing">Hilang</option><option value="relocated">Dipindahkan</option></select>
                <input v-model="verForm.notes" type="text" class="inp" style="flex:1" placeholder="Catatan..." />
                <button class="btn ok sm" :disabled="busy" @click="requestVerification">Ajukan</button>
              </div>
            </div>
          </div>

          <!-- Riwayat & Mutasi -->
          <div class="card" style="padding:12px">
            <strong style="color:var(--navy)">Riwayat & Mutasi</strong>
            <div v-if="canEdit" class="f-row" style="margin:8px 0">
              <select v-model="histForm.event_type" class="inp" style="width:auto"><option value="note">Catatan</option><option value="move">Mutasi</option><option value="repair">Perbaikan</option><option value="upgrade">Upgrade</option><option value="maintenance">Maintenance</option></select>
              <select v-if="histForm.event_type === 'move'" v-model="histForm.room_to" class="inp" style="width:auto"><option value="">Ruangan tujuan</option><option v-for="r in rooms" :key="r.id" :value="r.name">{{ r.name }}</option></select>
              <input v-model="histForm.description" type="text" class="inp" style="flex:1" placeholder="Keterangan riwayat/mutasi..." />
              <input v-model.number="histForm.cost" type="number" class="inp" style="width:110px" placeholder="Biaya" />
              <button class="btn pri sm" :disabled="busy" @click="addHistory">Catat</button>
            </div>
            <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th>Oleh</th></tr></thead>
              <tbody>
                <tr v-if="!detail.history?.length"><td colspan="4" class="empty">Belum ada riwayat.</td></tr>
                <tr v-for="h in detail.history" :key="h.id"><td class="nowrap">{{ fmtDateId(h.event_date) }}</td><td><span class="badge b-info">{{ statusLabelId(h.event_type) }}</span></td><td>{{ h.description }} <span v-if="h.room_to" class="muted">({{ h.room_from }} → {{ h.room_to }})</span></td><td>{{ h.created_by }}</td></tr>
              </tbody>
            </table></div>
          </div>

          <!-- Verifikasi list -->
          <div v-if="detail.verifications?.length" class="card" style="padding:12px">
            <strong style="color:var(--navy)">Riwayat Verifikasi Fisik</strong>
            <div class="tbl-wrap" style="margin-top:6px"><table class="tbl"><thead><tr><th>Waktu</th><th>Hasil</th><th>Petugas</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                <tr v-for="v in detail.verifications" :key="v.id">
                  <td class="nowrap">{{ v.verified_at }}</td><td>{{ statusLabelId(v.result) }}</td><td>{{ v.verified_by }}</td>
                  <td><span class="badge" :class="statusBadgeClass(v.status)">{{ statusLabelId(v.status) }}</span></td>
                  <td class="nowrap">
                    <template v-if="v.status === 'pending' && (auth.isAdmin || auth.me?.inventoryRole === 'head')">
                      <button class="btn ok sm" @click="confirmVer(v.id, 'confirmed')">Konfirmasi</button>
                      <button class="btn danger sm" style="margin-left:4px" @click="confirmVer(v.id, 'rejected')">Tolak</button>
                    </template>
                  </td>
                </tr>
              </tbody>
            </table></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
