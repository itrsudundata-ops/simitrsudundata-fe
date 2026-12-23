<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import type { LiveTicketDto } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { fmtDateId, priorityBadgeClass } from '../lib/format';

const auth = useAuthStore();
const ui = useUiStore();

const boardEl = ref<HTMLElement | null>(null);
const tickets = ref<LiveTicketDto[]>([]);
const loading = ref(false);
const lastUpdated = ref('');
const knownOpenIds = ref<Set<string> | null>(null);
const soundModalOpen = ref(false);

// Sound settings persisted in localStorage + custom audio in IndexedDB
const soundEnabled = ref(localStorage.getItem('simita_mon_sound') !== '0');
const soundType = ref(localStorage.getItem('simita_mon_tone') || 'chime');
const soundVolume = ref(Number(localStorage.getItem('simita_mon_vol') ?? 0.7));
const customSoundName = ref(localStorage.getItem('simita_mon_custom_name') || '');

let timer: number | undefined;

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('simita_monitor_audio', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('sounds'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveCustomAudio(file: File): Promise<void> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran file audio maksimal 5 MB.');
  const buf = await file.arrayBuffer();
  const db = await openAudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('sounds', 'readwrite');
    tx.objectStore('sounds').put({ blob: new Blob([buf], { type: file.type || 'audio/mpeg' }), name: file.name }, 'custom');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  customSoundName.value = file.name;
  localStorage.setItem('simita_mon_custom_name', file.name);
  soundType.value = 'custom';
  saveSoundPrefs();
}

async function playCustomAudio(): Promise<boolean> {
  try {
    const db = await openAudioDb();
    const item: any = await new Promise((resolve) => {
      const tx = db.transaction('sounds', 'readonly');
      const req = tx.objectStore('sounds').get('custom');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    if (!item?.blob) return false;
    const url = URL.createObjectURL(item.blob);
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, soundVolume.value));
    audio.onended = () => URL.revokeObjectURL(url);
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

async function clearCustomAudio() {
  try {
    const db = await openAudioDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('sounds', 'readwrite');
      tx.objectStore('sounds').delete('custom');
      tx.oncomplete = () => resolve();
    });
  } catch { /* ignore */ }
  customSoundName.value = '';
  localStorage.removeItem('simita_mon_custom_name');
  if (soundType.value === 'custom') soundType.value = 'chime';
  saveSoundPrefs();
  ui.toast('Audio kustom dihapus.');
}

function playBuiltinTone(kind: string) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx();
    const vol = Math.max(0.01, Math.min(1, soundVolume.value)) * 0.25;
    const notes =
      kind === 'alert' ? [880, 660, 880] :
      kind === 'bell' ? [523.25, 783.99] :
      [587.33, 880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'alert' ? 'square' : 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.3);
    });
  } catch { /* autoplay blocked */ }
}

async function playNotification(force = false) {
  if (!force && !soundEnabled.value) return;
  if (soundType.value === 'custom' && (await playCustomAudio())) return;
  playBuiltinTone(soundType.value);
}

function saveSoundPrefs() {
  localStorage.setItem('simita_mon_sound', soundEnabled.value ? '1' : '0');
  localStorage.setItem('simita_mon_tone', soundType.value);
  localStorage.setItem('simita_mon_vol', String(soundVolume.value));
}

