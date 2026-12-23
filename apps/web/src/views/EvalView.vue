<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { EVAL_INTERVAL_OPTIONS } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { downloadExcel, fileToBase64Payload, rpc } from '../lib/api';
import { fmtDateId, statusBadgeClass, statusLabelId, todayIso } from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();

const tab = ref<'input' | 'report' | 'modules' | 'users'>('input');
const data = ref<any>({
  today: todayIso(), isAdmin: false, canExport: false, editable: [],
  pahamList: ['Ya', 'Sebagian', 'Tidak'], kemampuanList: ['Belum', 'Dasar', 'Cukup', 'Mahir'],
  modules: [], features: [], users: [], rooms: [], accountUsers: [], assessments: [], files: [],
  stats: { modul: 0, fitur: 0, user: 0, evaluasi: 0, paham: { ya: 0, sebagian: 0, tidak: 0 }, kemampuan: { belum: 0, dasar: 0, cukup: 0, mahir: 0 }, kendala: 0 },
});

const selUserId = ref('');
const selModuleId = ref('');
const selDate = ref(todayIso());
const checklist = ref<Record<string, { paham: string; kemampuan: string; kendala: string }>>({});
const savingChecklist = ref(false);

async function loadData() {
  try {
    const res = await rpc('evGetData', auth.token);
    data.value = res;
    if (!selUserId.value && res.users.length) selUserId.value = res.users[0].id;
    if (!selModuleId.value && res.modules.length) selModuleId.value = res.modules[0].id;
    rebuildChecklist();
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

const activeModule = computed(() => data.value.modules.find((m: any) => m.id === selModuleId.value) || null);
const canEditSelected = computed(() => data.value.isAdmin || data.value.editable.includes(`${selUserId.value}|${selModuleId.value}`));

function rebuildChecklist() {
  const map: Record<string, { paham: string; kemampuan: string; kendala: string }> = {};
  for (const f of activeModule.value?.features || []) {
    const ex = data.value.assessments.find((a: any) => a.mapId === selUserId.value && a.featureId === f.id);
    map[f.id] = { paham: ex?.paham || '', kemampuan: ex?.kemampuan || '', kendala: ex?.kendala || '' };
  }
  checklist.value = map;
}

async function saveChecklist() {
  if (!selUserId.value || !selModuleId.value) { ui.toast('Pilih user dan modul.', 'warn'); return; }
  const rows = Object.entries(checklist.value).map(([feature_id, v]) => ({ feature_id, ...v }));
  savingChecklist.value = true;
  try {
    const res = await rpc('evSaveChecklist', auth.token, { user_id: selUserId.value, module_id: selModuleId.value, tanggal: selDate.value, rows });
    await loadData();
    ui.toast(`Evaluasi disimpan (baru: ${res.created}, diubah: ${res.updated}).`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { savingChecklist.value = false; }
}

function filesFor(mapId: string, featureId: string) {
  return data.value.files.filter((f: any) => f.mapId === mapId && f.featureId === featureId);
}
async function uploadFeatureFile(featureId: string, e: Event) {
  const inp = e.target as HTMLInputElement;
  const files = Array.from(inp.files || []);
  if (!files.length) return;
  try {
    const payloads = await Promise.all(files.map(fileToBase64Payload));
    await rpc('evUploadFiles', auth.token, selUserId.value, featureId, payloads, '');
    await loadData();
    ui.toast('Lampiran bukti diunggah.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { inp.value = ''; }
}
async function deleteEvalFile(id: string) {
  if (!(await ui.confirm('Hapus lampiran evaluasi ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try { await rpc('evDeleteFile', auth.token, id); await loadData(); ui.toast('Lampiran dihapus.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Report filters
const repMod = ref('');
const repRoom = ref('');
const repPaham = ref('');
const repKem = ref('');
const repFiltered = computed(() =>
  data.value.assessments.filter((a: any) => {
    if (repMod.value && a.moduleId !== repMod.value) return false;
    if (repRoom.value && a.ruangan !== repRoom.value) return false;
    if (repPaham.value && a.paham !== repPaham.value) return false;
    if (repKem.value && a.kemampuan !== repKem.value) return false;
    return true;
  }),
);
const repRooms = computed<string[]>(() => Array.from(new Set<string>(data.value.assessments.map((a: any) => String(a.ruangan || '')).filter(Boolean))));
const repByMod = computed(() => {
  const m = new Map<string, { name: string; total: number; ya: number; mahir: number }>();
  for (const a of repFiltered.value) {
    if (!m.has(a.modul)) m.set(a.modul, { name: a.modul, total: 0, ya: 0, mahir: 0 });
    const g = m.get(a.modul)!; g.total++; if (a.paham === 'Ya') g.ya++; if (a.kemampuan === 'Mahir' || a.kemampuan === 'Cukup') g.mahir++;
  }
  return Array.from(m.values());
});
const repByUser = computed(() => {
  const m = new Map<string, { name: string; ruangan: string; total: number; ya: number; kendala: number }>();
  for (const a of repFiltered.value) {
    const k = `${a.user}|${a.ruangan}`;
    if (!m.has(k)) m.set(k, { name: a.user, ruangan: a.ruangan, total: 0, ya: 0, kendala: 0 });
    const g = m.get(k)!; g.total++; if (a.paham === 'Ya') g.ya++; if (a.kendala) g.kendala++;
  }
  return Array.from(m.values());
});

async function exportExcel() {
  await downloadExcel(`Evaluasi-Modul-SIMRS-${todayIso()}.xlsx`, [{
    name: 'Evaluasi Modul',
    title: 'Laporan Evaluasi Modul SIMRS',
    columns: [
      { header: 'Tanggal', key: 'tanggal', width: 12 }, { header: 'Ruangan', key: 'ruangan', width: 20 },
      { header: 'User', key: 'user', width: 20 }, { header: 'Modul', key: 'modul', width: 20 },
      { header: 'Fitur', key: 'fitur', width: 26 }, { header: 'Pemahaman', key: 'paham', width: 12 },
      { header: 'Kemampuan', key: 'kemampuan', width: 12 }, { header: 'Kendala', key: 'kendala', width: 32 },
      { header: 'Evaluator', key: 'evaluator', width: 18 },
    ],
    rows: repFiltered.value,
  }]);
}
function exportPdf() {
  printWithLetterhead({
    title: 'Laporan Evaluasi & Penggunaan Modul SIMRS',
    subtitle: `${repFiltered.value.length} penilaian`,
    landscape: true,
    kpis: [
      { label: 'Total Penilaian', value: repFiltered.value.length },
      { label: 'Paham (Ya)', value: repFiltered.value.filter((a: any) => a.paham === 'Ya').length },
      { label: 'Cukup/Mahir', value: repFiltered.value.filter((a: any) => ['Cukup', 'Mahir'].includes(a.kemampuan)).length },
      { label: 'Ada Kendala', value: repFiltered.value.filter((a: any) => a.kendala).length },
    ],
    bodyHtml: buildHtmlTable(
      ['Tanggal', 'Ruangan', 'User', 'Modul', 'Fitur', 'Paham', 'Kemampuan', 'Kendala'],
      repFiltered.value.map((a: any) => [fmtDateId(a.tanggal), a.ruangan, a.user, a.modul, a.fitur, a.paham, a.kemampuan, a.kendala || '-']),
    ),
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

// Master Modul & Fitur (Admin)
const modModal = ref(false);
const mForm = ref({ id: '', nama: '', deskripsi: '', urutan: 0, status: 'Aktif', picUserId: '', interval: '1_month' });
function openMod(m?: any) {
  mForm.value = m ? { id: m.id, nama: m.nama, deskripsi: m.deskripsi, urutan: m.urutan, status: m.status, picUserId: m.picUserId, interval: m.interval } : { id: '', nama: '', deskripsi: '', urutan: 0, status: 'Aktif', picUserId: '', interval: '1_month' };
  modModal.value = true;
}
async function saveMod() {
  try { await rpc('evSaveModule', auth.token, mForm.value); modModal.value = false; await loadData(); ui.toast('Modul disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function delMod(id: string) {
  if (!(await ui.confirm('Hapus modul ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try { await rpc('evDeleteModule', auth.token, id); await loadData(); ui.toast('Modul dihapus.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

const featModal = ref(false);
const fForm = ref({ id: '', moduleId: '', nama: '', deskripsi: '', urutan: 0, status: 'Aktif' });
function openFeat(moduleId: string, f?: any) {
  fForm.value = f ? { ...f } : { id: '', moduleId, nama: '', deskripsi: '', urutan: 0, status: 'Aktif' };
  featModal.value = true;
}
async function saveFeat() {
  try { await rpc('evSaveFeature', auth.token, fForm.value); featModal.value = false; await loadData(); ui.toast('Fitur disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function delFeat(id: string) {
  if (!(await ui.confirm('Hapus fitur ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try { await rpc('evDeleteFeature', auth.token, id); await loadData(); ui.toast('Fitur dihapus.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Pemetaan User (Admin)
const umModal = ref(false);
const uForm = ref({ id: '', roomId: '', nama: '', jabatan: '', username: '', supervisorId: '', status: 'Aktif' });
function openUm(u?: any) {
  uForm.value = u ? { id: u.id, roomId: u.roomId, nama: u.nama, jabatan: u.jabatan, username: u.username, supervisorId: u.supervisorId, status: u.status } : { id: '', roomId: String(data.value.rooms[0]?.id || ''), nama: '', jabatan: '', username: '', supervisorId: '', status: 'Aktif' };
  umModal.value = true;
}
async function saveUm() {
  try { await rpc('evSaveUserMap', auth.token, uForm.value); umModal.value = false; await loadData(); ui.toast('Pemetaan user disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function delUm(id: string) {
  if (!(await ui.confirm('Hapus pemetaan user ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try { await rpc('evDeleteUserMap', auth.token, id); await loadData(); ui.toast('Pemetaan dihapus.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function importUsers() {
  try {
    const res = await rpc('evImportUsers', auth.token);
    await loadData();
    ui.toast(`Import selesai: ${res.added} ditambahkan, ${res.skipped} dilewati.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

onMounted(loadData);
</script>

<template>
  <div class="stack">
    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Modul</div><div class="kv">{{ data.stats.modul }}</div></div>
      <div class="kpi"><div class="kl">Fitur</div><div class="kv">{{ data.stats.fitur }}</div></div>
      <div class="kpi"><div class="kl">User Terpetakan</div><div class="kv">{{ data.stats.user }}</div></div>
      <div class="kpi k-done"><div class="kl">Total Evaluasi</div><div class="kv">{{ data.stats.evaluasi }}</div></div>
      <div class="kpi k-bad"><div class="kl">Kendala Tercatat</div><div class="kv">{{ data.stats.kendala }}</div></div>
    </div>

    <div class="tabs-bar">
      <button class="tab-btn" :class="{ on: tab === 'input' }" @click="tab = 'input'">✅ Input Evaluasi</button>
      <button class="tab-btn" :class="{ on: tab === 'report' }" @click="tab = 'report'">📊 Laporan Evaluasi</button>
      <button v-if="data.isAdmin" class="tab-btn" :class="{ on: tab === 'modules' }" @click="tab = 'modules'">🧩 Master Modul</button>
      <button v-if="data.isAdmin" class="tab-btn" :class="{ on: tab === 'users' }" @click="tab = 'users'">👤 Pemetaan User</button>
    </div>

    <!-- TAB INPUT EVALUASI -->
    <div v-if="tab === 'input'" class="card stack">
      <div class="f-row">
        <div class="fg grow"><label>User</label><select v-model="selUserId" @change="rebuildChecklist"><option value="">-- Pilih User --</option><option v-for="u in data.users" :key="u.id" :value="u.id">{{ u.nama }} — {{ u.ruangan }}</option></select></div>
        <div class="fg grow"><label>Modul SIMRS</label><select v-model="selModuleId" @change="rebuildChecklist"><option value="">-- Pilih Modul --</option><option v-for="m in data.modules" :key="m.id" :value="m.id">{{ m.nama }} ({{ m.intervalLabel }})</option></select></div>
        <div class="fg"><label>Tanggal Evaluasi</label><input v-model="selDate" type="date" /></div>
        <button class="btn pri" :disabled="savingChecklist || !canEditSelected || !activeModule?.features?.length" @click="saveChecklist">
          {{ savingChecklist ? 'Menyimpan...' : '💾 Simpan Checklist' }}
        </button>
      </div>
      <div v-if="selUserId && selModuleId && !canEditSelected" class="alert warn">
        Anda tidak memiliki hak ubah untuk pasangan user & modul ini (hanya Admin, user terkait, atasan langsung, atau PIC modul).
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Fitur</th><th>Pemahaman</th><th>Tingkat Kemampuan</th><th>Kendala User</th><th>Lampiran</th></tr></thead>
          <tbody>
            <tr v-if="!activeModule?.features?.length"><td colspan="5" class="empty">Pilih modul yang sudah memiliki daftar fitur.</td></tr>
            <tr v-for="f in activeModule?.features || []" :key="f.id">
              <td><b>{{ f.nama }}</b><div class="muted" style="font-size:11px">{{ f.deskripsi }}</div></td>
              <td>
                <select v-model="checklist[f.id].paham" class="inp" :disabled="!canEditSelected">
                  <option value="">-- Belum diisi --</option>
                  <option v-for="p in data.pahamList" :key="p" :value="p">{{ p }}</option>
                </select>
              </td>
              <td>
                <select v-model="checklist[f.id].kemampuan" class="inp" :disabled="!canEditSelected">
                  <option value="">-- Belum diisi --</option>
                  <option v-for="k in data.kemampuanList" :key="k" :value="k">{{ k }}</option>
                </select>
              </td>
              <td><input v-model="checklist[f.id].kendala" type="text" class="inp" :disabled="!canEditSelected" placeholder="Catat kendala bila ada..." /></td>
              <td>
                <div class="row-wrap" style="gap:4px">
                  <label v-if="canEditSelected && selUserId" class="btn sm" style="cursor:pointer">📎<input type="file" multiple style="display:none" @change="uploadFeatureFile(f.id, $event)" /></label>
                  <div v-for="fl in filesFor(selUserId, f.id)" :key="fl.id" class="row-wrap" style="gap:2px">
                    <a :href="fl.url" target="_blank" class="badge b-info">{{ fl.nama.slice(0, 12) }}</a>
                    <button v-if="canEditSelected" class="btn danger sm" style="padding:1px 5px" @click="deleteEvalFile(fl.id)">×</button>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB LAPORAN EVALUASI -->
    <div v-if="tab === 'report'" class="stack">
      <div class="filter-bar">
        <div class="f-row">
          <div class="fg"><label>Modul</label><select v-model="repMod"><option value="">Semua</option><option v-for="m in data.modules" :key="m.id" :value="m.id">{{ m.nama }}</option></select></div>
          <div class="fg"><label>Ruangan</label><select v-model="repRoom"><option value="">Semua</option><option v-for="r in repRooms" :key="r" :value="r">{{ r }}</option></select></div>
          <div class="fg"><label>Pemahaman</label><select v-model="repPaham"><option value="">Semua</option><option v-for="p in data.pahamList" :key="p" :value="p">{{ p }}</option></select></div>
          <div class="fg"><label>Kemampuan</label><select v-model="repKem"><option value="">Semua</option><option v-for="k in data.kemampuanList" :key="k" :value="k">{{ k }}</option></select></div>
          <span class="spacer" />
          <button v-if="data.canExport" class="btn xl sm" @click="exportExcel">📗 Excel</button>
          <button v-if="data.canExport" class="btn pdf sm" @click="exportPdf">📕 PDF</button>
        </div>
      </div>

      <div class="grid2">
        <div class="card">
          <div class="card-h"><h3>Capaian Pemahaman</h3></div>
          <div v-for="p in data.pahamList" :key="p" class="bar-row" style="grid-template-columns:90px 1fr 40px">
            <span>{{ p }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{ width: repFiltered.length ? `${(repFiltered.filter((a: any) => a.paham === p).length / repFiltered.length) * 100}%` : '0%' }" /></div>
            <span class="bar-val">{{ repFiltered.filter((a: any) => a.paham === p).length }}</span>
          </div>
        </div>
        <div class="card">
          <div class="card-h"><h3>Distribusi Tingkat Kemampuan</h3></div>
          <div v-for="k in data.kemampuanList" :key="k" class="bar-row" style="grid-template-columns:90px 1fr 40px">
            <span>{{ k }}</span>
            <div class="bar-track"><div class="bar-fill" :style="{ width: repFiltered.length ? `${(repFiltered.filter((a: any) => a.kemampuan === k).length / repFiltered.length) * 100}%` : '0%', background: 'var(--accent)' }" /></div>
            <span class="bar-val">{{ repFiltered.filter((a: any) => a.kemampuan === k).length }}</span>
          </div>
        </div>
      </div>

      <div class="grid2">
        <div class="card">
          <div class="card-h"><h3>Rekap per Modul</h3></div>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Modul</th><th class="text-right">Dinilai</th><th class="text-right">Paham Ya</th><th class="text-right">Cukup/Mahir</th></tr></thead>
            <tbody><tr v-for="r in repByMod" :key="r.name"><td><b>{{ r.name }}</b></td><td class="text-right">{{ r.total }}</td><td class="text-right">{{ r.ya }}</td><td class="text-right">{{ r.mahir }}</td></tr></tbody>
          </table></div>
        </div>
        <div class="card">
          <div class="card-h"><h3>Rekap per User</h3></div>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Ruangan</th><th class="text-right">Dinilai</th><th class="text-right">Paham Ya</th><th class="text-right">Kendala</th></tr></thead>
            <tbody><tr v-for="r in repByUser" :key="`${r.name}-${r.ruangan}`"><td><b>{{ r.name }}</b></td><td>{{ r.ruangan }}</td><td class="text-right">{{ r.total }}</td><td class="text-right">{{ r.ya }}</td><td class="text-right">{{ r.kendala }}</td></tr></tbody>
          </table></div>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>Rincian Evaluasi ({{ repFiltered.length }})</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tanggal</th><th>Ruangan</th><th>User</th><th>Modul</th><th>Fitur</th><th>Paham</th><th>Kemampuan</th><th>Kendala</th></tr></thead>
          <tbody>
            <tr v-if="!repFiltered.length"><td colspan="8" class="empty">Belum ada data evaluasi.</td></tr>
            <tr v-for="a in repFiltered" :key="a.id">
              <td class="nowrap">{{ fmtDateId(a.tanggal) }}</td><td>{{ a.ruangan }}</td><td><b>{{ a.user }}</b></td><td>{{ a.modul }}</td><td>{{ a.fitur }}</td>
              <td><span class="badge" :class="statusBadgeClass(a.paham)">{{ a.paham }}</span></td>
              <td><span class="badge" :class="statusBadgeClass(a.kemampuan)">{{ a.kemampuan }}</span></td>
              <td>{{ a.kendala || '-' }}</td>
            </tr>
          </tbody>
        </table></div>
      </div>
    </div>

    <!-- TAB MASTER MODUL (ADMIN) -->
    <div v-if="tab === 'modules' && data.isAdmin" class="stack">
      <div class="row-wrap" style="justify-content:flex-end"><button class="btn pri sm" @click="openMod()">+ Tambah Modul</button></div>
      <div v-for="m in data.modules" :key="m.id" class="card stack">
        <div class="card-h" style="margin:0">
          <div>
            <h3>{{ m.nama }} <span class="badge" :class="statusBadgeClass(m.status)">{{ statusLabelId(m.status) }}</span></h3>
            <small class="muted">PIC: <b>{{ m.picName || '-' }}</b> · Jadwal: <b>{{ m.intervalLabel }}</b> · {{ m.features.length }} fitur</small>
          </div>
          <div class="row-wrap">
            <button class="btn ok sm" @click="openFeat(m.id)">+ Fitur</button>
            <button class="btn sm" @click="openMod(m)">Ubah Modul</button>
            <button class="btn danger sm" @click="delMod(m.id)">Hapus</button>
          </div>
        </div>
        <div v-if="m.features.length" class="tbl-wrap">
          <table class="tbl"><thead><tr><th>Urut</th><th>Nama Fitur</th><th>Deskripsi</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              <tr v-for="f in m.features" :key="f.id">
                <td>{{ f.urutan }}</td><td><b>{{ f.nama }}</b></td><td>{{ f.deskripsi || '-' }}</td>
                <td><span class="badge" :class="statusBadgeClass(f.status)">{{ statusLabelId(f.status) }}</span></td>
                <td class="nowrap"><button class="btn sm" @click="openFeat(m.id, f)">Ubah</button><button class="btn danger sm" style="margin-left:4px" @click="delFeat(f.id)">×</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TAB PEMETAAN USER (ADMIN) -->
    <div v-if="tab === 'users' && data.isAdmin" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Pemetaan User Evaluasi ({{ data.users.length }})</h3>
        <div class="row-wrap">
          <button class="btn sm" @click="importUsers">📥 Import User Aktif</button>
          <button class="btn pri sm" @click="openUm()">+ Tambah Pemetaan</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table class="tbl"><thead><tr><th>Ruangan</th><th>Nama User</th><th>Jabatan</th><th>Akun Terkait</th><th>Atasan Langsung</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-for="u in data.users" :key="u.id">
              <td>{{ u.ruangan }}</td><td><b>{{ u.nama }}</b></td><td>{{ u.jabatan || '-' }}</td>
              <td class="mono">{{ u.username || '-' }}</td><td>{{ u.supervisorName || '-' }}</td>
              <td><span class="badge" :class="statusBadgeClass(u.status)">{{ statusLabelId(u.status) }}</span></td>
              <td class="nowrap"><button class="btn sm" @click="openUm(u)">Ubah</button><button class="btn danger sm" style="margin-left:4px" @click="delUm(u.id)">×</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODALS -->
    <div v-if="modModal" class="overlay" @click.self="modModal = false">
      <div class="modal"><div class="modal-h"><h3>Master Modul SIMRS</h3><button class="close-x" @click="modModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Nama Modul</label><input v-model="mForm.nama" type="text" /></div>
          <div class="f-grid3">
            <div class="fg"><label>PIC Modul</label><select v-model="mForm.picUserId"><option value="">-- Tidak ada --</option><option v-for="u in data.accountUsers" :key="u.id" :value="u.id">{{ u.nama }}</option></select></div>
            <div class="fg"><label>Jadwal Evaluasi</label><select v-model="mForm.interval"><option v-for="opt in EVAL_INTERVAL_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option></select></div>
            <div class="fg"><label>Status</label><select v-model="mForm.status"><option>Aktif</option><option>Nonaktif</option></select></div>
          </div>
          <div class="fg"><label>Deskripsi</label><textarea v-model="mForm.deskripsi" rows="2"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="modModal = false">Batal</button><button class="btn pri" @click="saveMod">Simpan</button></div>
      </div>
    </div>

    <div v-if="featModal" class="overlay" @click.self="featModal = false">
      <div class="modal"><div class="modal-h"><h3>Fitur Modul</h3><button class="close-x" @click="featModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Nama Fitur</label><input v-model="fForm.nama" type="text" /></div>
          <div class="f-grid2">
            <div class="fg"><label>Urutan</label><input v-model.number="fForm.urutan" type="number" /></div>
            <div class="fg"><label>Status</label><select v-model="fForm.status"><option>Aktif</option><option>Nonaktif</option></select></div>
          </div>
          <div class="fg"><label>Deskripsi</label><textarea v-model="fForm.deskripsi" rows="2"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="featModal = false">Batal</button><button class="btn pri" @click="saveFeat">Simpan</button></div>
      </div>
    </div>

    <div v-if="umModal" class="overlay" @click.self="umModal = false">
      <div class="modal"><div class="modal-h"><h3>Pemetaan User Evaluasi</h3><button class="close-x" @click="umModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Master Ruangan</label><select v-model="uForm.roomId"><option v-for="r in data.rooms" :key="r.id" :value="String(r.id)">{{ r.nama }}</option></select></div>
            <div class="fg"><label class="req">Nama User</label><input v-model="uForm.nama" type="text" /></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Jabatan</label><input v-model="uForm.jabatan" type="text" /></div>
            <div class="fg"><label>Akun Terkait (Username)</label><select v-model="uForm.username"><option value="">-- Tidak ditautkan --</option><option v-for="u in data.accountUsers" :key="u.id" :value="u.username">{{ u.nama }} (@{{ u.username }})</option></select></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Atasan Langsung</label><select v-model="uForm.supervisorId"><option value="">-- Tidak ada --</option><option v-for="u in data.accountUsers" :key="u.id" :value="u.id">{{ u.nama }}</option></select></div>
            <div class="fg"><label>Status</label><select v-model="uForm.status"><option>Aktif</option><option>Nonaktif</option></select></div>
          </div>
        </div>
        <div class="modal-f"><button class="btn" @click="umModal = false">Batal</button><button class="btn pri" @click="saveUm">Simpan</button></div>
      </div>
    </div>
  </div>
</template>
