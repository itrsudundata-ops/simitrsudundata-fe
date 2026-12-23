<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import QRCode from 'qrcode';
import { findRolePreset, type SidebarSectionKey } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { cropSquareAvatarDataUrl, rpc } from '../lib/api';
import { initials } from '../lib/format';
import { canInstallPwa, promptInstallPwa } from '../lib/pwa';

const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const collapsed = ref(localStorage.getItem('simita_sb_collapsed') === '1');
const mobileOpen = ref(false);
const profileOpen = ref(false);
const profileSaving = ref(false);
const profilePreview = ref('');

async function installApp() {
  const ok = await promptInstallPwa();
  if (ok) ui.toast('SIMITA berhasil dipasang di perangkat!');
}

function toggleCollapse() {
  collapsed.value = !collapsed.value;
  localStorage.setItem('simita_sb_collapsed', collapsed.value ? '1' : '0');
}

interface NavItem {
  to: string;
  label: string;
  icon: string;
  show: boolean;
  match?: (p: string) => boolean;
}

const rolePreset = computed(() => findRolePreset(auth.me?.role));

const canInvTab = (tabId: string, aclKey: string): boolean => {
  const invRole = auth.me?.inventoryRole || (auth.isAdmin ? 'admin' : 'viewer');
  const isReporter = !auth.isAdmin && invRole === 'reporter';
  const isHead = !auth.isAdmin && invRole === 'head';
  if (isReporter) return tabId === 'reporter';
  if (tabId === 'reporter') return false;
  if (tabId === 'stock' && isHead) return false;
  if ((tabId === 'access' || tabId === 'audit') && !auth.isAdmin) return false;
  return auth.isAdmin || auth.can('inventory.view') || auth.can(aclKey);
};