async function onCustomAudioPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (!f) return;
  try {
    await saveCustomAudio(f);
    ui.toast(`Audio "${f.name}" disimpan di browser.`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
  input.value = '';
}

const columns = computed(() => [
  { key: 'Open', title: 'Tiket Baru', color: 'var(--open)', items: tickets.value.filter((t) => t.status === 'Open') },
  { key: 'In Progress', title: 'Sedang Dikerjakan', color: 'var(--prog)', items: tickets.value.filter((t) => t.status === 'In Progress') },
  { key: 'Pending', title: 'Menunggu', color: 'var(--pend)', items: tickets.value.filter((t) => t.status === 'Pending') },
  { key: 'Selesai', title: 'Selesai Hari Ini', color: 'var(--done)', items: tickets.value.filter((t) => t.status === 'Selesai') },
]);

async function loadLive() {
  loading.value = true;
  try {
    const rows = await rpc<LiveTicketDto[]>('getLiveTickets', auth.token);
    const openNow = new Set(rows.filter((r) => r.status === 'Open').map((r) => r.noTiket));
    if (knownOpenIds.value !== null) {
      let hasNew = false;
      for (const id of openNow) if (!knownOpenIds.value.has(id)) { hasNew = true; break; }
      if (hasNew) {
        playNotification(false);
        ui.toast('Tiket baru masuk!', 'warn');
      }
    }
    knownOpenIds.value = openNow;
    tickets.value = rows;
    lastUpdated.value = new Date().toLocaleTimeString('id-ID');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    loading.value = false;
  }
}

async function toggleFullscreen() {
  if (!document.fullscreenElement && boardEl.value) {
    await boardEl.value.requestFullscreen?.();
  } else {
    await document.exitFullscreen?.();
  }
}

watch(() => auth.ticketPulse, () => { loadLive(); });

onMounted(() => {
  loadLive();
  // Fallback auto-refresh every 15s even when Socket.IO is idle
  timer = window.setInterval(loadLive, 15000);
});

onUnmounted(() => {
  if (timer) window.clearInterval(timer);
});
</script>

<template>
  <div ref="boardEl" class="monitor-wrap stack">
    <div class="card" style="padding:11px 16px">
      <div class="row-wrap" style="justify-content:space-between">
        <div class="row-wrap">
          <span class="badge" :class="auth.realtimeConnected ? 'b-done' : 'b-prog'">
            ● {{ auth.realtimeConnected ? 'Socket.IO Live' : 'Auto-refresh 15 dtk' }}
          </span>
          <span class="muted" style="font-size:12px">Update terakhir: <b>{{ lastUpdated || '-' }}</b></span>
          <span class="muted" style="font-size:12px">· Total papan: <b>{{ tickets.length }}</b> tiket</span>
        </div>
        <div class="row-wrap">
          <button class="btn sm" @click="soundModalOpen = true">🔊 Pengaturan Suara</button>
          <button class="btn sm" :disabled="loading" @click="loadLive">🔄 Segarkan</button>
          <button class="btn pri sm" @click="toggleFullscreen">⛶ Layar Penuh</button>
        </div>
      </div>
    </div>

    <div class="board-grid">
      <div v-for="col in columns" :key="col.key" class="board-col">
        <div class="col-h" :style="{ borderTopColor: col.color }">
          <strong>{{ col.title }}</strong>
          <span class="col-cnt" :style="{ background: col.color }">{{ col.items.length }}</span>
        </div>
        <div class="col-body">
          <div v-if="!col.items.length" class="empty" style="padding:20px 8px">Tidak ada tiket</div>
          <div v-for="t in col.items" :key="t.noTiket" class="tcard">
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:4px">
              <strong class="mono" style="color:var(--navy)">{{ t.noTiket }}</strong>
              <span class="badge" :class="priorityBadgeClass(t.prioritas)">{{ t.prioritas }}</span>
            </div>
            <div style="font-weight:700;font-size:12.5px;margin-bottom:2px">{{ t.ruangan }}</div>
            <div class="muted" style="font-size:11.5px;margin-bottom:4px">{{ t.kategori }}</div>
            <div style="font-size:12px;line-height:1.4;color:#334155">{{ t.deskripsi }}</div>
            <div class="row-wrap muted" style="justify-content:space-between;font-size:11px;margin-top:7px;padding-top:6px;border-top:1px dashed #e2e8f0">
              <span>{{ fmtDateId(t.tglLapor) }} {{ t.jamLapor }}</span>
              <span>{{ t.petugas || 'Belum ditangani' }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Modal Pengaturan Suara -->
    <div v-if="soundModalOpen" class="overlay" @click.self="soundModalOpen = false">
      <div class="modal" style="max-width:460px">
        <div class="modal-h">
          <h3>🔊 Pengaturan Suara Notifikasi</h3>
          <button class="close-x" @click="soundModalOpen = false">×</button>
        </div>
        <div class="modal-b stack">
          <label class="row-wrap" style="cursor:pointer">
            <input v-model="soundEnabled" type="checkbox" @change="saveSoundPrefs" />
            <span><strong>Aktifkan suara saat tiket baru masuk</strong></span>
          </label>
          <div class="fg">
            <label>Pilih Nada Notifikasi</label>
            <select v-model="soundType" @change="saveSoundPrefs">
              <option value="chime">Chime (Lembut)</option>
              <option value="bell">Bell (2 Nada)</option>
              <option value="alert">Alert (Tegas)</option>
              <option value="custom" :disabled="!customSoundName">Audio Kustom {{ customSoundName ? `(${customSoundName})` : '(Belum diunggah)' }}</option>
            </select>
          </div>
          <div class="fg">
            <label>Volume: {{ Math.round(soundVolume * 100) }}%</label>
            <input v-model.number="soundVolume" type="range" min="0" max="1" step="0.05" @input="saveSoundPrefs" />
          </div>
          <div class="fg">
            <label>Unggah Audio Kustom (MP3/WAV/OGG/M4A/AAC/WEBM, maks. 5 MB)</label>
            <input type="file" accept=".mp3,.wav,.ogg,.m4a,.aac,.webm,audio/*" @change="onCustomAudioPicked" />
            <div v-if="customSoundName" class="row-wrap" style="margin-top:6px;font-size:12px">
              <span>File tersimpan: <b>{{ customSoundName }}</b></span>
              <button class="btn danger sm" @click="clearCustomAudio">Hapus</button>
            </div>
          </div>
        </div>
        <div class="modal-f">
          <button class="btn pri" @click="playNotification(true)">▶ Uji Suara</button>
          <button class="btn" @click="soundModalOpen = false">Selesai</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.monitor-wrap:fullscreen { background: var(--bg); padding: 16px; overflow-y: auto; }
.board-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; align-items: start; }
.board-col { background: #fff; border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); overflow: hidden; min-height: 420px; display: flex; flex-direction: column; }
.col-h { border-top: 4px solid var(--navy2); padding: 11px 13px; border-bottom: 1px solid var(--line); display: flex; align-items: center; justify-content: space-between; font-size: 13.5px; color: var(--navy); }
.col-cnt { color: #fff; font-weight: 800; font-size: 11.5px; padding: 2px 9px; border-radius: 999px; }
.col-body { padding: 10px; display: flex; flex-direction: column; gap: 9px; max-height: 70vh; overflow-y: auto; background: #f8fbfa; flex: 1; }
.tcard { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 11px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
@media (max-width: 1100px) { .board-grid { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 640px) { .board-grid { grid-template-columns: 1fr; } }
</style>
