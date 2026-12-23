<script setup lang="ts">
import { ref, computed } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { downloadExcel, rpc } from '../lib/api';
import { fmtDateId, fmtDurasi, todayIso } from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();

const mode = ref<'daily' | 'monthly' | 'yearly'>('monthly');
const selDate = ref(auth.today || todayIso());
const selMonth = ref((auth.today || todayIso()).slice(0, 7));
const selYear = ref((auth.today || todayIso()).slice(0, 4));
const selPetugas = ref('');
const withAttachments = ref(true);
const withImages = ref(false);

const periodTickets = computed(() =>
  auth.tickets.filter((t) => {
    if (mode.value === 'daily' && t.tglLapor !== selDate.value) return false;
    if (mode.value === 'monthly' && !t.tglLapor.startsWith(selMonth.value)) return false;
    if (mode.value === 'yearly' && !t.tglLapor.startsWith(selYear.value)) return false;
    if (selPetugas.value && t.petugas !== selPetugas.value && !t.petugasLain.includes(selPetugas.value)) return false;
    return true;
  }),
);

const periodLabel = computed(() =>
  mode.value === 'daily' ? `Harian (${fmtDateId(selDate.value)})` :
  mode.value === 'monthly' ? `Bulanan (${selMonth.value})` :
  `Tahunan (${selYear.value})`,
);

const kpi = computed(() => {
  const list = periodTickets.value;
  const done = list.filter((t) => t.status === 'Selesai').length;
  const durs = list.filter((t) => t.durasiJam !== null).map((t) => Number(t.durasiJam));
  const avgDur = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : 0;
  const rated = list.filter((t) => t.rating >= 1);
  const avgRat = rated.length ? rated.reduce((a, b) => a + b.rating, 0) / rated.length : 0;
  return { total: list.length, done, open: list.length - done, avgDur, avgRat, ratedCount: rated.length };
});

function extremes(selector: (t: any) => string) {
  const m = new Map<string, number>();
  for (const t of periodTickets.value) {
    const k = selector(t) || '(Kosong)';
    m.set(k, (m.get(k) || 0) + 1);
  }
  const arr = Array.from(m.entries()).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  return {
    top: arr[0] || { label: '-', count: 0 },
    bottom: arr[arr.length - 1] || { label: '-', count: 0 },
    all: arr,
  };
}

const colAnalysis = computed(() => [
  { name: 'Ruangan', ...extremes((t) => t.ruangan) },
  { name: 'Jenis Kendala', ...extremes((t) => t.kategori) },
  { name: 'Petugas', ...extremes((t) => t.petugas || 'Belum ditugaskan') },
  { name: 'Prioritas', ...extremes((t) => t.prioritas) },
  { name: 'Status', ...extremes((t) => t.status) },
  { name: 'Sumber', ...extremes((t) => t.sumber || 'Internal') },
]);

