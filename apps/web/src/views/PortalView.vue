<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import type { CategoryOptionDto } from '@simita/shared';
import { compressPhotoToJpegBase64, rpc } from '../lib/api';
import { fmtDateId, statusBadgeClass } from '../lib/format';
import { canInstallPwa, promptInstallPwa } from '../lib/pwa';
import { useUiStore } from '../stores/ui';
import QrScannerModal from '../components/QrScannerModal.vue';

const route = useRoute();

const ui = useUiStore();
const HIST_KEY = 'simita_portal_history';
const DEV_KEY = 'simita_portal_device';

function getDeviceId(): string {
  let d = localStorage.getItem(DEV_KEY);
  if (!d) {
    d = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(DEV_KEY, d);
  }
  return d;
}

const tab = ref<'buat' | 'cek' | 'riwayat' | 'faq'>('buat');
const closedMsg = ref('');
const judul = ref('SIMITA - Sistem Manajemen IT Terpadu');
const rooms = ref<string[]>([]);
const categories = ref<CategoryOptionDto[]>([]);
const maxFiles = ref(3);

// Form Buat
const pelapor = ref('');
const ruangan = ref('');
const kontak = ref('');
const catSearch = ref('');
const catDropdownOpen = ref(false);
const selectedCat = ref<CategoryOptionDto | null>(null);
const deskripsi = ref('');
const mendesak = ref(false);
const website = ref(''); // honeypot
const photos = ref<Array<{ name: string; base64: string; preview: string }>>([]);
const picInfo = ref<{ groupName: string; members: string[] } | null>(null);
const picLoading = ref(false);
const createErr = ref('');
const submitting = ref(false);
const createdResult = ref<{ noTiket: string; tglLapor: string; jamLapor: string; picGroupName: string; linkedAssetCode?: string; lampiranGagal: number } | null>(null);

// QR Asset Scan
const qrOpen = ref(false);
const scannedAsset = ref<{ id: string; asset_code: string; asset_name: string; asset_type: string; room_name: string } | null>(null);
const qrLoading = ref(false);

async function resolveQrAsset(rawValue: string) {
  qrOpen.value = false;
  qrLoading.value = true;
  createErr.value = '';
  try {
    const res = await rpc('portalAssetByQr', rawValue);
    scannedAsset.value = res;
    tab.value = 'buat';
    createdResult.value = null;
    if (res.room_name) {
      if (!rooms.value.includes(res.room_name)) rooms.value.push(res.room_name);
      ruangan.value = res.room_name;
      picInfo.value = res.picInfo || null;
    }
    const hwCat = categories.value.find((c) => c.parent.toLowerCase().includes('hardware') || c.label.toLowerCase().includes('hardware'));
    if (hwCat && !selectedCat.value) pickCat(hwCat);
    if (!deskripsi.value.trim()) {
      deskripsi.value = `[${res.asset_code}] ${res.asset_name} (${res.asset_type}) mengalami kendala: `;
    }
    ui.toast(`Aset terdeteksi: ${res.asset_code} — ${res.asset_name}`);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    qrLoading.value = false;
  }
}

// FAQ / Knowledge Base Publik
const faqQuery = ref('');
const faqLoading = ref(false);
const faqArticles = ref<any[]>([]);
const faqFrequent = ref<any[]>([]);
const faqOpenId = ref('');
const faqHelpedIds = ref<string[]>([]);

async function loadFaq() {
  faqLoading.value = true;
  try {
    const res = await rpc('kbPublicList', faqQuery.value.trim());
    faqArticles.value = res.articles || [];
    faqFrequent.value = res.frequent || [];
  } catch {
    faqArticles.value = [];
  } finally {
    faqLoading.value = false;
  }
}

async function markHelpful(id: string) {
  if (faqHelpedIds.value.includes(id)) return;
  try {
    const res = await rpc('kbMarkHelpful', id);
    faqHelpedIds.value.push(id);
    const art = faqArticles.value.find((a) => a.id === id);
    if (art) art.helpfulCount = res.helpfulCount;
    ui.toast('Terima kasih atas masukannya!');
  } catch { /* ignore */ }
}

function reportFromFaq(category: string) {
  tab.value = 'buat';
  if (category) {
    const found = categories.value.find((c) => c.label.toLowerCase() === category.toLowerCase());
    if (found) pickCat(found);
  }
}

async function installApp() {
  const ok = await promptInstallPwa();
  if (ok) ui.toast('SIMITA berhasil dipasang di perangkat Anda!');
}

// Smart Assist: Category suggestions, contextual FAQ, duplicate ticket detection
const assist = ref<{ suggestions: CategoryOptionDto[]; faqs: any[]; duplicates: any[] }>({
  suggestions: [], faqs: [], duplicates: [],
});
let assistTimer: number | undefined;

