<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { fmtRupiah } from '../lib/format';
import { buildHtmlTable, printWithLetterhead } from '../lib/print';

const auth = useAuthStore();
const ui = useUiStore();

const months = ref(6);
const loading = ref(false);
const exec = ref<any | null>(null);

async function load() {
  loading.value = true;
  try {
    exec.value = await rpc('opsGetExecutiveDashboard', months.value);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    loading.value = false;
  }
}

const maxTrend = computed(() => Math.max(1, ...((exec.value?.trend || []).map((t: any) => t.total))));
const totalAssetsHealth = computed(() => {
  const h = exec.value?.assetHealth;
  if (!h) return 1;
  return Math.max(1, h.condGood + h.condLight + h.condHeavy);
});

function printExecPdf() {
  if (!exec.value) return;
  const k = exec.value.kpi;
  printWithLetterhead({
    title: 'Laporan Eksekutif Layanan IT & Kesehatan Aset',
    subtitle: `Periode Tren ${exec.value.months} Bulan Terakhir · Diperbarui ${exec.value.generatedAt}`,
    kpis: [
      { label: 'Total Tiket', value: k.totalTickets },
      { label: 'Penyelesaian', value: `${k.completionPct}%` },
      { label: 'SLA ≤ 24 Jam', value: `${k.sla24Pct}%` },
      { label: 'Kepuasan', value: k.avgRating ? `${k.avgRating} ★` : '-' },
      { label: 'Aset Aktif', value: k.activeAssets },
      { label: 'Usia > 5 Thn', value: k.assetsOver5Years },
    ],
    bodyHtml: `
      <h4 style="margin:12px 0 6px">Top Ruangan / Unit Gangguan</h4>
      ${buildHtmlTable(
        ['Ruangan', 'Total Tiket', 'Urgent/Tinggi', 'Masih Open'],
        exec.value.topRooms.map((r: any) => [r.room, r.total, r.urgent, r.open]),
      )}
      <h4 style="margin:16px 0 6px">Tren Tiket ${exec.value.months} Bulan</h4>
      ${buildHtmlTable(
        ['Bulan', 'Total Masuk', 'Urgent/Tinggi', 'Selesai'],
        exec.value.trend.map((t: any) => [t.label, t.total, t.urgent, t.done]),
      )}
    `,
    signerName: auth.me?.nama,
    signerRole: auth.me?.role,
  });
}

onMounted(load);
</script>

