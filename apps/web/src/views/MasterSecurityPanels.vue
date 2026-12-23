<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { statusBadgeClass, statusLabelId } from '../lib/format';

const props = defineProps<{
  section: 'telegram' | 'audit' | 'backup';
  picGroups: Array<{ id: number; name: string }>;
}>();

const auth = useAuthStore();
const ui = useUiStore();

// ==================== TELEGRAM BOT ====================
const tgSaving = ref(false);
const tgTesting = ref(false);
const tgCfg = ref({
  enabled: false,
  botToken: '',
  hasToken: false,
  chatId: '',
  groupChatIds: {} as Record<string, string>,
  notifyPortal: true,
  notifyUrgent: true,
  notifyStatus: true,
  notifySla: true,
  notifyStock: true,
  notifyBackup: true,
  slaWarnHours: 20,
});

async function loadTelegram() {
  try {
    const res = await rpc('telegramGetConfig');
    tgCfg.value = {
      ...tgCfg.value,
      ...res,
      groupChatIds: { ...(res.groupChatIds || {}) },
    };
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function saveTelegram() {
  tgSaving.value = true;
  try {
    const res = await rpc('telegramSaveConfig', tgCfg.value);
    tgCfg.value = { ...tgCfg.value, ...res, groupChatIds: { ...(res.groupChatIds || {}) } };
    ui.toast('Pengaturan Notifikasi Telegram disimpan.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    tgSaving.value = false;
  }
}

async function testTelegram(overrideChatId = '') {
  tgTesting.value = true;
  try {
    const res = await rpc('telegramTestSend', {
      botToken: tgCfg.value.botToken,
      chatId: overrideChatId || tgCfg.value.chatId,
    });
    if (res?.ok) {
      ui.toast('Pesan uji coba berhasil dikirim ke grup Telegram!');
    } else {
      ui.toast(`Gagal kirim uji coba: ${res?.error || 'Periksa token & chat ID.'}`, 'err');
    }
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    tgTesting.value = false;
  }
}

// ==================== GLOBAL AUDIT LOG ====================
const auditLoading = ref(false);
const auditRows = ref<any[]>([]);
const auditModule = ref('');
const auditQuery = ref('');
const auditDetail = ref<any | null>(null);

async function loadAudit() {
  auditLoading.value = true;
  try {
    auditRows.value = await rpc('auditListGlobal', {
      module: auditModule.value,
      query: auditQuery.value.trim(),
      limit: 200,
    });
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    auditLoading.value = false;
  }
}

function prettyJson(raw: string | null): string {
  if (!raw) return '-';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

// ==================== FULL BACKUP & SYSTEM HEALTH ====================
const backupLoading = ref(false);
const backupRunning = ref(false);
const verifyResult = ref<any | null>(null);
const healthInfo = ref<any | null>(null);
const backupInfo = ref<{ backupDir: string; uploadDir: string; keepLatest: number; runs: any[] }>({
  backupDir: '', uploadDir: '', keepLatest: 14, runs: [],
});

async function loadHealth() {
  try {
    const resp = await fetch('/api/health', { credentials: 'include' });
    healthInfo.value = await resp.json();
  } catch {
    healthInfo.value = null;
  }
}

async function verifyBackupFile(filename: string) {
  try {
    const res = await rpc('fullBackupVerify', filename);
    verifyResult.value = res;
    ui.toast(res.ok ? `Arsip ${filename} VALID!` : `Arsip ${filename} RUSAK!`, res.ok ? 'ok' : 'err');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function loadBackups() {
  backupLoading.value = true;
  try {
    backupInfo.value = await rpc('fullBackupList');
    void loadHealth();
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    backupLoading.value = false;
  }
}

async function runBackupNow() {
  backupRunning.value = true;
  try {
    const res = await rpc('fullBackupRun');
    await loadBackups();
    ui.toast(`Backup penuh selesai: ${res.rowCount} baris DB + ${res.uploadFileCount} lampiran (${res.totalSizeKb} KB).`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    backupRunning.value = false;
  }
}

onMounted(() => {
  void loadTelegram();
  void loadAudit();
  void loadBackups();
  void auth;
});
</script>

<template>
  <!-- ==================== TELEGRAM BOT ==================== -->
  <div v-if="props.section === 'telegram'" class="card stack">
    <div class="card-h" style="margin:0">
      <div>
        <h3>🔔 Integrasi Notifikasi Telegram Bot (Gratis 100%)</h3>
        <small>Kirim notifikasi otomatis ke grup tim IT / Kelompok PIC lewat Telegram Bot API resmi.</small>
      </div>
      <span class="badge" :class="tgCfg.enabled ? 'b-done' : 'b-gray'">
        {{ tgCfg.enabled ? 'Aktif' : 'Nonaktif' }}
      </span>
    </div>

    <div class="alert info" style="font-size:12.5px">
      Buat bot gratis di <b>@BotFather</b> (<code>/newbot</code>), tambahkan ke grup Telegram, lalu ambil <b>Chat ID</b> dari
      <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code>. Token disimpan aman di database dan disamarkan saat ditampilkan.
    </div>

    <label class="row-wrap" style="font-weight:700;color:var(--navy);cursor:pointer">
      <input v-model="tgCfg.enabled" type="checkbox" />
      <span>Aktifkan Notifikasi Telegram Otomatis</span>
    </label>

    <div class="f-grid2">
      <div class="fg">
        <label>Bot Token (@BotFather)</label>
        <input v-model="tgCfg.botToken" type="text" class="mono" placeholder="1234567890:AAHxxxxxxxxxxxxxxxxxxxx" />
        <small v-if="tgCfg.hasToken" class="muted">Token sudah tersimpan. Biarkan tersamar bila tidak ingin mengganti.</small>
      </div>
      <div class="fg">
        <label>Chat ID Grup Utama Tim IT</label>
        <div class="row-wrap" style="gap:6px">
          <input v-model="tgCfg.chatId" type="text" class="mono" style="flex:1" placeholder="-1001234567890" />
          <button class="btn warn sm" type="button" :disabled="tgTesting" @click="testTelegram()">
            {{ tgTesting ? 'Mengirim...' : '📨 Uji Kirim' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Per PIC Group Chat ID -->
    <div v-if="props.picGroups.length" class="card" style="padding:12px;background:#f8fafc">
      <strong style="font-size:12.5px;color:var(--navy)">Pemetaan Chat ID per Kelompok PIC (Opsional)</strong>
      <div class="stack" style="gap:6px;margin-top:8px">
        <div v-for="g in props.picGroups" :key="g.id" class="row-wrap" style="gap:8px">
          <span style="min-width:220px;font-size:12.5px;font-weight:600">{{ g.name }}</span>
          <input v-model="tgCfg.groupChatIds[String(g.id)]" type="text" class="inp mono" style="flex:1" placeholder="Chat ID grup khusus (kosongkan = ikut grup utama)" />
          <button v-if="tgCfg.groupChatIds[String(g.id)]" class="btn sm" type="button" :disabled="tgTesting" @click="testTelegram(tgCfg.groupChatIds[String(g.id)])">Uji</button>
        </div>
      </div>
    </div>

    <div class="card" style="padding:12px;background:#f8fafc">
      <strong style="font-size:12.5px;color:var(--navy)">Jenis Notifikasi yang Dikirim</strong>
      <div class="grid2" style="gap:8px;margin-top:8px;font-size:12.5px">
        <label class="row-wrap" style="cursor:pointer"><input v-model="tgCfg.notifyPortal" type="checkbox" /> Tiket baru dari Portal Publik (<code>/portal</code>)</label>
        <label class="row-wrap" style="cursor:pointer"><input v-model="tgCfg.notifyUrgent" type="checkbox" /> Tiket prioritas Tinggi / Urgent</label>
        <label class="row-wrap" style="cursor:pointer"><input v-model="tgCfg.notifyStatus" type="checkbox" /> Perubahan status tiket (In Progress / Selesai)</label>
        <label class="row-wrap" style="cursor:pointer"><input v-model="tgCfg.notifyStock" type="checkbox" /> Peringatan stok sparepart di bawah minimum</label>
        <label class="row-wrap" style="cursor:pointer"><input v-model="tgCfg.notifyBackup" type="checkbox" /> Ringkasan hasil backup harian otomatis</label>
        <label class="row-wrap" style="cursor:pointer">
          <input v-model="tgCfg.notifySla" type="checkbox" /> Pengingat SLA hampir lewat
          <input v-model.number="tgCfg.slaWarnHours" type="number" min="1" max="168" class="inp" style="width:68px;padding:3px 6px" /> jam
        </label>
      </div>
    </div>

    <div class="row-wrap" style="justify-content:flex-end">
      <button class="btn pri" :disabled="tgSaving" @click="saveTelegram">
        {{ tgSaving ? 'Menyimpan...' : '💾 Simpan Pengaturan Telegram' }}
      </button>
    </div>
  </div>

  <!-- ==================== GLOBAL AUDIT LOG ==================== -->
  <div v-else-if="props.section === 'audit'" class="card stack">
    <div class="card-h" style="margin:0">
      <div>
        <h3>🛡 Audit Log Global (Lintas Modul)</h3>
        <small>Merekam otomatis perubahan sensitif: hapus tiket, lihat password SIMGOS, ubah ACL user, reset password PIC, persetujuan KPI, 2FA, dan backup.</small>
      </div>
      <button class="btn sm" :disabled="auditLoading" @click="loadAudit">🔄 Segarkan</button>
    </div>

    <div class="f-row">
      <div class="fg">
        <label>Modul</label>
        <select v-model="auditModule" @change="loadAudit">
          <option value="">Semua Modul</option>
          <option value="tickets">Tiket</option>
          <option value="workspace">Workspace / SIMGOS</option>
          <option value="master">Master & ACL User</option>
          <option value="pic">Master PIC</option>
          <option value="kpi">Modul KPI</option>
          <option value="security">Keamanan & 2FA</option>
          <option value="backup">Backup</option>
        </select>
      </div>
      <div class="fg grow">
        <label>Cari Aktor / Aksi / ID / Isi</label>
        <input v-model="auditQuery" type="search" placeholder="Ketik kata kunci..." @keyup.enter="loadAudit" />
      </div>
      <button class="btn pri sm" @click="loadAudit">Cari</button>
    </div>

    <div class="tbl-wrap">
      <table class="tbl">
        <thead>
          <tr><th>Waktu</th><th>Aktor</th><th>Modul</th><th>Aksi</th><th>Entitas</th><th>IP</th><th>Detail</th></tr>
        </thead>
        <tbody>
          <tr v-if="!auditRows.length"><td colspan="7" class="empty">Belum ada catatan audit log yang sesuai.</td></tr>
          <tr v-for="r in auditRows" :key="r.id">
            <td class="nowrap">{{ r.createdAt }}</td>
            <td><b>{{ r.actorName }}</b><div class="muted" style="font-size:10.5px">{{ r.actorRole }}</div></td>
            <td><span class="badge b-gray">{{ r.module }}</span></td>
            <td class="mono" style="font-size:11.5px"><b>{{ statusLabelId(r.action) }}</b></td>
            <td class="mono" style="font-size:11px">{{ r.entityType }}: {{ r.entityId }}</td>
            <td class="mono muted" style="font-size:11px">{{ r.ipAddress || '-' }}</td>
            <td><button class="btn sm" @click="auditDetail = r">Sebelum / Sesudah</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="auditDetail" class="overlay" @click.self="auditDetail = null">
      <div class="modal xl">
        <div class="modal-h">
          <h3>Detail Audit: <span class="mono">{{ auditDetail.action }}</span> ({{ auditDetail.id }})</h3>
          <button class="close-x" @click="auditDetail = null">×</button>
        </div>
        <div class="modal-b stack">
          <div class="row-wrap" style="font-size:12px">
            <span>Aktor: <b>{{ auditDetail.actorName }}</b> ({{ auditDetail.actorRole }})</span>
            <span>· Waktu: <b>{{ auditDetail.createdAt }}</b></span>
            <span>· IP: <code class="mono">{{ auditDetail.ipAddress }}</code></span>
          </div>
          <div class="grid2">
            <div class="card" style="padding:10px;background:#fef2f2">
              <strong style="font-size:12px;color:#991b1b">DATA SEBELUM</strong>
              <pre style="font-size:11px;overflow:auto;max-height:300px;margin:6px 0 0">{{ prettyJson(auditDetail.beforeJson) }}</pre>
            </div>
            <div class="card" style="padding:10px;background:#f0fdf4">
              <strong style="font-size:12px;color:#166534">DATA SESUDAH</strong>
              <pre style="font-size:11px;overflow:auto;max-height:300px;margin:6px 0 0">{{ prettyJson(auditDetail.afterJson) }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- ==================== FULL BACKUP ==================== -->
  <div v-else-if="props.section === 'backup'" class="card stack">
    <div class="card-h" style="margin:0">
      <div>
        <h3>💾 Backup Otomatis Penuh Database & Lampiran</h3>
        <small>Cron harian otomatis pukul 01:00 WITA mem-backup seluruh tabel DB (<code>.json.gz</code>) dan seluruh file fisik lampiran (<code>.tar.gz</code>). Menyimpan {{ backupInfo.keepLatest }} arsip terbaru.</small>
      </div>
      <button class="btn pri sm" :disabled="backupRunning" @click="runBackupNow">
        {{ backupRunning ? 'Memproses Backup...' : '▶ Backup Penuh Sekarang' }}
      </button>
    </div>

    <div class="alert info" style="font-size:12px">
      Folder Backup: <code>{{ backupInfo.backupDir }}</code> · Folder Sumber Lampiran: <code>{{ backupInfo.uploadDir }}</code>
    </div>

    <!-- System Health Strip -->
    <div v-if="healthInfo" class="kpi-grid">
      <div class="kpi" :class="healthInfo.db?.ok ? 'k-done' : 'k-bad'">
        <div class="kl">Database MySQL</div>
        <div class="kv">{{ healthInfo.db?.ok ? 'OK' : 'ERR' }}</div>
        <div class="ks">Latensi {{ healthInfo.db?.latencyMs }} ms</div>
      </div>
      <div class="kpi k-open">
        <div class="kl">Sisa Disk Storage</div>
        <div class="kv" style="font-size:17px">{{ healthInfo.storage?.diskFreeMB != null ? `${(healthInfo.storage.diskFreeMB / 1024).toFixed(1)} GB` : '-' }}</div>
        <div class="ks">Upload dir {{ healthInfo.storage?.uploadDirExists ? 'siap' : 'tidak ada' }}</div>
      </div>
      <div class="kpi" :class="healthInfo.backup?.ageHours != null && healthInfo.backup.ageHours <= 26 ? 'k-done' : 'k-pend'">
        <div class="kl">Umur Backup Terakhir</div>
        <div class="kv">{{ healthInfo.backup?.ageHours != null ? `${healthInfo.backup.ageHours}j` : '-' }}</div>
        <div class="ks">{{ healthInfo.backup?.at || 'Belum ada' }}</div>
      </div>
      <div class="kpi" :class="healthInfo.telegram?.enabled && healthInfo.telegram?.configured ? 'k-done' : 'k-pend'">
        <div class="kl">Bot Telegram</div>
        <div class="kv" style="font-size:16px">{{ healthInfo.telegram?.enabled ? (healthInfo.telegram?.configured ? 'Aktif' : 'Belum lengkap') : 'Nonaktif' }}</div>
        <div class="ks"><a href="/api/docs" target="_blank" style="color:var(--navy2);font-weight:700">API Docs (Swagger) ↗</a></div>
      </div>
    </div>

    <div v-if="verifyResult" class="alert" :class="verifyResult.ok ? 'ok' : 'err'" style="font-size:12.5px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <span><b>{{ verifyResult.ok ? '✅ Verifikasi Valid' : '❌ Verifikasi Gagal' }}</b> — <code class="mono">{{ verifyResult.filename }}</code>: {{ verifyResult.message }} ({{ verifyResult.compressedKB }} KB → {{ verifyResult.uncompressedKB }} KB)</span>
      <button class="btn ghost sm" @click="verifyResult = null">Tutup</button>
    </div>

    <div class="tbl-wrap">
      <table class="tbl">
        <thead>
          <tr><th>Waktu</th><th>Oleh</th><th>Tabel / Baris</th><th>Lampiran</th><th>Ukuran</th><th>Status</th><th>Unduh Arsip</th></tr>
        </thead>
        <tbody>
          <tr v-if="!backupInfo.runs.length"><td colspan="7" class="empty">Belum ada riwayat backup penuh.</td></tr>
          <tr v-for="b in backupInfo.runs" :key="b.id">
            <td class="nowrap">{{ b.createdAt }}</td>
            <td>{{ b.createdBy }}</td>
            <td>{{ b.tableCount }} tabel · <b>{{ b.rowCount }}</b> baris</td>
            <td>{{ b.uploadFileCount }} file</td>
            <td class="nowrap">{{ b.totalSizeKb }} KB</td>
            <td><span class="badge" :class="statusBadgeClass(b.status)">{{ statusLabelId(b.status) }}</span></td>
            <td class="nowrap">
              <div v-if="b.status === 'success'" class="row-wrap" style="gap:4px">
                <a class="btn sm" :href="`/api/backup/download/${encodeURIComponent(b.dbFilename)}`" target="_blank">DB (.json.gz)</a>
                <button class="btn ok sm" @click="verifyBackupFile(b.dbFilename)">🧪 Uji DB</button>
                <a class="btn sm" :href="`/api/backup/download/${encodeURIComponent(b.uploadsFilename)}`" target="_blank">Uploads (.tar.gz)</a>
                <button class="btn ok sm" @click="verifyBackupFile(b.uploadsFilename)">🧪 Uji File</button>
              </div>
              <span v-else class="muted" style="font-size:11px">{{ b.errorMsg }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
