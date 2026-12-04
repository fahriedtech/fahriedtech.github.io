/* =========================================================================
   Kejar TKA — Parser File Soal .TXT & Renderer Visual (ujian/parser.js)
   ========================================================================= */

(function (global) {
  'use strict';

  const PAKET_BASE_PATH = '../paket';

  /* =======================================================================
     1. HELPER ESCAPE HTML & KONVERSI TEKS KAYA (TABEL, SHORTCODE, LATEX)
     ======================================================================= */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function resolveMediaUrl(rawUrl) {
    const url = String(rawUrl || '').trim();
    if (!url) return '';
    if (/^(https?:\/\/|data:|blob:|\.\.\/|\/)/i.test(url)) {
      return url;
    }
    // Jika path relatif ditulis dari root (mis. "gambar/soal1.png" atau "paket/img.png")
    return `../${url}`;
  }

  /* -----------------------------------------------------------------------
     Shortcode [PECAHAN: 3/4] atau [PECAHAN: batang 2/5] atau [PECAHAN: lingkaran 3/8]
     ----------------------------------------------------------------------- */
  function buildPecahanSvg(spec) {
    const clean = String(spec || '').trim();
    const isBatang = /batang|bar|persegi/i.test(clean);
    const fracMatch = clean.match(/(\d+)\s*\/\s*(\d+)/);
    if (!fracMatch) return `<span class="font-semibold">[Pecahan: ${escapeHtml(clean)}]</span>`;

    const pembilang = Math.max(0, parseInt(fracMatch[1], 10));
    const penyebut = Math.max(1, parseInt(fracMatch[2], 10));
    const filled = Math.min(pembilang, penyebut);

    if (isBatang || penyebut > 12) {
      const width = 260;
      const height = 46;
      const cellW = width / penyebut;
      let rects = '';
      for (let i = 0; i < penyebut; i++) {
        const fill = i < filled ? '#2563eb' : '#f8fafc';
        rects += `<rect x="${(i * cellW).toFixed(2)}" y="1" width="${cellW.toFixed(2)}" height="${height - 2}" fill="${fill}" stroke="#1e293b" stroke-width="1.5" />`;
      }
      return `
        <div class="my-2 inline-flex flex-col items-center gap-1 bg-white border border-slate-200 rounded-xl p-3">
          <svg viewBox="0 0 ${width} ${height}" class="w-60 max-w-full h-auto" role="img" aria-label="Pecahan ${filled} per ${penyebut}">
            ${rects}
          </svg>
          <span class="text-[11px] font-semibold text-slate-500">Bagian diarsir: ${filled} dari ${penyebut} bagian</span>
        </div>
      `;
    }

    // Mode Lingkaran (Pie)
    const cx = 65;
    const cy = 65;
    const r = 56;
    let slices = '';

    if (penyebut === 1) {
      slices = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${filled >= 1 ? '#2563eb' : '#f8fafc'}" stroke="#1e293b" stroke-width="1.8" />`;
    } else {
      for (let i = 0; i < penyebut; i++) {
        const startAngle = (i * 2 * Math.PI) / penyebut - Math.PI / 2;
        const endAngle = ((i + 1) * 2 * Math.PI) / penyebut - Math.PI / 2;
        const x1 = cx + r * Math.cos(startAngle);
        const y1 = cy + r * Math.sin(startAngle);
        const x2 = cx + r * Math.cos(endAngle);
        const y2 = cy + r * Math.sin(endAngle);
        const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
        const fill = i < filled ? '#2563eb' : '#f8fafc';
        slices += `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${fill}" stroke="#1e293b" stroke-width="1.6" />`;
      }
    }

    return `
      <div class="my-2 inline-flex flex-col items-center gap-1 bg-white border border-slate-200 rounded-xl p-3">
        <svg viewBox="0 0 130 130" class="w-32 h-32" role="img" aria-label="Pecahan ${filled} per ${penyebut}">
          ${slices}
        </svg>
        <span class="text-[11px] font-semibold text-slate-500">Bagian diarsir: ${filled} dari ${penyebut} bagian</span>
      </div>
    `;
  }

  /* -----------------------------------------------------------------------
     Shortcode [KARTU: 12, 45, 78, 90] atau [KARTU: 1/2 | 0,75 | 80%]
     ----------------------------------------------------------------------- */
  function buildKartuHtml(spec) {
    const clean = String(spec || '').trim();
    const items = (clean.includes('|') ? clean.split('|') : clean.split(','))
      .map((s) => s.trim())
      .filter(Boolean);

    if (items.length === 0) return '';

    const cards = items
      .map(
        (item) => `
        <div class="min-w-[3.25rem] px-3.5 py-2.5 rounded-xl bg-gradient-to-b from-white to-blue-50 border-2 border-[#0b3d91] text-[#0b3d91] font-extrabold text-center shadow-xs">
          ${item}
        </div>
      `
      )
      .join('');

    return `<div class="my-3 flex flex-wrap items-center justify-center gap-2.5">${cards}</div>`;
  }

  /* -----------------------------------------------------------------------
     Shortcode [GRAFIK: tipe=batang; judul=...; label=A,B,C; nilai=10,20,30; satuan=kg]
     ----------------------------------------------------------------------- */
  function buildGrafikSvg(spec) {
    const params = {};
    String(spec || '')
      .split(';')
      .forEach((part) => {
        const idx = part.indexOf('=');
        if (idx > -1) {
          const k = part.slice(0, idx).trim().toLowerCase();
          const v = part.slice(idx + 1).trim();
          params[k] = v;
        }
      });

    const tipe = (params.tipe || 'batang').toLowerCase();
    const judul = params.judul || '';
    const satuan = params.satuan || '';
    const labels = (params.label || params.labels || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const values = (params.nilai || params.values || params.data || '')
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !Number.isNaN(n));

    if (labels.length === 0 || values.length === 0) {
      return `<div class="text-xs text-rose-600">[Format GRAFIK tidak lengkap]</div>`;
    }

    const count = Math.min(labels.length, values.length);
    const maxVal = Math.max(...values.slice(0, count), 1);
    const niceMax = Math.ceil(maxVal / 5) * 5 || maxVal;

    const svgW = 520;
    const svgH = 260;
    const padL = 52;
    const padR = 24;
    const padT = judul ? 38 : 22;
    const padB = 46;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;

    // Garis kisi horizontal (5 langkah)
    let gridLines = '';
    const steps = 5;
    for (let i = 0; i <= steps; i++) {
      const val = Math.round((niceMax / steps) * i);
      const y = padT + plotH - (plotH * i) / steps;
      gridLines += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${svgW - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b" font-family="sans-serif">${val}</text>
      `;
    }

    let seriesSvg = '';
    const slotW = plotW / count;

    if (tipe === 'garis' || tipe === 'line') {
      const points = [];
      for (let i = 0; i < count; i++) {
        const cx = padL + slotW * i + slotW / 2;
        const cy = padT + plotH - (values[i] / niceMax) * plotH;
        points.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
      }
      seriesSvg += `<polyline fill="none" stroke="#0b3d91" stroke-width="3" points="${points.join(' ')}" />`;

      for (let i = 0; i < count; i++) {
        const cx = padL + slotW * i + slotW / 2;
        const cy = padT + plotH - (values[i] / niceMax) * plotH;
        seriesSvg += `
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" fill="#f59e0b" stroke="#0b3d91" stroke-width="2" />
          <text x="${cx.toFixed(1)}" y="${(cy - 10).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="bold" fill="#0f172a" font-family="sans-serif">${values[i]}</text>
          <text x="${cx.toFixed(1)}" y="${svgH - 16}" text-anchor="middle" font-size="11" fill="#334155" font-family="sans-serif">${escapeHtml(labels[i])}</text>
        `;
      }
    } else {
      // Grafik Batang (Default)
      const barW = Math.min(46, slotW * 0.58);
      for (let i = 0; i < count; i++) {
        const barH = (values[i] / niceMax) * plotH;
        const x = padL + slotW * i + (slotW - barW) / 2;
        const y = padT + plotH - barH;
        const cx = x + barW / 2;
        seriesSvg += `
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="#1d4ed8" />
          <text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="bold" fill="#0f172a" font-family="sans-serif">${values[i]}</text>
          <text x="${cx.toFixed(1)}" y="${svgH - 16}" text-anchor="middle" font-size="11" fill="#334155" font-family="sans-serif">${escapeHtml(labels[i])}</text>
        `;
      }
    }

    const titleSvg = judul
      ? `<text x="${svgW / 2}" y="20" text-anchor="middle" font-size="13" font-weight="bold" fill="#0f172a" font-family="sans-serif">${escapeHtml(judul)}${satuan ? ` (${escapeHtml(satuan)})` : ''}</text>`
      : '';

    return `
      <div class="my-3 bg-white border border-slate-200 rounded-xl p-3 overflow-x-auto">
        <svg viewBox="0 0 ${svgW} ${svgH}" class="w-full max-w-xl mx-auto h-auto" role="img" aria-label="${escapeHtml(judul || 'Grafik Data')}">
          ${titleSvg}
          ${gridLines}
          <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1.5" />
          <line x1="${padL}" y1="${padT + plotH}" x2="${svgW - padR}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1.5" />
          ${seriesSvg}
        </svg>
      </div>
    `;
  }

  /* -----------------------------------------------------------------------
     Konversi Tabel Markdown (| Kolom 1 | Kolom 2 |)
     ----------------------------------------------------------------------- */
  function convertMarkdownTables(text) {
    const lines = text.split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i].trim();
      const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';

      const isTableRow = line.startsWith('|') && line.endsWith('|');
      const isSeparator = /^\|[\s:-]+\|/.test(nextLine) && /^[\s|:-]+$/.test(nextLine);

      if (isTableRow && isSeparator) {
        const headers = line
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());

        i += 2; // Lewati header & baris pemisah ---
        const bodyRows = [];
        while (i < lines.length) {
          const rLine = lines[i].trim();
          if (rLine.startsWith('|') && rLine.endsWith('|')) {
            bodyRows.push(
              rLine
                .slice(1, -1)
                .split('|')
                .map((c) => c.trim())
            );
            i++;
          } else {
            break;
          }
        }

        const thHtml = headers.map((h) => `<th>${h}</th>`).join('');
        const trHtml = bodyRows
          .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
          .join('');

        out.push(
          `<div class="soal-table-wrap"><table class="soal-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`
        );
      } else {
        out.push(lines[i]);
        i++;
      }
    }

    return out.join('\n');
  }

  /* -----------------------------------------------------------------------
     Renderer Utama Teks Kaya (Paragraf, LaTeX, Tabel, Gambar, & Shortcode)
     ----------------------------------------------------------------------- */
  function renderRichText(rawText, options = {}) {
    const inline = Boolean(options.inline);
    const source = String(rawText ?? '').trim();
    if (!source) return '';

    const protectedBlocks = [];
    const stash = (htmlOrRaw) => {
      const token = `\uE000BLK${protectedBlocks.length}\uE000`;
      protectedBlocks.push(htmlOrRaw);
      return token;
    };

    // 1. Amankan blok [SVG]...[/SVG] mentah
    let working = source.replace(/\[SVG\]([\s\S]*?)\[\/SVG\]/gi, (_, svgInner) =>
      stash(`<div class="my-3 flex justify-center overflow-x-auto">${svgInner.trim()}</div>`)
    );

    // 2. Amankan rumus LaTeX $$...$$ dan $...$ agar tidak rusak oleh escapeHtml
    working = working.replace(/\$\$([\s\S]+?)\$\$/g, (m) => stash(m));
    working = working.replace(/\$([^\n$]+?)\$/g, (m) => stash(m));

    // 3. Escape HTML standar pada teks biasa
    working = escapeHtml(working);

    // 4. Shortcode [GRAFIK: ...], [PECAHAN: ...], [KARTU: ...], [GAMBAR: ...]
    working = working.replace(/\[GRAFIK\s*:\s*([^\]]+)\]/gi, (_, spec) =>
      stash(buildGrafikSvg(spec))
    );
    working = working.replace(/\[PECAHAN\s*:\s*([^\]]+)\]/gi, (_, spec) =>
      stash(buildPecahanSvg(spec))
    );
    working = working.replace(/\[KARTU\s*:\s*([^\]]+)\]/gi, (_, spec) =>
      stash(buildKartuHtml(spec))
    );
    working = working.replace(/\[(?:GAMBAR|IMG|IMAGE)\s*:\s*([^\]]+)\]/gi, (_, rawUrl) => {
      const url = escapeHtml(resolveMediaUrl(rawUrl));
      return stash(
        `<div class="my-3 flex justify-center"><img src="${url}" alt="Ilustrasi soal" loading="lazy" class="zoomable-media max-h-80 rounded-xl border border-slate-200 bg-white p-1.5 object-contain" /></div>`
      );
    });

    // 5. Konversi Tabel Markdown
    working = convertMarkdownTables(working);

    // 6. Format teks tebal (**teks**) & miring (*teks*)
    working = working.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    working = working.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

    // 7. Susun paragraf atau baris inline
    if (inline) {
      working = working.replace(/\n/g, '<br />');
    } else {
      const chunks = working.split(/\n{2,}/);
      working = chunks
        .map((chunk) => {
          const trimmed = chunk.trim();
          if (!trimmed) return '';
          if (trimmed.startsWith('<div class="soal-table-wrap">')) return trimmed;
          return `<p>${trimmed.replace(/\n/g, '<br />')}</p>`;
        })
        .filter(Boolean)
        .join('');
    }

    // 8. Kembalikan semua blok yang diamankan (LaTeX & visual)
    working = working.replace(/\uE000BLK(\d+)\uE000/g, (_, idx) => protectedBlocks[Number(idx)] || '');

    return working;
  }

  /* =======================================================================
     2. PARSER HEADER & BLOK SOAL (.TXT)
     ======================================================================= */
  function normalizeTipeSoal(rawTipe) {
    const upper = String(rawTipe || 'PG')
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (upper.includes('KATEGORI') || upper.includes('TABEL') || upper.includes('BENAR_SALAH')) {
      return 'PGK_KATEGORI';
    }
    if (upper.includes('MCMA') || upper.includes('KOMPLEKS') || upper.includes('PGK')) {
      return 'PGK_MCMA';
    }
    return 'PG';
  }

  function parseHeaderBlock(headerBlock) {
    const meta = {
      judul: 'Try Out TKA',
      jenjang: 'SD / SMP',
      mapel: 'Literasi & Numerasi',
      durasi: 60,
      deskripsi: ''
    };

    headerBlock.split('\n').forEach((rawLine) => {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) return;

      const m = line.match(/^([A-Z_]+)\s*[:：]\s*(.+)$/i);
      if (!m) return;

      const key = m[1].toUpperCase();
      const val = m[2].trim();

      if (key === 'JUDUL' || key === 'NAMA_PAKET' || key === 'PAKET') meta.judul = val;
      else if (key === 'JENJANG' || key === 'TINGKAT') meta.jenjang = val;
      else if (key === 'MAPEL' || key === 'MATA_PELAJARAN' || key === 'MATA_UJI') meta.mapel = val;
      else if (key === 'DURASI' || key === 'WAKTU') meta.durasi = Math.max(1, parseInt(val, 10) || 60);
      else if (key === 'DESKRIPSI' || key === 'KETERANGAN') meta.deskripsi = val;
    });

    return meta;
  }

  function parseKunciJawaban(tipe, rawKunci, kategoriCols) {
    const clean = String(rawKunci || '').trim();

    if (tipe === 'PG') {
      const m = clean.toUpperCase().match(/[A-E]/);
      return m ? m[0] : clean.toUpperCase();
    }

    if (tipe === 'PGK_MCMA') {
      // Mendukung format "A, C, D", "A; C; D", atau "ACD"
      const tokens = clean.includes(',') || clean.includes(';') || clean.includes(' ')
        ? clean.toUpperCase().split(/[,;\s]+/)
        : clean.toUpperCase().split('');
      const valid = Array.from(new Set(tokens.filter((t) => /^[A-E]$/.test(t)))).sort();
      return valid;
    }

    // PGK_KATEGORI: kembalikan array jawaban per pernyataan sesuai label kolom
    const parts = (clean.includes('|') ? clean.split('|') : clean.split(/[,;]/))
      .map((s) => s.replace(/^\d+\s*[:.)-]?\s*/, '').trim())
      .filter(Boolean);

    const col0 = kategoriCols[0] || 'Benar';
    const col1 = kategoriCols[1] || 'Salah';

    return parts.map((p) => {
      const low = p.toLowerCase();
      if (low === col0.toLowerCase() || low === 'b' || low === 'benar' || low === 's' && col0.toLowerCase() === 'sesuai' || low === 'sesuai' || low === 'ya') {
        // Hati-hati jika kolom adalah Benar/Salah vs Sesuai/Tidak Sesuai
        if (col0.toLowerCase() === 'sesuai') {
          return low === 'ts' || low === 'tidak sesuai' || low === 'salah' ? col1 : col0;
        }
        return col0;
      }
      if (low === col1.toLowerCase() || low === 's' || low === 'salah' || low === 'ts' || low === 'tidak sesuai' || low === 'tidak') {
        return col1;
      }
      // Pencocokan langsung terhadap semua nama kolom
      const exactCol = kategoriCols.find((c) => c.toLowerCase() === low);
      return exactCol || p;
    });
  }

  function parseQuestionBlock(block, index, prevStimulus) {
    const lines = block.split('\n');
    const q = {
      number: index + 1,
      tipe: 'PG',
      elemen: '',
      subElemen: 'Umum',
      kognitif: 'Pemahaman',
      judulStimulus: '',
      stimulus: '',
      soal: '',
      opsi: {}, // Untuk PG & PGK_MCMA: { A: '...', B: '...' }
      kolomKategori: ['Benar', 'Salah'], // Untuk PGK_KATEGORI
      pernyataan: [], // Untuk PGK_KATEGORI: ['...', '...']
      kunciRaw: '',
      kunci: null,
      pembahasan: ''
    };

    let currentField = null;
    let currentOptionKey = null;
    let currentStatementIdx = -1;

    const appendLine = (text) => {
      if (currentField === 'STIMULUS') {
        q.stimulus += (q.stimulus ? '\n' : '') + text;
      } else if (currentField === 'SOAL') {
        q.soal += (q.soal ? '\n' : '') + text;
      } else if (currentField === 'OPSI' && currentOptionKey) {
        q.opsi[currentOptionKey] += (q.opsi[currentOptionKey] ? '\n' : '') + text;
      } else if (currentField === 'PERNYATAAN' && currentStatementIdx >= 0) {
        q.pernyataan[currentStatementIdx] +=
          (q.pernyataan[currentStatementIdx] ? '\n' : '') + text;
      } else if (currentField === 'PEMBAHASAN') {
        q.pembahasan += (q.pembahasan ? '\n' : '') + text;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (!trimmed && currentField !== 'STIMULUS' && currentField !== 'SOAL' && currentField !== 'PEMBAHASAN') {
        continue;
      }
      if (trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

      // Cek Metadata & Header Field (KEY: VALUE)
      const metaMatch = trimmed.match(
        /^(TIPE|BENTUK|ELEMEN|DOMAIN|SUB_ELEMEN|SUBELEMEN|INDIKATOR|KOGNITIF|LEVEL|LEVEL_KOGNITIF|JUDUL_STIMULUS|STIMULUS|WACANA|SOAL|PERTANYAAN|KOLOM|KATEGORI_KOLOM|OPSI_KATEGORI|PERNYATAAN|KUNCI|JAWABAN|PEMBAHASAN)\s*[:：]\s*(.*)$/i
      );

      if (metaMatch) {
        const key = metaMatch[1].toUpperCase();
        const val = metaMatch[2].trim();

        if (key === 'TIPE' || key === 'BENTUK') {
          q.tipe = normalizeTipeSoal(val);
          currentField = null;
        } else if (key === 'ELEMEN' || key === 'DOMAIN') {
          q.elemen = val;
          currentField = null;
        } else if (key === 'SUB_ELEMEN' || key === 'SUBELEMEN' || key === 'INDIKATOR') {
          q.subElemen = val || 'Umum';
          currentField = null;
        } else if (key === 'KOGNITIF' || key === 'LEVEL' || key === 'LEVEL_KOGNITIF') {
          q.kognitif = val || 'Pemahaman';
          currentField = null;
        } else if (key === 'JUDUL_STIMULUS') {
          q.judulStimulus = val;
          currentField = null;
        } else if (key === 'STIMULUS' || key === 'WACANA') {
          currentField = 'STIMULUS';
          q.stimulus = val;
        } else if (key === 'SOAL' || key === 'PERTANYAAN') {
          currentField = 'SOAL';
          q.soal = val;
        } else if (key === 'KOLOM' || key === 'KATEGORI_KOLOM' || key === 'OPSI_KATEGORI') {
          const cols = (val.includes('|') ? val.split('|') : val.split(/[,;]/))
            .map((c) => c.trim())
            .filter(Boolean);
          if (cols.length >= 2) q.kolomKategori = cols;
          currentField = null;
        } else if (key === 'PERNYATAAN') {
          currentField = 'PERNYATAAN';
          if (val) {
            q.pernyataan.push(val.replace(/^\d+[.)]\s*/, ''));
            currentStatementIdx = q.pernyataan.length - 1;
          }
        } else if (key === 'KUNCI' || key === 'JAWABAN') {
          q.kunciRaw = val;
          currentField = null;
        } else if (key === 'PEMBAHASAN') {
          currentField = 'PEMBAHASAN';
          q.pembahasan = val;
        }
        continue;
      }

      // Cek Pernyataan Bernomor untuk PGK_KATEGORI (1. ..., 2. ..., atau P1. ...)
      if (q.tipe === 'PGK_KATEGORI') {
        const stmtMatch = trimmed.match(/^(?:P?\d+)[.)]\s+(.+)$/i);
        if (stmtMatch && currentField !== 'STIMULUS' && currentField !== 'PEMBAHASAN') {
          currentField = 'PERNYATAAN';
          q.pernyataan.push(stmtMatch[1].trim());
          currentStatementIdx = q.pernyataan.length - 1;
          continue;
        }
      }

      // Cek Opsi Pilihan Ganda (A. ..., B. ..., C. ..., D. ..., E. ...)
      const optMatch = trimmed.match(/^([A-E])[.)]\s+(.*)$/);
      if (optMatch && currentField !== 'STIMULUS' && currentField !== 'PEMBAHASAN') {
        const letter = optMatch[1].toUpperCase();
        const optText = optMatch[2].trim();

        // Jika PGK_KATEGORI ditulis memakai A., B., C. sebagai daftar pernyataan
        if (q.tipe === 'PGK_KATEGORI') {
          currentField = 'PERNYATAAN';
          q.pernyataan.push(optText);
          currentStatementIdx = q.pernyataan.length - 1;
        } else {
          currentField = 'OPSI';
          currentOptionKey = letter;
          q.opsi[letter] = optText;
        }
        continue;
      }

      // Baris lanjutan dari field aktif sebelumnya
      appendLine(rawLine);
    }

    // Tangani referensi stimulus bersama (@SAMA)
    if (/^@SAMA$/i.test(q.stimulus.trim())) {
      q.stimulus = prevStimulus || '';
    }

    q.stimulus = q.stimulus.trim();
    q.soal = q.soal.trim();
    q.pembahasan = q.pembahasan.trim();
    q.kunci = parseKunciJawaban(q.tipe, q.kunciRaw, q.kolomKategori);

    return q;
  }

  function parsePaketText(rawText) {
    const normalized = String(rawText || '')
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, (ch) => (ch === '\u00A0' ? ' ' : ''))
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .trim();

    const blocks = normalized
      .split(/^\s*={3,}\s*$/m)
      .map((b) => b.trim())
      .filter(Boolean);

    if (blocks.length < 2) {
      throw new Error(
        'Format file soal tidak valid. Pastikan terdapat header paket dan minimal 1 soal dipisahkan tanda ===.'
      );
    }

    const meta = parseHeaderBlock(blocks[0]);
    const questions = [];
    let lastStimulus = '';

    for (let i = 1; i < blocks.length; i++) {
      const parsedQ = parseQuestionBlock(blocks[i], i - 1, lastStimulus);
      if (parsedQ.stimulus) {
        lastStimulus = parsedQ.stimulus;
      }
      questions.push(parsedQ);
    }

    return { meta, questions };
  }

  /* =======================================================================
     3. FETCH FILE PAKET DARI FOLDER ../paket/{token}.txt
     ======================================================================= */
  async function loadPaketByToken(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) {
      throw new Error('Token paket soal kosong.');
    }

    if (window.location.protocol === 'file:') {
      throw new Error(
        'Browser memblokir pembacaan file lokal (file://). Jalankan melalui GitHub Pages atau Live Server lokal.'
      );
    }

    const bust = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const url = `${PAKET_BASE_PATH}/${encodeURIComponent(cleanToken)}.txt?v=${bust}`;

    let res;
    try {
      res = await fetch(url, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache'
        }
      });
    } catch {
      throw new Error('Gagal terhubung ke server untuk memuat file soal. Periksa koneksi internet Anda.');
    }

    if (!res.ok) {
      throw new Error(`File paket soal tidak ditemukan (${url} - HTTP ${res.status}).`);
    }

    const rawText = await res.text();
    return parsePaketText(rawText);
  }

  // Ekspos ke global window agar langsung dapat dipanggil oleh ujian.js
  global.TKAParser = {
    loadPaketByToken,
    parsePaketText,
    renderRichText,
    escapeHtml
  };
})(window);
