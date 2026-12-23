<script setup lang="ts">
import { ref, computed } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { downloadExcel } from '../lib/api';
import { addDays, fmtDateId, todayIso } from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();

const dateFrom = ref('');
const dateTo = ref('');
const fPetugas = ref('');
const fRuangan = ref('');
const fRating = ref(0);
const search = ref('');

function quickPeriod(p: string) {
  const t = auth.today || todayIso();
  if (p === 'all') { dateFrom.value = ''; dateTo.value = ''; }
  else if (p === '7d') { dateFrom.value = addDays(t, -6); dateTo.value = t; }
  else if (p === '30d') { dateFrom.value = addDays(t, -29); dateTo.value = t; }
  else if (p === 'month') { dateFrom.value = `${t.slice(0, 7)}-01`; dateTo.value = t; }
}

const reviewed = computed(() => {
  const q = search.value.trim().toLowerCase();
  return auth.tickets.filter((t) => {
    if (t.rating < 1) return false;
    if (dateFrom.value && t.tglLapor < dateFrom.value) return false;
    if (dateTo.value && t.tglLapor > dateTo.value) return false;
    if (fPetugas.value && t.petugas !== fPetugas.value && !t.petugasLain.includes(fPetugas.value)) return false;
    if (fRuangan.value && t.ruangan !== fRuangan.value) return false;
    if (fRating.value && t.rating !== fRating.value) return false;
    if (q && !`${t.noTiket} ${t.ruangan} ${t.petugas} ${t.ulasan}`.toLowerCase().includes(q)) return false;
    return true;
  });
});

const avgRating = computed(() => reviewed.value.length ? reviewed.value.reduce((a, b) => a + b.rating, 0) / reviewed.value.length : 0);
const satisfiedPct = computed(() => reviewed.value.length ? Math.round((reviewed.value.filter((t) => t.rating >= 4).length / reviewed.value.length) * 100) : 0);

function groupRecap(selector: (t: any) => string) {
  const m = new Map<string, { name: string; count: number; sum: number }>();
  for (const t of reviewed.value) {
    const k = selector(t) || '-';
    if (!m.has(k)) m.set(k, { name: k, count: 0, sum: 0 });
    const g = m.get(k)!;
    g.count++; g.sum += t.rating;
  }
  return Array.from(m.values()).map((x) => ({ ...x, avg: x.sum / x.count })).sort((a, b) => b.avg - a.avg || b.count - a.count);
}

const byStaff = computed(() => groupRecap((t) => t.petugas || 'Belum ditugaskan'));
const byRoom = computed(() => groupRecap((t) => t.ruangan));