const navGroups = computed<Array<{ key: SidebarSectionKey; section: string; items: NavItem[] }>>(() => {
  const anyAssetHub =
    canInvTab('dashboard', 'inventory_dashboard.view') ||
    canInvTab('summary', 'inventory_summary.view') ||
    canInvTab('assets', 'inventory_assets.view') ||
    canInvTab('software', 'inventory_software.view');
  const anyProcDisp =
    canInvTab('procurement', 'inventory_procurement.view') ||
    canInvTab('disposal', 'inventory_disposal.view') ||
    canInvTab('governance', 'inventory_governance.view');
  const anyInvAdmin =
    canInvTab('master', 'inventory_master.view') ||
    canInvTab('access', 'inventory_access.view') ||
    canInvTab('audit', 'inventory_audit.view');

  const blocks: Record<SidebarSectionKey, { key: SidebarSectionKey; section: string; items: NavItem[] }> = {
    ops: {
      key: 'ops',
      section: 'Operasional IT',
      items: [
        { to: '/', label: 'Dashboard & Tiket', icon: '🎫', show: auth.isAdmin || auth.can('tickets.view'), match: (p) => p === '/' },
        { to: '/monitor', label: 'Monitor Real-time', icon: '📡', show: auth.isAdmin || auth.can('tickets.view') },
        { to: '/workspace', label: 'Workspace IT', icon: '🔐', show: auth.isAdmin || (auth.can('workspace.view') && auth.picAccess) },
        { to: '/logbook', label: 'Logbook Harian', icon: '📒', show: auth.isAdmin || auth.can('logbook.view') },
        { to: '/kb', label: 'Knowledge Base', icon: '📚', show: auth.isAdmin || auth.can('tickets.view') },
        { to: '/sla', label: 'Shift & SLA', icon: '⏱', show: auth.isAdmin || auth.can('tickets.view') },
      ],
    },
    hardware: {
      key: 'hardware',
      section: 'Aset & Hardware',
      items: [
        {
          to: '/inventaris/dashboard',
          label: 'Aset & Ringkasan',
          icon: '💻',
          show: anyAssetHub,
          match: (p) => ['/inventaris', '/inventaris/dashboard', '/inventaris/summary', '/inventaris/assets', '/inventaris/software'].includes(p),
        },
        { to: '/inventaris/stock', label: 'Barang & Stok', icon: '📦', show: canInvTab('stock', 'inventory_stock.view') },
        { to: '/inventaris/maintenance', label: 'Maintenance', icon: '🛠', show: canInvTab('maintenance', 'inventory_maintenance.view') },
        {
          to: '/inventaris/procurement',
          label: 'Pengadaan & Hapus',
          icon: '📋',
          show: anyProcDisp,
          match: (p) => ['/inventaris/procurement', '/inventaris/disposal', '/inventaris/governance'].includes(p),
        },
        { to: '/inventaris/reporter', label: 'Pengajuan Saya', icon: '📨', show: canInvTab('reporter', 'inventory_reporter.view') },
      ],
    },
    network: {
      key: 'network',
      section: 'Jaringan',
      items: [
        {
          to: '/inventaris/network',
          label: 'Jaringan & IPAM',
          icon: '🌐',
          show: canInvTab('network', 'inventory_network.view'),
          match: (p) => p === '/inventaris/network',
        },
      ],
    },
    reports: {
      key: 'reports',
      section: 'Laporan & Kinerja',
      items: [
        { to: '/eksekutif', label: 'Dashboard Eksekutif', icon: '🏛', show: auth.isAdmin || auth.can('reports.view') || auth.can('kpi.view') },
        { to: '/laporan', label: 'Laporan Tiket', icon: '📊', show: auth.isAdmin || auth.can('reports.view') },
        { to: '/inventaris/reports', label: 'Laporan Inventaris', icon: '📑', show: canInvTab('reports', 'inventory_reports.view') },
        { to: '/ulasan', label: 'Ulasan & Kepuasan', icon: '⭐', show: auth.isAdmin || auth.can('reviews.view') },
        { to: '/kpi', label: 'Modul KPI', icon: '🎯', show: auth.isAdmin || auth.can('kpi.view') },
        { to: '/eval', label: 'Evaluasi Modul', icon: '📋', show: auth.isAdmin || auth.can('evaluation.view') },
      ],
    },
    admin: {
      key: 'admin',
      section: 'Administrasi',
      items: [
        { to: '/master', label: 'Master & User ACL', icon: '⚙️', show: auth.isAdmin, match: (p) => p.startsWith('/master') },
        {
          to: '/inventaris/master',
          label: 'Pengaturan Inv.',
          icon: '🏷',
          show: anyInvAdmin,
          match: (p) => ['/inventaris/master', '/inventaris/access', '/inventaris/audit'].includes(p),
        },
      ],
    },
  };

  const order: SidebarSectionKey[] = rolePreset.value?.sidebarOrder || ['ops', 'hardware', 'network', 'reports', 'admin'];
  return order
    .map((k) => {
      const grp = blocks[k];
      return { ...grp, items: grp.items.filter((i) => i.show) };
    })
    .filter((grp) => grp.items.length > 0);
});

