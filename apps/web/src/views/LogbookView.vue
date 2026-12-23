<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { downloadExcel, fileToBase64Payload, rpc } from '../lib/api';
import { addDays, fmtDateId, statusBadgeClass, statusLabelId, todayIso } from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();

const tab = ref<'daily' | 'export'>('daily');
const selDate = ref(auth.today || todayIso());
const data = ref<any>({
  items: [], days: [], files: {}, refs: { prioritas: ['Rendah', 'Sedang', 'Tinggi', 'Urgent'], petugas: [] },
  canCreate: false, canEditItems: false, canDelete: false, canExport: false, isAdmin: false,
});
const dayRencana = ref('');
const dayCatatan = ref('');

// Export range
const expFrom = ref(addDays(todayIso(), -6));
const expTo = ref(todayIso());
const expCombined = ref(true);
const expWithImages = ref(false);

async function loadData(from = '', to = '') {
  try {
    const res = await rpc('tlGetData', auth.token, from || addDays(selDate.value, -30), to || selDate.value);
    data.value = res;
    syncDayText();
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

function syncDayText() {
  const d = data.value.days.find((x: any) => x.tanggal === selDate.value);
  dayRencana.value = d?.rencana || '';
  dayCatatan.value = d?.catatan || '';
}

function shiftDate(delta: number) {
  selDate.value = addDays(selDate.value, delta);
  loadData();
}
function goToday() {
  selDate.value = auth.today || todayIso();
  loadData();
}

const dayItems = computed(() => data.value.items.filter((i: any) => i.tanggal === selDate.value));

async function saveDay() {
  try {
    await rpc('tlSaveDay', auth.token, { tanggal: selDate.value, rencana: dayRencana.value, catatan: dayCatatan.value });
    await loadData();
    ui.toast('Rencana & catatan harian disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Item modal
const itemModal = ref(false);
const iForm = ref({ id: '', tanggal: selDate.value, aktivitas: '', status: 'Progress', prioritas: 'Sedang', pic: '', kendala: '', tindakLanjut: '' });
function openItem(it?: any) {
  iForm.value = it
    ? { id: it.id, tanggal: it.tanggal, aktivitas: it.aktivitas, status: it.status, prioritas: it.prioritas, pic: it.pic, kendala: it.kendala, tindakLanjut: it.tindakLanjut }
    : { id: '', tanggal: selDate.value, aktivitas: '', status: 'Progress', prioritas: 'Sedang', pic: auth.me?.nama || '', kendala: '', tindakLanjut: '' };
  itemModal.value = true;
}
async function saveItem() {
  try {
    await rpc('tlSaveItem', auth.token, iForm.value);
    itemModal.value = false;
    await loadData();
    ui.toast('Aktivitas logbook disimpan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function setStatus(it: any, status: string) {
  try {
    await rpc('tlSetItemStatus', auth.token, it.id, status);
    await loadData();
    ui.toast(`Status diubah ke ${status}.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function deleteItem(id: string) {
  if (!(await ui.confirm('Hapus aktivitas logbook ini beserta lampirannya?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('tlDeleteItem', auth.token, id);
    await loadData();
    ui.toast('Item dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Carry-over
const carryModal = ref(false);
const carryPreviewData = ref<any>(null);
async function openCarry() {
  try {
    carryPreviewData.value = await rpc('tlCarryPreview', auth.token, selDate.value, '');
    carryModal.value = true;
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}
async function doCarry() {
  try {
    const res = await rpc('tlCarryOver', auth.token, selDate.value, '');
    carryModal.value = false;
    await loadData();
    ui.toast(`${res.copied} item berhasil di-carry-over dari ${res.source}.`);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Files modal
const fileModalItem = ref<any | null>(null);
const fileKet = ref('');
const fileUploading = ref(false);
function openFiles(it: any) {
  fileModalItem.value = it;
  fileKet.value = '';
}
async function uploadFiles(e: Event) {
  const inp = e.target as HTMLInputElement;
  const files = Array.from(inp.files || []);
  if (!files.length || !fileModalItem.value) return;
  fileUploading.value = true;
  try {
    const payloads = await Promise.all(files.map(fileToBase64Payload));
    await rpc('tlUploadFiles', auth.token, fileModalItem.value.id, payloads, fileKet.value);
    fileKet.value = '';
    await loadData();
    ui.toast('Lampiran logbook diunggah.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { fileUploading.value = false; inp.value = ''; }
}
async function deleteFile(fid: string) {
  if (!(await ui.confirm('Hapus lampiran ini?', { danger: true, confirmText: 'Hapus' }))) return;
  try {
    await rpc('tlDeleteFile', auth.token, fid);
    await loadData();
    ui.toast('Lampiran dihapus.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

// Exports
function printDaily() {
  const body =
    `<div class="p-sec">Rencana Kerja & Catatan Harian</div>
     <p style="font-size:11px;white-space:pre-wrap"><b>Rencana:</b> ${dayRencana.value || '-'}\n<b>Catatan:</b> ${dayCatatan.value || '-'}</p>
     <div class="p-sec">Daftar Aktivitas (${dayItems.value.length})</div>` +
    buildHtmlTable(
      ['No', 'Aktivitas', 'PIC', 'Prioritas', 'Status', 'Kendala', 'Tindak Lanjut'],
      dayItems.value.map((i: any, idx: number) => [idx + 1, i.aktivitas, i.pic, i.prioritas, i.status, i.kendala || '-', i.tindakLanjut || '-']),
    );
  printWithLetterhead({
    title: `Logbook Harian IT — ${fmtDateId(selDate.value)}`,
    bodyHtml: body,
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

async function exportRangeExcel() {
  try {
    const res = await rpc('tlGetData', auth.token, expFrom.value, expTo.value);
    const items = (res.items || []).filter((i: any) => i.tanggal >= expFrom.value && i.tanggal <= expTo.value);
    const sheets: any[] = [{
      name: 'Logbook',
      title: `Logbook Harian IT (${expFrom.value} s.d. ${expTo.value})`,
      columns: [
        { header: 'Tanggal', key: 'tanggal', width: 12 }, { header: 'Aktivitas', key: 'aktivitas', width: 34 },
        { header: 'PIC', key: 'pic', width: 18 }, { header: 'Prioritas', key: 'prioritas', width: 12 },
        { header: 'Status', key: 'status', width: 12 }, { header: 'Kendala', key: 'kendala', width: 28 },
        { header: 'Tindak Lanjut', key: 'tindakLanjut', width: 28 }, { header: 'Carry Dari', key: 'carryDari', width: 12 },
      ],
      rows: items,
    }];
    if (expCombined.value) {
      const tix = auth.tickets.filter((t) => t.tglLapor >= expFrom.value && t.tglLapor <= expTo.value);
      sheets.push({
        name: 'Tiket IT',
        title: `Tiket IT (${expFrom.value} s.d. ${expTo.value})`,
        columns: [
          { header: 'No Tiket', key: 'noTiket', width: 16 }, { header: 'Tanggal', key: 'tglLapor', width: 12 },
          { header: 'Ruangan', key: 'ruangan', width: 22 }, { header: 'Kendala', key: 'kategori', width: 24 },
          { header: 'Status', key: 'status', width: 12 }, { header: 'Petugas', key: 'petugas', width: 18 },
        ],
        rows: tix as any,
      });
    }
    await downloadExcel(`Logbook-SIMITA-${expFrom.value}_${expTo.value}.xlsx`, sheets);
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

async function exportRangePdf() {
  try {
    const res = await rpc('tlGetData', auth.token, expFrom.value, expTo.value);
    const items = (res.items || []).filter((i: any) => i.tanggal >= expFrom.value && i.tanggal <= expTo.value);
    let html = `<div class="p-sec">Aktivitas Logbook (${items.length})</div>` + buildHtmlTable(
      ['Tanggal', 'Aktivitas', 'PIC', 'Prioritas', 'Status', 'Kendala', 'Tindak Lanjut'],
      items.map((i: any) => [fmtDateId(i.tanggal), i.aktivitas, i.pic, i.prioritas, i.status, i.kendala || '-', i.tindakLanjut || '-']),
    );
    if (expCombined.value) {
      const tix = auth.tickets.filter((t) => t.tglLapor >= expFrom.value && t.tglLapor <= expTo.value);
      html += `<div class="p-sec">Tiket IT Gabungan (${tix.length})</div>` + buildHtmlTable(
        ['No Tiket', 'Tanggal', 'Ruangan', 'Jenis Kendala', 'Status', 'Petugas'],
        tix.map((t) => [t.noTiket, fmtDateId(t.tglLapor), t.ruangan, t.kategori, t.status, t.petugas || '-']),
      );
    }
    if (expWithImages.value) {
      const imgIds: string[] = [];
      for (const it of items) {
        for (const f of res.files?.[it.id] || []) if (String(f.tipe).startsWith('image/')) imgIds.push(f.fileId);
      }
      if (imgIds.length) {
        const thumbs = await rpc('simGetThumbs', auth.token, imgIds);
        const cards = Object.entries(thumbs.thumbs || {}).map(([id, src]) => `<div class="p-col-item"><img src="${src}" /><div class="p-col-meta">${id}</div></div>`);
        if (cards.length) html += `<div class="p-sec">Lampiran Gambar</div><div class="p-collage">${cards.join('')}</div>`;
      }
    }
    printWithLetterhead({
      title: 'Laporan Logbook Harian IT',
      subtitle: `Periode: ${fmtDateId(expFrom.value)} s.d. ${fmtDateId(expTo.value)}${expCombined.value ? ' (Gabungan Tiket IT)' : ''}`,
      landscape: true,
      bodyHtml: html,
      signerName: auth.me?.nama,
      signerRole: auth.me?.role,
    });
  } catch (err) { ui.toast((err as Error).message, 'err'); }
}

onMounted(() => loadData());
</script>

<template>
  <div class="stack">
    <div class="tabs-bar">
      <button class="tab-btn" :class="{ on: tab === 'daily' }" @click="tab = 'daily'">📒 Logbook Harian</button>
      <button class="tab-btn" :class="{ on: tab === 'export' }" @click="tab = 'export'">🖨 Cetak / Export</button>
    </div>

    <template v-if="tab === 'daily'">
      <div class="card" style="padding:12px 16px">
        <div class="row-wrap" style="justify-content:space-between">
          <div class="row-wrap">
            <button class="btn sm" @click="shiftDate(-1)">◀</button>
            <input v-model="selDate" type="date" class="inp" style="width:auto" @change="loadData()" />
            <button class="btn sm" @click="shiftDate(1)">▶</button>
            <button class="btn sm" @click="goToday">Hari Ini</button>
          </div>
          <div class="row-wrap">
            <button v-if="data.canCreate" class="btn sm" @click="openCarry">↪ Carry-over</button>
            <button class="btn pdf sm" @click="printDaily">🖨 Cetak Harian</button>
            <button v-if="data.canCreate" class="btn pri sm" @click="openItem()">+ Tambah Aktivitas</button>
          </div>
        </div>
      </div>

      <div class="card stack">
        <div class="card-h" style="margin:0"><h3>Rencana Kerja & Catatan Harian ({{ fmtDateId(selDate) }})</h3><button v-if="data.canEditItems || auth.isAdmin" class="btn ok sm" @click="saveDay">💾 Simpan Catatan Hari</button></div>
        <div class="f-grid2">
          <div class="fg"><label>Rencana Kerja</label><textarea v-model="dayRencana" rows="3" placeholder="Target pekerjaan hari ini..."></textarea></div>
          <div class="fg"><label>Catatan Harian</label><textarea v-model="dayCatatan" rows="3" placeholder="Ringkasan atau catatan koordinasi..."></textarea></div>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>Aktivitas ({{ dayItems.length }})</h3></div>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>#</th><th>Aktivitas</th><th>PIC</th><th>Prioritas</th><th>Status</th><th>Kendala & Tindak Lanjut</th><th>Lampiran</th><th>Aksi</th></tr></thead>
            <tbody>
              <tr v-if="!dayItems.length"><td colspan="8" class="empty">Belum ada aktivitas pada {{ fmtDateId(selDate) }}.</td></tr>
              <tr v-for="(it, idx) in dayItems" :key="it.id">
                <td>{{ idx + 1 }}</td>
                <td><b>{{ it.aktivitas }}</b><div v-if="it.carryDari" class="muted" style="font-size:10.5px">↪ Carry dari {{ fmtDateId(it.carryDari) }}</div></td>
                <td>{{ it.pic }}</td>
                <td><span class="badge b-prog">{{ it.prioritas }}</span></td>
                <td><span class="badge" :class="statusBadgeClass(it.status)">{{ statusLabelId(it.status) }}</span></td>
                <td style="max-width:260px;font-size:11.5px">
                  <div v-if="it.kendala"><b>Kendala:</b> {{ it.kendala }}</div>
                  <div v-if="it.tindakLanjut"><b>Tindak lanjut:</b> {{ it.tindakLanjut }}</div>
                  <span v-if="!it.kendala && !it.tindakLanjut" class="muted">-</span>
                </td>
                <td><button class="btn sm" @click="openFiles(it)">📎 {{ (data.files[it.id] || []).length }}</button></td>
                <td class="nowrap">
                  <div class="row-wrap" style="gap:4px">
                    <button v-if="it.status !== 'Done'" class="btn ok sm" title="Tandai Done" @click="setStatus(it, 'Done')">✓</button>
                    <button class="btn sm" @click="openItem(it)">Ubah</button>
                    <button class="btn danger sm" @click="deleteItem(it.id)">×</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <!-- Tab Cetak / Export -->
    <div v-if="tab === 'export'" class="card stack">
      <div class="card-h" style="margin:0"><h3>Cetak / Export Logbook Rentang Tanggal</h3></div>
      <div class="f-row">
        <div class="fg"><label>Dari Tanggal</label><input v-model="expFrom" type="date" /></div>
        <div class="fg"><label>Sampai Tanggal</label><input v-model="expTo" type="date" /></div>
        <label class="row-wrap" style="font-size:12.5px;padding-bottom:6px"><input v-model="expCombined" type="checkbox" /> Gabungkan dengan Tiket IT</label>
        <label class="row-wrap" style="font-size:12.5px;padding-bottom:6px"><input v-model="expWithImages" type="checkbox" /> Sertakan lampiran gambar</label>
      </div>
      <div class="row-wrap">
        <button class="btn xl" @click="exportRangeExcel">📗 Export Excel</button>
        <button class="btn pdf" @click="exportRangePdf">📕 Export / Cetak PDF</button>
      </div>
    </div>

    <!-- Modal Aktivitas -->
    <div v-if="itemModal" class="overlay" @click.self="itemModal = false">
      <div class="modal"><div class="modal-h"><h3>{{ iForm.id ? 'Ubah Aktivitas' : 'Tambah Aktivitas' }}</h3><button class="close-x" @click="itemModal = false">×</button></div>
        <div class="modal-b stack">
          <div class="f-grid3">
            <div class="fg"><label class="req">Tanggal</label><input v-model="iForm.tanggal" type="date" /></div>
            <div class="fg"><label>Prioritas</label><select v-model="iForm.prioritas"><option v-for="p in data.refs.prioritas" :key="p" :value="p">{{ p }}</option></select></div>
            <div class="fg"><label class="req">Status</label><select v-model="iForm.status"><option value="Progress">Berjalan</option><option value="Done">Selesai</option><option value="Problem">Kendala</option></select></div>
          </div>
          <div class="fg"><label class="req">Aktivitas</label><input v-model="iForm.aktivitas" type="text" maxlength="220" /></div>
          <div class="fg"><label>PIC</label><input v-model="iForm.pic" type="text" list="lb-pic-list" /><datalist id="lb-pic-list"><option v-for="p in data.refs.petugas" :key="p" :value="p" /></datalist></div>
          <div class="fg"><label :class="{ req: iForm.status === 'Problem' }">Catatan Kendala</label><textarea v-model="iForm.kendala" rows="2" placeholder="Wajib diisi jika status Problem"></textarea></div>
          <div class="fg"><label :class="{ req: iForm.status === 'Problem' }">Tindak Lanjut</label><textarea v-model="iForm.tindakLanjut" rows="2" placeholder="Wajib diisi jika status Problem"></textarea></div>
        </div>
        <div class="modal-f"><button class="btn" @click="itemModal = false">Batal</button><button class="btn pri" @click="saveItem">Simpan</button></div>
      </div>
    </div>

    <!-- Modal Carry-over -->
    <div v-if="carryModal && carryPreviewData" class="overlay" @click.self="carryModal = false">
      <div class="modal" style="max-width:480px"><div class="modal-h"><h3>↪ Carry-over ke {{ fmtDateId(selDate) }}</h3><button class="close-x" @click="carryModal = false">×</button></div>
        <div class="modal-b stack">
          <div v-if="!carryPreviewData.ok" class="alert warn">{{ carryPreviewData.message }}</div>
          <template v-else>
            <div class="alert info">Ditemukan <b>{{ carryPreviewData.items.length }}</b> item belum Done dari tanggal <b>{{ fmtDateId(carryPreviewData.source) }}</b>.</div>
            <ul style="margin:0;padding-left:18px;font-size:12.5px">
              <li v-for="(c, i) in carryPreviewData.items" :key="i">{{ c.aktivitas }} <span class="badge" :class="statusBadgeClass(c.status)">{{ c.status }}</span></li>
            </ul>
          </template>
        </div>
        <div class="modal-f">
          <button class="btn" @click="carryModal = false">Tutup</button>
          <button v-if="carryPreviewData.ok" class="btn pri" @click="doCarry">Salin Sekarang</button>
        </div>
      </div>
    </div>

    <!-- Modal Files -->
    <div v-if="fileModalItem" class="overlay" @click.self="fileModalItem = null">
      <div class="modal"><div class="modal-h"><h3>📎 Lampiran: {{ fileModalItem.aktivitas }}</h3><button class="close-x" @click="fileModalItem = null">×</button></div>
        <div class="modal-b stack">
          <div class="f-row">
            <div class="fg grow"><label>Keterangan</label><input v-model="fileKet" type="text" placeholder="Keterangan lampiran" /></div>
            <label class="btn pri sm" style="cursor:pointer">{{ fileUploading ? 'Mengunggah...' : '📤 Unggah File' }}<input type="file" multiple style="display:none" @change="uploadFiles" /></label>
          </div>
          <div v-if="!(data.files[fileModalItem.id] || []).length" class="empty">Belum ada lampiran.</div>
          <div v-for="f in data.files[fileModalItem.id] || []" :key="f.id" class="card" style="padding:9px;display:flex;justify-content:space-between;align-items:center;gap:8px">
            <div style="min-width:0">
              <div style="font-weight:600;font-size:12.5px">{{ f.nama }}</div>
              <div class="muted" style="font-size:11px">{{ f.kb }} KB · {{ f.oleh }} · {{ f.keterangan || '-' }}</div>
            </div>
            <div class="row-wrap">
              <a :href="f.url" target="_blank" class="btn sm">Buka</a>
              <button class="btn danger sm" @click="deleteFile(f.id)">×</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
