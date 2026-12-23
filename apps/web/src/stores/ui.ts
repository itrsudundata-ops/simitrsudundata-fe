import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface ToastItem {
  id: number;
  text: string;
  type: 'ok' | 'err' | 'warn';
}

export const useUiStore = defineStore('ui', () => {
  const toasts = ref<ToastItem[]>([]);
  let nextId = 1;

  const confirmState = ref<{
    open: boolean;
    title: string;
    message: string;
    confirmText: string;
    danger: boolean;
    resolver?: (ok: boolean) => void;
  }>({ open: false, title: '', message: '', confirmText: 'Ya, Lanjutkan', danger: false });

  const lightbox = ref<{ open: boolean; src: string; caption: string }>({
    open: false,
    src: '',
    caption: '',
  });

  function toast(text: string, type: 'ok' | 'err' | 'warn' = 'ok', ms = 3600): void {
    const id = nextId++;
    toasts.value.push({ id, text, type });
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id);
    }, ms);
  }

  function confirm(
    message: string,
    opts?: { title?: string; confirmText?: string; danger?: boolean },
  ): Promise<boolean> {
    return new Promise((resolve) => {
      confirmState.value = {
        open: true,
        title: opts?.title || 'Konfirmasi',
        message,
        confirmText: opts?.confirmText || 'Ya, Lanjutkan',
        danger: Boolean(opts?.danger),
        resolver: resolve,
      };
    });
  }

  function resolveConfirm(ok: boolean): void {
    const r = confirmState.value.resolver;
    confirmState.value.open = false;
    confirmState.value.resolver = undefined;
    r?.(ok);
  }

  function openLightbox(src: string, caption = ''): void {
    lightbox.value = { open: true, src, caption };
  }

  function closeLightbox(): void {
    lightbox.value = { open: false, src: '', caption: '' };
  }

  return { toasts, toast, confirmState, confirm, resolveConfirm, lightbox, openLightbox, closeLightbox };
});