const OPEN_SEC_KEY = 'simita_sb_closed_keys';
const closedSections = ref<string[]>((() => {
  try {
    const raw = JSON.parse(localStorage.getItem(OPEN_SEC_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
})());

function isSectionOpen(key: string): boolean {
  if (collapsed.value) return true;
  return !closedSections.value.includes(key);
}

function toggleSection(key: string) {
  const idx = closedSections.value.indexOf(key);
  if (idx === -1) closedSections.value = [...closedSections.value, key];
  else closedSections.value = closedSections.value.filter((k) => k !== key);
  localStorage.setItem(OPEN_SEC_KEY, JSON.stringify(closedSections.value));
}

function groupHasActive(grp: { items: NavItem[] }): boolean {
  return grp.items.some((i) => isActive(i));
}

// Auto-expand the section containing the newly navigated route (without locking it open!)
watch(
  () => route.path,
  () => {
    const activeGrp = navGroups.value.find((g) => groupHasActive(g));
    if (activeGrp && closedSections.value.includes(activeGrp.key)) {
      closedSections.value = closedSections.value.filter((k) => k !== activeGrp.key);
      localStorage.setItem(OPEN_SEC_KEY, JSON.stringify(closedSections.value));
    }
  },
);

function isActive(item: NavItem): boolean {
  if (item.match) return item.match(route.path);
  return route.path === item.to;
}

function go(to: string) {
  mobileOpen.value = false;
  router.push(to);
}

function openProfile() {
  profilePreview.value = auth.me?.foto || '';
  profileOpen.value = true;
  void loadTotpStatus();
}

// 2FA (TOTP) in Profil Saya
const totpEnabled = ref(false);
const totpSettingUp = ref(false);
const totpSecret = ref('');
const totpQr = ref('');
const totpVerifyCode = ref('');
const totpDisablePass = ref('');
const totpBusy = ref(false);

async function loadTotpStatus() {
  try {
    const res = await rpc('totpStatus');
    totpEnabled.value = Boolean(res?.enabled);
    totpSettingUp.value = false;
    totpVerifyCode.value = '';
    totpDisablePass.value = '';
  } catch { /* ignore */ }
}

async function startTotpSetup() {
  totpBusy.value = true;
  try {
    const res = await rpc('totpSetup');
    totpSecret.value = res.secret;
    totpQr.value = await QRCode.toDataURL(res.otpauthUri, { width: 160, margin: 1 });
    totpSettingUp.value = true;
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { totpBusy.value = false; }
}

async function confirmTotpEnable() {
  totpBusy.value = true;
  try {
    await rpc('totpEnable', totpVerifyCode.value.trim());
    totpEnabled.value = true;
    totpSettingUp.value = false;
    totpVerifyCode.value = '';
    ui.toast('2FA Authenticator berhasil diaktifkan!');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { totpBusy.value = false; }
}

async function disableTotp() {
  totpBusy.value = true;
  try {
    await rpc('totpDisable', totpDisablePass.value);
    totpEnabled.value = false;
    totpDisablePass.value = '';
    ui.toast('2FA dinonaktifkan.');
  } catch (err) { ui.toast((err as Error).message, 'err'); }
  finally { totpBusy.value = false; }
}

async function onProfileFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    ui.toast('Pilih foto berformat JPG, PNG, atau WEBP.', 'warn');
    input.value = '';
    return;
  }
  try {
    profilePreview.value = await cropSquareAvatarDataUrl(file, 160, 0.8);
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
  input.value = '';
}

async function saveProfile(clear = false) {
  profileSaving.value = true;
  try {
    const val = clear ? '' : profilePreview.value;
    await rpc('saveProfilePhoto', auth.token, val);
    await auth.refreshBootstrap();
    profilePreview.value = val;
    ui.toast(clear ? 'Foto profil dihapus.' : 'Foto profil berhasil diperbarui.');
    profileOpen.value = false;
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  } finally {
    profileSaving.value = false;
  }
}

async function handleLogout() {
  const ok = await ui.confirm('Keluar dari aplikasi SIMITA?', { title: 'Konfirmasi Logout', confirmText: 'Keluar' });
  if (!ok) return;
  await auth.logout();
  router.replace('/login');
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar" :class="{ collapsed, open: mobileOpen }">
      <div class="sb-brand">
        <div class="sb-logo">
          <img src="/assets/logo-rsud.png" alt="Logo RSUD Undata" />
        </div>
        <div class="sb-brand-txt">
          <strong>SIMITA</strong>
          <span>RSUD Undata Palu</span>
        </div>
      </div>

      <nav class="sb-nav">
        <div v-for="grp in navGroups" :key="grp.key" class="sb-group">
          <div class="sb-divider" />
          <!-- Single-item section: render directly as crisp top-level link (no redundant header) -->
          <template v-if="grp.items.length === 1">
            <button
              type="button"
              class="nav-item"
              :class="{ active: isActive(grp.items[0]) }"
              :title="collapsed ? grp.items[0].label : ''"
              @click="go(grp.items[0].to)"
            >
              <span class="nav-ic">{{ grp.items[0].icon }}</span>
              <span class="nav-lbl">{{ grp.items[0].label }}</span>
            </button>
          </template>
          <!-- Multi-item section: smooth CSS Grid animated accordion -->
          <template v-else>
            <button
              type="button"
              class="sb-sec"
              :class="{ closed: !isSectionOpen(grp.key) }"
              :aria-expanded="isSectionOpen(grp.key)"
              @click="toggleSection(grp.key)"
            >
              <span class="sb-sec-lbl">
                {{ grp.section }}
                <span
                  v-if="!collapsed && !isSectionOpen(grp.key) && groupHasActive(grp)"
                  class="sb-active-dot"
                  title="Halaman aktif berada di dalam menu ini"
                />
              </span>
              <svg class="sb-chev" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
                <path d="M2.5 4.25L6 7.75L9.5 4.25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <div class="sb-group-body" :class="{ closed: !isSectionOpen(grp.key) }">
              <div class="sb-group-inner">
                <button
                  v-for="item in grp.items"
                  :key="item.to"
                  type="button"
                  class="nav-item"
                  :class="{ active: isActive(item) }"
                  :title="collapsed ? item.label : ''"
                  @click="go(item.to)"
                >
                  <span class="nav-ic">{{ item.icon }}</span>
                  <span class="nav-lbl">{{ item.label }}</span>
                </button>
              </div>
            </div>
          </template>
        </div>
        <div class="sb-divider" />
        <a class="nav-item" href="/portal" target="_blank" :title="collapsed ? 'Portal Pelaporan Publik' : ''">
          <span class="nav-ic">🔗</span>
          <span class="nav-lbl">Portal Publik ↗</span>
        </a>
      </nav>

      <div class="sb-user">
        <div class="sb-uinfo" :title="collapsed ? 'Profil Saya' : 'Klik untuk ubah foto profil'" @click="openProfile">
          <img v-if="auth.me?.foto" class="sb-avatar" :src="auth.me.foto" :alt="auth.me.nama" />
          <div v-else class="sb-avatar">{{ initials(auth.me?.nama || 'U') }}</div>
          <div class="sb-uname">
            <div>{{ auth.me?.nama }}</div>
            <small>{{ rolePreset?.icon || '👤' }} {{ auth.me?.role }}<span v-if="auth.me?.unit"> · {{ auth.me.unit }}</span></small>
          </div>
        </div>
        <button class="btn-logout" :title="collapsed ? 'Logout' : ''" @click="handleLogout">
          <span>🚪</span><span class="logout-lbl"> Logout</span>
        </button>
      </div>
    </aside>

    <div class="sb-backdrop" @click="mobileOpen = false" />

    <div class="main-area" :class="{ collapsed }">
      <header class="topbar">
        <div class="tb-left">
          <button class="btn-menu" @click="mobileOpen = !mobileOpen">☰</button>
          <button class="btn-sidebar-toggle" :title="collapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'" @click="toggleCollapse">
            {{ collapsed ? '»' : '«' }}
          </button>
          <div class="tb-title">
            <h1>{{ route.meta.title || 'SIMITA' }}</h1>
            <small>{{ route.meta.sub || 'Sistem Manajemen IT Terpadu RSUD Undata' }}</small>
          </div>
        </div>
        <div class="tb-acts">
          <button v-if="canInstallPwa" class="btn ok sm" @click="installApp">📲 Pasang</button>
          <span class="badge" :class="auth.realtimeConnected ? 'b-done' : 'b-gray'" :title="auth.realtimeConnected ? 'Terhubung ke server real-time Socket.IO' : 'Mode sinkronisasi fallback'">
            ● {{ auth.realtimeConnected ? 'Live' : 'Offline' }}
          </span>
          <button class="btn sm" @click="openProfile">👤 Profil Saya</button>
        </div>
      </header>

      <main class="page-body">
        <router-view />
      </main>
    </div>

    <!-- Modal Profil Saya -->
    <div v-if="profileOpen" class="overlay" @click.self="profileOpen = false">
      <div class="modal" style="max-width:440px">
        <div class="modal-h">
          <h3>Profil Saya</h3>
          <button class="close-x" @click="profileOpen = false">×</button>
        </div>
        <div class="modal-b" style="text-align:center">
          <div style="margin:6px auto 14px;width:116px;height:116px;border-radius:50%;overflow:hidden;border:3px solid var(--navy3);display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--navy),var(--navy2));color:#fff;font-size:36px;font-weight:800">
            <img v-if="profilePreview" :src="profilePreview" alt="Preview" style="width:100%;height:100%;object-fit:cover" />
            <span v-else>{{ initials(auth.me?.nama || 'U') }}</span>
          </div>
          <div style="font-weight:700;font-size:15px;color:var(--navy)">{{ auth.me?.nama }}</div>
          <div class="muted" style="font-size:12px;margin-bottom:14px">
            @{{ auth.me?.username }} · {{ auth.me?.role }}
            <span v-if="auth.me?.unit"> · {{ auth.me.unit }}</span>
          </div>
          <div class="alert info" style="text-align:left;margin-bottom:12px">
            Foto berformat <b>JPG, PNG, atau WEBP</b> akan otomatis dipotong persegi (160×160 px) dan dikompresi agar ringan.
          </div>
          <label class="btn pri" style="width:100%;cursor:pointer">
            📷 Pilih Foto Profil
            <input type="file" accept="image/jpeg,image/png,image/webp" style="display:none" @change="onProfileFile" />
          </label>

          <!-- Keamanan Akun: 2FA (TOTP) -->
          <div class="card" style="margin-top:14px;text-align:left;padding:11px;background:#f8fafc">
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:6px">
              <strong style="font-size:12.5px;color:var(--navy)">🔐 Keamanan 2FA (Authenticator)</strong>
              <span class="badge" :class="totpEnabled ? 'b-done' : 'b-gray'">{{ totpEnabled ? 'Aktif' : 'Nonaktif' }}</span>
            </div>
            <div v-if="!totpEnabled && !totpSettingUp" class="stack" style="gap:6px">
              <small class="muted">Opsional: lindungi login dengan kode 6 digit (Google Authenticator / Authy).</small>
              <button class="btn sm" type="button" :disabled="totpBusy" @click="startTotpSetup">Aktifkan 2FA</button>
            </div>
            <div v-else-if="totpSettingUp" class="stack" style="gap:8px;align-items:center">
              <img v-if="totpQr" :src="totpQr" alt="QR 2FA" style="width:140px;height:140px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:4px" />
              <div style="font-size:11px;word-break:break-all;text-align:center">Kode manual: <code class="mono">{{ totpSecret }}</code></div>
              <div class="row-wrap" style="width:100%;gap:6px">
                <input v-model="totpVerifyCode" type="text" inputmode="numeric" maxlength="6" class="inp mono" style="flex:1;text-align:center;letter-spacing:3px" placeholder="000000" />
                <button class="btn ok sm" type="button" :disabled="totpBusy" @click="confirmTotpEnable">Verifikasi</button>
              </div>
            </div>
            <div v-else class="stack" style="gap:6px">
              <small class="muted">2FA aktif. Masukkan password akun untuk menonaktifkan.</small>
              <div class="row-wrap" style="gap:6px">
                <input v-model="totpDisablePass" type="password" class="inp" style="flex:1" placeholder="Password akun..." />
                <button class="btn danger sm" type="button" :disabled="totpBusy || !totpDisablePass" @click="disableTotp">Nonaktifkan</button>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-f">
          <button v-if="auth.me?.foto || profilePreview" class="btn danger sm" :disabled="profileSaving" @click="saveProfile(true)">Hapus Foto</button>
          <span class="spacer" />
          <button class="btn" @click="profileOpen = false">Tutup</button>
          <button class="btn ok" :disabled="profileSaving || profilePreview === (auth.me?.foto || '')" @click="saveProfile(false)">
            {{ profileSaving ? 'Menyimpan...' : 'Simpan Foto' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