function scheduleSmartAssist() {
  if (assistTimer) window.clearTimeout(assistTimer);
  const r = ruangan.value.trim();
  const d = deskripsi.value.trim();
  if (!r && d.length < 4) {
    assist.value = { suggestions: [], faqs: [], duplicates: [] };
    return;
  }
  assistTimer = window.setTimeout(async () => {
    try {
      const res = await rpc('portalSmartAssist', r, d);
      assist.value = {
        suggestions: res?.suggestions || [],
        faqs: res?.faqs || [],
        duplicates: res?.duplicates || [],
      };
    } catch {
      assist.value = { suggestions: [], faqs: [], duplicates: [] };
    }
  }, 380);
}

// Form Cek
const trackNo = ref('');
const trackLoading = ref(false);
const trackErr = ref('');
const trackData = ref<any | null>(null);
const revStars = ref(0);
const revText = ref('');
const revSaving = ref(false);

// Riwayat lokal
const history = ref<Array<{ noTiket: string; tglLapor: string; jamLapor: string; ruangan: string; kategori: string }>>([]);

const filteredCategories = computed(() => {
  const q = catSearch.value.trim().toLowerCase();
  if (!q) return categories.value;
  return categories.value.filter(
    (c) => c.label.toLowerCase().includes(q) || c.parent.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q),
  );
});

const stepIndex = computed(() => {
  const st = String(trackData.value?.status || '');
  if (st === 'Selesai') return 3;
  if (st === 'In Progress' || st === 'Pending') return 2;
  return 1;
});

const starLabels = ['', 'Sangat Kurang', 'Kurang', 'Cukup', 'Baik', 'Sangat Puas'];

function loadHistory() {
  try {
    history.value = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
  } catch {
    history.value = [];
  }
}

function pushHistory(entry: { noTiket: string; tglLapor: string; jamLapor: string; ruangan: string; kategori: string }) {
  const list = history.value.filter((x) => x.noTiket !== entry.noTiket);
  list.unshift(entry);
  history.value = list.slice(0, 30);
  localStorage.setItem(HIST_KEY, JSON.stringify(history.value));
}

async function initPortal() {
  loadHistory();
  try {
    const res = await rpc('portalInit');
    judul.value = res.judul || judul.value;
    rooms.value = res.ruangan || [];
    categories.value = res.kategori || [];
    maxFiles.value = res.maxFiles || 3;
  } catch (err) {
    closedMsg.value = (err as Error).message;
  }
}

async function onRoomChange() {
  picInfo.value = null;
  scheduleSmartAssist();
  if (!ruangan.value) return;
  picLoading.value = true;
  try {
    picInfo.value = await rpc('portalPicForRoom', ruangan.value);
  } catch {
    picInfo.value = null;
  } finally {
    picLoading.value = false;
  }
}

function pickCat(c: CategoryOptionDto) {
  selectedCat.value = c;
  catSearch.value = c.label;
  catDropdownOpen.value = false;
}

async function onPickPhotos(e: Event) {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  for (const f of files) {
    if (photos.value.length >= maxFiles.value) {
      ui.toast(`Maksimal ${maxFiles.value} foto lampiran.`, 'warn');
      break;
    }
    if (!f.type.startsWith('image/')) {
      ui.toast(`"${f.name}" bukan file gambar.`, 'warn');
      continue;
    }
    try {
      const b64 = await compressPhotoToJpegBase64(f, 1280, 0.78);
      photos.value.push({ name: f.name, base64: b64, preview: `data:image/jpeg;base64,${b64}` });
    } catch (err) {
      ui.toast((err as Error).message, 'err');
    }
  }
  input.value = '';
}

async function submitTicket() {
  createErr.value = '';
  if (!pelapor.value.trim()) { createErr.value = 'Nama pelapor wajib diisi.'; return; }
  if (!ruangan.value) { createErr.value = 'Ruangan wajib dipilih.'; return; }
  if (!selectedCat.value) { createErr.value = 'Pilih Jenis Kendala (Induk — Subjenis) dari daftar.'; return; }
  if (deskripsi.value.trim().length < 10) { createErr.value = 'Deskripsi kendala minimal 10 karakter.'; return; }

  submitting.value = true;
  try {
    const res = await rpc('portalCreate', {
      pelapor: pelapor.value.trim(),
      ruangan: ruangan.value,
      kontak: kontak.value.trim(),
      kategoriInduk: selectedCat.value.parent,
      kategoriSub: selectedCat.value.sub,
      deskripsi: deskripsi.value.trim(),
      mendesak: mendesak.value,
      website: website.value,
      device: getDeviceId(),
      assetId: scannedAsset.value?.id || '',
      files: photos.value.map((p) => ({ base64: p.base64 })),
    });
    createdResult.value = res;
    pushHistory({
      noTiket: res.noTiket,
      tglLapor: res.tglLapor,
      jamLapor: res.jamLapor,
      ruangan: ruangan.value,
      kategori: selectedCat.value.label,
    });
    ui.toast(`Laporan berhasil dikirim: ${res.noTiket}`);
  } catch (err) {
    createErr.value = (err as Error).message;
  } finally {
    submitting.value = false;
  }
}

