<script setup lang="ts">
import { ref, computed, onMounted, watch, defineAsyncComponent } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { INVENTORY_TABS, type InventoryTabId } from '@simita/shared';
import { useAuthStore } from '../stores/auth';
import { useUiStore } from '../stores/ui';
import { rpc } from '../lib/api';

const TabLoading = {
  template: '<div class="card empty" style="padding:36px">Memuat modul inventaris...</div>',
};
const InvDashboardSummary = defineAsyncComponent({ loader: () => import('./inventory/InvDashboardSummary.vue'), loadingComponent: TabLoading });
const InvAssetsTab = defineAsyncComponent({ loader: () => import('./inventory/InvAssetsTab.vue'), loadingComponent: TabLoading });
const InvStockMaintTab = defineAsyncComponent({ loader: () => import('./inventory/InvStockMaintTab.vue'), loadingComponent: TabLoading });
const InvNetworkTab = defineAsyncComponent({ loader: () => import('./inventory/InvNetworkTab.vue'), loadingComponent: TabLoading });
const InvProcDispRepTab = defineAsyncComponent({ loader: () => import('./inventory/InvProcDispRepTab.vue'), loadingComponent: TabLoading });
const InvAdminReporterTabs = defineAsyncComponent({ loader: () => import('./inventory/InvAdminReporterTabs.vue'), loadingComponent: TabLoading });
const QrScannerModal = defineAsyncComponent(() => import('../components/QrScannerModal.vue'));

const auth = useAuthStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const invRole = computed(() => auth.me?.inventoryRole || (auth.isAdmin ? 'admin' : 'viewer'));
const isReporter = computed(() => !auth.isAdmin && invRole.value === 'reporter');
const isHead = computed(() => !auth.isAdmin && invRole.value === 'head');

const visibleTabs = computed(() => {
  if (isReporter.value) {
    return INVENTORY_TABS.filter((t) => t.id === 'reporter');
  }
  return INVENTORY_TABS.filter((t) => {
    if (t.id === 'reporter') return false;
    if (t.id === 'stock' && isHead.value) return false;
    if (t.id === 'access' && !auth.isAdmin) return false;
    if (t.id === 'audit' && !auth.isAdmin) return false;
    return auth.isAdmin || auth.can('inventory.view') || auth.can(t.aclKey);
  });
});

const activeTab = ref<InventoryTabId>('dashboard');
const selectedYear = ref<number | string>('');
const invData = ref<any>({
  year: new Date().getFullYear(), years: [], groups: [], summary: {}, records: [], trend: [],
  reminders: [], last_backup: '', last_updated: '', inventory_role: invRole.value, inventory_scope: '',
});
const deepLinkAssetId = ref('');
const qrOpen = ref(false);

function onQrDecoded(raw: string) {
  qrOpen.value = false;
  let assetKey = raw.trim();
  try {
    if (raw.includes('://') || raw.includes('?')) {
      const u = new URL(raw, window.location.origin);
      assetKey = u.searchParams.get('inventory_asset') || u.searchParams.get('asset') || u.searchParams.get('code') || raw;
    }
  } catch { /* use raw */ }
  if (visibleTabs.value.some((t) => t.id === 'assets')) {
    activeTab.value = 'assets';
    deepLinkAssetId.value = assetKey;
    ui.toast(`Membuka aset dari QR: ${assetKey}`);
  }
}

// Global search
const searchQuery = ref('');
const searchResults = ref<Array<Record<string, string>>>([]);
const searchOpen = ref(false);
let searchTimer: number | undefined;

function onSearchInput() {
  if (searchTimer) window.clearTimeout(searchTimer);
  const q = searchQuery.value.trim();
  if (q.length < 2) {
    searchResults.value = [];
    searchOpen.value = false;
    return;
  }
  searchTimer = window.setTimeout(async () => {
    try {
      const res = await rpc('inventorySearch', auth.token, q);
      searchResults.value = res.results || [];
      searchOpen.value = true;
    } catch {
      searchResults.value = [];
    }
  }, 260);
}

