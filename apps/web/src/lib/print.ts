import { esc, fmtDateLongId, todayIso } from './format';

export interface PrintSectionOptions {
  title: string;
  subtitle?: string;
  kpis?: Array<{ label: string; value: string | number }>;
  bodyHtml: string;
  signerName?: string;
  signerRole?: string;
  landscape?: boolean;
}

export function printWithLetterhead(opts: PrintSectionOptions): void {
  const area = document.getElementById('printArea');
  if (!area) return;

  const kpiHtml = opts.kpis?.length
    ? `<div class="p-kpis">${opts.kpis
        .map((k) => `<div class="p-kpi"><small>${esc(k.label)}</small><strong>${esc(k.value)}</strong></div>`)
        .join('')}</div>`
    : '';

  const signHtml = opts.signerName
    ? `<div class="p-sign"><div class="p-sign-box">
        <div>Palu, ${esc(fmtDateLongId(todayIso()))}</div>
        <div>${esc(opts.signerRole || 'Petugas SIMRS')}</div>
        <div style="height:56px"></div>
        <div style="font-weight:700;text-decoration:underline">${esc(opts.signerName)}</div>
      </div></div>`
    : '';

  area.innerHTML = `
    <div class="p-kop">
      <img src="/assets/logo-rsud.png" alt="Logo RSUD Undata" />
      <div class="p-kop-txt">
        <div class="k1">Pemerintah Provinsi Sulawesi Tengah</div>
        <div class="k2">RSUD Undata Palu</div>
        <div class="k3">Instalasi SIMRS · SIMITA (Sistem Manajemen IT Terpadu) · Jl. R.E. Martadinata Palu</div>
      </div>
    </div>
    <div class="p-title">
      <h2>${esc(opts.title)}</h2>
      ${opts.subtitle ? `<p>${esc(opts.subtitle)}</p>` : ''}
    </div>
    ${kpiHtml}
    ${opts.bodyHtml}
    ${signHtml}
  `;

  let styleEl = document.getElementById('simita-print-orient') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'simita-print-orient';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = opts.landscape ? '@media print { @page { size: A4 landscape; margin: 10mm; } }' : '@media print { @page { size: A4 portrait; margin: 12mm; } }';

  setTimeout(() => {
    window.print();
  }, 150);
}

export function buildHtmlTable(headers: string[], rows: Array<Array<string | number>>): string {
  const ths = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const trs = rows.length
    ? rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}" style="text-align:center;color:#64748b">Tidak ada data</td></tr>`;
  return `<table class="p-tbl"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}
