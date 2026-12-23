const LEGACY_TOKEN_KEY = 'simita_v2_token';
let memoryToken = '';

// Remove any legacy token previously stored in localStorage (migrated to HttpOnly cookie)
try {
  localStorage.removeItem(LEGACY_TOKEN_KEY);
} catch { /* ignore */ }

export function getToken(): string {
  return memoryToken;
}

export function setToken(token: string): void {
  memoryToken = token || '';
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch { /* ignore */ }
}

export async function rpc<T = any>(fn: string, ...args: unknown[]): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['X-Auth-Token'] = token;
  }
  const resp = await fetch('/api/rpc', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ fn, args }),
  });
  let payload: any = null;
  try {
    payload = await resp.json();
  } catch {
    throw new Error(`Server mengembalikan respons tidak valid (HTTP ${resp.status}).`);
  }
  if (!resp.ok || !payload?.ok) {
    throw new Error(payload?.error || `Permintaan gagal (HTTP ${resp.status}).`);
  }
  return payload.data as T;
}

export interface ExcelSheetInput {
  name: string;
  title?: string;
  subtitle?: string;
  columns: { header: string; key: string; width?: number }[];
  rows: Record<string, unknown>[];
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadExcel(filename: string, sheets: ExcelSheetInput[]): Promise<void> {
  const token = getToken();
  const resp = await fetch('/api/export/xlsx', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Auth-Token': token } : {}),
    },
    body: JSON.stringify({ filename, sheets }),
  });
  if (!resp.ok) {
    let msg = `Gagal membuat file Excel (HTTP ${resp.status}).`;
    try {
      const err = await resp.json();
      if (err?.error) msg = err.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  const blob = await resp.blob();
  triggerBlobDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function downloadInventoryReportsExcel(filters: Record<string, unknown>): Promise<void> {
  const token = getToken();
  const resp = await fetch('/api/export/inventory-reports', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Auth-Token': token } : {}),
    },
    body: JSON.stringify(filters),
  });
  if (!resp.ok) {
    let msg = `Gagal mengekspor laporan inventaris (HTTP ${resp.status}).`;
    try {
      const err = await resp.json();
      if (err?.error) msg = err.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  const blob = await resp.blob();
  const cd = resp.headers.get('content-disposition') || '';
  const m = /filename="([^"]+)"/i.exec(cd);
  triggerBlobDownload(blob, m ? m[1] : 'Laporan-Inventaris-SIMITA.xlsx');
}

export async function uploadEvidenceMultipart(noTiket: string, file: File, keterangan = ''): Promise<any> {
  const token = getToken();
  const fd = new FormData();
  fd.append('noTiket', noTiket);
  fd.append('keterangan', keterangan);
  fd.append('file', file);
  const resp = await fetch('/api/tickets/evidence/upload', {
    method: 'POST',
    credentials: 'include',
    headers: token ? { 'X-Auth-Token': token } : {},
    body: fd,
  });
  const payload = await resp.json();
  if (!resp.ok || !payload?.ok) {
    throw new Error(payload?.error || 'Gagal mengunggah lampiran.');
  }
  return payload.data;
}

export function fileToBase64Payload(file: File): Promise<{ name: string; mimeType: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve({ name: file.name, mimeType: file.type || 'application/octet-stream', base64 });
    };
    reader.onerror = () => reject(new Error(`Gagal membaca berkas "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export async function compressPhotoToJpegBase64(file: File, maxDim = 1280, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
          else { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas tidak didukung browser.'));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl.split(',')[1] || '');
      };
      img.onerror = () => reject(new Error('Gambar tidak valid.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Gagal membaca foto.'));
    reader.readAsDataURL(file);
  });
}

export async function cropSquareAvatarDataUrl(file: File, size = 160, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2;
        const sy = (img.height - min) / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas tidak didukung browser.'));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Gagal membaca foto profil.'));
    reader.readAsDataURL(file);
  });
}