function pickSearchResult(r: Record<string, string>) {
  searchOpen.value = false;
  const tabId = r.tab as InventoryTabId;
  if (visibleTabs.value.some((t) => t.id === tabId)) {
    goTab(tabId);
    if (tabId === 'assets' && r.kind === 'asset') {
      deepLinkAssetId.value = r.id;
    }
  }
}

async function loadYearData(year: number | string = '') {
  if (isReporter.value) return;
  try {
    const res = await rpc('inventoryGetData', auth.token, year, activeTab.value);
    invData.value = res;
    if (res.year) selectedYear.value = res.year;
  } catch (err) {
    ui.toast((err as Error).message, 'err');
  }
}

const backupStale = computed(() => {
  if (!auth.isAdmin || isReporter.value) return false;
  const lb = invData.value.last_backup;
  if (!lb) return true;
  const dt = new Date(String(lb).replace(' ', 'T'));
  if (Number.isNaN(dt.getTime())) return false;
  return (Date.now() - dt.getTime()) > 7 * 86400_000;
});

function ensureValidTab() {
  if (!visibleTabs.value.length) return;
  if (!visibleTabs.value.some((t) => t.id === activeTab.value)) {
    activeTab.value = visibleTabs.value[0].id;
  }
}

const activeTabMeta = computed(() => INVENTORY_TABS.find((t) => t.id === activeTab.value) || INVENTORY_TABS[0]);

// Compact contextual sub-tabs ONLY inside consolidated hub pages (max 3–4 items!)
const HUB_GROUPS: Record<string, InventoryTabId[]> = {
  assetsHub: ['dashboard', 'summary', 'assets', 'software'],
  procHub: ['procurement', 'disposal', 'governance'],
  adminHub: ['master', 'access', 'audit'],
};

const activeHubTabs = computed(() => {
  for (const ids of Object.values(HUB_GROUPS)) {
    if (ids.includes(activeTab.value)) {
      return visibleTabs.value.filter((t) => ids.includes(t.id));
    }
  }
  return [];
});

function syncTabFromRoute() {
  const assetParam = typeof route.query.inventory_asset === 'string' ? route.query.inventory_asset : '';
  if (assetParam && visibleTabs.value.some((t) => t.id === 'assets')) {
    activeTab.value = 'assets';
    deepLinkAssetId.value = assetParam;
    return;
  }
  const paramTab = typeof route.params.tab === 'string' ? route.params.tab : typeof route.query.tab === 'string' ? route.query.tab : '';
  if (paramTab && visibleTabs.value.some((t) => t.id === paramTab)) {
    activeTab.value = paramTab as InventoryTabId;
    return;
  }
  ensureValidTab();
}

function goTab(id: InventoryTabId) {
  activeTab.value = id;
  router.push(`/inventaris/${id}`);
}

watch(visibleTabs, ensureValidTab);
watch(() => [route.params.tab, route.query.tab, route.query.inventory_asset], () => {
  syncTabFromRoute();
});

onMounted(async () => {
  syncTabFromRoute();
  await loadYearData('');
});
</script>

