<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';

const auth = useAuthStore();
const ui = useUiStore();

const tab = ref<'sop' | 'mined'>('sop');
const q = ref('');
const audienceFilter = ref('');
const loading = ref(false);
const articles = ref<any[]>([]);
const frequent = ref<any[]>([]);

const canManage = computed(() => auth.isAdmin || auth.can('tickets.edit') || auth.can('tickets.create'));
const canDelete = computed(() => auth.isAdmin || auth.can('tickets.delete'));

async function loadKb() {
  loading.value = true;
  try {
    const res = await rpc('kbList', auth.token, q.value.trim(), audienceFilter.value);
    articles.value = res.articles || [];
    frequent.value = res.frequent || [];
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    loading.value = false;
  }
}

// Modal CRUD
const modal = ref(false);
const saving = ref(false);
const form = ref({
  id: '',
  title: '',
  category: '',
  symptoms: '',
  solution: '',
  audience: 'public' as 'public' | 'internal',
  sourceTicketNo: '',
});

function openNew(preset?: Partial<typeof form.value>) {
  form.value = {
    id: preset?.id || '',
    title: preset?.title || '',
    category: preset?.category || '',
    symptoms: preset?.symptoms || '',
    solution: preset?.solution || '',
    audience: preset?.audience || 'public',
    sourceTicketNo: preset?.sourceTicketNo || '',
  };
  modal.value = true;
}

function openEdit(a: any) {
  openNew({
    id: a.id,
    title: a.title,
    category: a.category,
    symptoms: a.symptoms,
    solution: a.solution,
    audience: a.audience,
    sourceTicketNo: a.sourceTicketNo,
  });
}

function promoteMined(m: any) {
  openNew({
    title: `Solusi: ${m.category.split('—').pop()?.trim() || m.category}`,
    category: m.category,
    symptoms: `Solusi ini telah dipakai pada ${m.count} tiket selesai.`,
    solution: m.solution,
    audience: 'internal',
    sourceTicketNo: m.tickets?.[0] || '',
  });
}

