<script setup lang="ts">
import { useUiStore } from './stores/ui';
const ui = useUiStore();
</script>

<template>
  <router-view />

  <!-- Global Confirm Dialog -->
  <div v-if="ui.confirmState.open" class="overlay" style="z-index:260" @click.self="ui.resolveConfirm(false)">
    <div class="modal" style="max-width:420px">
      <div class="modal-h">
        <h3>{{ ui.confirmState.title }}</h3>
        <button class="close-x" @click="ui.resolveConfirm(false)">×</button>
      </div>
      <div class="modal-b">
        <p style="margin:0;line-height:1.5;white-space:pre-line">{{ ui.confirmState.message }}</p>
      </div>
      <div class="modal-f">
        <button class="btn" @click="ui.resolveConfirm(false)">Batal</button>
        <button class="btn" :class="ui.confirmState.danger ? 'danger' : 'pri'" @click="ui.resolveConfirm(true)">
          {{ ui.confirmState.confirmText }}
        </button>
      </div>
    </div>
  </div>

  <!-- Global Lightbox -->
  <div v-if="ui.lightbox.open" class="lightbox" @click.self="ui.closeLightbox()">
    <button class="close-x" style="position:fixed;top:16px;right:18px;width:38px;height:38px;font-size:22px" @click="ui.closeLightbox()">×</button>
    <img :src="ui.lightbox.src" :alt="ui.lightbox.caption" />
    <div v-if="ui.lightbox.caption" class="lb-cap">{{ ui.lightbox.caption }}</div>
  </div>

  <!-- Global Toasts -->
  <div class="toast-wrap">
    <div v-for="t in ui.toasts" :key="t.id" class="toast" :class="t.type">{{ t.text }}</div>
  </div>
</template>