function resetCreate() {
  createdResult.value = null;
  pelapor.value = '';
  kontak.value = '';
  deskripsi.value = '';
  mendesak.value = false;
  selectedCat.value = null;
  catSearch.value = '';
  photos.value = [];
  scannedAsset.value = null;
  assist.value = { suggestions: [], faqs: [], duplicates: [] };
  createErr.value = '';
}

async function copyNo(no: string) {
  try {
    await navigator.clipboard.writeText(no);
    ui.toast(`Nomor tiket ${no} disalin.`);
  } catch {
    ui.toast(`Nomor tiket: ${no}`, 'warn');
  }
}

async function checkTicket(overrideNo?: string) {
  if (overrideNo) {
    trackNo.value = overrideNo;
    tab.value = 'cek';
  }
  trackErr.value = '';
  trackData.value = null;
  revStars.value = 0;
  revText.value = '';
  const no = trackNo.value.trim().toUpperCase();
  if (!no) { trackErr.value = 'Masukkan nomor tiket Anda.'; return; }
  trackLoading.value = true;
  try {
    trackData.value = await rpc('portalTrack', no, getDeviceId());
  } catch (err) {
    trackErr.value = (err as Error).message;
  } finally {
    trackLoading.value = false;
  }
}

async function sendReview() {
  if (!trackData.value) return;
  if (revStars.value < 1) { ui.toast('Pilih rating 1–5 bintang terlebih dahulu.', 'warn'); return; }
  revSaving.value = true;
  try {
    const res = await rpc('portalReview', trackData.value.noTiket, revStars.value, revText.value.trim(), getDeviceId());
    trackData.value = {
      ...trackData.value,
      rating: res.rating,
      ulasan: res.ulasan,
      waktuUlasan: res.waktuUlasan,
    };
    ui.toast('Terima kasih atas ulasan Anda!');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    revSaving.value = false;
  }
}

onMounted(async () => {
  await initPortal();
  void loadFaq();
  const assetParam = typeof route.query.asset === 'string' ? route.query.asset : typeof route.query.inventory_asset === 'string' ? route.query.inventory_asset : '';
  if (assetParam) {
    await resolveQrAsset(assetParam);
  } else if (route.query.scan === '1') {
    qrOpen.value = true;
  }
});
</script>

