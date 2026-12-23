<script setup lang="ts">
import { ref, watch, onMounted } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { rpc } from '../../lib/api';
import { fmtDateId, statusBadgeClass, statusLabelId } from '../../lib/format';

const props = defineProps<{ mode: string; invData: any }>();
const emit = defineEmits<{ (e: 'reloadYear'): void }>();
const auth = useAuthStore();
const ui = useUiStore();
const busy = ref(false);

// TAB 10: MASTER PERANGKAT
const master = ref<any>({ catalogs: { location: [], category: [], brand: [], model: [], vendor: [], status: [] }, users: [] });
const masterType = ref('location');
const masterTypes = [
  { k: 'location', l: 'Lokasi' }, { k: 'category', l: 'Kategori' }, { k: 'brand', l: 'Merek' },
  { k: 'model', l: 'Model' }, { k: 'vendor', l: 'Vendor' }, { k: 'status', l: 'Status Aset' },
];
const mModal = ref(false);
const mForm = ref<any>({ id: '', catalog_type: 'location', subtype: 'ruangan', name: '', detail: '', phone: '', email: '', address: '', parent_id: '', is_active: true });
async function loadMaster() {
  try { master.value = await rpc('inventoryGetMasterData', auth.token, auth.isAdmin); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
function openMaster(r?: any) {
  mForm.value = r
    ? { ...r, is_active: Boolean(r.is_active), parent_id: r.parent_id || '' }
    : { id: '', catalog_type: masterType.value, subtype: masterType.value === 'location' ? 'ruangan' : masterType.value === 'category' ? 'hardware' : '', name: '', detail: '', phone: '', email: '', address: '', parent_id: '', is_active: true };
  mModal.value = true;
}
async function saveMaster() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveMasterData', auth.token, mForm.value); mModal.value = false; await loadMaster(); ui.toast('Master perangkat disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function delMaster(id: string) {
  if (!(await ui.confirm('Nonaktifkan master data ini?', { danger: true, confirmText: 'Nonaktifkan' }))) return;
  try { await rpc('inventoryDeleteMasterData', auth.token, id); await loadMaster(); ui.toast('Dinonaktifkan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

// TAB 11: USULAN & PERSETUJUAN
const gov = ref<any>({ archives: [], proposals: [], verifications: [] });
const prModal = ref(false);
const prForm = ref({ proposal_type: 'pc', group_name: '', room_name: '', description: '', quantity: 1, estimated_cost: 0 });
async function loadGov() {
  try { gov.value = await rpc('inventoryGetGovernance', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function saveProposal() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveProposal', auth.token, prForm.value); prModal.value = false; await loadGov(); ui.toast('Usulan disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function reviewArc(id: string, d: 'approved' | 'rejected') {
  if (busy.value) return;
  let note = '';
  if (d === 'rejected') {
    const raw = window.prompt('Alasan penolakan (batal untuk membatalkan aksi):');
    if (raw === null) return;
    note = raw.trim();
  }
  busy.value = true;
  try { await rpc('inventoryReviewArchive', auth.token, id, d, note); await loadGov(); emit('reloadYear'); ui.toast(`Arsip ${statusLabelId(d)}.`); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function reviewProp(id: string, d: 'approved' | 'rejected') {
  if (busy.value) return;
  let note = '';
  if (d === 'rejected') {
    const raw = window.prompt('Alasan penolakan (batal untuk membatalkan aksi):');
    if (raw === null) return;
    note = raw.trim();
  }
  busy.value = true;
  try { await rpc('inventoryReviewProposal', auth.token, id, d, note); await loadGov(); ui.toast(`Usulan ${statusLabelId(d)}.`); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// TAB 12: SOFTWARE & LISENSI
const software = ref<any[]>([]);
const sModal = ref(false);
const sForm = ref<any>({ id: '', product_name: '', vendor: '', version: '', license_type: 'Subscription', license_count: 1, used_count: 0, license_reference: '', group_name: '', room_name: '', expires_on: '', status: 'active', notes: '' });
async function loadSoft() {
  try { software.value = await rpc('inventoryGetSoftware', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
function openSoft(s?: any) {
  sForm.value = s ? { ...s } : { id: '', product_name: '', vendor: '', version: '', license_type: 'Subscription', license_count: 1, used_count: 0, license_reference: '', group_name: '', room_name: '', expires_on: '', status: 'active', notes: '' };
  sModal.value = true;
}
async function saveSoft() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveSoftware', auth.token, sForm.value); sModal.value = false; await loadSoft(); ui.toast('Lisensi software disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

// TAB 13: HAK AKSES
const roles = ref<any>({ users: [], rooms: [] });
async function loadRoles() {
  try { roles.value = await rpc('inventoryGetRoles', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function saveRole(u: any) {
  try {
    await rpc('inventorySaveRoleAssignment', auth.token, { user_id: u.id, inventory_role: u.inventory_role === 'viewer' ? 'none' : u.inventory_role, unit_scope: u.unit_scope });
    await loadRoles();
    ui.toast(`Peran inventaris ${u.nama} diperbarui.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// TAB 14: AUDIT & BACKUP
const audits = ref<any[]>([]);
async function loadAudit() {
  try { audits.value = await rpc('inventoryGetAudit', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function downloadJsonBackup() {
  try {
    const res = await rpc('inventoryBackup', auth.token);
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = res.filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    emit('reloadYear');
    await loadAudit();
    ui.toast(`Backup JSON berhasil (${res.record_count} baris).`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// TAB 15: PENGAJUAN SAYA (REPORTER)
const rep = ref<any>({ rooms: [], assets: [], tickets: [], network_requests: [] });
const repTicketForm = ref({ room_name: '', asset_id: '', priority: 'normal', description: '' });
const repNetForm = ref({ room_name: '', request_type: 'new_point', priority: 'normal', reason: '' });
async function loadReporter(room = '') {
  try {
    rep.value = await rpc('inventoryGetReporterData', auth.token, room);
    if (!repTicketForm.value.room_name && rep.value.rooms.length) {
      repTicketForm.value.room_name = rep.value.rooms[0].name;
      repNetForm.value.room_name = rep.value.rooms[0].name;
    }
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function submitRepTicket() {
  if (busy.value) return; busy.value = true;
  try {
    const res = await rpc('inventorySubmitReporterTicket', auth.token, repTicketForm.value);
    repTicketForm.value.description = '';
    await loadReporter(repTicketForm.value.room_name);
    ui.toast(`Tiket kerusakan dibuat: ${res.ticket_no}`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function submitRepNet() {
  if (busy.value) return; busy.value = true;
  try {
    const res = await rpc('inventorySaveNetworkRequest', auth.token, repNetForm.value);
    repNetForm.value.reason = '';
    await loadReporter(repNetForm.value.room_name);
    ui.toast(`Permintaan jaringan dibuat: ${res.request_no}`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

function loadByMode() {
  if (props.mode === 'master') loadMaster();
  else if (props.mode === 'governance') loadGov();
  else if (props.mode === 'software') loadSoft();
  else if (props.mode === 'access') loadRoles();
  else if (props.mode === 'audit') loadAudit();
  else if (props.mode === 'reporter') loadReporter();
}
watch(() => props.mode, loadByMode);
onMounted(loadByMode);
</script>

<template>
  <!-- TAB 10: MASTER PERANGKAT -->
  <div v-if="mode === 'master'" class="card stack">
    <div class="row-wrap" style="justify-content:space-between">
      <div class="row-wrap">
        <button v-for="t in masterTypes" :key="t.k" class="chip" :class="{ on: masterType === t.k }" @click="masterType = t.k">{{ t.l }} ({{ (master.catalogs[t.k] || []).length }})</button>
      </div>
      <button v-if="auth.isAdmin" class="btn pri sm" @click="openMaster()">+ Tambah {{ masterTypes.find(t => t.k === masterType)?.l }}</button>
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nama</th><th>Subtipe</th><th>Detail</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody><tr v-for="r in master.catalogs[masterType] || []" :key="r.id"><td><b>{{ r.name }}</b></td><td>{{ statusLabelId(r.subtype) }}</td><td>{{ r.detail || r.phone || r.email || '-' }}</td><td><span class="badge" :class="r.is_active ? 'b-done' : 'b-bad'">{{ r.is_active ? 'Aktif' : 'Nonaktif' }}</span></td>
        <td class="nowrap"><button v-if="auth.isAdmin" class="btn sm" @click="openMaster(r)">Ubah</button><button v-if="auth.isAdmin && r.is_active" class="btn danger sm" style="margin-left:4px" @click="delMaster(r.id)">Nonaktifkan</button></td></tr></tbody>
    </table></div>

    <div v-if="mModal" class="overlay" @click.self="mModal = false"><div class="modal"><div class="modal-h"><h3>Master Perangkat</h3><button class="close-x" @click="mModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="fg"><label class="req">Nama</label><input v-model="mForm.name" type="text" /></div>
        <div v-if="mForm.catalog_type === 'location'" class="fg"><label>Subtipe</label><select v-model="mForm.subtype"><option>unit</option><option>instalasi</option><option>ruangan</option><option>depo</option><option>gedung</option><option>lantai</option></select></div>
        <div v-if="mForm.catalog_type === 'category'" class="fg"><label>Subtipe</label><select v-model="mForm.subtype"><option value="hardware">Perangkat Keras</option><option value="network">Jaringan</option></select></div>
        <div class="fg"><label>Detail</label><input v-model="mForm.detail" type="text" /></div>
        <div v-if="mForm.catalog_type === 'vendor'" class="f-grid2"><div class="fg"><label>Telepon</label><input v-model="mForm.phone" type="text" /></div><div class="fg"><label>Email</label><input v-model="mForm.email" type="email" /></div></div>
      </div><div class="modal-f"><button class="btn" @click="mModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveMaster">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>
  </div>

  <!-- TAB 11: USULAN & PERSETUJUAN -->
  <div v-else-if="mode === 'governance'" class="stack">
    <div class="row-wrap" style="justify-content:flex-end"><button class="btn pri sm" @click="prModal = true">+ Buat Usulan Upgrade/Pengadaan</button></div>
    <div class="card"><div class="card-h"><h3>Permintaan Arsip ({{ gov.archives.length }})</h3></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Entitas</th><th>Alasan</th><th>Pemohon</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!gov.archives.length"><td colspan="5" class="empty">Tidak ada permintaan arsip.</td></tr>
          <tr v-for="a in gov.archives" :key="a.id"><td>{{ statusLabelId(a.entity_type) }} · <span class="mono">{{ a.entity_id }}</span></td><td>{{ a.reason }}</td><td>{{ a.requested_by }}</td><td><span class="badge" :class="statusBadgeClass(a.status)">{{ statusLabelId(a.status) }}</span></td>
            <td><template v-if="auth.isAdmin && a.status === 'pending'"><button class="btn ok sm" @click="reviewArc(a.id, 'approved')">Setujui</button><button class="btn danger sm" style="margin-left:4px" @click="reviewArc(a.id, 'rejected')">Tolak</button></template></td></tr></tbody>
      </table></div>
    </div>
    <div class="card"><div class="card-h"><h3>Usulan Perubahan / Peningkatan ({{ gov.proposals.length }})</h3></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Jenis</th><th>Ruangan</th><th>Rincian</th><th class="text-right">Jumlah</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!gov.proposals.length"><td colspan="6" class="empty">Belum ada usulan.</td></tr>
          <tr v-for="p in gov.proposals" :key="p.id"><td>{{ statusLabelId(p.proposal_type) }}</td><td>{{ p.room_name || '-' }}</td><td>{{ p.description }}</td><td class="text-right">{{ p.quantity }}</td><td><span class="badge" :class="statusBadgeClass(p.status)">{{ statusLabelId(p.status) }}</span></td>
            <td><template v-if="auth.isAdmin && p.status === 'pending'"><button class="btn ok sm" @click="reviewProp(p.id, 'approved')">Setujui</button><button class="btn danger sm" style="margin-left:4px" @click="reviewProp(p.id, 'rejected')">Tolak</button></template></td></tr></tbody>
      </table></div>
    </div>

    <div v-if="prModal" class="overlay" @click.self="prModal = false"><div class="modal"><div class="modal-h"><h3>Usulan Baru</h3><button class="close-x" @click="prModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label>Jenis</label><select v-model="prForm.proposal_type"><option value="pc">PC / Komputer</option><option value="network">Jaringan</option><option value="upgrade">Peningkatan</option><option value="software">Perangkat Lunak</option><option value="other">Lainnya</option></select></div><div class="fg"><label>Ruangan</label><input v-model="prForm.room_name" type="text" /></div></div>
        <div class="f-grid2"><div class="fg"><label>Jumlah</label><input v-model.number="prForm.quantity" type="number" min="1" /></div><div class="fg"><label>Estimasi Biaya</label><input v-model.number="prForm.estimated_cost" type="number" min="0" /></div></div>
        <div class="fg"><label class="req">Rincian Usulan</label><textarea v-model="prForm.description" rows="3"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="prModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveProposal">{{ busy ? 'Mengirim...' : 'Kirim' }}</button></div></div></div>
  </div>

  <!-- TAB 12: SOFTWARE & LISENSI -->
  <div v-else-if="mode === 'software'" class="card stack">
    <div class="card-h" style="margin:0"><h3>Perangkat Lunak & Lisensi ({{ software.length }})</h3><button v-if="auth.isAdmin || auth.me?.inventoryRole === 'technician'" class="btn pri sm" @click="openSoft()">+ Tambah Lisensi</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Produk</th><th>Vendor</th><th>Tipe</th><th class="text-right">Terpakai / Kuota</th><th>Berlaku s.d.</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody><tr v-if="!software.length"><td colspan="7" class="empty">Belum ada data software.</td></tr>
        <tr v-for="s in software" :key="s.id"><td><b>{{ s.product_name }}</b> <small class="muted">{{ s.version }}</small></td><td>{{ s.vendor || '-' }}</td><td>{{ s.license_type || '-' }}</td><td class="text-right"><b>{{ s.used_count }} / {{ s.license_count }}</b></td><td>{{ s.expires_on ? fmtDateId(s.expires_on) : 'Selamanya' }}</td><td><span class="badge" :class="statusBadgeClass(s.status)">{{ statusLabelId(s.status) }}</span></td><td><button v-if="auth.isAdmin || auth.me?.inventoryRole === 'technician'" class="btn sm" @click="openSoft(s)">Ubah</button></td></tr></tbody>
    </table></div>

    <div v-if="sModal" class="overlay" @click.self="sModal = false"><div class="modal"><div class="modal-h"><h3>Lisensi Perangkat Lunak</h3><button class="close-x" @click="sModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">Nama Produk</label><input v-model="sForm.product_name" type="text" /></div><div class="fg"><label>Vendor</label><input v-model="sForm.vendor" type="text" /></div></div>
        <div class="f-grid3"><div class="fg"><label>Versi</label><input v-model="sForm.version" type="text" /></div><div class="fg"><label>Kuota Lisensi</label><input v-model.number="sForm.license_count" type="number" min="1" /></div><div class="fg"><label>Terpakai</label><input v-model.number="sForm.used_count" type="number" min="0" /></div></div>
        <div class="f-grid2"><div class="fg"><label>Tipe Lisensi</label><input v-model="sForm.license_type" type="text" /></div><div class="fg"><label>Berlaku Sampai</label><input v-model="sForm.expires_on" type="date" /></div></div>
        <div class="fg"><label>Referensi / Kunci Lisensi</label><input v-model="sForm.license_reference" type="text" /></div>
      </div><div class="modal-f"><button class="btn" @click="sModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveSoft">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>
  </div>

  <!-- TAB 13: HAK AKSES -->
  <div v-else-if="mode === 'access'" class="card stack">
    <div class="card-h" style="margin:0"><h3>Penetapan Peran Inventaris (Khusus Admin SIMRS)</h3></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Role SIMITA</th><th>Peran Inventaris</th><th>Ruangan Scope (Kepala Ruangan)</th><th>Aksi</th></tr></thead>
      <tbody><tr v-for="u in roles.users" :key="u.id">
        <td><b>{{ u.nama }}</b><div class="mono muted" style="font-size:10.5px">@{{ u.username }}</div></td>
        <td>{{ u.role }}</td>
        <td>
          <span v-if="u.role.toLowerCase() === 'admin'" class="badge b-done">Admin SIMRS</span>
          <select v-else v-model="u.inventory_role" class="inp" style="width:auto">
            <option value="viewer">Viewer</option><option value="technician">Teknisi</option><option value="head">Kepala Ruangan</option><option value="reporter">Pelapor</option>
          </select>
        </td>
        <td>
          <select v-if="u.inventory_role === 'head' && u.role.toLowerCase() !== 'admin'" v-model="u.unit_scope" class="inp">
            <option value="">-- Pilih Ruangan --</option>
            <option v-for="r in roles.rooms" :key="r.room_name" :value="r.room_name">{{ r.room_name }}</option>
          </select>
          <span v-else class="muted">-</span>
        </td>
        <td><button v-if="u.role.toLowerCase() !== 'admin'" class="btn pri sm" @click="saveRole(u)">Simpan</button></td>
      </tr></tbody>
    </table></div>
  </div>

  <!-- TAB 14: AUDIT & BACKUP -->
  <div v-else-if="mode === 'audit'" class="stack">
    <div class="card" style="padding:13px 16px">
      <div class="row-wrap" style="justify-content:space-between">
        <div>
          <strong style="color:var(--navy)">Backup Database Inventaris</strong>
          <div class="muted" style="font-size:12px">Backup terakhir: <b>{{ invData.last_backup || 'Belum ada' }}</b> · Backup otomatis harian berjalan jam 01:00 WITA ke <code>D:/Xampp/inventory_backups</code></div>
        </div>
        <button class="btn pri" @click="downloadJsonBackup">💾 Unduh Backup JSON</button>
      </div>
    </div>
    <div class="card">
      <div class="card-h"><h3>Log Audit Perubahan Terbaru ({{ audits.length }} / maks. 500)</h3></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Entitas</th><th>Sebelum / Sesudah</th></tr></thead>
        <tbody><tr v-if="!audits.length"><td colspan="5" class="empty">Belum ada log audit.</td></tr>
          <tr v-for="a in audits" :key="a.id">
            <td class="nowrap">{{ a.created_at }}</td><td>{{ a.actor_name }}</td>
            <td><span class="badge b-info">{{ statusLabelId(a.action) }}</span></td>
            <td class="mono">{{ statusLabelId(a.entity_type) }}:{{ a.entity_id }}</td>
            <td class="mono" style="max-width:340px;font-size:10px;word-break:break-all">{{ (a.after_json || a.before_json || '').slice(0, 180) }}</td>
          </tr></tbody>
      </table></div>
    </div>
  </div>

  <!-- TAB 15: PENGAJUAN SAYA (REPORTER) -->
  <div v-else class="stack">
    <div class="grid2">
      <div class="card stack">
        <div class="card-h" style="margin:0"><h3>Buat Tiket Kerusakan Hardware</h3></div>
        <div class="fg"><label class="req">Ruangan</label><select v-model="repTicketForm.room_name" @change="loadReporter(repTicketForm.room_name)"><option v-for="r in rep.rooms" :key="r.name" :value="r.name">{{ r.name }}</option></select></div>
        <div class="fg"><label>Aset (opsional)</label><select v-model="repTicketForm.asset_id"><option value="">-- Tidak spesifik --</option><option v-for="a in rep.assets" :key="a.id" :value="a.id">{{ a.asset_code }} — {{ a.asset_name }}</option></select></div>
        <div class="fg"><label>Prioritas</label><select v-model="repTicketForm.priority"><option value="low">Rendah</option><option value="normal">Normal</option><option value="high">Tinggi</option><option value="urgent">Mendesak</option></select></div>
        <div class="fg"><label class="req">Deskripsi Kerusakan</label><textarea v-model="repTicketForm.description" rows="3"></textarea></div>
        <button class="btn pri" :disabled="busy" @click="submitRepTicket">{{ busy ? 'Mengirim...' : 'Kirim Tiket Kerusakan' }}</button>
      </div>
      <div class="card stack">
        <div class="card-h" style="margin:0"><h3>Permintaan Pemasangan Jaringan</h3></div>
        <div class="fg"><label class="req">Ruangan</label><select v-model="repNetForm.room_name"><option v-for="r in rep.rooms" :key="r.name" :value="r.name">{{ r.name }}</option></select></div>
        <div class="f-grid2"><div class="fg"><label>Jenis</label><select v-model="repNetForm.request_type"><option value="new_point">Titik Baru</option><option value="add_point">Tambah Titik</option><option value="relocation">Relokasi</option></select></div>
          <div class="fg"><label>Prioritas</label><select v-model="repNetForm.priority"><option value="low">Rendah</option><option value="normal">Normal</option><option value="high">Tinggi</option><option value="urgent">Mendesak</option></select></div></div>
        <div class="fg"><label class="req">Alasan Kebutuhan</label><textarea v-model="repNetForm.reason" rows="3"></textarea></div>
        <button class="btn ok" :disabled="busy" @click="submitRepNet">{{ busy ? 'Mengirim...' : 'Ajukan Pemasangan Jaringan' }}</button>
      </div>
    </div>

    <div class="grid2">
      <div class="card"><div class="card-h"><h3>Tiket Kerusakan Saya ({{ rep.tickets.length }})</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No Tiket</th><th>Ruangan</th><th>Deskripsi</th><th>Status</th></tr></thead>
          <tbody><tr v-if="!rep.tickets.length"><td colspan="4" class="empty">Belum ada tiket.</td></tr>
            <tr v-for="t in rep.tickets" :key="t.no_tiket"><td class="mono">{{ t.no_tiket }}</td><td>{{ t.ruangan }}</td><td>{{ t.deskripsi }}</td><td><span class="badge" :class="statusBadgeClass(t.status)">{{ statusLabelId(t.status) }}</span></td></tr></tbody>
        </table></div>
      </div>
      <div class="card"><div class="card-h"><h3>Permintaan Jaringan Saya ({{ rep.network_requests.length }})</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No WO</th><th>Ruangan</th><th>Alasan</th><th>Status</th></tr></thead>
          <tbody><tr v-if="!rep.network_requests.length"><td colspan="4" class="empty">Belum ada permintaan.</td></tr>
            <tr v-for="r in rep.network_requests" :key="r.request_no"><td class="mono">{{ r.request_no }}</td><td>{{ r.room_name }}</td><td>{{ r.reason }}</td><td><span class="badge" :class="statusBadgeClass(r.status)">{{ statusLabelId(r.status) }}</span></td></tr></tbody>
        </table></div>
      </div>
    </div>
  </div>
</template>