async function exportExcel() {
  try {
    await downloadExcel(`Laporan-${mode.value}-${todayIso()}.xlsx`, [
      {
        name: 'Rekap Tiket',
        title: `Laporan Tiket ${periodLabel.value}`,
        subtitle: selPetugas.value ? `Petugas: ${selPetugas.value}` : 'Semua Petugas',
        columns: [
          { header: 'No Tiket', key: 'noTiket', width: 16 },
          { header: 'Tanggal', key: 'tglLapor', width: 12 },
          { header: 'Jam', key: 'jamLapor', width: 8 },
          { header: 'Ruangan', key: 'ruangan', width: 22 },
          { header: 'Pelapor', key: 'pelapor', width: 18 },
          { header: 'Jenis Kendala', key: 'kategori', width: 26 },
          { header: 'Deskripsi', key: 'deskripsi', width: 38 },
          { header: 'Tindakan', key: 'tindakan', width: 34 },
          { header: 'Status', key: 'status', width: 12 },
          { header: 'Prioritas', key: 'prioritas', width: 11 },
          { header: 'Petugas', key: 'petugas', width: 18 },
          { header: 'Durasi (Jam)', key: 'durasiJam', width: 12 },
          { header: 'Rating', key: 'rating', width: 8 },
        ],
        rows: periodTickets.value as any,
      },
      {
        name: 'Analisis Kolom',
        title: 'Analisis Detail Kolom (Terbanyak vs Tersedikit)',
        columns: [
          { header: 'Kolom', key: 'name', width: 18 },
          { header: 'Terbanyak', key: 'topLabel', width: 30 },
          { header: 'Jml Terbanyak', key: 'topCount', width: 14 },
          { header: 'Tersedikit', key: 'botLabel', width: 30 },
          { header: 'Jml Tersedikit', key: 'botCount', width: 14 },
        ],
        rows: colAnalysis.value.map((c) => ({
          name: c.name, topLabel: c.top.label, topCount: c.top.count, botLabel: c.bottom.label, botCount: c.bottom.count,
        })),
      },
    ]);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function exportPdf() {
  let attHtml = '';
  if (withAttachments.value) {
    const nos = periodTickets.value.filter((t) => t.jumlahBukti > 0).map((t) => t.noTiket);
    if (nos.length) {
      try {
        const map = await rpc<Record<string, any[]>>('getReportAttachments', nos, withImages.value);
        const rows: string[] = [];
        for (const no of nos) {
          for (const a of map[no] || []) {
            rows.push(`<div class="p-col-item">
              ${withImages.value && a.thumb ? `<img src="${a.thumb}" />` : ''}
              <div class="p-col-meta"><b>${no}</b> · ${a.nama}<br/>${a.keterangan || '-'} (${a.oleh}, ${a.waktu})</div>
            </div>`);
          }
        }
        if (rows.length) attHtml = `<div class="p-sec">Lampiran Bukti (${rows.length})</div><div class="p-collage">${rows.join('')}</div>`;
      } catch { /* ignore */ }
    }
  }
  const analysisHtml = `<div class="p-sec">Analisis Detail Kolom (Terbanyak vs Tersedikit)</div>` + buildHtmlTable(
    ['Kolom', 'Terbanyak', 'Jumlah', 'Tersedikit', 'Jumlah'],
    colAnalysis.value.map((c) => [c.name, c.top.label, c.top.count, c.bottom.label, c.bottom.count]),
  );
  const tblHtml = `<div class="p-sec">Rincian Tiket (${periodTickets.value.length})</div>` + buildHtmlTable(
    ['No Tiket', 'Tgl/Jam', 'Ruangan', 'Jenis Kendala', 'Deskripsi', 'Status', 'Petugas', 'Durasi'],
    periodTickets.value.map((t) => [t.noTiket, `${fmtDateId(t.tglLapor)} ${t.jamLapor}`, t.ruangan, t.kategori, t.deskripsi, t.status, t.petugas || '-', fmtDurasi(t.durasiJam)]),
  );
  printWithLetterhead({
    title: `Laporan Statistik Tiket IT — ${periodLabel.value}`,
    subtitle: selPetugas.value ? `Filter Petugas: ${selPetugas.value}` : 'Seluruh Petugas SIMRS',
    landscape: true,
    kpis: [
      { label: 'Total Tiket', value: kpi.value.total },
      { label: 'Selesai', value: kpi.value.done },
      { label: 'Rata-rata Durasi', value: fmtDurasi(kpi.value.avgDur) },
      { label: 'Rata-rata Rating', value: kpi.value.avgRat ? `${kpi.value.avgRat.toFixed(2)} ★` : '-' },
    ],
    bodyHtml: analysisHtml + tblHtml + attHtml,
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

async function exportCollageOnly() {
  const nos = periodTickets.value.filter((t) => t.jumlahBukti > 0).map((t) => t.noTiket);
  if (!nos.length) { ui.toast('Tidak ada tiket berfoto pada periode ini.', 'warn'); return; }
  try {
    const map = await rpc<Record<string, any[]>>('getReportAttachments', nos, true);
    const items: string[] = [];
    for (const no of nos) {
      for (const a of map[no] || []) {
        if (!a.thumb) continue;
        items.push(`<div class="p-col-item"><img src="${a.thumb}" /><div class="p-col-meta"><b>${no}</b> · ${a.keterangan || a.nama}<br/>${a.oleh} · ${a.waktu}</div></div>`);
      }
    }
    if (!items.length) { ui.toast('Foto fisik belum tersedia di folder storage/uploads lokal.', 'warn'); return; }
    printWithLetterhead({
      title: `Kolase Bukti Foto — ${periodLabel.value}`,
      subtitle: `${items.length} foto bukti penanganan`,
      bodyHtml: `<div class="p-collage">${items.join('')}</div>`,
      signerName: auth.me?.nama,
      signerRole: auth.me?.role,
    });
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}
</script>

<template>
  <div class="stack">
    <div class="card">
      <div class="tabs-bar" style="margin-bottom:12px">
        <button class="tab-btn" :class="{ on: mode === 'daily' }" @click="mode = 'daily'">📅 Laporan Harian</button>
        <button class="tab-btn" :class="{ on: mode === 'monthly' }" @click="mode = 'monthly'">🗓 Laporan Bulanan</button>
        <button class="tab-btn" :class="{ on: mode === 'yearly' }" @click="mode = 'yearly'">📆 Laporan Tahunan</button>
      </div>
      <div class="f-row">
        <div v-if="mode === 'daily'" class="fg"><label>Tanggal</label><input v-model="selDate" type="date" /></div>
        <div v-if="mode === 'monthly'" class="fg"><label>Bulan</label><input v-model="selMonth" type="month" /></div>
        <div v-if="mode === 'yearly'" class="fg"><label>Tahun</label><input v-model="selYear" type="number" min="2020" max="2100" /></div>
        <div class="fg"><label>Filter Petugas</label><select v-model="selPetugas"><option value="">Semua Petugas</option><option v-for="p in auth.petugasList" :key="p" :value="p">{{ p }}</option></select></div>
        <label class="row-wrap" style="font-size:12px;cursor:pointer;padding-bottom:6px"><input v-model="withAttachments" type="checkbox" /> Sertakan lampiran</label>
        <label class="row-wrap" style="font-size:12px;cursor:pointer;padding-bottom:6px"><input v-model="withImages" type="checkbox" :disabled="!withAttachments" /> Sertakan thumbnail gambar</label>
        <span class="spacer" />
        <button v-if="auth.can('reports.export')" class="btn xl sm" @click="exportExcel">📗 Export Excel</button>
        <button v-if="auth.can('reports.export')" class="btn pdf sm" @click="exportPdf">📕 Export PDF</button>
        <button v-if="auth.can('reports.export')" class="btn sm" @click="exportCollageOnly">🖼 Kolase Foto</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi"><div class="kl">Total Tiket</div><div class="kv">{{ kpi.total }}</div><div class="ks">{{ periodLabel }}</div></div>
      <div class="kpi k-done"><div class="kl">Selesai</div><div class="kv">{{ kpi.done }}</div><div class="ks">{{ kpi.total ? Math.round((kpi.done / kpi.total) * 100) : 0 }}%</div></div>
      <div class="kpi k-prog"><div class="kl">Belum Selesai</div><div class="kv">{{ kpi.open }}</div></div>
      <div class="kpi"><div class="kl">Rata-rata Durasi</div><div class="kv">{{ fmtDurasi(kpi.avgDur) }}</div></div>
      <div class="kpi k-acc"><div class="kl">Rata-rata Kepuasan</div><div class="kv">{{ kpi.avgRat ? kpi.avgRat.toFixed(2) : '-' }} ★</div><div class="ks">{{ kpi.ratedCount }} ulasan</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h3>Analisis Detail Kolom (Terbanyak vs Tersedikit)</h3></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Kolom</th><th>Terbanyak</th><th class="text-right">Jumlah</th><th>Tersedikit</th><th class="text-right">Jumlah</th></tr></thead>
          <tbody>
            <tr v-for="c in colAnalysis" :key="c.name">
              <td><strong>{{ c.name }}</strong></td>
              <td>{{ c.top.label }}</td>
              <td class="text-right"><span class="badge b-done">{{ c.top.count }}</span></td>
              <td>{{ c.bottom.label }}</td>
              <td class="text-right"><span class="badge b-gray">{{ c.bottom.count }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h3>Daftar Tiket Periode ({{ periodTickets.length }})</h3></div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>No Tiket</th><th>Tgl / Jam</th><th>Ruangan</th><th>Jenis Kendala</th><th>Deskripsi</th><th>Status</th><th>Petugas</th><th>Durasi</th><th>Bukti</th></tr></thead>
          <tbody>
            <tr v-if="!periodTickets.length"><td colspan="9" class="empty">Tidak ada tiket pada periode ini.</td></tr>
            <tr v-for="t in periodTickets" :key="t.noTiket">
              <td class="mono nowrap"><strong>{{ t.noTiket }}</strong></td>
              <td class="nowrap">{{ fmtDateId(t.tglLapor) }} {{ t.jamLapor }}</td>
              <td>{{ t.ruangan }}</td>
              <td>{{ t.kategori }}</td>
              <td style="max-width:280px">{{ t.deskripsi }}</td>
              <td><span class="badge b-open">{{ t.status }}</span></td>
              <td>{{ t.petugas || '-' }}</td>
              <td class="nowrap">{{ fmtDurasi(t.durasiJam) }}</td>
              <td>{{ t.jumlahBukti || '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