<template>
  <div class="portal-page">
    <div class="hero">
      <div class="hero-in">
        <div class="logo"><img src="/assets/logo-rsud.png" alt="Logo RSUD Undata" /></div>
        <div style="flex:1">
          <h1>Portal Pelaporan IT</h1>
          <p>{{ judul }} · RSUD Undata Palu</p>
        </div>
        <button v-if="canInstallPwa" class="btn ok sm" style="flex:none" @click="installApp">📲 Pasang</button>
      </div>
    </div>

    <div class="wrap">
      <div v-if="closedMsg" class="card" style="text-align:center;padding:34px">
        <div style="font-size:36px;margin-bottom:8px">🔒</div>
        <h2>Portal Pelaporan Sedang Ditutup</h2>
        <p class="muted">{{ closedMsg }}</p>
      </div>

      <template v-else>
        <div class="tabs" style="grid-template-columns:repeat(4,1fr)">
          <button class="tab" :class="{ on: tab === 'buat' }" @click="tab = 'buat'">📝 Buat</button>
          <button class="tab" :class="{ on: tab === 'cek' }" @click="tab = 'cek'">🔎 Cek Tiket</button>
          <button class="tab" :class="{ on: tab === 'faq' }" @click="tab = 'faq'; loadFaq()">📚 Panduan</button>
          <button class="tab" :class="{ on: tab === 'riwayat' }" @click="tab = 'riwayat'">🕘 Riwayat ({{ history.length }})</button>
        </div>

        <!-- TAB BUAT -->
        <div v-show="tab === 'buat'" class="card">
          <div v-if="createdResult" class="ok-box">
            <div class="tick">✓</div>
            <h2>Laporan Berhasil Dikirim!</h2>
            <p class="muted">Simpan nomor tiket berikut untuk memantau status penanganan:</p>
            <div class="nomor">{{ createdResult.noTiket }}</div>
            <div class="row-wrap" style="justify-content:center;margin:8px 0 12px">
              <button class="btn pri sm" @click="copyNo(createdResult.noTiket)">📋 Salin Nomor</button>
              <button class="btn sm" @click="checkTicket(createdResult.noTiket)">🔎 Pantau Tiket</button>
            </div>
            <div v-if="createdResult.picGroupName" class="alert info" style="text-align:left;max-width:440px;margin:10px auto">
              Tiket otomatis ditautkan ke kelompok PIC: <b>{{ createdResult.picGroupName }}</b>
            </div>
            <div v-if="createdResult.linkedAssetCode" class="alert ok" style="text-align:left;max-width:440px;margin:10px auto">
              Tiket otomatis ditautkan ke aset perangkat: <b class="mono">{{ createdResult.linkedAssetCode }}</b>
            </div>
            <div v-if="createdResult.lampiranGagal > 0" class="alert warn" style="max-width:440px;margin:10px auto">
              {{ createdResult.lampiranGagal }} lampiran gagal diunggah, namun tiket Anda tetap tersimpan.
            </div>
            <button class="btn ghost" style="margin-top:8px" @click="resetCreate">+ Buat Laporan Baru</button>
          </div>

          <form v-else @submit.prevent="submitTicket">
            <div class="row-wrap" style="justify-content:space-between;align-items:flex-start;margin-bottom:10px">
              <div>
                <h2 style="margin:0">Form Laporan Kendala IT</h2>
                <p class="sub" style="margin:2px 0 0">Tidak perlu login. Jelaskan kendala atau scan QR pada perangkat.</p>
              </div>
              <button type="button" class="btn warn sm" :disabled="qrLoading" @click="qrOpen = true">
                {{ qrLoading ? 'Memuat aset...' : '📷 Scan QR Aset' }}
              </button>
            </div>

            <div v-if="scannedAsset" class="alert ok" style="margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div>
                <strong>💻 Aset Terdeteksi: <span class="mono">{{ scannedAsset.asset_code }}</span></strong><br />
                <span>{{ scannedAsset.asset_name }} ({{ scannedAsset.asset_type }}) — {{ scannedAsset.room_name }}</span>
              </div>
              <button type="button" class="btn ghost sm" @click="scannedAsset = null">Lepas</button>
            </div>

            <!-- Honeypot anti-spam -->
            <input v-model="website" type="text" class="hp" tabindex="-1" autocomplete="off" />

            <div class="f-grid2">
              <div class="fg">
                <label class="req">Nama Pelapor</label>
                <input v-model="pelapor" type="text" maxlength="80" placeholder="Contoh: Ns. Rahma" />
              </div>
              <div class="fg">
                <label>Kontak / No. HP / Ext.</label>
                <input v-model="kontak" type="tel" maxlength="40" placeholder="Opsional (memudahkan konfirmasi)" />
              </div>
            </div>

            <div class="fg" style="margin-top:12px">
              <label class="req">Ruangan</label>
              <select v-model="ruangan" @change="onRoomChange">
                <option value="">-- Pilih Ruangan --</option>
                <option v-for="r in rooms" :key="r" :value="r">{{ r }}</option>
              </select>
              <div v-if="picLoading" class="muted" style="font-size:12px;margin-top:4px">Memeriksa kelompok PIC ruangan...</div>
              <div v-else-if="picInfo" class="pic-info">
                <strong>👥 Kelompok PIC: {{ picInfo.groupName }}</strong><br />
                <span>Anggota aktif: {{ picInfo.members.length ? picInfo.members.join(', ') : '-' }}</span>
              </div>
            </div>

            <div class="fg" style="margin-top:12px;position:relative">
              <label class="req">Jenis Kendala (Cari Induk — Subjenis)</label>
              <input
                v-model="catSearch"
                type="text"
                placeholder="Ketik untuk mencari jenis kendala..."
                @focus="catDropdownOpen = true"
                @input="selectedCat = null; catDropdownOpen = true"
              />
              <div v-if="catDropdownOpen && filteredCategories.length" class="cat-dd">
                <button
                  v-for="c in filteredCategories"
                  :key="`${c.parentId}-${c.id}`"
                  type="button"
                  class="cat-opt"
                  @mousedown.prevent="pickCat(c)"
                >
                  <span class="muted">{{ c.parent }} — </span><strong>{{ c.sub }}</strong>
                </button>
              </div>
              <div v-if="selectedCat" style="font-size:11.5px;color:var(--done);font-weight:600;margin-top:3px">
                ✓ Terpilih: {{ selectedCat.label }}
              </div>
            </div>

            <div class="fg" style="margin-top:12px">
              <label class="req">Deskripsi Kendala</label>
              <textarea
                v-model="deskripsi"
                rows="4"
                maxlength="1500"
                placeholder="Jelaskan kendala secara singkat (minimal 10 karakter), misalnya pesan error atau PC yang bermasalah..."
                @input="scheduleSmartAssist"
              ></textarea>
            </div>

            <!-- Smart Category Suggestions -->
            <div v-if="assist.suggestions.length && !selectedCat" class="card" style="margin-top:10px;padding:10px 12px;background:#f0faf8;border:1px solid #bfe5e0">
              <div style="font-size:11.5px;font-weight:700;color:var(--navy);margin-bottom:5px">✨ Saran Jenis Kendala Otomatis (klik untuk memilih):</div>
              <div class="row-wrap" style="gap:6px">
                <button
                  v-for="s in assist.suggestions"
                  :key="`${s.parentId}-${s.id}`"
                  type="button"
                  class="btn sm"
                  style="background:#fff;border-color:var(--navy3);color:var(--navy)"
                  @click="pickCat(s)"
                >
                  + {{ s.label }}
                </button>
              </div>
            </div>

            <!-- Contextual Public FAQ Tips -->
            <div v-if="assist.faqs.length" class="card" style="margin-top:10px;padding:10px 12px;background:#eff6ff;border:1px solid #bfdbfe">
              <div style="font-size:11.5px;font-weight:700;color:#1e40af;margin-bottom:4px">💡 Coba Solusi Cepat Ini Sebelum Melapor:</div>
              <div v-for="f in assist.faqs" :key="f.id" style="font-size:12px;margin-top:6px;padding-top:6px;border-top:1px solid #dbeafe">
                <b>{{ f.title }}</b>
                <div style="white-space:pre-wrap;color:#1e3a8a;margin-top:2px">{{ f.solution.slice(0, 240) }}{{ f.solution.length > 240 ? '…' : '' }}</div>
                <button type="button" class="btn ghost sm" style="padding:2px 0;color:#1d4ed8" @click="tab = 'faq'; faqQuery = ''; faqOpenId = f.id; loadFaq()">Baca lengkap →</button>
              </div>
            </div>

            <!-- Privacy-Safe Duplicate Ticket Warning -->
            <div v-if="assist.duplicates.length" class="alert warn" style="margin-top:10px;font-size:12px">
              <strong>⚠️ Ada tiket aktif serupa di ruangan {{ ruangan }}:</strong>
              <div v-for="dup in assist.duplicates" :key="dup.noTiket" class="row-wrap" style="justify-content:space-between;margin-top:5px;background:#fff;border-radius:7px;padding:5px 8px;border:1px solid #fde68a">
                <div>
                  <span class="mono" style="font-weight:700">{{ dup.noTiket }}</span>
                  · {{ dup.kategori }} <span class="badge" :class="statusBadgeClass(dup.status)" style="margin-left:4px">{{ dup.status }}</span>
                </div>
                <button type="button" class="btn sm" @click="checkTicket(dup.noTiket)">Pantau</button>
              </div>
            </div>

            <label class="chk">
              <input v-model="mendesak" type="checkbox" />
              <span><strong>Mendesak (Urgent)</strong> — Centang bila kendala menghambat langsung pelayanan pasien.</span>
            </label>

            <div style="margin-top:14px">
              <label style="display:block;font-size:12px;font-weight:700;color:#334155;margin-bottom:6px">Foto Lampiran (Opsional, maks. {{ maxFiles }} foto, dikompres otomatis)</label>
              <label class="drop">
                📷 <b>Klik untuk memilih foto</b> (JPG/PNG/WEBP)
                <input type="file" accept="image/*" multiple style="display:none" @change="onPickPhotos" />
              </label>
              <div v-if="photos.length" class="thumbs">
                <div v-for="(p, idx) in photos" :key="idx" class="th">
                  <img :src="p.preview" :alt="p.name" />
                  <button type="button" @click="photos.splice(idx, 1)">×</button>
                </div>
              </div>
            </div>

            <div v-if="createErr" class="alert err" style="margin-top:12px">{{ createErr }}</div>

            <button class="btn pri" type="submit" :disabled="submitting" style="width:100%;padding:12px;margin-top:16px;font-size:14.5px">
              {{ submitting ? 'Mengirim Laporan...' : '🚀 Kirim Laporan Kendala' }}
            </button>
          </form>
        </div>

        <!-- TAB CEK -->
        <div v-show="tab === 'cek'" class="card">
          <h2>Cek Status Tiket</h2>
          <p class="sub">Demi privasi, hanya ringkasan nomor, waktu lapor, jenis kendala, status, dan waktu selesai yang ditampilkan.</p>

          <form class="row-wrap" @submit.prevent="checkTicket()">
            <input v-model="trackNo" type="text" class="inp mono" style="flex:1;text-transform:uppercase;padding:10px 12px" placeholder="Contoh: TKT-260401-01" />
            <button class="btn pri" type="submit" :disabled="trackLoading" style="padding:10px 18px">
              {{ trackLoading ? 'Mencari...' : '🔎 Cek Status' }}
            </button>
          </form>

          <div v-if="history.length" style="margin-top:10px;font-size:12px" class="muted">
            Tiket terakhir:
            <button v-for="h in history.slice(0, 5)" :key="h.noTiket" class="chip" style="margin:3px 4px 0 0;font-family:Consolas,monospace" @click="checkTicket(h.noTiket)">
              {{ h.noTiket }}
            </button>
          </div>

          <div v-if="trackErr" class="alert err" style="margin-top:14px">{{ trackErr }}</div>

          <div v-if="trackData" style="margin-top:18px">
            <div class="row-wrap" style="justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:10px">
              <div>
                <div class="muted" style="font-size:11.5px">Nomor Tiket</div>
                <strong class="mono" style="font-size:18px;color:var(--navy)">{{ trackData.noTiket }}</strong>
              </div>
              <span class="badge" :class="statusBadgeClass(trackData.status)" style="font-size:12.5px;padding:5px 13px">
                {{ trackData.status }}
              </span>
            </div>

            <!-- 3-step stepper -->
            <div class="steps">
              <div class="stp" :class="{ on: stepIndex >= 1, nx: stepIndex >= 2 }"><i>1</i><span>Diterima</span></div>
              <div class="stp" :class="{ on: stepIndex >= 2, nx: stepIndex >= 3 }"><i>2</i><span>Diproses</span></div>
              <div class="stp" :class="{ on: stepIndex >= 3 }"><i>3</i><span>Selesai</span></div>
            </div>

            <dl class="dl">
              <dt>Waktu Lapor</dt>
              <dd>{{ fmtDateId(trackData.tglLapor) }} {{ trackData.jamLapor }}</dd>
              <dt>Jenis Kendala</dt>
              <dd>{{ trackData.kategori || '-' }}</dd>
              <dt>Status</dt>
              <dd>{{ trackData.status }}</dd>
              <dt>Waktu Selesai</dt>
              <dd>{{ trackData.tglSelesai ? `${fmtDateId(trackData.tglSelesai)} ${trackData.jamSelesai}` : '-' }}</dd>
            </dl>

            <!-- Ulasan sudah dikirim -->
            <div v-if="trackData.rating >= 1" class="rev-done">
              <div class="row-wrap" style="justify-content:space-between">
                <strong style="color:#166534">✓ Ulasan Anda Telah Diterima</strong>
                <span style="color:#f59e0b;font-size:18px;letter-spacing:2px">{{ '★'.repeat(trackData.rating) }}{{ '☆'.repeat(5 - trackData.rating) }}</span>
              </div>
              <p v-if="trackData.ulasan" style="margin:6px 0 0;font-size:13px">{{ trackData.ulasan }}</p>
              <div class="muted" style="font-size:11px;margin-top:4px">{{ trackData.waktuUlasan }}</div>
            </div>

            <!-- Form Ulasan 1-5 Bintang jika Selesai dan belum diulas -->
            <div v-else-if="trackData.status === 'Selesai'" class="rev-box">
              <h3>⭐ Beri Ulasan Penanganan</h3>
              <p>Tiket telah selesai. Bagaimana kepuasan Anda terhadap layanan tim SIMRS? (Hanya dapat dikirim 1 kali)</p>
              <div class="rev-stars">
                <button v-for="n in 5" :key="n" type="button" class="rev-star" :class="{ on: n <= revStars }" @click="revStars = n">★</button>
                <span v-if="revStars" class="rev-lbl">{{ starLabels[revStars] }}</span>
              </div>
              <textarea v-model="revText" class="inp" rows="3" maxlength="1000" placeholder="Tulis saran atau komentar (opsional)..."></textarea>
              <button class="btn ok" style="margin-top:10px;width:100%" :disabled="revSaving" @click="sendReview">
                {{ revSaving ? 'Mengirim Ulasan...' : 'Kirim Ulasan' }}
              </button>
            </div>
          </div>
        </div>

        <!-- TAB PANDUAN / FAQ -->
        <div v-show="tab === 'faq'" class="card stack">
          <div>
            <h2 style="margin:0">📚 Panduan Mandiri & FAQ Cepat</h2>
            <p class="sub" style="margin:2px 0 12px">Coba langkah berikut untuk kendala umum sebelum membuat laporan tiket.</p>
            <form class="row-wrap" @submit.prevent="loadFaq">
              <input v-model="faqQuery" type="search" class="inp" style="flex:1;padding:10px 12px" placeholder="Cari kendala (mis: printer, login, jaringan)..." />
              <button class="btn pri sm" type="submit" :disabled="faqLoading" style="padding:10px 16px">Cari</button>
            </form>
          </div>

          <div v-if="faqLoading" class="empty">Memuat panduan...</div>
          <div v-else-if="!faqArticles.length && !faqFrequent.length" class="empty">Belum ada panduan yang cocok dengan pencarian Anda.</div>
          <template v-else>
            <div v-if="faqArticles.length" class="stack" style="gap:8px">
              <div v-for="a in faqArticles" :key="a.id" class="card" style="padding:12px 14px;border-left:4px solid var(--navy2)">
                <div class="row-wrap" style="justify-content:space-between;cursor:pointer" @click="faqOpenId = faqOpenId === a.id ? '' : a.id">
                  <div>
                    <div class="muted" style="font-size:11px">{{ a.category || 'Panduan Umum' }}</div>
                    <strong style="color:var(--navy);font-size:14px">{{ a.title }}</strong>
                  </div>
                  <span style="font-weight:700;color:var(--navy2)">{{ faqOpenId === a.id ? '▲' : '▼' }}</span>
                </div>
                <div v-if="faqOpenId === a.id" class="stack" style="gap:8px;margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
                  <div v-if="a.symptoms" class="muted" style="font-size:12px"><b>Gejala:</b> {{ a.symptoms }}</div>
                  <div style="white-space:pre-wrap;font-size:13px;line-height:1.55">{{ a.solution }}</div>
                  <div class="row-wrap" style="justify-content:space-between;margin-top:4px">
                    <button class="btn sm" :disabled="faqHelpedIds.includes(a.id)" @click="markHelpful(a.id)">
                      👍 Membantu ({{ a.helpfulCount }})
                    </button>
                    <button class="btn pri sm" @click="reportFromFaq(a.category)">Belum teratasi? Buat Laporan →</button>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="faqFrequent.length" style="margin-top:6px">
              <div style="font-size:12px;font-weight:700;color:var(--navy);margin-bottom:6px">💡 Solusi Populer dari Tiket Selesai</div>
              <div class="stack" style="gap:6px">
                <div v-for="f in faqFrequent" :key="f.key" style="padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:#f8fafc;font-size:12.5px">
                  <div class="row-wrap" style="justify-content:space-between">
                    <b>{{ f.category }}</b>
                    <span class="badge b-info">{{ f.count }}× terselesaikan</span>
                  </div>
                  <div style="white-space:pre-wrap;margin-top:4px;color:#334155">{{ f.solution }}</div>
                </div>
              </div>
            </div>
          </template>
        </div>

        <!-- TAB RIWAYAT -->
        <div v-show="tab === 'riwayat'" class="card">
          <div class="card-h">
            <div>
              <h2>Riwayat Laporan Perangkat Ini</h2>
              <small>Tersimpan secara lokal di browser perangkat Anda.</small>
            </div>
          </div>
          <div v-if="!history.length" class="empty">Belum ada riwayat laporan dari perangkat ini.</div>
          <div v-else class="stack" style="gap:8px">
            <div v-for="h in history" :key="h.noTiket" class="card" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <div>
                <div class="mono" style="font-weight:700;color:var(--navy)">{{ h.noTiket }}</div>
                <div style="font-size:12.5px">{{ h.ruangan }} · <span class="muted">{{ h.kategori }}</span></div>
                <div class="muted" style="font-size:11.5px">{{ fmtDateId(h.tglLapor) }} {{ h.jamLapor }}</div>
              </div>
              <button class="btn pri sm" @click="checkTicket(h.noTiket)">Cek Status</button>
            </div>
          </div>
        </div>
      </template>
    </div>
    <QrScannerModal v-if="qrOpen" @close="qrOpen = false" @decoded="resolveQrAsset" />
  </div>
