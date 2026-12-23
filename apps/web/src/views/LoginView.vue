<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const username = ref('');
const password = ref('');
const totpCode = ref('');
const requireTotp = ref(false);
const errMsg = ref('');
const loading = ref(false);
const showPass = ref(false);

async function submit() {
  errMsg.value = '';
  if (!username.value.trim() || !password.value) {
    errMsg.value = 'Username dan password wajib diisi.';
    return;
  }
  if (requireTotp.value && !/^\d{6}$/.test(totpCode.value.trim())) {
    errMsg.value = 'Masukkan kode 2FA 6 digit dari aplikasi Authenticator.';
    return;
  }
  loading.value = true;
  try {
    const res = await auth.login(username.value.trim(), password.value, totpCode.value.trim());
    if (!res.ok && res.requireTotp) {
      requireTotp.value = true;
      return;
    }
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : auth.defaultHomeRoute();
    router.replace(redirect);
  } catch (err) {
    errMsg.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="login-screen">
    <form class="login-card" @submit.prevent="submit">
      <div class="login-logo">
        <img src="/assets/logo-rsud.png" alt="Logo RSUD Undata" />
      </div>
      <h1>SIMITA</h1>
      <p class="sub">Sistem Manajemen IT Terpadu<br />RSUD Undata Palu</p>

      <div v-if="errMsg" class="l-err">{{ errMsg }}</div>

      <div class="l-field">
        <label for="l-user">Username</label>
        <input id="l-user" v-model="username" type="text" autocomplete="username" placeholder="Masukkan username" autofocus />
      </div>

      <div class="l-field">
        <label for="l-pass">Password</label>
        <div style="position:relative">
          <input id="l-pass" v-model="password" :type="showPass ? 'text' : 'password'" autocomplete="current-password" placeholder="Masukkan password" style="padding-right:42px" />
          <button type="button" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);border:none;background:none;font-size:14px;color:var(--mut)" @click="showPass = !showPass">
            {{ showPass ? '🙈' : '👁️' }}
          </button>
        </div>
      </div>

      <div class="l-field" v-if="requireTotp">
        <label for="l-totp">🔐 Kode 2FA (6 Digit Authenticator)</label>
        <input id="l-totp" v-model="totpCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" style="letter-spacing:4px;text-align:center;font-weight:700;font-size:18px" autofocus />
        <button type="button" style="border:none;background:none;color:var(--navy2);font-size:11.5px;margin-top:4px;padding:0" @click="requireTotp = false; totpCode = ''">
          ← Ganti akun
        </button>
      </div>

      <button class="l-btn" type="submit" :disabled="loading">
        {{ loading ? 'Memverifikasi...' : requireTotp ? 'Verifikasi & Masuk' : 'Masuk ke SIMITA' }}
      </button>

      <div class="l-foot">
        Instalasi SIMRS · RSUD Undata Provinsi Sulawesi Tengah
      </div>
    </form>
  </div>
</template>

<style scoped>
.login-screen {
  position: fixed; inset: 0;
  background: linear-gradient(135deg, #0e3b38 0%, #15514d 55%, #3f9a8f 100%);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.login-card {
  background: #fff; width: 100%; max-width: 405px; border-radius: 16px;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.45); padding: 34px 28px; text-align: center;
}
.login-logo {
  width: 82px; height: 82px; margin: 0 auto 14px; border-radius: 20px;
  background: linear-gradient(145deg, #eef8f6, #dff1ee);
  display: flex; align-items: center; justify-content: center;
  border: 1px solid #bfe5e0; box-shadow: 0 6px 16px rgba(38, 135, 126, 0.16);
}
.login-logo img { width: 58px; height: auto; }
.login-card h1 { margin: 0; font-size: 22px; color: var(--navy); font-weight: 800; }
.sub { margin: 5px 0 22px; font-size: 13px; color: var(--mut); line-height: 1.45; }
.l-field { text-align: left; margin-bottom: 13px; }
.l-field label { display: block; font-size: 12px; font-weight: 700; color: #334155; margin-bottom: 5px; }
.l-field input {
  width: 100%; padding: 10px 12px; border: 1.5px solid #cbd5e1; border-radius: 9px;
  font-size: 13.5px; background: #f8fafc;
}
.l-field input:focus { outline: none; border-color: var(--navy2); background: #fff; box-shadow: 0 0 0 3px rgba(38, 135, 126, 0.13); }
.l-btn {
  width: 100%; padding: 11px; border: none; border-radius: 9px;
  background: linear-gradient(135deg, var(--navy), var(--navy2));
  color: #fff; font-size: 14px; font-weight: 700; margin-top: 6px;
}
.l-btn:hover:not(:disabled) { filter: brightness(1.07); }
.l-err {
  background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c;
  font-size: 12.5px; padding: 9px 11px; border-radius: 8px; margin-bottom: 14px; text-align: left;
}
.l-foot { margin-top: 18px; font-size: 11px; color: var(--mut); border-top: 1px solid var(--line); padding-top: 12px; }
</style>
