import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { io, type Socket } from 'socket.io-client';
import {
  aclCanUser,
  canAccessAnyInventoryMenu,
  type AclCatalogGroup,
  type AppRefsDto,
  type SessionUserDto,
  type TicketDto,
} from '@simita/shared';
import { getToken, rpc, setToken } from '../lib/api';

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string>(getToken());
  const me = ref<SessionUserDto | null>(null);
  const loaded = ref(false);
  const loading = ref(false);
  const config = ref<{
    judul: string;
    petugasDefault: string;
    maxFileMB: number;
    ekstensi: string[];
    portalAktif: boolean;
  }>({
    judul: 'SIMITA - Sistem Manajemen IT Terpadu',
    petugasDefault: '',
    maxFileMB: 10,
    ekstensi: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt', 'mp4'],
    portalAktif: true,
  });
  const refs = ref<AppRefsDto>({
    status: ['Open', 'In Progress', 'Pending', 'Selesai'],
    prioritas: ['Rendah', 'Sedang', 'Tinggi', 'Urgent'],
    kategori: [],
    kategoriOptions: [],
    kategoriTree: [],
    modul: [],
    petugas: [],
    ruangan: [],
  });
  const tickets = ref<TicketDto[]>([]);
  const users = ref<Array<Record<string, any>>>([]);
  const profiles = ref<Record<string, string>>({});
  const petugasList = ref<string[]>([]);
  const aclCatalog = ref<AclCatalogGroup[]>([]);
  const aclDefaults = ref<Record<string, string[]>>({});
  const picAccess = ref(false);
  const today = ref('');
  const realtimeConnected = ref(false);
  const ticketPulse = ref(0);
  const workspacePulse = ref(0);

  let socket: Socket | null = null;

  const isAuthenticated = computed(() => Boolean(me.value));
  const isAdmin = computed(() => (me.value?.role || '').toLowerCase() === 'admin');
  const canAnyInventory = computed(() =>
    me.value ? canAccessAnyInventoryMenu(me.value.role, me.value.permissions) : false,
  );

  function can(permission: string): boolean {
    if (!me.value) return false;
    return aclCanUser(me.value.role, me.value.permissions, permission);
  }

  function connectSocket(): void {
    disconnectSocket();
    if (!me.value) return;
    socket = io('/', {
      path: '/socket.io',
      withCredentials: true,
      auth: token.value ? { token: token.value } : {},
      transports: ['websocket', 'polling'],
    });
    socket.on('connect', () => { realtimeConnected.value = true; });
    socket.on('disconnect', () => { realtimeConnected.value = false; });
    socket.on('tickets:changed', () => { ticketPulse.value++; });
    socket.on('workspace:changed', () => { workspacePulse.value++; });
  }

  function disconnectSocket(): void {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
    realtimeConnected.value = false;
  }

  function applyBootstrap(d: any): void {
    me.value = d.me;
    config.value = d.config;
    refs.value = d.refs;
    tickets.value = d.tickets || [];
    users.value = d.users || [];
    profiles.value = d.profiles || {};
    petugasList.value = d.petugasList || [];
    aclCatalog.value = d.aclCatalog || [];
    aclDefaults.value = d.aclDefaults || {};
    picAccess.value = Boolean(d.picAccess);
    today.value = d.today || '';
    loaded.value = true;
  }

  async function bootstrap(): Promise<boolean> {
    loading.value = true;
    try {
      const d = await rpc('getBootstrap', token.value);
      applyBootstrap(d);
      connectSocket();
      return true;
    } catch {
      token.value = '';
      setToken('');
      me.value = null;
      loaded.value = true;
      disconnectSocket();
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function refreshBootstrap(): Promise<void> {
    if (!me.value && !token.value) return;
    const d = await rpc('getBootstrap', token.value);
    applyBootstrap(d);
  }

  async function login(
    username: string,
    password: string,
    totpCode = '',
  ): Promise<{ ok: true } | { ok: false; requireTotp: true; message: string }> {
    const res = await rpc<any>('loginUser', username, password, totpCode);
    if (res && res.requireTotp) {
      return { ok: false, requireTotp: true, message: res.message || 'Masukkan kode 2FA 6 digit.' };
    }
    token.value = res.token || '';
    setToken(token.value);
    me.value = res.user;
    await refreshBootstrap();
    connectSocket();
    return { ok: true };
  }

  async function logout(): Promise<void> {
    const t = token.value;
    disconnectSocket();
    token.value = '';
    setToken('');
    me.value = null;
    tickets.value = [];
    users.value = [];
    try { await rpc('logoutUser', t); } catch { /* ignore */ }
  }

  function defaultHomeRoute(): string {
    if (!me.value) return '/login';
    if (isAdmin.value || can('tickets.view')) return '/';
    if (can('reports.view')) return '/laporan';
    if (can('reviews.view')) return '/ulasan';
    if (can('kpi.view')) return '/kpi';
    if (can('workspace.view') && picAccess.value) return '/workspace';
    if (can('logbook.view')) return '/logbook';
    if (can('evaluation.view')) return '/eval';
    if (canAnyInventory.value) return '/inventaris';
    return '/';
  }

  return {
    token, me, loaded, loading, config, refs, tickets, users, profiles, petugasList,
    aclCatalog, aclDefaults, picAccess, today, realtimeConnected, ticketPulse, workspacePulse,
    isAuthenticated, isAdmin, canAnyInventory,
    can, bootstrap, refreshBootstrap, login, logout, defaultHomeRoute,
  };
});