</template>

<style scoped>
.portal-page { min-height: 100vh; background: var(--bg); padding-bottom: 40px; }
.hero { background: linear-gradient(135deg, #0e3b38 0%, #15514d 55%, #3f9a8f 100%); color: #fff; padding: 22px 16px 56px; border-radius: 0 0 24px 24px; }
.hero-in { max-width: 720px; margin: 0 auto; display: flex; align-items: center; gap: 14px; }
.logo { width: 54px; height: 54px; border-radius: 14px; background: #fff; display: flex; align-items: center; justify-content: center; flex: none; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25); }
.logo img { width: 36px; height: auto; }
.hero h1 { margin: 0; font-size: 20px; font-weight: 800; }
.hero p { margin: 2px 0 0; font-size: 12.5px; color: #b7e4dd; }
.wrap { max-width: 720px; margin: -24px auto 28px; padding: 0 14px; }
.tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
.tab { border: none; background: #fff; border-radius: 11px; padding: 12px 8px; font-size: 13px; font-weight: 700; color: var(--mut); box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1); }
.tab.on { background: var(--navy2); color: #fff; box-shadow: 0 6px 16px rgba(38, 135, 126, 0.35); }
.sub { margin: 2px 0 16px; font-size: 12.5px; color: var(--mut); }
.hp { position: absolute; left: -9999px; opacity: 0; height: 0; overflow: hidden; }
.pic-info { margin-top: 7px; padding: 9px 12px; border: 1px solid #cce8e3; border-radius: 9px; background: #f0faf8; color: #15514d; font-size: 12.5px; }
.cat-dd { position: absolute; left: 0; right: 0; top: 100%; z-index: 30; max-height: 230px; overflow-y: auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 9px; box-shadow: var(--shadow-lg); margin-top: 3px; }
.cat-opt { width: 100%; text-align: left; border: none; background: #fff; padding: 9px 12px; border-bottom: 1px solid #f1f5f9; font-size: 12.5px; }
.cat-opt:hover { background: #eef8f6; }
.chk { display: flex; gap: 10px; align-items: flex-start; background: #fff7ed; border: 1px solid #fed7aa; border-radius: 10px; padding: 10px 12px; margin-top: 14px; font-size: 12.5px; cursor: pointer; }
.drop { display: block; border: 2px dashed #cbd5e1; border-radius: 11px; padding: 14px; text-align: center; color: var(--mut); background: #f8fafc; cursor: pointer; font-size: 13px; }
.thumbs { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.th { position: relative; width: 76px; height: 76px; border-radius: 10px; overflow: hidden; border: 1px solid var(--line); }
.th img { width: 100%; height: 100%; object-fit: cover; }
.th button { position: absolute; top: 2px; right: 2px; width: 22px; height: 22px; border: none; border-radius: 50%; background: rgba(15, 23, 42, 0.78); color: #fff; font-size: 13px; }
.ok-box { text-align: center; padding: 12px 6px; }
.tick { width: 64px; height: 64px; border-radius: 50%; background: #eaf6e3; color: var(--done); font-size: 32px; display: flex; align-items: center; justify-content: center; margin: 0 auto 10px; }
.nomor { display: inline-block; font-family: Consolas, monospace; font-size: 24px; font-weight: 800; color: var(--navy); background: #eef8f6; border: 2px dashed var(--navy3); border-radius: 12px; padding: 9px 18px; margin: 10px 0 6px; user-select: all; }
.steps { display: flex; margin: 18px 0 8px; }
.stp { flex: 1; text-align: center; position: relative; font-size: 12px; color: var(--mut); font-weight: 600; }
.stp i { display: block; width: 26px; height: 26px; border-radius: 50%; background: #e2e8f0; color: #fff; font-style: normal; line-height: 26px; margin: 0 auto 5px; font-weight: 800; position: relative; z-index: 1; }
.stp:not(:last-child)::after { content: ''; position: absolute; top: 12px; left: 50%; width: 100%; height: 3px; background: #e2e8f0; }
.stp.on i { background: var(--navy2); }
.stp.on { color: var(--navy); font-weight: 800; }
.stp.on.nx:not(:last-child)::after { background: var(--navy2); }
.dl { display: grid; grid-template-columns: 120px 1fr; gap: 8px 10px; margin: 16px 0 0; font-size: 13px; }
.dl dt { color: var(--mut); font-weight: 700; }
.dl dd { margin: 0; }
.rev-box { margin-top: 16px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 14px; }
.rev-box h3 { margin: 0 0 4px; font-size: 14.5px; color: #92400e; }
.rev-box p { margin: 0 0 10px; font-size: 12.5px; color: #78350f; }
.rev-stars { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; }
.rev-star { border: none; background: none; font-size: 30px; color: #cbd5e1; padding: 2px; line-height: 1; }
.rev-star.on { color: #f59e0b; }
.rev-lbl { font-size: 12px; font-weight: 700; color: #b45309; margin-left: 8px; }
.rev-done { margin-top: 16px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 14px; }
</style>
