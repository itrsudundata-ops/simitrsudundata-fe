import { ref } from 'vue';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const deferredPrompt = ref<BeforeInstallPromptEvent | null>(null);
export const canInstallPwa = ref(false);
export const isInstalledPwa = ref(false);

export function initPwa(): void {
  if (typeof window === 'undefined') return;

  if (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone
  ) {
    isInstalledPwa.value = true;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt.value = e as BeforeInstallPromptEvent;
    canInstallPwa.value = true;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt.value = null;
    canInstallPwa.value = false;
    isInstalledPwa.value = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // ignore SW registration failure on insecure origins
      });
    });
  }
}

export async function promptInstallPwa(): Promise<boolean> {
  if (!deferredPrompt.value) return false;
  await deferredPrompt.value.prompt();
  const choice = await deferredPrompt.value.userChoice;
  deferredPrompt.value = null;
  canInstallPwa.value = false;
  return choice.outcome === 'accepted';
}
