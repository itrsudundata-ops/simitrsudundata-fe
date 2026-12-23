import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const PortalView = () => import('../views/PortalView.vue');
const LoginView = () => import('../views/LoginView.vue');
const AppShell = () => import('../components/AppShell.vue');
const TicketsDashboardView = () => import('../views/TicketsDashboardView.vue');
const RealtimeMonitorView = () => import('../views/RealtimeMonitorView.vue');
const ReportsView = () => import('../views/ReportsView.vue');
const ReviewsView = () => import('../views/ReviewsView.vue');
const KpiView = () => import('../views/KpiView.vue');
const WorkspaceView = () => import('../views/WorkspaceView.vue');
const MasterView = () => import('../views/MasterView.vue');
const LogbookView = () => import('../views/LogbookView.vue');
const EvalView = () => import('../views/EvalView.vue');
const InventoryView = () => import('../views/InventoryView.vue');
const KbView = () => import('../views/KbView.vue');
const SlaShiftView = () => import('../views/SlaShiftView.vue');
const ExecutiveView = () => import('../views/ExecutiveView.vue');

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/portal', name: 'portal', component: PortalView, meta: { public: true } },
    { path: '/lapor', redirect: '/portal' },
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    {
      path: '/',
      component: AppShell,
      children: [
        { path: '', name: 'tickets', component: TicketsDashboardView, meta: { title: 'Dashboard & Tiket', sub: 'Pantau, kelola, dan selesaikan tiket layanan IT RSUD Undata', perm: 'tickets.view' } },
        { path: 'monitor', name: 'monitor', component: RealtimeMonitorView, meta: { title: 'Dashboard Tiket Real-time', sub: 'Papan pemantauan langsung berbasis Socket.IO', perm: 'tickets.view' } },
        { path: 'laporan', name: 'laporan', component: ReportsView, meta: { title: 'Laporan & Statistik', sub: 'Laporan harian, bulanan, tahunan, analisis kolom & kolase bukti', perm: 'reports.view' } },
        { path: 'ulasan', name: 'ulasan', component: ReviewsView, meta: { title: 'Ulasan & Kepuasan User', sub: 'Rekap rating bintang 1–5 per petugas dan ruangan', perm: 'reviews.view' } },
        { path: 'kpi', name: 'kpi', component: KpiView, meta: { title: 'Modul KPI', sub: 'Indikator kinerja, target, bobot, realisasi & persetujuan', perm: 'kpi.view' } },
        { path: 'workspace', name: 'workspace', component: WorkspaceView, meta: { title: 'Workspace IT', sub: 'Ruang kerja kelompok PIC, akun SIMGOS, remote akses & logbook', perm: 'workspace.view' } },
        { path: 'master', name: 'master', component: MasterView, meta: { title: 'Master & Manajemen User', sub: 'Kelola master ruangan, jenis kendala, kelompok PIC, akun & ACL', admin: true } },
        { path: 'master/pic', name: 'master-pic', component: MasterView, meta: { title: 'Master PIC', sub: 'Kelola kelompok PIC, anggota, ruangan & reset password', admin: true, masterTab: 'pic' } },
        { path: 'master/users', name: 'master-users', component: MasterView, meta: { title: 'Manajemen User & ACL', sub: 'Kelola akun pengguna dan matriks hak akses granular', admin: true, masterTab: 'users' } },
        { path: 'logbook', name: 'logbook', component: LogbookView, meta: { title: 'Logbook Harian', sub: 'Catatan aktivitas harian, carry-over, lampiran & cetak laporan', perm: 'logbook.view' } },
        { path: 'kb', name: 'kb', component: KbView, meta: { title: 'Knowledge Base & SOP', sub: 'Panduan mandiri, SOP cepat & solusi berulang dari tiket selesai', perm: 'tickets.view' } },
        { path: 'sla', name: 'sla', component: SlaShiftView, meta: { title: 'Shift & Eskalasi SLA', sub: 'Jadwal shift / on-call petugas, ambang SLA & eskalasi otomatis', perm: 'tickets.view' } },
        { path: 'eksekutif', name: 'eksekutif', component: ExecutiveView, meta: { title: 'Dashboard Eksekutif', sub: 'Ringkasan manajemen RSUD Undata — layanan IT, SLA & kesehatan aset', perm: 'reports.view' } },
        { path: 'eval', name: 'eval', component: EvalView, meta: { title: 'Evaluasi Modul SIMRS', sub: 'Checklist pemahaman & kemampuan pengguna per modul SIMRS', perm: 'evaluation.view' } },
        { path: 'inventaris', name: 'inventaris', component: InventoryView, meta: { title: 'Manajemen Inventaris', sub: 'Pilih menu Aset, Jaringan, atau Laporan di sidebar', inventoryAny: true } },
        { path: 'inventaris/:tab', name: 'inventaris-tab', component: InventoryView, meta: { title: 'Manajemen Inventaris', sub: 'Pengelolaan aset, jaringan, stok, maintenance & pelaporan', inventoryAny: true } },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (!auth.loaded) {
    await auth.bootstrap();
  }
  if (to.meta.public) {
    if (to.name === 'login' && auth.isAuthenticated) {
      return auth.defaultHomeRoute();
    }
    return true;
  }
  if (!auth.isAuthenticated) {
    return { path: '/login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : undefined };
  }
  if (to.meta.admin && !auth.isAdmin) {
    return auth.defaultHomeRoute();
  }
  if (to.meta.inventoryAny && !auth.canAnyInventory) {
    return auth.defaultHomeRoute();
  }
  if (typeof to.meta.perm === 'string' && !auth.isAdmin && !auth.can(to.meta.perm)) {
    const fallback = auth.defaultHomeRoute();
    if (fallback !== to.path) return fallback;
  }
  return true;
});