async function exportExcel() {
  try {
    await downloadExcel(`Ulasan-Kepuasan-SIMITA-${todayIso()}.xlsx`, [{
      name: 'Ulasan',
      title: 'Rekap Ulasan & Kepuasan User SIMITA',
      columns: [
        { header: 'No Tiket', key: 'noTiket', width: 16 },
        { header: 'Tanggal', key: 'tglLapor', width: 12 },
        { header: 'Ruangan', key: 'ruangan', width: 22 },
        { header: 'Petugas', key: 'petugas', width: 18 },
        { header: 'Rating', key: 'rating', width: 8 },
        { header: 'Ulasan / Saran', key: 'ulasan', width: 42 },
        { header: 'Waktu Ulasan', key: 'waktuUlasan', width: 18 },
      ],
      rows: reviewed.value as any,
    }]);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

function exportPdf() {
  printWithLetterhead({
    title: 'Laporan Ulasan & Kepuasan Pengguna',
    subtitle: `${reviewed.value.length} ulasan · Rata-rata ${avgRating.value.toFixed(2)} / 5`,
    kpis: [
      { label: 'Total Ulasan', value: reviewed.value.length },
      { label: 'Rata-rata Rating', value: `${avgRating.value.toFixed(2)} ★` },
      { label: 'Puas (4–5★)', value: `${satisfiedPct.value}%` },
      { label: 'Perlu Perhatian (1–2★)', value: reviewed.value.filter((t) => t.rating <= 2).length },
    ],
    bodyHtml: buildHtmlTable(
      ['No Tiket', 'Tanggal', 'Ruangan', 'Petugas', 'Rating', 'Ulasan / Saran'],
      reviewed.value.map((t) => [t.noTiket, fmtDateId(t.tglLapor), t.ruangan, t.petugas || '-', `${t.rating} ★`, t.ulasan || '-']),
    ),
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}
</script>

<template>
  <div class="stack">
    <div class="filter-bar">
      <div class="row-wrap">
        <button class="chip" @click="quickPeriod('all')">Semua</button>
        <button class="chip" @click="quickPeriod('7d')">7 Hari</button>
        <button class="chip" @click="quickPeriod('30d')">30 Hari</button>
        <button class="chip" @click="quickPeriod('month')">Bulan Ini</button>
        <span class="spacer" />
        <button v-if="auth.can('reviews.export')" class="btn xl sm" @click="exportExcel">📗 Export Excel</button>
        <button v-if="auth.can('reviews.export')" class="btn pdf sm" @click="exportPdf">📕 Export PDF</button>
      </div>
      <div class="f-row">
        <div class="fg"><label>Dari</label><input v-model="dateFrom" type="date" /></div>
        <div class="fg"><label>Sampai</label><input v-model="dateTo" type="date" /></div>
        <div class="fg"><label>Petugas</label><select v-model="fPetugas"><option value="">Semua Petugas</option><option v-for="p in auth.petugasList" :key="p" :value="p">{{ p }}</option></select></div>
        <div class="fg"><label>Ruangan</label><select v-model="fRuangan"><option value="">Semua Ruangan</option><option v-for="r in auth.refs.ruangan" :key="r.nama" :value="r.nama">{{ r.nama }}</option></select></div>
        <div class="fg"><label>Rating</label><select v-model.number="fRating"><option :value="0">Semua Bintang</option><option v-for="n in [5,4,3,2,1]" :key="n" :value="n">{{ n }} Bintang</option></select></div>
        <div class="fg grow"><label>Cari</label><input v-model="search" type="search" placeholder="Cari komentar, no tiket..." /></div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Total Ulasan</div><div class="kv">{{ reviewed.length }}</div></div>
      <div class="kpi k-acc"><div class="kl">Rata-rata Rating</div><div class="kv">{{ avgRating ? avgRating.toFixed(2) : '-' }} ★</div></div>
      <div class="kpi k-done"><div class="kl">Tingkat Puas (4–5★)</div><div class="kv">{{ satisfiedPct }}%</div></div>
      <div class="kpi k-bad"><div class="kl">Rating Rendah (1–2★)</div><div class="kv">{{ reviewed.filter(t => t.rating <= 2).length }}</div></div>
    </div>

    <div class="grid3">
      <div class="card">
        <div class="card-h"><h3>Distribusi Rating Bintang</h3></div>
        <div v-for="s in [5,4,3,2,1]" :key="s" class="bar-row" style="grid-template-columns:46px 1fr 34px">
          <span style="font-weight:700;color:#b45309">{{ s }} ★</span>
          <div class="bar-track"><div class="bar-fill" :style="{ width: reviewed.length ? `${(reviewed.filter(t => t.rating === s).length / reviewed.length) * 100}%` : '0%', background: '#f59e0b' }" /></div>
          <span class="bar-val">{{ reviewed.filter(t => t.rating === s).length }}</span>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>Rekap per Petugas</h3></div>
        <div v-if="!byStaff.length" class="empty">Belum ada data</div>
        <div v-for="r in byStaff" :key="r.name" class="row-wrap" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9">
          <span style="font-size:12.5px">{{ r.name }} <small class="muted">({{ r.count }})</small></span>
          <b style="color:#b45309">{{ r.avg.toFixed(2) }} ★</b>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>Rekap per Ruangan</h3></div>
        <div v-if="!byRoom.length" class="empty">Belum ada data</div>
        <div v-for="r in byRoom" :key="r.name" class="row-wrap" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9">
          <span style="font-size:12.5px">{{ r.name }} <small class="muted">({{ r.count }})</small></span>
          <b style="color:#b45309">{{ r.avg.toFixed(2) }} ★</b>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h3>Daftar Ulasan & Saran ({{ reviewed.length }})</h3></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>No Tiket</th><th>Tgl Lapor</th><th>Ruangan</th><th>Petugas</th><th>Rating</th><th>Ulasan / Saran</th><th>Waktu Ulasan</th></tr></thead>
          <tbody>
            <tr v-if="!reviewed.length"><td colspan="7" class="empty">Belum ada ulasan dari pengguna.</td></tr>
            <tr v-for="t in reviewed" :key="t.noTiket">
              <td class="mono"><strong>{{ t.noTiket }}</strong></td>
              <td class="nowrap">{{ fmtDateId(t.tglLapor) }}</td>
              <td>{{ t.ruangan }}</td>
              <td>{{ t.petugas || '-' }}</td>
              <td class="nowrap" style="color:#f59e0b;font-weight:700">{{ '★'.repeat(t.rating) }}{{ '☆'.repeat(5 - t.rating) }}</td>
              <td>{{ t.ulasan || '-' }}</td>
              <td class="nowrap muted">{{ t.waktuUlasan || '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