<template>
  <div class="stack">
    <div class="card" style="padding:12px 16px">
      <div class="row-wrap" style="justify-content:space-between">
        <div>
          <strong style="color:var(--navy);font-size:15px">Ringkasan Eksekutif Manajemen RSUD Undata</strong>
          <div v-if="exec" class="muted" style="font-size:11.5px">
            Data real-time per {{ exec.generatedAt }}
            <span v-if="exec.onDutyNow?.length"> · Shift aktif: <b>{{ exec.onDutyNow.join(', ') }}</b></span>
          </div>
        </div>
        <div class="row-wrap">
          <select v-model.number="months" class="inp" style="width:auto" @change="load">
            <option :value="3">3 Bulan</option>
            <option :value="6">6 Bulan</option>
            <option :value="12">12 Bulan</option>
          </select>
          <button class="btn pdf sm" :disabled="!exec" @click="printExecPdf">📕 Cetak PDF Direksi</button>
          <button class="btn sm" :disabled="loading" @click="load">🔄 Segarkan</button>
        </div>
      </div>
    </div>

    <div v-if="loading && !exec" class="card empty">Memuat data eksekutif...</div>
    <template v-else-if="exec">
      <!-- KPI Strip -->
      <div class="kpi-grid">
        <div class="kpi"><div class="kl">Total Tiket</div><div class="kv">{{ exec.kpi.totalTickets }}</div><div class="ks">Selesai {{ exec.kpi.completionPct }}%</div></div>
        <div class="kpi k-done"><div class="kl">Kepatuhan SLA ≤ 24j</div><div class="kv">{{ exec.kpi.sla24Pct }}%</div><div class="ks">Rata2 {{ exec.kpi.avgDurationHours }} jam</div></div>
        <div class="kpi k-bad"><div class="kl">Tiket Urgent/Tinggi</div><div class="kv">{{ exec.kpi.urgentTickets }}</div><div class="ks">{{ exec.kpi.openTickets }} masih aktif</div></div>
        <div class="kpi k-acc"><div class="kl">Kepuasan Layanan</div><div class="kv">{{ exec.kpi.avgRating ? exec.kpi.avgRating.toFixed(2) : '-' }} ★</div><div class="ks">{{ exec.kpi.ratedCount }} ulasan</div></div>
        <div class="kpi k-prog"><div class="kl">Aset IT Aktif</div><div class="kv">{{ exec.kpi.activeAssets }}</div><div class="ks">{{ exec.kpi.assetsOver5Years }} usia &gt; 5 thn</div></div>
        <div class="kpi k-pend"><div class="kl">Biaya Servis & PM</div><div class="kv" style="font-size:16px">{{ fmtRupiah(exec.kpi.maintenanceCost) }}</div><div class="ks">{{ exec.kpi.lowStockItems }} stok min · {{ exec.kpi.warrantyExpiring30d }} garansi &lt;30h</div></div>
      </div>

      <div class="grid2">
        <!-- Monthly Trend Bar Chart -->
        <div class="card">
          <div class="card-h"><h3>Tren Gangguan & Penyelesaian ({{ exec.months }} Bulan)</h3><small>Teal = Total · Merah = Urgent</small></div>
          <div class="exec-bars">
            <div v-for="t in exec.trend" :key="t.ym" class="exec-col">
              <div class="exec-track">
                <div class="exec-fill" :style="{ height: `${(t.total / maxTrend) * 100}%` }" :title="`${t.label}: ${t.total} tiket (${t.urgent} urgent)`">
                  <div class="exec-urg" :style="{ height: t.total ? `${(t.urgent / t.total) * 100}%` : '0%' }" />
                </div>
              </div>
              <div class="exec-val">{{ t.total }}</div>
              <div class="exec-lbl">{{ t.label }}</div>
            </div>
          </div>
        </div>

        <!-- Asset Health -->
        <div class="card stack" style="gap:10px">
          <div class="card-h" style="margin:0"><h3>Kesehatan & Usia Aset Perangkat</h3><small>Nilai aset: {{ fmtRupiah(exec.kpi.totalAssetValue) }}</small></div>
          <div class="bar-row"><span class="bar-lbl">Kondisi Baik</span><div class="bar-track"><div class="bar-fill" :style="{ width: `${(exec.assetHealth.condGood / totalAssetsHealth) * 100}%`, background: 'var(--done)' }" /></div><span class="bar-val">{{ exec.assetHealth.condGood }}</span></div>
          <div class="bar-row"><span class="bar-lbl">Rusak Ringan</span><div class="bar-track"><div class="bar-fill" :style="{ width: `${(exec.assetHealth.condLight / totalAssetsHealth) * 100}%`, background: 'var(--pend)' }" /></div><span class="bar-val">{{ exec.assetHealth.condLight }}</span></div>
          <div class="bar-row"><span class="bar-lbl">Rusak Berat</span><div class="bar-track"><div class="bar-fill" :style="{ width: `${(exec.assetHealth.condHeavy / totalAssetsHealth) * 100}%`, background: 'var(--urgent)' }" /></div><span class="bar-val">{{ exec.assetHealth.condHeavy }}</span></div>

          <div class="grid3" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:6px">
            <div class="mini-stat"><small>Usia &lt; 3 Thn</small><strong>{{ exec.assetHealth.ageUnder3 }}</strong></div>
            <div class="mini-stat"><small>Usia 3–5 Thn</small><strong>{{ exec.assetHealth.age3to5 }}</strong></div>
            <div class="mini-stat" style="background:#fef2f2"><small>Usia &gt; 5 Thn</small><strong style="color:#b91c1c">{{ exec.assetHealth.ageOver5 }}</strong></div>
          </div>

          <div v-if="exec.kpi.escalationCount > 0" class="alert warn" style="font-size:12px">
            ⚠️ Tercatat <b>{{ exec.kpi.escalationCount }}</b> riwayat eskalasi SLA otomatis — tinjau detail di menu <b>Shift & Eskalasi SLA</b>.
          </div>
        </div>
      </div>

      <div class="grid2">
        <!-- Top Rooms -->
        <div class="card">
          <div class="card-h"><h3>Ruangan / Unit dengan Gangguan Tertinggi</h3></div>
          <div class="tbl-wrap">
            <table class="tbl">
              <thead><tr><th>Ruangan / Unit</th><th class="text-right">Total</th><th class="text-right">Urgent</th><th class="text-right">Open</th></tr></thead>
              <tbody>
                <tr v-if="!exec.topRooms.length"><td colspan="4" class="empty">Belum ada data tiket.</td></tr>
                <tr v-for="r in exec.topRooms" :key="r.room">
                  <td><b>{{ r.room }}</b></td>
                  <td class="text-right">{{ r.total }}</td>
                  <td class="text-right"><span v-if="r.urgent" class="badge b-urg">{{ r.urgent }}</span><span v-else class="muted">0</span></td>
                  <td class="text-right"><span v-if="r.open" class="badge b-open">{{ r.open }}</span><span v-else class="muted">0</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Top Issue Categories -->
        <div class="card">
          <div class="card-h"><h3>Kategori Kendala Terbesar</h3></div>
          <div v-if="!exec.categories.length" class="empty">Belum ada data.</div>
          <div v-else class="stack" style="gap:7px">
            <div v-for="c in exec.categories" :key="c.name" class="bar-row" style="grid-template-columns:150px 1fr 44px">
              <span style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{ c.name }}</span>
              <div class="bar-track"><div class="bar-fill" :style="{ width: `${(c.count / Math.max(1, exec.categories[0].count)) * 100}%` }" /></div>
              <span class="bar-val">{{ c.count }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.exec-bars { display: flex; align-items: flex-end; gap: 8px; height: 190px; padding: 12px 4px 0; }
.exec-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; }
.exec-track { flex: 1; width: 100%; max-width: 34px; display: flex; align-items: flex-end; background: #eef6f4; border-radius: 6px; overflow: hidden; }
.exec-fill { width: 100%; background: var(--navy2); border-radius: 6px 6px 0 0; position: relative; min-height: 2px; transition: height .3s; }
.exec-urg { position: absolute; bottom: 0; left: 0; right: 0; background: #dc2626; }
.exec-val { font-size: 11px; font-weight: 700; color: var(--navy); margin-top: 4px; }
.exec-lbl { font-size: 10px; color: var(--mut); }
</style>
