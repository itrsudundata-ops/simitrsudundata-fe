<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { addDays, fmtDateId, priorityBadgeClass, statusBadgeClass, statusLabelId, todayIso } from '../lib/format';

const auth = useAuthStore();
const ui = useUiStore();

const tab = ref<'watch' | 'shift' | 'policy' | 'history'>('watch');
const loading = ref(false);
const checking = ref(false);
const rangeFrom = ref(todayIso());
const rangeTo = ref(addDays(todayIso(), 6));
const data = ref<any>({
  isAdmin: false,
  today: todayIso(),
  onDutyNow: [],
  headChatId: '',
  policies: [],
  shifts: [],
  watchlist: [],
  escalations: [],
  staffUsers: [],
});

async function load() {
  loading.value = true;
  try {
    data.value = await rpc('opsGetSlaShiftData', rangeFrom.value, rangeTo.value);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    loading.value = false;
  }
}

async function runEscalationCheck() {
  checking.value = true;
  try {
    const res = await rpc('opsRunSlaCheck');
    await load();
    ui.toast(`Pemindaian SLA selesai: ${res.scanned} tiket aktif diperiksa, ${res.created} eskalasi baru.`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    checking.value = false;
  }
}

// Shift modal
const shiftModal = ref(false);
const shiftPresets: Record<string, { start: string; end: string }> = {
  Pagi: { start: '07:30', end: '14:00' },
  Sore: { start: '14:00', end: '21:00' },
  Malam: { start: '21:00', end: '07:30' },
  'On-Call': { start: '00:00', end: '23:59' },
};
const sForm = ref({
  id: '',
  shift_date: todayIso(),
  shift_type: 'Pagi',
  start_time: '07:30',
  end_time: '14:00',
  user_id: '',
  area: 'Umum / Semua Ruangan',
  notes: '',
});

function openShift(sh?: any) {
  if (sh) {
    sForm.value = { ...sh };
  } else {
    sForm.value = {
      id: '',
      shift_date: todayIso(),
      shift_type: 'Pagi',
      start_time: '07:30',
      end_time: '14:00',
      user_id: data.value.staffUsers?.[0]?.id || '',
      area: 'Umum / Semua Ruangan',
      notes: '',
    };
  }
  shiftModal.value = true;
}

function applyPreset() {
  const p = shiftPresets[sForm.value.shift_type];
  if (p) {
    sForm.value.start_time = p.start;
    sForm.value.end_time = p.end;
  }
}

async function saveShift() {
  try {
    await rpc('opsSaveShift', sForm.value);
    shiftModal.value = false;
    await load();
    ui.toast('Jadwal shift petugas disimpan.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function deleteShift(id: string) {
  if (!(await ui.confirm('Hapus jadwal shift ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('opsDeleteShift', id);
    await load();
    ui.toast('Jadwal shift dihapus.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function savePolicy(p: any) {
  try {
    await rpc('opsSaveSlaPolicy', p);
    await load();
    ui.toast(`Kebijakan SLA ${p.priority} disimpan.`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function saveHeadChat() {
  try {
    await rpc('opsSaveSlaPolicy', { headChatId: data.value.headChatId });
    ui.toast('Chat ID Eskalasi Kepala Instalasi disimpan.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

const slaBadge = (st: string) =>
  st === 'breach' ? 'b-urg' : st === 'escalate' ? 'b-pend' : st === 'warn' ? 'b-prog' : 'b-done';
const slaLabel = (st: string) =>
  st === 'breach' ? 'Lewat SLA' : st === 'escalate' ? 'Eskalasi' : st === 'warn' ? 'Peringatan' : 'Aman';

onMounted(load);
</script>

<template>
  <div class="stack">
    <div class="card" style="padding:12px 16px">
      <div class="row-wrap" style="justify-content:space-between">
        <div>
          <div class="muted" style="font-size:11.5px;font-weight:700">PETUGAS SHIFT / ON-CALL AKTIF SAAT INI</div>
          <div v-if="data.onDutyNow?.length" class="row-wrap" style="margin-top:4px;gap:6px">
            <span v-for="n in data.onDutyNow" :key="n" class="badge b-done">👤 {{ n }}</span>
          </div>
          <div v-else class="muted" style="font-size:12.5px;margin-top:3px">Belum ada petugas terjadwal pada jam ini — tambahkan di tab <b>Jadwal Shift</b>.</div>
        </div>
        <div class="row-wrap">
          <button v-if="auth.isAdmin" class="btn warn sm" :disabled="checking" @click="runEscalationCheck">
            {{ checking ? 'Memindai...' : '⏰ Cek Eskalasi Sekarang' }}
          </button>
          <button class="btn sm" :disabled="loading" @click="load">🔄 Segarkan</button>
        </div>
      </div>
    </div>

    <div class="tabs-bar">
      <button class="tab-btn" :class="{ on: tab === 'watch' }" @click="tab = 'watch'">⏱ Monitor SLA ({{ data.watchlist.length }})</button>
      <button class="tab-btn" :class="{ on: tab === 'shift' }" @click="tab = 'shift'">🗓 Jadwal Shift & On-Call ({{ data.shifts.length }})</button>
      <button v-if="auth.isAdmin" class="tab-btn" :class="{ on: tab === 'policy' }" @click="tab = 'policy'">⚙️ Kebijakan SLA</button>
      <button class="tab-btn" :class="{ on: tab === 'history' }" @click="tab = 'history'">🚨 Riwayat Eskalasi ({{ data.escalations.length }})</button>
    </div>

    <!-- TAB WATCHLIST SLA -->
    <div v-if="tab === 'watch'" class="card">
      <div class="card-h"><h3>Tiket Aktif & Status SLA Real-time</h3><small>Cron eskalasi otomatis berjalan tiap 15 menit.</small></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead>
            <tr><th>No Tiket</th><th>Ruangan</th><th>Prioritas</th><th>Status</th><th>Mode</th><th class="text-right">Umur (Jam)</th><th class="text-right">Batas SLA</th><th>Kondisi</th></tr>
          </thead>
          <tbody>
            <tr v-if="!data.watchlist.length"><td colspan="8" class="empty">Tidak ada tiket aktif saat ini.</td></tr>
            <tr v-for="w in data.watchlist" :key="w.noTiket">
              <td class="mono"><b>{{ w.noTiket }}</b><div class="muted" style="font-size:10.5px">{{ fmtDateId(w.tglLapor) }} {{ w.jamLapor }}</div></td>
              <td><b>{{ w.ruangan }}</b><div v-if="w.picGroupName" class="muted" style="font-size:10.5px">PIC: {{ w.picGroupName }}</div></td>
              <td><span class="badge" :class="priorityBadgeClass(w.prioritas)">{{ w.prioritas }}</span></td>
              <td><span class="badge" :class="statusBadgeClass(w.status)">{{ statusLabelId(w.status) }}</span></td>
              <td><span class="badge b-gray">{{ w.shiftMode === '24h' ? '24 Jam' : 'Jam Kantor' }}</span></td>
              <td class="text-right"><b>{{ w.elapsedHours }} j</b></td>
              <td class="text-right muted">{{ w.responseHours }} / {{ w.escalateHours }} / {{ w.resolutionHours }} j</td>
              <td><span class="badge" :class="slaBadge(w.slaState)">{{ slaLabel(w.slaState) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB JADWAL SHIFT -->
    <div v-if="tab === 'shift'" class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Jadwal Shift & On-Call Petugas SIMRS</h3>
        <div class="row-wrap">
          <input v-model="rangeFrom" type="date" class="inp" style="width:auto" @change="load" />
          <span>s.d.</span>
          <input v-model="rangeTo" type="date" class="inp" style="width:auto" @change="load" />
          <button v-if="auth.isAdmin || auth.can('tickets.edit')" class="btn pri sm" @click="openShift()">+ Tambah Shift</button>
        </div>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Tanggal</th><th>Shift</th><th>Jam</th><th>Petugas</th><th>Area / Ruangan</th><th>Catatan</th><th>Aksi</th></tr></thead>
          <tbody>
            <tr v-if="!data.shifts.length"><td colspan="7" class="empty">Belum ada jadwal shift pada rentang tanggal ini.</td></tr>
            <tr v-for="sh in data.shifts" :key="sh.id">
              <td class="nowrap"><b>{{ fmtDateId(sh.shift_date) }}</b></td>
              <td><span class="badge" :class="sh.shift_type === 'On-Call' ? 'b-urg' : 'b-info'">{{ sh.shift_type }}</span></td>
              <td class="mono nowrap">{{ sh.start_time }}–{{ sh.end_time }}</td>
              <td><b>{{ sh.user_name }}</b></td>
              <td>{{ sh.area }}</td>
              <td>{{ sh.notes || '-' }}</td>
              <td class="nowrap">
                <template v-if="auth.isAdmin || auth.can('tickets.edit')">
                  <button class="btn sm" @click="openShift(sh)">Ubah</button>
                  <button class="btn danger sm" style="margin-left:4px" @click="deleteShift(sh.id)">Hapus</button>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB KEBIJAKAN SLA (ADMIN) -->
    <div v-if="tab === 'policy' && auth.isAdmin" class="stack">
      <div class="card stack">
        <div class="card-h" style="margin:0"><h3>Aturan SLA & Ambang Eskalasi Berjenjang</h3></div>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>Prioritas</th><th>Mode Hitung</th><th>Level 1: Respon (jam)</th><th>Level 2: Eskalasi (jam)</th><th>Level 3: Resolusi (jam)</th><th>Simpan</th></tr></thead>
            <tbody>
              <tr v-for="p in data.policies" :key="p.id">
                <td><span class="badge" :class="priorityBadgeClass(p.priority)">{{ p.priority }}</span></td>
                <td>
                  <select v-model="p.shift_mode" class="inp" style="width:auto">
                    <option value="24h">24 Jam (IGD/ICU/IBS)</option>
                    <option value="office">Jam Kantor (Sen–Jum)</option>
                  </select>
                </td>
                <td><input v-model.number="p.response_hours" type="number" step="0.5" min="0.5" class="inp" style="width:90px" /></td>
                <td><input v-model.number="p.escalate_hours" type="number" step="0.5" min="0.5" class="inp" style="width:90px" /></td>
                <td><input v-model.number="p.resolution_hours" type="number" step="0.5" min="1" class="inp" style="width:90px" /></td>
                <td><button class="btn pri sm" @click="savePolicy(p)">Simpan</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>Telegram Eskalasi Kepala Instalasi (Level 2 & 3)</h3></div>
        <div class="row-wrap">
          <input v-model="data.headChatId" type="text" class="inp mono" style="max-width:340px" placeholder="Chat ID Kepala Instalasi (opsional)" />
          <button class="btn pri sm" @click="saveHeadChat">Simpan Chat ID</button>
        </div>
      </div>
    </div>

    <!-- TAB RIWAYAT ESKALASI -->
    <div v-if="tab === 'history'" class="card">
      <div class="card-h"><h3>Riwayat Eskalasi SLA Otomatis</h3></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Waktu</th><th>No Tiket</th><th>Level</th><th>Prioritas</th><th>Umur / Batas</th><th>Pesan Eskalasi</th></tr></thead>
          <tbody>
            <tr v-if="!data.escalations.length"><td colspan="6" class="empty">Belum ada tiket yang tereskalasi.</td></tr>
            <tr v-for="e in data.escalations" :key="e.id">
              <td class="nowrap">{{ e.created_at }}</td>
              <td class="mono"><b>{{ e.ticket_no }}</b></td>
              <td><span class="badge" :class="e.level >= 3 ? 'b-urg' : e.level === 2 ? 'b-pend' : 'b-prog'">Level {{ e.level }}</span></td>
              <td>{{ e.priority }}</td>
              <td class="nowrap">{{ e.hours_elapsed }} / {{ e.threshold_hours }} j</td>
              <td style="font-size:12px">{{ e.message }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal Shift -->
    <div v-if="shiftModal" class="overlay" @click.self="shiftModal = false">
      <div class="modal" style="max-width:480px">
        <div class="modal-h"><h3>{{ sForm.id ? 'Ubah Jadwal Shift' : 'Tambah Jadwal Shift' }}</h3><button class="close-x" @click="shiftModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid2">
            <div class="fg"><label class="req">Tanggal</label><input v-model="sForm.shift_date" type="date" /></div>
            <div class="fg">
              <label>Jenis Shift</label>
              <select v-model="sForm.shift_type" @change="applyPreset">
                <option>Pagi</option><option>Sore</option><option>Malam</option><option>On-Call</option>
              </select>
            </div>
          </div>
          <div class="f-grid2">
            <div class="fg"><label>Jam Mulai</label><input v-model="sForm.start_time" type="time" /></div>
            <div class="fg"><label>Jam Selesai</label><input v-model="sForm.end_time" type="time" /></div>
          </div>
          <div class="fg">
            <label class="req">Petugas</label>
            <select v-model="sForm.user_id">
              <option v-for="u in data.staffUsers" :key="u.id" :value="u.id">{{ u.nama }} ({{ u.role }})</option>
            </select>
          </div>
          <div class="fg"><label>Area / Gedung</label><input v-model="sForm.area" type="text" placeholder="Misal: IGD / ICU / Rawat Jalan" /></div>
          <div class="fg"><label>Catatan</label><input v-model="sForm.notes" type="text" placeholder="Opsional (mis: no. HP on-call)" /></div>
        </div>
        <div class="modal-f">
          <button class="btn" @click="shiftModal = false">Batal</button>
          <button class="btn pri" @click="saveShift">Simpan Shift</button>
        </div>
      </div>
    </div>
  </div>
</template>