async function saveArticle() {
  if (!form.value.title.trim()) { ui.toast('Judul SOP wajib diisi.', 'warn'); return; }
  if (!form.value.solution.trim()) { ui.toast('Langkah solusi wajib diisi.', 'warn'); return; }
  saving.value = true;
  try {
    await rpc('kbSave', auth.token, form.value);
    modal.value = false;
    tab.value = 'sop';
    await loadKb();
    ui.toast('Panduan / SOP berhasil disimpan.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    saving.value = false;
  }
}

async function deleteArticle(id: string) {
  const ok = await ui.confirm('Hapus panduan / SOP ini?', { danger: true, confirmText: 'Hapus' });
  if (!ok) return;
  try {
    await rpc('kbDelete', auth.token, id);
    await loadKb();
    ui.toast('Panduan / SOP dihapus.');
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

async function copySolution(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    ui.toast('Langkah solusi disalin ke clipboard.');
  } catch {
    ui.toast('Gagal menyalin teks.', 'warn');
  }
}

onMounted(loadKb);
</script>

<template>
  <div class="stack">
    <div class="filter-bar">
      <div class="f-row">
        <div class="fg grow">
          <label>Cari Panduan / SOP / Solusi</label>
          <input v-model="q" type="search" placeholder="Cari judul, kategori, gejala, atau langkah solusi..." @keyup.enter="loadKb" />
        </div>
        <div v-if="tab === 'sop'" class="fg">
          <label>Audiens</label>
          <select v-model="audienceFilter" @change="loadKb">
            <option value="">Semua</option>
            <option value="public">Publik (tampil di /portal)</option>
            <option value="internal">Internal Tim IT</option>
          </select>
        </div>
        <div class="row-wrap" style="padding-bottom:2px">
          <button class="btn sm" :disabled="loading" @click="loadKb">🔎 Cari</button>
          <button v-if="canManage" class="btn pri sm" @click="openNew()">+ Tambah SOP</button>
        </div>
      </div>
    </div>

    <div class="tabs-bar">
      <button class="tab-btn" :class="{ on: tab === 'sop' }" @click="tab = 'sop'">
        📚 Panduan & SOP ({{ articles.length }})
      </button>
      <button class="tab-btn" :class="{ on: tab === 'mined' }" @click="tab = 'mined'">
        ✨ Solusi Berulang dari Tiket ({{ frequent.length }})
      </button>
    </div>

    <!-- TAB SOP & FAQ -->
    <div v-if="tab === 'sop'" class="stack">
      <div v-if="loading" class="card empty">Memuat Knowledge Base...</div>
      <div v-else-if="!articles.length" class="card empty">Belum ada artikel SOP yang cocok.</div>
      <div v-else class="grid2">
        <div v-for="a in articles" :key="a.id" class="card stack" style="gap:8px">
          <div class="row-wrap" style="justify-content:space-between;align-items:flex-start">
            <div style="flex:1;min-width:0">
              <div class="row-wrap" style="gap:6px;margin-bottom:4px">
                <span class="badge" :class="a.audience === 'public' ? 'b-done' : 'b-info'">
                  {{ a.audience === 'public' ? '🌐 Publik' : '🔒 Internal IT' }}
                </span>
                <span v-if="a.category" class="badge b-gray">{{ a.category }}</span>
                <span v-if="a.sourceTicketNo" class="badge b-pend mono">{{ a.sourceTicketNo }}</span>
              </div>
              <h3 style="margin:0;color:var(--navy);font-size:15px">{{ a.title }}</h3>
            </div>
            <span class="muted nowrap" style="font-size:12px">👍 {{ a.helpfulCount }}</span>
          </div>

          <div v-if="a.symptoms" style="font-size:12.5px;color:var(--mut)">
            <b>Gejala:</b> {{ a.symptoms }}
          </div>
          <div style="white-space:pre-wrap;font-size:12.5px;background:#f8fafc;border:1px solid var(--line);border-radius:8px;padding:10px;line-height:1.55">
            {{ a.solution }}
          </div>
          <div class="row-wrap" style="justify-content:space-between;font-size:11px">
            <span class="muted">Oleh {{ a.createdBy || '-' }} · {{ a.updatedAt }}</span>
            <div class="row-wrap" style="gap:4px">
              <button class="btn sm" @click="copySolution(a.solution)">📋 Salin</button>
              <button v-if="canManage" class="btn sm" @click="openEdit(a)">✏️ Ubah</button>
              <button v-if="canDelete" class="btn danger sm" @click="deleteArticle(a.id)">🗑</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- TAB AUTO-MINED SOLUTIONS -->
    <div v-if="tab === 'mined'" class="card">
      <div class="card-h">
        <div>
          <h3>Solusi Sering Berulang (Otomatis dari Tiket Selesai)</h3>
          <small>Sistem mengumpulkan kolom <b>Tindakan / Solusi</b> dari tiket selesai agar mudah dijadikan SOP resmi.</small>
        </div>
      </div>
      <div v-if="!frequent.length" class="empty">Belum ada data Tindakan / Solusi pada tiket selesai.</div>
      <div v-else class="tbl-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th>Kategori Kendala</th>
              <th>Tindakan / Solusi</th>
              <th class="text-right">Frekuensi</th>
              <th>Contoh Tiket</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in frequent" :key="m.key">
              <td><b>{{ m.category || '-' }}</b></td>
              <td style="white-space:pre-wrap;max-width:440px">{{ m.solution }}</td>
              <td class="text-right"><span class="badge b-info">{{ m.count }}×</span></td>
              <td class="mono" style="font-size:11px">{{ m.tickets.join(', ') }}</td>
              <td class="nowrap">
                <button class="btn sm" @click="copySolution(m.solution)">📋</button>
                <button v-if="canManage" class="btn pri sm" style="margin-left:4px" @click="promoteMined(m)">
                  📚 Jadikan SOP
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODAL FORM -->
    <div v-if="modal" class="overlay" @click.self="modal = false">
      <div class="modal">
        <div class="modal-h">
          <h3>{{ form.id ? 'Ubah Panduan / SOP' : 'Tambah Panduan / SOP Baru' }}</h3>
          <button class="close-x" @click="modal = false">×</button>
        </div>
        <div class="modal-b stack">
          <div class="fg">
            <label class="req">Judul Panduan / SOP</label>
            <input v-model="form.title" type="text" placeholder="Contoh: Printer Kasir Tidak Mencetak" />
          </div>
          <div class="f-grid2">
            <div class="fg">
              <label>Kategori Kendala</label>
              <input v-model="form.category" type="text" list="kb-cats" placeholder="Pilih atau ketik kategori..." />
              <datalist id="kb-cats">
                <option v-for="c in auth.refs.kategori" :key="c" :value="c" />
              </datalist>
            </div>
            <div class="fg">
              <label>Tampilkan Untuk</label>
              <select v-model="form.audience">
                <option value="public">🌐 Publik (tampil di Portal Pelaporan)</option>
                <option value="internal">🔒 Internal Tim IT saja</option>
              </select>
            </div>
          </div>
          <div class="fg">
            <label>Gejala / Tanda Kendala</label>
            <textarea v-model="form.symptoms" rows="2" placeholder="Jelaskan kondisi yang dialami user..."></textarea>
          </div>
          <div class="fg">
            <label class="req">Langkah Solusi / SOP</label>
            <textarea v-model="form.solution" rows="6" placeholder="1. Cek kabel power...&#10;2. Restart perangkat..."></textarea>
          </div>
        </div>
        <div class="modal-f">
          <button class="btn" @click="modal = false">Batal</button>
          <button class="btn pri" :disabled="saving" @click="saveArticle">{{ saving ? 'Menyimpan...' : 'Simpan SOP' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
