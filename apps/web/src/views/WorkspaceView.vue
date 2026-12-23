<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { fmtDateId, statusBadgeClass, statusLabelId, todayIso } from '../lib/format';

const auth = useAuthStore();
const ui = useUiStore();

const groups = ref<any[]>([]);
const loading = ref(false);
const activeGroupId = ref<number | null>(null);
const groupPassword = ref('');
const unlockInput = ref('');
const unlockModalGroup = ref<any | null>(null);
const unlocking = ref(false);
const wsData = ref<any>(null);
const wsTab = ref<'tickets' | 'simgos' | 'remote' | 'logbook'>('tickets');
const revealedSecrets = ref<Record<number, { value: string; warning?: string }>>({});

let pollTimer: number | undefined;

async function loadSummary() {
  loading.value = true;
  try {
    const res = await rpc('picWorkspaceSummary');
    groups.value = res.groups || [];
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    loading.value = false;
  }
}

function openUnlock(g: any) {
  unlockModalGroup.value = g;
  unlockInput.value = '';
}

async function unlockWorkspace() {
  if (!unlockModalGroup.value) return;
  if (!unlockInput.value) { ui.toast('Masukkan password kelompok PIC.', 'warn'); return; }
  unlocking.value = true;
  try {
    const res = await rpc('picGroupData', unlockModalGroup.value.id, unlockInput.value);
    activeGroupId.value = unlockModalGroup.value.id;
    groupPassword.value = unlockInput.value;
    wsData.value = res;
    revealedSecrets.value = {};
    unlockModalGroup.value = null;
    unlockInput.value = '';
    wsTab.value = 'tickets';
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    unlocking.value = false;
  }
}

