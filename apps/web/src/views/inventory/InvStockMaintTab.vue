<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useUiStore } from '../../stores/ui';
import { rpc } from '../../lib/api';
import { fmtDateId, fmtRupiah, statusBadgeClass, statusLabelId, todayIso } from '../../lib/format';
import SignaturePadModal from '../../components/SignaturePadModal.vue';

const props = defineProps<{ mode: 'stock' | 'maintenance' }>();
const sigTarget = ref<{ entityId: string; title: string; subtitle: string; bodyHtml: string } | null>(null);
const auth = useAuthStore();
const ui = useUiStore();
const busy = ref(false);
const canEdit = computed(() => auth.isAdmin || auth.me?.inventoryRole === 'technician');

// STOCK
const stock = ref<any>({ items: [], vendors: [], locations: [], low_stock_count: 0 });
const stockCard = ref<any | null>(null);
const itemModal = ref(false);
const iForm = ref<any>({ id: '', item_code: '', name: '', category: 'Sparepart', unit: 'pcs', minimum_stock: 0, notes: '', is_active: true });
const moveModal = ref<'receipt' | 'issue' | null>(null);
const mForm = ref<any>({ item_id: '', movement_date: todayIso(), quantity: 1, unit_price: 0, reference_no: '', vendor_name: '', condition_status: 'Baik', room_name: '', purpose: '', notes: '' });

