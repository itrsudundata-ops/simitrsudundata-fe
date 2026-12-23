<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { ROLE_PRESETS, findRolePreset } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { statusBadgeClass, statusLabelId } from '../lib/format';
import MasterSecurityPanels from './MasterSecurityPanels.vue';

const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();

const section = ref<'rooms' | 'cats' | 'pic' | 'users' | 'telegram' | 'audit' | 'backup'>(
  (route.meta.masterTab as any) || 'rooms',
);

const masterData = ref<any>({ rooms: [], categories: [], counts: { rooms: 0, categories: 0, subcategories: 0, pic: 0, users: 0 } });
const picData = ref<any>({ groups: [], users: [] });

async function loadAll() {
  try {
    const [m, p] = await Promise.all([rpc('masterGetData'), rpc('picGetData')]);
    masterData.value = m;
    picData.value = p;
    await auth.refreshBootstrap();
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

const parentCategories = computed(() => masterData.value.categories.filter((c: any) => c.parent_id === null));

// Ruangan
const roomModal = ref(false);
const roomForm = ref({ id: 0, code: '', name: '', status: 'Aktif' });
function openRoom(r?: any) {
  roomForm.value = r ? { id: r.id, code: r.kode, name: r.nama, status: r.status } : { id: 0, code: '', name: '', status: 'Aktif' };
  roomModal.value = true;
}
async function saveRoom() {
  try {
    await rpc('masterSaveRoom', roomForm.value);
    roomModal.value = false;
    await loadAll();
    ui.toast('Master ruangan disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deactivateRoom(id: number) {
  if (!(await ui.confirm('Nonaktifkan ruangan ini?', { danger: true, confirmText: 'Nonaktifkan' }))) return;
  try {
    await rpc('masterDeleteRoom', id);
    await loadAll();
    ui.toast('Ruangan dinonaktifkan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Jenis Kendala
const catModal = ref(false);
const catForm = ref({ id: 0, parentId: 0, value: '' });
function openCat(c?: any, defaultParentId = 0) {
  catForm.value = c ? { id: c.id, parentId: c.parent_id || 0, value: c.nilai } : { id: 0, parentId: defaultParentId, value: '' };
  catModal.value = true;
}
async function saveCat() {
  try {
    await rpc('masterSaveRef', 'kategori', catForm.value);
    catModal.value = false;
    await loadAll();
    ui.toast('Jenis kendala disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteCat(id: number) {
  if (!(await ui.confirm('Hapus jenis kendala ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('masterDeleteRef', 'kategori', id);
    await loadAll();
    ui.toast('Jenis kendala dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Master PIC
const picModal = ref(false);
const picForm = ref({ id: 0, name: '', password: '', status: 'Aktif', memberIds: [] as string[] });
function openPic(g?: any) {
  picForm.value = g
    ? { id: g.id, name: g.name, password: '', status: g.status, memberIds: [...(g.memberIds || [])] }
    : { id: 0, name: '', password: '', status: 'Aktif', memberIds: [] };
  picModal.value = true;
}
function togglePicMember(uid: string) {
  const idx = picForm.value.memberIds.indexOf(uid);
  if (idx === -1) picForm.value.memberIds.push(uid);
  else picForm.value.memberIds.splice(idx, 1);
}
async function savePic() {
  try {
    await rpc('picGroupSave', picForm.value);
    picModal.value = false;
    await loadAll();
    ui.toast('Kelompok PIC disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deactivatePic(id: number) {
  if (!(await ui.confirm('Nonaktifkan kelompok PIC ini beserta akun ruangannya?', { danger: true, confirmText: 'Nonaktifkan' }))) return;
  try {
    await rpc('picGroupDelete', id);
    await loadAll();
    ui.toast('Kelompok PIC dinonaktifkan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Reset password kelompok PIC oleh Admin (tanpa membuka workspace lama)
const resetModal = ref(false);
const resetForm = ref({ groupId: 0, groupName: '', newPassword: '' });
function openReset(g: any) {
  resetForm.value = { groupId: g.id, groupName: g.name, newPassword: '' };
  resetModal.value = true;
}
async function doReset() {
  try {
    await rpc('picGroupResetPassword', resetForm.value.groupId, resetForm.value.newPassword);
    resetModal.value = false;
    ui.toast(`Password kelompok "${resetForm.value.groupName}" berhasil direset.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Manajemen User & ACL Matrix (Role-based presets)
const userModal = ref(false);
const userRoleFilter = ref('');
const uForm = ref({ id: '', username: '', nama: '', role: 'IT Support', unit: '', status: 'Aktif', password: '', permissions: [] as string[] });

const activeRolePreset = computed(() => findRolePreset(uForm.value.role));
const filteredUsers = computed(() => {
  if (!userRoleFilter.value) return auth.users;
  return auth.users.filter((u: any) => String(u.role || '').toLowerCase() === userRoleFilter.value.toLowerCase());
});
const roleCount = (r: string) =>
  auth.users.filter((u: any) => String(u.role || '').toLowerCase() === r.toLowerCase()).length;

function openUser(u?: any) {
  if (u) {
    uForm.value = { id: u.id, username: u.username, nama: u.nama, role: u.role, unit: u.unit, status: u.status, password: '', permissions: [...(u.permissions || [])] };
  } else {
    uForm.value = { id: '', username: '', nama: '', role: 'IT Support', unit: '', status: 'Aktif', password: '', permissions: [...(auth.aclDefaults['IT Support'] || auth.aclDefaults.Petugas || [])] };
  }
  userModal.value = true;
}
function applyRoleDefaults() {
  if (uForm.value.role !== 'Admin') {
    uForm.value.permissions = [...(auth.aclDefaults[uForm.value.role] || auth.aclDefaults.Petugas || [])];
  }
}
function toggleGroupAll(grp: any, checkAll: boolean) {
  const keys = grp.permissions.map((p: any) => p.key);
  if (checkAll) {
    uForm.value.permissions = Array.from(new Set([...uForm.value.permissions, ...keys]));
  } else {
    uForm.value.permissions = uForm.value.permissions.filter((k) => !keys.includes(k));
  }
}
function togglePerm(key: string) {
  const idx = uForm.value.permissions.indexOf(key);
  if (idx === -1) uForm.value.permissions.push(key);
  else uForm.value.permissions.splice(idx, 1);
}
async function saveUser() {
  try {
    await rpc('saveUser', auth.token, uForm.value);
    userModal.value = false;
    await loadAll();
    ui.toast('Akun user & ACL disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteUser(u: any) {
  if (!(await ui.confirm(`Hapus akun "${u.nama}" (${u.username})?`, { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('deleteUser', auth.token, u.id);
    await loadAll();
    ui.toast('User dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

onMounted(loadAll);
</script>

<template>
  <div class="stack">
    <!-- 4 Master Cards -->
    <div class="grid4">
      <button class="card mcard" :class="{ on: section === 'rooms' }" @click="section = 'rooms'">
        <div class="mc-ic">🏥</div>
        <div><div class="mc-t">Master Ruangan</div><div class="mc-n">{{ masterData.counts.rooms }} ruangan</div></div>
      </button>
      <button class="card mcard" :class="{ on: section === 'cats' }" @click="section = 'cats'">
        <div class="mc-ic">🏷</div>
        <div><div class="mc-t">Jenis Kendala</div><div class="mc-n">{{ masterData.counts.categories }} induk · {{ masterData.counts.subcategories }} sub</div></div>
      </button>
      <button class="card mcard" :class="{ on: section === 'pic' }" @click="section = 'pic'">
        <div class="mc-ic">👥</div>
        <div><div class="mc-t">Master PIC</div><div class="mc-n">{{ masterData.counts.pic }} kelompok</div></div>
      </button>
      <button class="card mcard" :class="{ on: section === 'users' }" @click="section = 'users'">
        <div class="mc-ic">🛡</div>
        <div><div class="mc-t">Manajemen User</div><div class="mc-n">{{ masterData.counts.users }} akun (ACL)</div></div>
      </button>
      <button class="card mcard" :class="{ on: section === 'telegram' }" @click="section = 'telegram'">
        <div class="mc-ic">🔔</div>
        <div><div class="mc-t">Notifikasi Telegram</div><div class="mc-n">Bot API & uji kirim</div></div>
      </button>
      <button class="card mcard" :class="{ on: section === 'audit' }" @click="section = 'audit'">
        <div class="mc-ic">📜</div>
        <div><div class="mc-t">Audit Log Global</div><div class="mc-n">Before/After sensitif</div></div>
      </button>
      <button class="card mcard" :class="{ on: section === 'backup' }" @click="section = 'backup'">
        <div class="mc-ic">💾</div>
        <div><div class="mc-t">Backup Penuh</div><div class="mc-n">DB + uploads (.gz)</div></div>
      </button>
    </div>

    <MasterSecurityPanels
      v-if="section === 'telegram' || section === 'audit' || section === 'backup'"
      :section="section"
      :pic-groups="picData.groups"
    />

    <!-- Master Ruangan -->
    <div v-if="section === 'rooms'" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Master Ruangan ({{ masterData.rooms.length }})</h3>
        <button class="btn pri sm" @click="openRoom()">+ Tambah Ruangan</button>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Kode</th><th>Nama Ruangan</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-for="r in masterData.rooms" :key="r.id">
              <td class="mono">{{ r.kode || '-' }}</td>
              <td><b>{{ r.nama }}</b></td>
              <td><span class="badge" :class="statusBadgeClass(r.status)">{{ statusLabelId(r.status) }}</span></td>
              <td class="nowrap">
                <button class="btn sm" @click="openRoom(r)">Ubah</button>
                <button v-if="r.status === 'Aktif'" class="btn danger sm" style="margin-left:4px" @click="deactivateRoom(r.id)">Nonaktifkan</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Jenis Kendala -->
    <div v-if="section === 'cats'" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Jenis Kendala (Hierarki Induk & Subjenis)</h3>
        <div class="row-wrap">
          <button class="btn pri sm" @click="openCat(undefined, 0)">+ Jenis Utama</button>
          <button class="btn ok sm" :disabled="!parentCategories.length" @click="openCat(undefined, parentCategories[0]?.id || 0)">+ Subjenis</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Tingkat</th><th>Induk</th><th>Nama</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-for="c in masterData.categories" :key="c.id">
              <td><span class="badge" :class="c.parent_id === null ? 'b-open' : 'b-info'">{{ c.parent_id === null ? 'Utama' : 'Subjenis' }}</span></td>
              <td>{{ c.parent_nilai || '-' }}</td>
              <td><b v-if="c.parent_id === null">{{ c.nilai }}</b><span v-else style="padding-left:14px">↳ {{ c.nilai }}</span></td>
              <td class="nowrap">
                <button class="btn sm" @click="openCat(c)">Ubah</button>
                <button class="btn danger sm" style="margin-left:4px" @click="deleteCat(c.id)">Hapus</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Master PIC -->
    <div v-if="section === 'pic'" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Master Kelompok PIC ({{ picData.groups.length }})</h3>
        <button class="btn pri sm" @click="openPic()">+ Tambah Kelompok PIC</button>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Nama Kelompok</th><th class="text-right">Anggota</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-for="g in picData.groups" :key="g.id">
              <td><b>{{ g.name }}</b></td>
              <td class="text-right">{{ g.memberCount }}</td>
              <td><span class="badge" :class="statusBadgeClass(g.status)">{{ statusLabelId(g.status) }}</span></td>
              <td class="nowrap">
                <button class="btn sm" @click="openPic(g)">Ubah</button>
                <button class="btn warn sm" style="margin-left:4px" @click="openReset(g)">🔑 Reset Password</button>
                <button v-if="g.status === 'Aktif'" class="btn danger sm" style="margin-left:4px" @click="deactivatePic(g.id)">Nonaktifkan</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Manajemen User & ACL -->
    <div v-if="section === 'users'" class="card stack">
      <div class="card-h" style="margin:0">
        <div>
          <h3>Manajemen User & Hak Akses ACL ({{ filteredUsers.length }} / {{ auth.users.length }})</h3>
          <small>Klik chip role untuk memfilter pengguna atau gunakan preset role saat menambah/mengubah akun.</small>
        </div>
        <button class="btn pri sm" @click="openUser()">+ Tambah User</button>
      </div>

      <!-- Filter Chips per Role Preset -->
      <div class="row-wrap" style="gap:6px">
        <button class="btn sm" :class="{ pri: userRoleFilter === '' }" @click="userRoleFilter = ''">
          Semua ({{ auth.users.length }})
        </button>
        <button
          v-for="rp in ROLE_PRESETS"
          :key="rp.role"
          class="btn sm"
          :class="{ pri: userRoleFilter === rp.role }"
          :title="rp.description"
          @click="userRoleFilter = userRoleFilter === rp.role ? '' : rp.role"
        >
          {{ rp.icon }} {{ rp.role }} ({{ roleCount(rp.role) }})
        </button>
        <button
          v-if="roleCount('Petugas') > 0"
          class="btn sm"
          :class="{ pri: userRoleFilter === 'Petugas' }"
          @click="userRoleFilter = userRoleFilter === 'Petugas' ? '' : 'Petugas'"
        >
          👤 Petugas ({{ roleCount('Petugas') }})
        </button>
        <button
          v-if="roleCount('Viewer') > 0"
          class="btn sm"
          :class="{ pri: userRoleFilter === 'Viewer' }"
          @click="userRoleFilter = userRoleFilter === 'Viewer' ? '' : 'Viewer'"
        >
          👁 Viewer ({{ roleCount('Viewer') }})
        </button>
      </div>

      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>ID</th><th>Username</th><th>Nama Lengkap</th><th>Role</th><th>Unit</th><th>Status</th><th>Izin ACL</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-if="!filteredUsers.length"><td colspan="8" class="empty">Belum ada user dengan role ini.</td></tr>
            <tr v-for="u in filteredUsers" :key="u.id">
              <td class="mono">{{ u.id }}</td>
              <td class="mono"><b>{{ u.username }}</b></td>
              <td>{{ u.nama }}</td>
              <td><span class="badge" :class="u.role === 'Admin' ? 'b-done' : 'b-info'">{{ findRolePreset(u.role)?.icon || '👤' }} {{ u.role }}</span></td>
              <td>{{ u.unit || '-' }}</td>
              <td><span class="badge" :class="statusBadgeClass(u.status)">{{ statusLabelId(u.status) }}</span></td>
              <td>{{ u.role === 'Admin' ? 'Akses Penuh' : `${(u.permissions || []).length} izin` }}</td>
              <td class="nowrap">
                <button class="btn sm" @click="openUser(u)">Ubah / ACL</button>
                <button v-if="u.id !== auth.me?.id && u.username !== 'admin'" class="btn danger sm" style="margin-left:4px" @click="deleteUser(u)">Hapus</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal Ruangan -->
    <div v-if="roomModal" class="overlay" @click.self="roomModal = false">
      <div class="modal" style="max-width:440px"><div class="modal-h"><h3>Master Ruangan</h3><button class="close-x" @click="roomModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label>Kode Ruangan</label><input v-model="roomForm.code" type="text" /></div>
          <div class="fg"><label class="req">Nama Ruangan</label><input v-model="roomForm.name" type="text" /></div>
          <div class="fg"><label>Status</label><select v-model="roomForm.status"><option>Aktif</option><option>Nonaktif</option></select></div>
        </div>
        <div class="modal-f"><button class="btn" @click="roomModal = false">Batal</button><button class="btn pri" @click="saveRoom">Simpan</button></div>
      </div>
    </div>

    <!-- Modal Jenis Kendala -->
    <div v-if="catModal" class="overlay" @click.self="catModal = false">
      <div class="modal" style="max-width:440px"><div class="modal-h"><h3>Jenis Kendala</h3><button class="close-x" @click="catModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label>Induk (kosongkan untuk Jenis Utama)</label><select v-model.number="catForm.parentId"><option :value="0">-- Jenis Kendala Utama --</option><option v-for="p in parentCategories" :key="p.id" :value="p.id">{{ p.nilai }}</option></select></div>
          <div class="fg"><label class="req">Nama</label><input v-model="catForm.value" type="text" /></div>
        </div>
        <div class="modal-f"><button class="btn" @click="catModal = false">Batal</button><button class="btn pri" @click="saveCat">Simpan</button></div>
      </div>
    </div>

    <!-- Modal PIC -->
    <div v-if="picModal" class="overlay" @click.self="picModal = false">
      <div class="modal"><div class="modal-h"><h3>Kelompok PIC</h3><button class="close-x" @click="picModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Nama Kelompok</label><input v-model="picForm.name" type="text" /></div>
            <div class="fg"><label>Status</label><select v-model="picForm.status"><option>Aktif</option><option>Nonaktif</option></select></div>
          </div>
          <div class="fg"><label :class="{ req: !picForm.id }">Password Kelompok (8–72 karakter) {{ picForm.id ? '(opsional saat ubah)' : '' }}</label><input v-model="picForm.password" type="password" /></div>
          <div class="fg">
            <label>Anggota Aktif</label>
            <div style="max-height:180px;overflow-y:auto;border:1px solid var(--line);border-radius:8px;padding:8px;display:grid;grid-template-columns:1fr 1fr;gap:5px">
              <label v-for="u in picData.users" :key="u.id" class="row-wrap" style="font-size:12px;cursor:pointer">
                <input type="checkbox" :checked="picForm.memberIds.includes(u.id)" @change="togglePicMember(u.id)" /> {{ u.name }} ({{ u.role }})
              </label>
            </div>
          </div>
        </div>
        <div class="modal-f"><button class="btn" @click="picModal = false">Batal</button><button class="btn pri" @click="savePic">Simpan</button></div>
      </div>
    </div>

    <!-- Modal Reset Password PIC -->
    <div v-if="resetModal" class="overlay" @click.self="resetModal = false">
      <div class="modal" style="max-width:420px"><div class="modal-h"><h3>Reset Password: {{ resetForm.groupName }}</h3><button class="close-x" @click="resetModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="alert info">Admin dapat mereset password kelompok tanpa membuka workspace lama.</div>
          <div class="fg"><label class="req">Password Baru (8–72 karakter)</label><input v-model="resetForm.newPassword" type="password" /></div>
        </div>
        <div class="modal-f"><button class="btn" @click="resetModal = false">Batal</button><button class="btn warn" @click="doReset">Reset Password</button></div>
      </div>
    </div>

    <!-- Modal User + ACL Matrix -->
    <div v-if="userModal" class="overlay" @click.self="userModal = false">
      <div class="modal xl"><div class="modal-h"><h3>{{ uForm.id ? `Ubah User: ${uForm.username}` : 'Tambah User Baru' }}</h3><button class="close-x" @click="userModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid3">
            <div class="fg"><label class="req">Username</label><input v-model="uForm.username" type="text" /></div>
            <div class="fg"><label class="req">Nama Lengkap</label><input v-model="uForm.nama" type="text" /></div>
            <div class="fg"><label>Unit</label><input v-model="uForm.unit" type="text" /></div>
          </div>
          <div class="f-grid3">
            <div class="fg">
              <label>Role / Kelompok Menu</label>
              <select v-model="uForm.role" @change="applyRoleDefaults">
                <optgroup label="Sistem">
                  <option value="Admin">👑 Admin</option>
                </optgroup>
                <optgroup label="Tim IT SIMRS">
                  <option v-for="rp in ROLE_PRESETS.filter((r) => r.group === 'Tim IT')" :key="rp.role" :value="rp.role">{{ rp.icon }} {{ rp.role }}</option>
                </optgroup>
                <optgroup label="Pimpinan & Unit">
                  <option v-for="rp in ROLE_PRESETS.filter((r) => r.group === 'Pimpinan & Unit')" :key="rp.role" :value="rp.role">{{ rp.icon }} {{ rp.role }}</option>
                </optgroup>
                <optgroup label="Legacy">
                  <option value="Petugas">👤 Petugas</option>
                  <option value="Viewer">👁 Viewer</option>
                </optgroup>
              </select>
            </div>
            <div class="fg"><label>Status</label><select v-model="uForm.status"><option>Aktif</option><option>Nonaktif</option></select></div>
            <div class="fg"><label :class="{ req: !uForm.id }">Password {{ uForm.id ? '(opsional)' : '' }}</label><input v-model="uForm.password" type="password" /></div>
          </div>

          <div v-if="activeRolePreset" class="alert info" style="font-size:12px">
            <strong>{{ activeRolePreset.icon }} Preset {{ activeRolePreset.role }}:</strong> {{ activeRolePreset.description }}
            <span v-if="uForm.role !== 'Admin'"> · Rekomendasi peran Inventaris: <b>{{ activeRolePreset.recommendedInventoryRole }}</b>.</span>
          </div>

          <div v-if="uForm.role === 'Admin'" class="alert ok">Role <b>Admin</b> memiliki akses penuh ke seluruh modul (kecuali password kelompok Workspace IT yang tetap wajib diverifikasi).</div>
          <div v-else>
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:8px">
              <strong style="color:var(--navy)">Matriks Hak Akses (ACL) Granular — {{ uForm.permissions.length }} izin aktif</strong>
              <button type="button" class="btn sm" @click="applyRoleDefaults">↺ Terapkan Preset {{ uForm.role }}</button>
            </div>
            <div class="grid2" style="gap:10px">
              <div v-for="grp in auth.aclCatalog" :key="grp.id" class="card" style="padding:10px 12px;background:#f8fafc">
                <div class="row-wrap" style="justify-content:space-between;margin-bottom:6px">
                  <span style="font-weight:700;font-size:12.5px;color:var(--navy)">{{ grp.label }}</span>
                  <div class="row-wrap" style="gap:4px">
                    <button type="button" class="btn ghost sm" style="padding:1px 5px;font-size:10.5px" @click="toggleGroupAll(grp, true)">Semua</button>
                    <button type="button" class="btn ghost sm" style="padding:1px 5px;font-size:10.5px" @click="toggleGroupAll(grp, false)">Kosong</button>
                  </div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px 12px">
                  <label v-for="perm in grp.permissions" :key="perm.key" class="row-wrap" style="font-size:11.5px;cursor:pointer;gap:5px">
                    <input type="checkbox" :checked="uForm.permissions.includes(perm.key)" @change="togglePerm(perm.key)" />
                    <span>{{ perm.label }}</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-f"><button class="btn" @click="userModal = false">Batal</button><button class="btn pri" @click="saveUser">Simpan User & ACL</button></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mcard { display: flex; align-items: center; gap: 12px; text-align: left; border: 1.5px solid var(--line); cursor: pointer; }
.mcard:hover { border-color: var(--navy3); background: #f8fbfa; }
.mcard.on { border-color: var(--navy2); background: #eef8f6; box-shadow: 0 4px 12px rgba(38, 135, 126, 0.16); }
.mc-ic { font-size: 26px; width: 42px; height: 42px; border-radius: 10px; background: #e6f4f1; display: flex; align-items: center; justify-content: center; flex: none; }
.mc-t { font-weight: 700; color: var(--navy); font-size: 13.5px; }
.mc-n { font-size: 11.5px; color: var(--mut); }
</style>
