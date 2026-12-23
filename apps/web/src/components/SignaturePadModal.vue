<script setup lang="ts">
import { ref, onMounted, nextTick } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';
import { printWithLetterhead } from '../lib/print';

const props = defineProps<{
  entityType: 'stock_bast' | 'disposal' | 'network_ba' | 'asset';
  entityId: string;
  docTitle: string;
  docSubtitle?: string;
  docBodyHtml?: string;
}>();

const emit = defineEmits<{ (e: 'close'): void; (e: 'saved'): void }>();
const auth = useAuthStore();
const ui = useUiStore();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const signerName = ref(auth.me?.nama || '');
const signerRole = ref(auth.me?.role || '');
const hasStroke = ref(false);
const saving = ref(false);
const existing = ref<any[]>([]);
let drawing = false;

function getCtx() {
  return canvasRef.value?.getContext('2d') || null;
}

function getPos(e: PointerEvent) {
  const c = canvasRef.value!;
  const rect = c.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (c.width / rect.width),
    y: (e.clientY - rect.top) * (c.height / rect.height),
  };
}

function onDown(e: PointerEvent) {
  const ctx = getCtx();
  if (!ctx) return;
  drawing = true;
  hasStroke.value = true;
  const p = getPos(e);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  canvasRef.value?.setPointerCapture(e.pointerId);
}

function onMove(e: PointerEvent) {
  if (!drawing) return;
  const ctx = getCtx();
  if (!ctx) return;
  const p = getPos(e);
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#15514d';
  ctx.lineTo(p.x, p.y);
  ctx.stroke();
}

function onUp() {
  drawing = false;
}

function clearCanvas() {
  const c = canvasRef.value;
  const ctx = getCtx();
  if (!c || !ctx) return;
  ctx.clearRect(0, 0, c.width, c.height);
  hasStroke.value = false;
}

async function loadSignatures() {
  try {
    existing.value = await rpc('sigList', props.entityType, props.entityId);
  } catch {
    existing.value = [];
  }
}

async function saveSignature() {
  if (!signerName.value.trim()) { ui.toast('Nama penandatangan wajib diisi.', 'warn'); return; }
  if (!hasStroke.value || !canvasRef.value) { ui.toast('Silakan goreskan tanda tangan di area canvas.', 'warn'); return; }
  saving.value = true;
  try {
    const dataUrl = canvasRef.value.toDataURL('image/png');
    await rpc('sigSave', {
      entityType: props.entityType,
      entityId: props.entityId,
      signerName: signerName.value.trim(),
      signerRole: signerRole.value.trim(),
      signatureDataUrl: dataUrl,
    });
    clearCanvas();
    await loadSignatures();
    emit('saved');
    ui.toast('Tanda tangan digital berhasil disimpan.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    saving.value = false;
  }
}

function printWithSignatures() {
  const sigBlocks = existing.value
    .map(
      (s) => `
      <div style="display:inline-block;text-align:center;min-width:190px;margin:10px 18px 0 0;vertical-align:top">
        <div style="font-size:11px;color:#475569">${s.signerRole || 'Penandatangan'}</div>
        <img src="${s.signatureDataUrl}" style="height:68px;max-width:180px;object-fit:contain;border-bottom:1px solid #1e293b;margin:4px auto;display:block" />
        <div style="font-weight:700;font-size:12px">${s.signerName}</div>
        <div style="font-size:10px;color:#64748b">${s.signedAt}</div>
      </div>`,
    )
    .join('');

  printWithLetterhead({
    title: props.docTitle,
    subtitle: props.docSubtitle || `Dokumen Digital ID: ${props.entityId}`,
    bodyHtml: `
      ${props.docBodyHtml || `<p style="font-size:12.5px">Dokumen resmi bertanda tangan digital untuk entitas <b>${props.entityId}</b>.</p>`}
      <div style="margin-top:26px;padding-top:12px;border-top:1px dashed #cbd5e1">
        <div style="font-weight:700;font-size:12px;color:#15514d;margin-bottom:6px">Tanda Tangan Digital:</div>
        ${sigBlocks || '<p style="font-size:11.5px;color:#64748b">Belum ada tanda tangan digital.</p>'}
      </div>
    `,
    signerName: existing.value[0]?.signerName || auth.me?.nama,
    signerRole: existing.value[0]?.signerRole || auth.me?.role,
  });
}

onMounted(async () => {
  await nextTick();
  await loadSignatures();
});
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal lg">
      <div class="modal-h">
        <div>
          <h3>✍️ Tanda Tangan Digital — {{ docTitle }}</h3>
          <small class="muted mono">{{ entityId }}</small>
        </div>
        <button class="close-x" @click="emit('close')">×</button>
      </div>
      <div class="modal-b stack">
        <div class="f-grid2">
          <div class="fg"><label class="req">Nama Penandatangan</label><input v-model="signerName" type="text" placeholder="Nama lengkap & gelar" /></div>
          <div class="fg"><label>Jabatan / Peran</label><input v-model="signerRole" type="text" placeholder="Contoh: Kepala Ruangan / Petugas SIMRS" /></div>
        </div>

        <div>
          <div class="row-wrap" style="justify-content:space-between;margin-bottom:4px">
            <label style="font-size:12px;font-weight:700;color:#334155">Area Goresan Tanda Tangan (Mouse / Layar Sentuh)</label>
            <button type="button" class="btn ghost sm" @click="clearCanvas">↺ Bersihkan</button>
          </div>
          <canvas
            ref="canvasRef"
            width="600"
            height="170"
            class="sig-canvas"
            @pointerdown="onDown"
            @pointermove="onMove"
            @pointerup="onUp"
            @pointercancel="onUp"
            @pointerleave="onUp"
          />
        </div>

        <div class="row-wrap" style="justify-content:space-between">
          <button class="btn pdf sm" type="button" @click="printWithSignatures">📕 Cetak Berita Acara (PDF)</button>
          <button class="btn pri sm" type="button" :disabled="saving" @click="saveSignature">
            {{ saving ? 'Menyimpan...' : '💾 Simpan Tanda Tangan' }}
          </button>
        </div>

        <div v-if="existing.length" style="border-top:1px solid var(--line);padding-top:10px">
          <strong style="font-size:12.5px;color:var(--navy)">Daftar Tanda Tangan Tersimpan ({{ existing.length }})</strong>
          <div class="row-wrap" style="gap:10px;margin-top:8px">
            <div v-for="s in existing" :key="s.id" class="card" style="padding:8px 10px;text-align:center;min-width:170px">
              <img :src="s.signatureDataUrl" :alt="s.signerName" style="height:54px;max-width:150px;object-fit:contain;display:block;margin:0 auto" />
              <div style="font-weight:700;font-size:12px;border-top:1px solid var(--line);margin-top:4px;padding-top:3px">{{ s.signerName }}</div>
              <div class="muted" style="font-size:10.5px">{{ s.signerRole }} · {{ s.signedAt }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sig-canvas {
  width: 100%;
  height: 170px;
  border: 2px dashed var(--navy3);
  border-radius: 10px;
  background: #fff;
  cursor: crosshair;
  touch-action: none;
  display: block;
}
</style>