async function loadStock() {
  try { stock.value = await rpc('inventoryGetStockData', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
function openStockItem(it?: any) {
  iForm.value = it ? { ...it, is_active: Boolean(it.is_active) } : { id: '', item_code: '', name: '', category: 'Sparepart', unit: 'pcs', minimum_stock: 0, notes: '', is_active: true };
  itemModal.value = true;
}
async function saveStockItem() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveStockItem', auth.token, iForm.value); itemModal.value = false; await loadStock(); ui.toast('Master barang disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
function openMove(type: 'receipt' | 'issue', item: any) {
  mForm.value = {
    item_id: item.id, movement_date: todayIso(), quantity: 1, unit_price: 0,
    reference_no: '', vendor_name: stock.value.vendors?.[0]?.name || '',
    condition_status: 'Baik', room_name: stock.value.locations?.[0]?.name || '', purpose: '', notes: '',
  };
  moveModal.value = type;
}
async function saveMove() {
  if (!moveModal.value || busy.value) return;
  busy.value = true;
  try {
    await rpc(moveModal.value === 'receipt' ? 'inventoryReceiveStock' : 'inventoryIssueStock', auth.token, mForm.value);
    moveModal.value = null;
    await loadStock();
    ui.toast('Transaksi stok berhasil dicatat.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function openCard(id: string) {
  try { stockCard.value = await rpc('inventoryGetStockCard', auth.token, id); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}

// MAINTENANCE
const maint = ref<any>({ schedules: [], records: [], external_services: [], frequent_assets: [], tickets: [], assets: [], technicians: [], vendors: [], stock_items: [] });
const pmModal = ref(false);
const pmForm = ref<any>({ id: '', asset_id: '', frequency: 'monthly', next_due_date: todayIso(), checklist_template: '', technician_id: '', notes: '', is_active: true });
const compModal = ref(false);
const cForm = ref<any>({ maintenance_type: 'preventive', schedule_id: '', asset_id: '', maintenance_date: todayIso(), ticket_no: '', diagnosis: '', action_taken: '', checklist_result: '', technician_id: '', duration_minutes: 30, cost: 0, parts: [] as Array<{ item_id: string; quantity: number }> });
const extModal = ref(false);
const eForm = ref<any>({ asset_id: '', vendor_name: '', ticket_no: '', sent_date: todayIso(), estimated_return_date: '', estimated_cost: 0, diagnosis: '', notes: '' });
const retModal = ref<any | null>(null);
const retForm = ref({ returned_date: todayIso(), actual_cost: 0, action_taken: '', notes: '' });

async function loadMaint() {
  try { maint.value = await rpc('inventoryGetMaintenanceData', auth.token); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
}
function openPm(s?: any) {
  pmForm.value = s ? { ...s, is_active: Boolean(s.is_active) } : { id: '', asset_id: maint.value.assets?.[0]?.id || '', frequency: 'monthly', next_due_date: todayIso(), checklist_template: '', technician_id: maint.value.technicians?.[0]?.id || '', notes: '', is_active: true };
  pmModal.value = true;
}
async function savePm() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventorySaveMaintenanceSchedule', auth.token, pmForm.value); pmModal.value = false; await loadMaint(); ui.toast('Jadwal PM disimpan.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
function openComplete(type: 'preventive' | 'corrective', sch?: any) {
  cForm.value = {
    maintenance_type: type, schedule_id: sch?.id || '', asset_id: sch?.asset_id || maint.value.assets?.[0]?.id || '',
    maintenance_date: todayIso(), ticket_no: '', diagnosis: '', action_taken: '', checklist_result: sch?.checklist_template || '',
    technician_id: sch?.technician_id || maint.value.technicians?.[0]?.id || '', duration_minutes: 30, cost: 0, parts: [],
  };
  compModal.value = true;
}
async function saveComplete() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventoryCompleteMaintenance', auth.token, cForm.value); compModal.value = false; await loadMaint(); ui.toast('Realisasi maintenance dicatat & stok dipotong.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function saveExt() {
  if (busy.value) return; busy.value = true;
  try { await rpc('inventoryCreateExternalService', auth.token, eForm.value); extModal.value = false; await loadMaint(); ui.toast('Servis vendor dicatat.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}
async function saveReturn() {
  if (!retModal.value || busy.value) return;
  busy.value = true;
  try { await rpc('inventoryReturnExternalService', auth.token, { id: retModal.value.id, ...retForm.value }); retModal.value = null; await loadMaint(); ui.toast('Pengembalian vendor dicatat.'); }
  catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { busy.value = false; }
}

watch(() => props.mode, (m) => { if (m === 'stock') loadStock(); else loadMaint(); });
onMounted(() => { if (props.mode === 'stock') loadStock(); else loadMaint(); });
</script>

<template>
  <!-- TAB 4: BARANG & STOK -->
  <div v-if="mode === 'stock'" class="stack">
    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Total Item Barang</div><div class="kv">{{ stock.items.length }}</div></div>
      <div class="kpi k-bad"><div class="kl">Stok Minimum</div><div class="kv">{{ stock.low_stock_count }}</div></div>
    </div>
    <div class="card stack">
      <div class="card-h" style="margin:0">
        <h3>Master Barang & Saldo Stok</h3>
        <button v-if="canEdit" class="btn pri sm" @click="openStockItem()">+ Tambah Barang</button>
      </div>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>Kode</th><th>Nama Barang</th><th>Kategori</th><th class="text-right">Stok</th><th class="text-right">Min</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>
          <tr v-if="!stock.items.length"><td colspan="7" class="empty">Belum ada barang di stok.</td></tr>
          <tr v-for="it in stock.items" :key="it.id">
            <td class="mono"><b>{{ it.item_code }}</b></td><td>{{ it.name }}</td><td>{{ it.category }}</td>
            <td class="text-right"><b :style="{ color: Number(it.current_stock) <= Number(it.minimum_stock) && Number(it.minimum_stock) > 0 ? 'var(--urgent)' : 'inherit' }">{{ it.current_stock }} {{ it.unit }}</b></td>
            <td class="text-right">{{ it.minimum_stock }}</td>
            <td><span class="badge" :class="it.is_active ? 'b-done' : 'b-bad'">{{ it.is_active ? 'Aktif' : 'Nonaktif' }}</span></td>
            <td class="nowrap">
              <div class="row-wrap" style="gap:4px">
                <button v-if="canEdit && it.is_active" class="btn ok sm" @click="openMove('receipt', it)">+ Masuk</button>
                <button v-if="canEdit && it.is_active" class="btn warn sm" @click="openMove('issue', it)">- Keluar</button>
                <button class="btn sm" @click="openCard(it.id)">Kartu</button>
                <button v-if="canEdit" class="btn sm" @click="openStockItem(it)">Ubah</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <div v-if="itemModal" class="overlay" @click.self="itemModal = false"><div class="modal"><div class="modal-h"><h3>Master Barang</h3><button class="close-x" @click="itemModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label>Kode (opsional)</label><input v-model="iForm.item_code" type="text" /></div><div class="fg"><label class="req">Nama Barang</label><input v-model="iForm.name" type="text" /></div></div>
        <div class="f-grid3"><div class="fg"><label class="req">Kategori</label><input v-model="iForm.category" type="text" /></div><div class="fg"><label class="req">Satuan</label><input v-model="iForm.unit" type="text" /></div><div class="fg"><label>Stok Minimum</label><input v-model="iForm.minimum_stock" type="number" step="0.001" /></div></div>
        <div class="fg"><label>Catatan</label><textarea v-model="iForm.notes" rows="2"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="itemModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveStockItem">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>

    <div v-if="moveModal" class="overlay" @click.self="moveModal = null"><div class="modal"><div class="modal-h"><h3>{{ moveModal === 'receipt' ? 'Penerimaan Barang (BAST)' : 'Pengeluaran Barang' }}</h3><button class="close-x" @click="moveModal = null">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">Tanggal</label><input v-model="mForm.movement_date" type="date" /></div><div class="fg"><label class="req">Jumlah</label><input v-model="mForm.quantity" type="number" step="0.001" /></div></div>
        <template v-if="moveModal === 'receipt'">
          <div class="f-grid2"><div class="fg"><label class="req">No BAST</label><input v-model="mForm.reference_no" type="text" /></div><div class="fg"><label class="req">Vendor</label><select v-model="mForm.vendor_name"><option v-for="v in stock.vendors" :key="v.name" :value="v.name">{{ v.name }}</option></select></div></div>
          <div class="f-grid2"><div class="fg"><label>Kondisi</label><select v-model="mForm.condition_status"><option>Baik</option><option>Rusak Ringan</option><option>Rusak Berat</option></select></div><div class="fg"><label>Harga Satuan</label><input v-model="mForm.unit_price" type="number" /></div></div>
        </template>
        <template v-else>
          <div class="fg"><label class="req">Ruangan / Unit Tujuan</label><select v-model="mForm.room_name"><option v-for="l in stock.locations" :key="l.id" :value="l.name">{{ l.name }}</option></select></div>
          <div class="fg"><label class="req">Keperluan</label><input v-model="mForm.purpose" type="text" /></div>
        </template>
        <div class="fg"><label>Catatan</label><textarea v-model="mForm.notes" rows="2"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="moveModal = null">Batal</button><button class="btn pri" :disabled="busy" @click="saveMove">{{ busy ? 'Menyimpan...' : 'Simpan Transaksi' }}</button></div></div></div>

    <div v-if="stockCard" class="overlay" @click.self="stockCard = null"><div class="modal lg"><div class="modal-h"><h3>Kartu Stok: {{ stockCard.item.item_code }} — {{ stockCard.item.name }}</h3><button class="close-x" @click="stockCard = null">×</button></div>
      <div class="modal-b"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tanggal</th><th>Jenis</th><th class="text-right">Jumlah</th><th class="text-right">Saldo</th><th>Ref / Tujuan</th><th>Oleh</th></tr></thead>
        <tbody><tr v-for="m in stockCard.movements" :key="m.id"><td class="nowrap">{{ fmtDateId(m.movement_date) }}</td><td><span class="badge" :class="m.movement_type === 'receipt' ? 'b-done' : 'b-warn'">{{ statusLabelId(m.movement_type) }}</span></td><td class="text-right">{{ m.quantity }} {{ m.unit }}</td><td class="text-right"><b>{{ m.stock_balance_after }}</b></td><td>{{ m.reference_no || m.room_name }} · {{ m.purpose || m.vendor_name }}</td><td class="nowrap">{{ m.created_by }} <button class="btn sm" style="margin-left:4px" @click="sigTarget = { entityId: m.id, title: `BAST Stok — ${m.reference_no || m.id}`, subtitle: `${m.item_code} ${m.item_name} · ${fmtDateId(m.movement_date)}`, bodyHtml: `<p><b>Jenis:</b> ${statusLabelId(m.movement_type)}<br><b>Barang:</b> ${m.item_code} — ${m.item_name}<br><b>Jumlah:</b> ${m.quantity} ${m.unit}<br><b>Referensi/Tujuan:</b> ${m.reference_no || m.room_name} (${m.purpose || m.vendor_name})</p>` }">✍️ TTD</button></td></tr></tbody>
      </table></div></div></div></div>
    <SignaturePadModal
      v-if="sigTarget"
      entity-type="stock_bast"
      :entity-id="sigTarget.entityId"
      :doc-title="sigTarget.title"
      :doc-subtitle="sigTarget.subtitle"
      :doc-body-html="sigTarget.bodyHtml"
      @close="sigTarget = null"
    />
  </div>

  <!-- TAB 5: MAINTENANCE -->
  <div v-else class="stack">
    <div class="row-wrap" style="justify-content:flex-end">
      <button v-if="canEdit" class="btn sm" @click="openPm()">+ Jadwal Preventive</button>
      <button v-if="canEdit" class="btn pri sm" @click="openComplete('corrective')">+ Realisasi Corrective</button>
      <button v-if="canEdit" class="btn warn sm" @click="eForm = { asset_id: maint.assets?.[0]?.id || '', vendor_name: maint.vendors?.[0]?.name || '', ticket_no: '', sent_date: todayIso(), estimated_return_date: '', estimated_cost: 0, diagnosis: '', notes: '' }; extModal = true">+ Kirim Servis Vendor</button>
    </div>

    <div class="card">
      <div class="card-h"><h3>Tiket Kerusakan Terbuka ({{ maint.tickets.length }})</h3></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>No Tiket</th><th>Aset</th><th>Ruangan</th><th>Prioritas</th><th>Status</th><th>Deskripsi</th></tr></thead>
        <tbody><tr v-if="!maint.tickets.length"><td colspan="6" class="empty">Tidak ada tiket kerusakan terbuka.</td></tr>
          <tr v-for="t in maint.tickets" :key="t.no_tiket"><td class="mono"><b>{{ t.no_tiket }}</b></td><td>{{ t.asset_code }} · {{ t.asset_name }}</td><td>{{ t.room_name }}</td><td><span class="badge b-warn">{{ statusLabelId(t.prioritas) }}</span></td><td><span class="badge b-open">{{ statusLabelId(t.status) }}</span></td><td>{{ t.deskripsi }}</td></tr>
        </tbody>
      </table></div>
    </div>

    <div class="card">
      <div class="card-h"><h3>Jadwal Preventive Maintenance ({{ maint.schedules.length }})</h3></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Aset</th><th>Frekuensi</th><th>Jatuh Tempo</th><th>Teknisi</th><th>Checklist</th><th>Aksi</th></tr></thead>
        <tbody><tr v-if="!maint.schedules.length"><td colspan="6" class="empty">Belum ada jadwal PM.</td></tr>
          <tr v-for="s in maint.schedules" :key="s.id"><td><b>{{ s.asset_code }}</b> · {{ s.room_name }}</td><td>{{ statusLabelId(s.frequency) }}</td><td>{{ fmtDateId(s.next_due_date) }}</td><td>{{ s.technician_name }}</td><td>{{ s.checklist_template }}</td>
            <td class="nowrap"><button v-if="canEdit && s.is_active" class="btn ok sm" @click="openComplete('preventive', s)">Realisasikan</button><button v-if="canEdit" class="btn sm" style="margin-left:4px" @click="openPm(s)">Ubah</button></td></tr>
        </tbody>
      </table></div>
    </div>

    <div class="grid2">
      <div class="card">
        <div class="card-h"><h3>Riwayat Maintenance ({{ maint.records.length }})</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tanggal</th><th>Tipe</th><th>Aset</th><th>Tindakan</th><th class="text-right">Biaya</th></tr></thead>
          <tbody><tr v-if="!maint.records.length"><td colspan="5" class="empty">Belum ada riwayat.</td></tr>
            <tr v-for="r in maint.records" :key="r.id"><td class="nowrap">{{ fmtDateId(r.maintenance_date) }}</td><td><span class="badge b-info">{{ statusLabelId(r.maintenance_type) }}</span></td><td>{{ r.asset_code }}</td><td>{{ r.action_taken }}</td><td class="text-right">{{ fmtRupiah(r.cost) }}</td></tr>
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-h"><h3>Servis Vendor Eksternal ({{ maint.external_services.length }})</h3></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Aset</th><th>Vendor</th><th>Kirim</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody><tr v-if="!maint.external_services.length"><td colspan="5" class="empty">Belum ada servis vendor.</td></tr>
            <tr v-for="e in maint.external_services" :key="e.id"><td>{{ e.asset_code }}</td><td>{{ e.vendor_name }}</td><td class="nowrap">{{ fmtDateId(e.sent_date) }}</td><td><span class="badge" :class="statusBadgeClass(e.status)">{{ statusLabelId(e.status) }}</span></td>
              <td><button v-if="canEdit && e.status === 'sent'" class="btn ok sm" @click="retModal = e">Kembali</button></td></tr>
          </tbody>
        </table></div>
      </div>
    </div>

    <!-- PM Schedule Modal -->
    <div v-if="pmModal" class="overlay" @click.self="pmModal = false"><div class="modal"><div class="modal-h"><h3>Jadwal Preventif</h3><button class="close-x" @click="pmModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="fg"><label class="req">Aset</label><select v-model="pmForm.asset_id"><option v-for="a in maint.assets" :key="a.id" :value="a.id">{{ a.asset_code }} — {{ a.asset_name }}</option></select></div>
        <div class="f-grid3"><div class="fg"><label>Frekuensi</label><select v-model="pmForm.frequency"><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option><option value="quarterly">Triwulan</option><option value="semiannual">Semesteran</option><option value="annual">Tahunan</option></select></div>
          <div class="fg"><label class="req">Jatuh Tempo</label><input v-model="pmForm.next_due_date" type="date" /></div>
          <div class="fg"><label class="req">Teknisi</label><select v-model="pmForm.technician_id"><option v-for="t in maint.technicians" :key="t.id" :value="t.id">{{ t.nama }}</option></select></div></div>
        <div class="fg"><label class="req">Daftar Cek Preventif</label><textarea v-model="pmForm.checklist_template" rows="3"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="pmModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="savePm">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>

    <!-- Complete Maintenance Modal -->
    <div v-if="compModal" class="overlay" @click.self="compModal = false"><div class="modal lg"><div class="modal-h"><h3>Realisasi {{ statusLabelId(cForm.maintenance_type) }}</h3><button class="close-x" @click="compModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid3">
          <div class="fg"><label class="req">Aset</label><select v-model="cForm.asset_id" :disabled="cForm.maintenance_type === 'preventive'"><option v-for="a in maint.assets" :key="a.id" :value="a.id">{{ a.asset_code }} — {{ a.asset_name }}</option></select></div>
          <div class="fg"><label class="req">Tanggal</label><input v-model="cForm.maintenance_date" type="date" /></div>
          <div class="fg"><label class="req">Teknisi</label><select v-model="cForm.technician_id"><option v-for="t in maint.technicians" :key="t.id" :value="t.id">{{ t.nama }}</option></select></div>
        </div>
        <div v-if="cForm.maintenance_type === 'corrective'" class="fg"><label class="req">Diagnosa</label><textarea v-model="cForm.diagnosis" rows="2"></textarea></div>
        <div v-if="cForm.maintenance_type === 'preventive'" class="fg"><label class="req">Hasil Checklist</label><textarea v-model="cForm.checklist_result" rows="2"></textarea></div>
        <div class="fg"><label class="req">Tindakan</label><textarea v-model="cForm.action_taken" rows="2"></textarea></div>
        <div class="f-grid2"><div class="fg"><label>Durasi (menit)</label><input v-model.number="cForm.duration_minutes" type="number" /></div><div class="fg"><label>Biaya</label><input v-model.number="cForm.cost" type="number" /></div></div>
        <div class="fg">
          <div class="row-wrap" style="justify-content:space-between"><label>Sparepart dari Stok (otomatis terpotong)</label><button type="button" class="btn sm ghost" @click="cForm.parts.push({ item_id: maint.stock_items?.[0]?.id || '', quantity: 1 })">+ Sparepart</button></div>
          <div v-for="(p, i) in cForm.parts" :key="i" class="row-wrap" style="margin-top:4px">
            <select v-model="p.item_id" style="flex:1"><option v-for="si in maint.stock_items" :key="si.id" :value="si.id">{{ si.item_code }} — {{ si.name }} (stok {{ si.current_stock }})</option></select>
            <input v-model.number="p.quantity" type="number" step="0.001" style="width:90px" />
            <button type="button" class="btn danger sm" @click="cForm.parts.splice(i, 1)">×</button>
          </div>
        </div>
      </div><div class="modal-f"><button class="btn" @click="compModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveComplete">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>

    <!-- External Service Modal -->
    <div v-if="extModal" class="overlay" @click.self="extModal = false"><div class="modal"><div class="modal-h"><h3>Kirim Servis Vendor</h3><button class="close-x" @click="extModal = false">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">Aset</label><select v-model="eForm.asset_id"><option v-for="a in maint.assets" :key="a.id" :value="a.id">{{ a.asset_code }} — {{ a.asset_name }}</option></select></div>
          <div class="fg"><label class="req">Vendor</label><select v-model="eForm.vendor_name"><option v-for="v in maint.vendors" :key="v.name" :value="v.name">{{ v.name }}</option></select></div></div>
        <div class="f-grid3"><div class="fg"><label class="req">Tgl Kirim</label><input v-model="eForm.sent_date" type="date" /></div><div class="fg"><label>Estimasi Kembali</label><input v-model="eForm.estimated_return_date" type="date" /></div><div class="fg"><label>Estimasi Biaya</label><input v-model.number="eForm.estimated_cost" type="number" /></div></div>
        <div class="fg"><label class="req">Diagnosa</label><textarea v-model="eForm.diagnosis" rows="2"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="extModal = false">Batal</button><button class="btn pri" :disabled="busy" @click="saveExt">{{ busy ? 'Mengirim...' : 'Kirim' }}</button></div></div></div>

    <div v-if="retModal" class="overlay" @click.self="retModal = null"><div class="modal"><div class="modal-h"><h3>Pengembalian dari Vendor: {{ retModal.vendor_name }}</h3><button class="close-x" @click="retModal = null">×</button></div>
      <div class="modal-b stack">
        <div class="f-grid2"><div class="fg"><label class="req">Tgl Kembali</label><input v-model="retForm.returned_date" type="date" /></div><div class="fg"><label>Biaya Aktual</label><input v-model.number="retForm.actual_cost" type="number" /></div></div>
        <div class="fg"><label class="req">Tindakan Vendor</label><textarea v-model="retForm.action_taken" rows="2"></textarea></div>
      </div><div class="modal-f"><button class="btn" @click="retModal = null">Batal</button><button class="btn ok" :disabled="busy" @click="saveReturn">{{ busy ? 'Menyimpan...' : 'Simpan' }}</button></div></div></div>
  </div>
</template>