<template>
  <div class="stack">
    <!-- Top Controls: Global Search + Year Selector + Role Badge -->
    <div class="card" style="padding:11px 15px">
      <div class="row-wrap" style="justify-content:space-between">
        <div class="row-wrap" style="flex:1;min-width:240px;position:relative">
          <span class="badge b-done" style="font-size:12.5px;padding:6px 11px">{{ activeTabMeta.label }}</span>
          <input
            v-if="!isReporter"
            v-model="searchQuery"
            type="search"
            class="inp"
            style="max-width:340px"
            placeholder="🔎 Pencarian seluruh inventaris..."
            @input="onSearchInput"
            @focus="searchOpen = searchResults.length > 0"
          />
          <div v-if="searchOpen && searchResults.length" class="inv-dd">
            <button
              v-for="(r, i) in searchResults"
              :key="i"
              type="button"
              class="inv-dd-item"
              @mousedown.prevent="pickSearchResult(r)"
            >
              <div class="row-wrap" style="justify-content:space-between">
                <strong>{{ r.title }}</strong>
                <span class="badge b-info">{{ r.tab }}</span>
              </div>
              <div class="muted" style="font-size:11px">{{ r.detail }}</div>
            </button>
          </div>
          <span v-else-if="isReporter" class="badge b-info">Mode Pelapor: Hanya pengajuan milik sendiri</span>
        </div>

        <div class="row-wrap">
          <span class="badge b-open">Peran: {{ invRole }}<span v-if="auth.me?.inventoryScope"> ({{ auth.me.inventoryScope }})</span></span>
          <template v-if="!isReporter && invData.years?.length">
            <select v-model="selectedYear" class="inp" style="width:auto" @change="loadYearData(selectedYear)">
              <option v-for="y in invData.years" :key="y" :value="y">Tahun {{ y }}</option>
            </select>
          </template>
          <button v-if="!isReporter && ['dashboard', 'summary', 'assets'].includes(activeTab) && visibleTabs.some((t) => t.id === 'assets')" class="btn pri sm" title="Scan QR Code Aset" @click="qrOpen = true">📷 Scan QR Aset</button>
          <button v-if="!isReporter" class="btn sm" @click="loadYearData(selectedYear)">🔄 Segarkan</button>
        </div>
      </div>
      <div v-if="backupStale" class="alert warn" style="margin-top:8px;padding:7px 11px;font-size:12px">
        ⚠️ Backup inventaris terakhir {{ invData.last_backup ? `pada ${invData.last_backup}` : 'belum pernah dibuat' }} (&gt; 7 hari). Buka menu <b>Pengaturan Inv. → Audit &amp; Backup</b> di sidebar untuk mengunduh backup JSON.
      </div>
    </div>

    <!-- Compact Contextual Sub-tabs (only shown for grouped hubs, 3-4 pills max) -->
    <div v-if="activeHubTabs.length > 1" class="tabs-bar">
      <button
        v-for="t in activeHubTabs"
        :key="t.id"
        class="tab-btn"
        :class="{ on: activeTab === t.id }"
        @click="goTab(t.id)"
      >
        {{ t.label }}
      </button>
    </div>

    <!-- Active Tab View -->
    <InvDashboardSummary
      v-if="activeTab === 'dashboard' || activeTab === 'summary'"
      :mode="activeTab"
      :inv-data="invData"
      @reload="loadYearData"
      @goto-tab="(id: InventoryTabId) => goTab(id)"
    />

    <InvAssetsTab
      v-else-if="activeTab === 'assets'"
      :deep-link-id="deepLinkAssetId"
      @clear-deep-link="deepLinkAssetId = ''"
    />

    <InvStockMaintTab
      v-else-if="activeTab === 'stock' || activeTab === 'maintenance'"
      :mode="activeTab"
    />

    <InvNetworkTab v-else-if="activeTab === 'network'" />

    <InvProcDispRepTab
      v-else-if="activeTab === 'procurement' || activeTab === 'disposal' || activeTab === 'reports'"
      :mode="activeTab"
    />

    <InvAdminReporterTabs
      v-else
      :mode="activeTab"
      :inv-data="invData"
      @reload-year="loadYearData(selectedYear)"
    />
    <QrScannerModal v-if="qrOpen" @close="qrOpen = false" @decoded="onQrDecoded" />
  </div>
</template>

<style scoped>
.inv-dd {
  position: absolute; top: 100%; left: 0; right: 0; max-width: 520px; z-index: 40;
  background: #fff; border: 1px solid #cbd5e1; border-radius: 10px;
  box-shadow: var(--shadow-lg); max-height: 300px; overflow-y: auto; margin-top: 4px;
}
.inv-dd-item {
  width: 100%; text-align: left; border: none; background: #fff;
  padding: 9px 12px; border-bottom: 1px solid #f1f5f9;
}
.inv-dd-item:hover { background: #eef8f6; }
</style>