async function refreshWorkspace() {
  if (!activeGroupId.value || !groupPassword.value) return;
  try {
    wsData.value = await rpc('picGroupData', activeGroupId.value, groupPassword.value);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

function lockWorkspace() {
  activeGroupId.value = null;
  groupPassword.value = '';
  wsData.value = null;
  revealedSecrets.value = {};
  ui.toast('Workspace dikunci.');
}

const roomNameById = computed(() => {
  const m: Record<number, string> = {};
  for (const r of wsData.value?.rooms || []) m[r.id] = r.name;
  return m;
});

// Tiket manual kelompok
const tModal = ref(false);
const tForm = ref({ ruangan: '', pelapor: '', kontak: '', catKey: '', deskripsi: '', prioritas: 'Sedang' });
async function saveWsTicket() {
  const [kategoriInduk, kategoriSub] = tForm.value.catKey.split('|||');
  try {
    await rpc('picSaveTicket', activeGroupId.value, groupPassword.value, {
      ruangan: tForm.value.ruangan, pelapor: tForm.value.pelapor, kontak: tForm.value.kontak,
      kategoriInduk: kategoriInduk || '', kategoriSub: kategoriSub || '',
      deskripsi: tForm.value.deskripsi, prioritas: tForm.value.prioritas,
    });
    tModal.value = false;
    await refreshWorkspace();
    await loadSummary();
    ui.toast('Tiket kelompok berhasil ditambahkan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Akun SIMGOS
const sgModal = ref(false);
const sgForm = ref({ id: 0, roomId: 0, accountName: '', username: '', newPassword: '', notes: '' });
function openSimgos(a?: any) {
  sgForm.value = a
    ? { id: a.id, roomId: a.roomId, accountName: a.accountName, username: a.username, newPassword: '', notes: a.notes }
    : { id: 0, roomId: wsData.value?.rooms?.[0]?.id || 0, accountName: '', username: '', newPassword: '', notes: '' };
  sgModal.value = true;
}
async function saveSimgos() {
  try {
    await rpc('picSimgosAccountSave', activeGroupId.value, groupPassword.value, sgForm.value);
    sgModal.value = false;
    delete revealedSecrets.value[sgForm.value.id];
    await refreshWorkspace();
    ui.toast('Akun SIMGOS disimpan (terenkripsi AES-256-GCM).');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteSimgos(id: number) {
  if (!(await ui.confirm('Hapus akun SIMGOS ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('picSimgosAccountDelete', activeGroupId.value, groupPassword.value, id);
    await refreshWorkspace();
    ui.toast('Akun SIMGOS dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function revealSimgos(id: number) {
  if (revealedSecrets.value[id]) { delete revealedSecrets.value[id]; return; }
  try {
    const res = await rpc('picSimgosAccountSecret', activeGroupId.value, groupPassword.value, id);
    revealedSecrets.value[id] = { value: res.password || '', warning: res.warning };
    if (res.warning) ui.toast(res.warning, 'warn', 6000);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Remote akses
const rmModal = ref(false);
const rmForm = ref({ id: 0, roomId: 0, type: 'AnyDesk', value: '', deviceNote: '', notes: '' });
function openRemote(x?: any) {
  rmForm.value = x
    ? { id: x.id, roomId: x.roomId, type: x.type, value: x.value, deviceNote: x.deviceNote, notes: x.notes }
    : { id: 0, roomId: wsData.value?.rooms?.[0]?.id || 0, type: 'AnyDesk', value: '', deviceNote: '', notes: '' };
  rmModal.value = true;
}
async function saveRemote() {
  try {
    await rpc('picRemoteSave', activeGroupId.value, groupPassword.value, rmForm.value);
    rmModal.value = false;
    await refreshWorkspace();
    ui.toast('Data remote akses disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteRemote(id: number) {
  if (!(await ui.confirm('Hapus data remote akses ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('picRemoteDelete', activeGroupId.value, groupPassword.value, id);
    await refreshWorkspace();
    ui.toast('Data remote akses dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Logbook kelompok
const lbModal = ref(false);
const lbForm = ref({ roomId: 0, date: todayIso(), activity: '', status: 'Progress', notes: '' });
async function saveWsLogbook() {
  try {
    await rpc('picWorkspaceLogbookSave', activeGroupId.value, groupPassword.value, lbForm.value);
    lbModal.value = false;
    lbForm.value = { roomId: 0, date: todayIso(), activity: '', status: 'Progress', notes: '' };
    await refreshWorkspace();
    ui.toast('Catatan logbook kelompok disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteWsLogbook(id: number) {
  if (!(await ui.confirm('Hapus catatan logbook ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('picWorkspaceLogbookDelete', activeGroupId.value, groupPassword.value, id);
    await refreshWorkspace();
    ui.toast('Catatan dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

watch(() => auth.workspacePulse, () => { loadSummary(); if (wsData.value) refreshWorkspace(); });
onMounted(() => {
  loadSummary();
  pollTimer = window.setInterval(loadSummary, 30000);
});
onUnmounted(() => { if (pollTimer) window.clearInterval(pollTimer); });
</script>

<template>
  <div class="stack">
    <!-- Locked: show PIC Group Cards -->
    <template v-if="!wsData">
      <div class="card">
        <div class="card-h">
          <div>
            <h3>🔐 Kelompok PIC IT</h3>
            <small>Autentikasi password kelompok wajib diverifikasi (termasuk bagi Administrator).</small>
          </div>
          <button class="btn sm" :disabled="loading" @click="loadSummary">🔄 Segarkan</button>
        </div>
        <div v-if="!groups.length" class="empty">Anda belum terdaftar pada kelompok PIC aktif.</div>
        <div v-else class="grid3">
          <div v-for="g in groups" :key="g.id" class="card" style="background:#f8fbfa">
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:8px">
              <strong style="font-size:15px;color:var(--navy)">{{ g.name }}</strong>
              <span class="badge" :class="g.newTicketCount > 0 ? 'b-bad' : 'b-done'">{{ g.newTicketCount }} Open</span>
            </div>
            <div class="muted" style="font-size:12px;margin-bottom:12px">
              Anggota aktif: <b>{{ g.memberCount }}</b> · Total tiket: <b>{{ g.ticketCount }}</b>
            </div>
            <button class="btn pri sm" style="width:100%" @click="openUnlock(g)">🔓 Buka Workspace</button>
          </div>
        </div>
      </div>
    </template>

    <!-- Unlocked Workspace -->
    <template v-else>
      <div class="card" style="padding:12px 16px">
        <div class="row-wrap" style="justify-content:space-between">
          <div>
            <h3 style="margin:0;color:var(--navy)">👥 {{ wsData.group.name }}</h3>
            <small class="muted">{{ wsData.members.length }} anggota · {{ wsData.rooms.length }} ruangan</small>
          </div>
          <div class="row-wrap">
            <button class="btn sm" @click="refreshWorkspace">🔄 Segarkan</button>
            <button class="btn danger sm" @click="lockWorkspace">🔒 Kunci Workspace</button>
          </div>
        </div>
      </div>

      <div class="tabs-bar">
        <button class="tab-btn" :class="{ on: wsTab === 'tickets' }" @click="wsTab = 'tickets'">🎫 Tiket ({{ wsData.tickets.length }})</button>
        <button class="tab-btn" :class="{ on: wsTab === 'simgos' }" @click="wsTab = 'simgos'">🔑 Akun SIMGOS ({{ wsData.simgosAccounts.length }})</button>
        <button class="tab-btn" :class="{ on: wsTab === 'remote' }" @click="wsTab = 'remote'">🖥 Remote Akses ({{ wsData.remoteAccess.length }})</button>
        <button class="tab-btn" :class="{ on: wsTab === 'logbook' }" @click="wsTab = 'logbook'">📒 Logbook ({{ wsData.logbook.length }})</button>
      </div>

      <!-- Tab Tiket -->
      <div v-if="wsTab === 'tickets'" class="card stack">
        <div class="card-h" style="margin:0">
          <h3>Tiket Kelompok</h3>
          <button v-if="auth.can('tickets.create')" class="btn pri sm" @click="tForm = { ruangan: wsData.rooms.find((r: any) => r.status === 'Aktif')?.name || '', pelapor: '', kontak: '', catKey: '', deskripsi: '', prioritas: 'Sedang' }; tModal = true">+ Input Tiket Manual</button>
        </div>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>No Tiket</th><th>Tanggal</th><th>Ruangan</th><th>Kendala</th><th>Prioritas</th><th>Status</th><th>Petugas</th></tr></thead>
            <tbody>
              <tr v-if="!wsData.tickets.length"><td colspan="7" class="empty">Belum ada tiket pada kelompok ini.</td></tr>
              <tr v-for="t in wsData.tickets" :key="t.noTiket">
                <td class="mono"><b>{{ t.noTiket }}</b></td>
                <td class="nowrap">{{ fmtDateId(t.tglLapor) }} {{ t.jamLapor }}</td>
                <td>{{ t.ruangan }}</td>
                <td><b>{{ t.kategori }}</b><div class="muted" style="font-size:11.5px">{{ t.deskripsi }}</div></td>
                <td><span class="badge b-warn">{{ t.prioritas }}</span></td>
                <td><span class="badge" :class="statusBadgeClass(t.status)">{{ statusLabelId(t.status) }}</span></td>
                <td>{{ t.petugas || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Tab Akun SIMGOS -->
      <div v-if="wsTab === 'simgos'" class="card stack">
        <div class="card-h" style="margin:0">
          <h3>Akun SIMGOS (AES-256-GCM)</h3>
          <button v-if="auth.can('workspace.create')" class="btn pri sm" @click="openSimgos()">+ Tambah Akun SIMGOS</button>
        </div>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>Ruangan</th><th>Nama Akun</th><th>Username</th><th>Password</th><th>Catatan</th><th>Aksi</th></tr></thead>
            <tbody>
              <tr v-if="!wsData.simgosAccounts.length"><td colspan="6" class="empty">Belum ada akun SIMGOS.</td></tr>
              <tr v-for="a in wsData.simgosAccounts" :key="a.id">
                <td>{{ roomNameById[a.roomId] || '-' }}</td>
                <td><b>{{ a.accountName || '-' }}</b></td>
                <td class="mono">{{ a.username }}</td>
                <td>
                  <div v-if="revealedSecrets[a.id]">
                    <span v-if="revealedSecrets[a.id].value" class="mono" style="background:#eef8f6;padding:2px 6px;border-radius:5px">{{ revealedSecrets[a.id].value }}</span>
                    <div v-else class="alert warn" style="padding:5px 8px;font-size:11px">{{ revealedSecrets[a.id].warning }}</div>
                  </div>
                  <span v-else class="muted">••••••••</span>
                  <button class="btn sm ghost" style="margin-left:4px" @click="revealSimgos(a.id)">{{ revealedSecrets[a.id] ? 'Sembunyikan' : 'Tampilkan' }}</button>
                </td>
                <td>{{ a.notes || '-' }}</td>
                <td class="nowrap">
                  <button v-if="auth.can('workspace.edit')" class="btn sm" @click="openSimgos(a)">Ubah</button>
                  <button v-if="auth.can('workspace.delete')" class="btn danger sm" style="margin-left:4px" @click="deleteSimgos(a.id)">×</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Tab Remote Akses -->
      <div v-if="wsTab === 'remote'" class="card stack">
        <div class="card-h" style="margin:0">
          <h3>Remote Akses (AnyDesk / UltraViewer / IP)</h3>
          <button v-if="auth.can('workspace.create')" class="btn pri sm" @click="openRemote()">+ Tambah Remote</button>
        </div>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>Ruangan</th><th>Jenis</th><th>ID / Alamat IP</th><th>Keterangan PC</th><th>Catatan</th><th>Aksi</th></tr></thead>
            <tbody>
              <tr v-if="!wsData.remoteAccess.length"><td colspan="6" class="empty">Belum ada data remote akses.</td></tr>
              <tr v-for="x in wsData.remoteAccess" :key="x.id">
                <td>{{ roomNameById[x.roomId] || '-' }}</td>
                <td><span class="badge b-info">{{ x.type }}</span></td>
                <td class="mono"><b>{{ x.value }}</b></td>
                <td>{{ x.deviceNote }}</td>
                <td>{{ x.notes || '-' }}</td>
                <td class="nowrap">
                  <button v-if="auth.can('workspace.edit')" class="btn sm" @click="openRemote(x)">Ubah</button>
                  <button v-if="auth.can('workspace.delete')" class="btn danger sm" style="margin-left:4px" @click="deleteRemote(x.id)">×</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Tab Logbook Kelompok -->
      <div v-if="wsTab === 'logbook'" class="card stack">
        <div class="card-h" style="margin:0">
          <h3>Logbook Kelompok</h3>
          <button v-if="auth.can('workspace.create')" class="btn pri sm" @click="lbModal = true">+ Tambah Catatan</button>
        </div>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>Tanggal</th><th>Ruangan</th><th>Aktivitas</th><th>Status</th><th>Catatan</th><th>Oleh</th><th>Aksi</th></tr></thead>
            <tbody>
              <tr v-if="!wsData.logbook.length"><td colspan="7" class="empty">Belum ada logbook kelompok.</td></tr>
              <tr v-for="l in wsData.logbook" :key="l.id">
                <td class="nowrap">{{ fmtDateId(l.date) }}</td>
                <td>{{ l.roomId ? roomNameById[l.roomId] : 'Umum' }}</td>
                <td><b>{{ l.activity }}</b></td>
                <td><span class="badge" :class="statusBadgeClass(l.status)">{{ statusLabelId(l.status) }}</span></td>
                <td>{{ l.notes || '-' }}</td>
                <td>{{ l.createdBy }}</td>
                <td><button v-if="auth.isAdmin || l.createdById === auth.me?.id" class="btn danger sm" @click="deleteWsLogbook(l.id)">×</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <!-- Unlock Modal -->
    <div v-if="unlockModalGroup" class="overlay" @click.self="unlockModalGroup = null">
      <form class="modal" style="max-width:400px" @submit.prevent="unlockWorkspace">
        <div class="modal-h"><h3>Buka Workspace: {{ unlockModalGroup.name }}</h3><button type="button" class="close-x" @click="unlockModalGroup = null">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Password Kelompok PIC</label><input v-model="unlockInput" type="password" autofocus placeholder="Masukkan password kelompok" /></div>
        </div>
        <div class="modal-f">
          <button type="button" class="btn" @click="unlockModalGroup = null">Batal</button>
          <button type="submit" class="btn pri" :disabled="unlocking">{{ unlocking ? 'Memverifikasi...' : 'Buka' }}</button>
        </div>
      </form>
    </div>

    <!-- Ticket Modal -->
    <div v-if="tModal" class="overlay" @click.self="tModal = false">
      <div class="modal"><div class="modal-h"><h3>Input Tiket Kelompok</h3><button class="close-x" @click="tModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Ruangan</label><select v-model="tForm.ruangan"><option v-for="r in wsData.rooms.filter((x: any) => x.status === 'Aktif')" :key="r.id" :value="r.name">{{ r.name }}</option></select></div>
          <div class="f-grid2">
            <div class="fg"><label>Pelapor</label><input v-model="tForm.pelapor" type="text" /></div>
            <div class="fg"><label>Kontak</label><input v-model="tForm.kontak" type="text" /></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label class="req">Jenis Kendala</label><select v-model="tForm.catKey"><option value="">-- Pilih --</option><option v-for="c in auth.refs.kategoriOptions" :key="c.id" :value="`${c.parent}|||${c.sub}`">{{ c.label }}</option></select></div>
            <div class="fg"><label>Prioritas</label><select v-model="tForm.prioritas"><option v-for="p in auth.refs.prioritas" :key="p" :value="p">{{ p }}</option></select></div>
          </div>
          <div class="fg"><label class="req">Deskripsi (min. 10 karakter)</label><textarea v-model="tForm.deskripsi" rows="3"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="tModal = false">Batal</button><button class="btn pri" @click="saveWsTicket">Simpan</button></div>
      </div>
    </div>

    <!-- SIMGOS Modal -->
    <div v-if="sgModal" class="overlay" @click.self="sgModal = false">
      <div class="modal"><div class="modal-h"><h3>Akun SIMGOS</h3><button class="close-x" @click="sgModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="fg"><label class="req">Ruangan</label><select v-model.number="sgForm.roomId"><option v-for="r in wsData.rooms" :key="r.id" :value="r.id">{{ r.name }}</option></select></div>
          <div class="f-grid2">
            <div class="fg"><label>Nama Akun / Label</label><input v-model="sgForm.accountName" type="text" /></div>
            <div class="fg"><label class="req">Username</label><input v-model="sgForm.username" type="text" /></div>
          </div>
          <div class="fg"><label :class="{ req: !sgForm.id }">Password {{ sgForm.id ? '(kosongkan jika tidak diubah)' : '' }}</label><input v-model="sgForm.newPassword" type="password" /></div>
          <div class="fg"><label>Catatan</label><textarea v-model="sgForm.notes" rows="2"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="sgModal = false">Batal</button><button class="btn pri" @click="saveSimgos">Simpan</button></div>
      </div>
    </div>

    <!-- Remote Modal -->
    <div v-if="rmModal" class="overlay" @click.self="rmModal = false">
      <div class="modal"><div class="modal-h"><h3>Remote Akses</h3><button class="close-x" @click="rmModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Ruangan</label><select v-model.number="rmForm.roomId"><option v-for="r in wsData.rooms" :key="r.id" :value="r.id">{{ r.name }}</option></select></div>
            <div class="fg"><label class="req">Jenis</label><select v-model="rmForm.type"><option>AnyDesk</option><option>UltraViewer</option><option>IP</option></select></div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label class="req">ID / Alamat</label><input v-model="rmForm.value" type="text" /></div>
            <div class="fg"><label class="req">Keterangan PC</label><input v-model="rmForm.deviceNote" type="text" /></div>
          </div>
          <div class="fg"><label>Catatan</label><textarea v-model="rmForm.notes" rows="2"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="rmModal = false">Batal</button><button class="btn pri" @click="saveRemote">Simpan</button></div>
      </div>
    </div>

    <!-- Logbook Modal -->
    <div v-if="lbModal" class="overlay" @click.self="lbModal = false">
      <div class="modal"><div class="modal-h"><h3>Logbook Kelompok</h3><button class="close-x" @click="lbModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Tanggal</label><input v-model="lbForm.date" type="date" /></div>
            <div class="fg"><label>Ruangan (opsional)</label><select v-model.number="lbForm.roomId"><option :value="0">Umum</option><option v-for="r in wsData.rooms" :key="r.id" :value="r.id">{{ r.name }}</option></select></div>
          </div>
          <div class="fg"><label class="req">Aktivitas</label><input v-model="lbForm.activity" type="text" /></div>
          <div class="fg"><label>Status</label><select v-model="lbForm.status"><option value="Progress">Berjalan</option><option value="Done">Selesai</option><option value="Problem">Kendala</option></select></div>
          <div class="fg"><label :class="{ req: lbForm.status === 'Problem' }">Catatan</label><textarea v-model="lbForm.notes" rows="2"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="lbModal = false">Batal</button><button class="btn pri" @click="saveWsLogbook">Simpan</button></div>
      </div>
    </div>
  </div>
</template>
