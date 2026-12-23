<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { Html5Qrcode } from 'html5-qrcode';

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'decoded', value: string): void;
}>();

const regionId = `qr-reader-${Math.random().toString(36).slice(2, 8)}`;
const starting = ref(true);
const camErr = ref('');
const manualCode = ref('');
let scanner: Html5Qrcode | null = null;
let stopped = false;

async function stopScanner() {
  if (!scanner || stopped) return;
  stopped = true;
  try {
    if (scanner.isScanning) {
      await scanner.stop();
    }
    scanner.clear();
  } catch {
    // ignore cleanup error
  }
}

async function handleSuccess(decodedText: string) {
  await stopScanner();
  emit('decoded', decodedText.trim());
}

async function startCamera() {
  starting.value = true;
  camErr.value = '';
  try {
    scanner = new Html5Qrcode(regionId);
    stopped = false;
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (text) => {
        void handleSuccess(text);
      },
      () => {
        // ignore per-frame scan miss
      },
    );
  } catch {
    camErr.value = 'Kamera tidak tersedia atau izin ditolak. Gunakan pilihan unggah foto QR atau ketik kode aset di bawah.';
  } finally {
    starting.value = false;
  }
}

async function onPickQrImage(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  camErr.value = '';
  try {
    const tmp = scanner || new Html5Qrcode(regionId);
    if (tmp.isScanning) await tmp.stop();
    const text = await tmp.scanFile(file, true);
    stopped = true;
    emit('decoded', text.trim());
  } catch {
    camErr.value = 'QR Code tidak terbaca pada foto ini. Pastikan foto jelas & fokus.';
  } finally {
    input.value = '';
  }
}

function submitManual() {
  const v = manualCode.value.trim();
  if (!v) return;
  void handleSuccess(v);
}

async function close() {
  await stopScanner();
  emit('close');
}

onMounted(() => {
  void startCamera();
});
onBeforeUnmount(() => {
  void stopScanner();
});
</script>

<template>
  <div class="overlay" @click.self="close">
    <div class="modal" style="max-width:440px">
      <div class="modal-h">
        <h3>📷 Scan QR Code Aset</h3>
        <button class="close-x" @click="close">×</button>
      </div>
      <div class="modal-b stack">
        <p class="muted" style="margin:0;font-size:12.5px">
          Arahkan kamera ke stiker QR Code pada perangkat (PC/Monitor/Printer/Switch).
        </p>

        <div class="qr-box">
          <div :id="regionId" style="width:100%" />
          <div v-if="starting" class="muted" style="padding:24px;text-align:center;font-size:12.5px">
            Mengaktifkan kamera...
          </div>
        </div>

        <div v-if="camErr" class="alert warn" style="font-size:12px">{{ camErr }}</div>

        <div class="row-wrap" style="justify-content:center">
          <label class="btn sm" style="cursor:pointer">
            🖼 Pilih Foto QR
            <input type="file" accept="image/*" style="display:none" @change="onPickQrImage" />
          </label>
        </div>

        <form class="row-wrap" style="border-top:1px solid var(--line);padding-top:10px" @submit.prevent="submitManual">
          <input
            v-model="manualCode"
            type="text"
            class="inp mono"
            style="flex:1"
            placeholder="Atau ketik kode aset (mis: AST-001)"
          />
          <button class="btn pri sm" type="submit">Cari</button>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.qr-box {
  border: 2px dashed var(--navy3);
  border-radius: 12px;
  overflow: hidden;
  background: #0f172a0a;
  min-height: 220px;
}
</style>
