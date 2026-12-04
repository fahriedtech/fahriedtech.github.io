/* =========================================================================
   Kejar TKA — Engine Ruang Ujian, Timer, Penilaian & Radar (ujian/ujian.js)
   ========================================================================= */

(function () {
  'use strict';

  const STORAGE_KEY = 'kejar_tka_session_v1';
  const FONT_PREF_KEY = 'kejar_tka_font_size_v1';
  const HOME_URL = '../';

  const $ = (id) => document.getElementById(id);
  const { loadPaketByToken, renderRichText, escapeHtml } = window.TKAParser;

  /* =======================================================================
     1. STATE APLIKASI UJIAN
     ======================================================================= */
  let session = null;
  let paketMeta = null;
  let questions = [];
  let timerInterval = null;
  let radarChartInstance = null;
  let lastEvaluation = null;
  let activeReviewFilter = 'ALL';

  /* =======================================================================
     2. HELPER STORAGE, FORMAT WAKTU & KATEX
     ======================================================================= */
  function loadSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSession() {
    if (!session) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch (err) {
      console.error('Gagal menyimpan progres ujian:', err);
    }
  }

  function clearSession() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function formatTimer(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  function renderMathIn(element) {
    if (!element) return;
    if (typeof window.renderMathInElement === 'function') {
      try {
        window.renderMathInElement(element, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true }
          ],
          throwOnError: false
        });
      } catch (err) {
        console.warn('KaTeX render dilewati:', err);
      }
    }
  }

  function showView(viewId) {
    ['view-loading', 'view-error', 'view-exam', 'view-result'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      if (id === viewId) {
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    });
  }

  function showErrorScreen(message) {
    $('error-message').textContent = message;
    showView('view-error');
  }

  /* =======================================================================
     3. STATUS JAWABAN & RINGKASAN PROGRES
     ======================================================================= */
  function getAnswer(index) {
    if (!session || !session.jawaban) return undefined;
    return session.jawaban[String(index)];
  }

  function isQuestionAnswered(q, index) {
    const ans = getAnswer(index);
    if (q.tipe === 'PG') {
      return typeof ans === 'string' && ans.trim().length > 0;
    }
    if (q.tipe === 'PGK_MCMA') {
      return Array.isArray(ans) && ans.length > 0;
    }
    if (q.tipe === 'PGK_KATEGORI') {
      if (!ans || typeof ans !== 'object') return false;
      const totalRows = q.pernyataan.length;
      if (totalRows === 0) return false;
      const filledRows = Object.keys(ans).filter((k) => Boolean(ans[k])).length;
      return filledRows >= totalRows;
    }
    return false;
  }

  function isQuestionRagu(index) {
    return Boolean(session && session.raguRagu && session.raguRagu[String(index)]);
  }

  function getProgressCounts() {
    let answered = 0;
    let ragu = 0;
    let empty = 0;

    questions.forEach((q, idx) => {
      const isAns = isQuestionAnswered(q, idx);
      const isRg = isQuestionRagu(idx);
      if (isRg) ragu++;
      if (isAns) answered++;
      else empty++;
    });

    return { answered, ragu, empty, total: questions.length };
  }

  function updateProgressBadge() {
    const { answered, total } = getProgressCounts();
    $('nav-progress-badge').textContent = `${answered}/${total}`;
  }

  /* =======================================================================
     4. KONTROL UKURAN HURUF & FULLSCREEN
     ======================================================================= */
  function applyFontSize(sizeKey) {
    const valid = ['sm', 'md', 'lg'].includes(sizeKey) ? sizeKey : 'md';
    const container = $('exam-split-container');
    container.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg');
    container.classList.add(`font-size-${valid}`);

    document.querySelectorAll('.font-size-btn').forEach((btn) => {
      const active = btn.getAttribute('data-font-size') === valid;
      btn.classList.toggle('active', active);
      if (!active) {
        btn.classList.add('text-slate-600');
      } else {
        btn.classList.remove('text-slate-600');
      }
    });

    try {
      localStorage.setItem(FONT_PREF_KEY, valid);
    } catch {
      /* abaikan */
    }
  }

  function syncFullscreenIcons() {
    const isFs = Boolean(document.fullscreenElement);
    $('icon-fs-enter').classList.toggle('hidden', isFs);
    $('icon-fs-exit').classList.toggle('hidden', !isFs);
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      /* browser tertentu menolak fullscreen otomatis */
    }
    syncFullscreenIcons();
  }

  async function exitFullscreenSafely() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      /* abaikan */
    }
  }

  /* =======================================================================
     5. TIMER MUNDUR OTOMATIS
     ======================================================================= */
  function startTimer() {
    stopTimer();
    const timerEl = $('exam-timer');
    const timerBox = $('exam-timer-box');

    const tick = () => {
      const remaining = session.waktuSelesaiTimestamp - Date.now();
      timerEl.textContent = formatTimer(remaining);

      timerBox.classList.remove('timer-warning', 'timer-danger');
      if (remaining <= 60 * 1000) {
        timerBox.classList.add('timer-danger');
      } else if (remaining <= 5 * 60 * 1000) {
        timerBox.classList.add('timer-warning');
      }

      if (remaining <= 0) {
        stopTimer();
        finishExam(true);
      }
    };

    tick();
    timerInterval = setInterval(tick, 1000);
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  /* =======================================================================
     6. RENDER SOAL SAAT INI (PG, PGK MCMA, PGK KATEGORI)
     ======================================================================= */
  function getTipeLabel(tipe) {
    if (tipe === 'PGK_MCMA') return 'PGK — Pilihan Ganda Kompleks (MCMA)';
    if (tipe === 'PGK_KATEGORI') return 'PGK — Kategori (Tabel Pernyataan)';
    return 'Pilihan Ganda';
  }

  function renderCurrentQuestion() {
    if (!questions.length) return;

    const idx = Math.max(0, Math.min(session.currentIndex || 0, questions.length - 1));
    session.currentIndex = idx;
    saveSession();

    const q = questions[idx];

    // Sub-header nomor & metadata
    $('soal-number-current').textContent = String(idx + 1);
    $('soal-number-total').textContent = String(questions.length);
    $('soal-type-badge').textContent = getTipeLabel(q.tipe);

    const metaParts = [q.subElemen, q.kognitif].filter(Boolean);
    const metaEl = $('soal-meta-badge');
    if (metaParts.length > 0) {
      metaEl.textContent = metaParts.join(' • ');
      metaEl.classList.remove('hidden');
    } else {
      metaEl.classList.add('hidden');
    }

    // Panel Stimulus / Wacana (Split-Screen Otomatis)
    const splitContainer = $('exam-split-container');
    const stimulusPanel = $('stimulus-panel');
    if (q.stimulus) {
      splitContainer.classList.add('has-stimulus');
      stimulusPanel.classList.remove('hidden');
      $('stimulus-title').textContent = q.judulStimulus || 'Wacana / Stimulus';
      $('stimulus-content').innerHTML = renderRichText(q.stimulus);
      $('stimulus-content').scrollTop = 0;
    } else {
      splitContainer.classList.remove('has-stimulus');
      stimulusPanel.classList.add('hidden');
      $('stimulus-content').innerHTML = '';
    }

    // Isi Pertanyaan
    $('question-content').innerHTML = renderRichText(q.soal);

    // Instruksi Bentuk Soal
    const instEl = $('question-instruction');
    if (q.tipe === 'PGK_MCMA') {
      instEl.textContent = 'Pilih lebih dari satu jawaban yang benar (centang semua pernyataan yang tepat).';
      instEl.classList.remove('hidden');
    } else if (q.tipe === 'PGK_KATEGORI') {
      instEl.textContent = `Tentukan kategori (${q.kolomKategori.join(' / ')}) untuk setiap pernyataan di bawah ini.`;
      instEl.classList.remove('hidden');
    } else {
      instEl.classList.add('hidden');
    }

    // Render Opsi Jawaban sesuai bentuk soal
    renderOptions(q, idx);

    // Status tombol Ragu-Ragu
    const raguActive = isQuestionRagu(idx);
    $('btn-ragu').classList.toggle('is-ragu', raguActive);
    $('ragu-indicator').textContent = raguActive ? '✓' : '';

    // Navigasi Sebelumnya / Berikutnya / Selesai
    $('btn-prev').disabled = idx === 0;
    const isLast = idx === questions.length - 1;
    $('btn-next').classList.toggle('hidden', isLast);
    $('btn-finish-inline').classList.toggle('hidden', !isLast);

    updateProgressBadge();

    // Render rumus KaTeX
    renderMathIn($('stimulus-content'));
    renderMathIn($('question-content'));
    renderMathIn($('options-container'));

    // Gulir halus ke atas area soal pada mobile
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderOptions(q, idx) {
    const container = $('options-container');
    const currentAns = getAnswer(idx);

    // A. Pilihan Ganda Tunggal (PG)
    if (q.tipe === 'PG') {
      const letters = Object.keys(q.opsi);
      container.innerHTML = letters
        .map((letter) => {
          const selected = currentAns === letter;
          return `
            <button type="button" data-pg-option="${escapeHtml(letter)}"
              class="option-card w-full text-left flex items-start gap-3 ${selected ? 'selected' : ''}">
              <span class="option-badge mt-0.5">${escapeHtml(letter)}</span>
              <span class="option-label-text flex-1 text-slate-800 leading-relaxed">
                ${renderRichText(q.opsi[letter], { inline: true })}
              </span>
            </button>
          `;
        })
        .join('');

      container.querySelectorAll('[data-pg-option]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const letter = btn.getAttribute('data-pg-option');
          session.jawaban[String(idx)] = letter;
          saveSession();
          renderOptions(q, idx);
          renderMathIn(container);
          updateProgressBadge();
        });
      });
      return;
    }

    // B. PGK MCMA (Pilihan Ganda Kompleks — Banyak Jawaban Benar)
    if (q.tipe === 'PGK_MCMA') {
      const letters = Object.keys(q.opsi);
      const selectedArr = Array.isArray(currentAns) ? currentAns : [];

      container.innerHTML = letters
        .map((letter) => {
          const selected = selectedArr.includes(letter);
          return `
            <button type="button" data-mcma-option="${escapeHtml(letter)}"
              class="option-card w-full text-left flex items-start gap-3 ${selected ? 'selected' : ''}">
              <span class="mcma-box mt-1">${selected ? '✓' : ''}</span>
              <span class="option-badge mt-0.5">${escapeHtml(letter)}</span>
              <span class="option-label-text flex-1 text-slate-800 leading-relaxed">
                ${renderRichText(q.opsi[letter], { inline: true })}
              </span>
            </button>
          `;
        })
        .join('');

      container.querySelectorAll('[data-mcma-option]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const letter = btn.getAttribute('data-mcma-option');
          const prev = Array.isArray(session.jawaban[String(idx)])
            ? [...session.jawaban[String(idx)]]
            : [];
          const pos = prev.indexOf(letter);
          if (pos > -1) prev.splice(pos, 1);
          else prev.push(letter);
          prev.sort();

          session.jawaban[String(idx)] = prev;
          saveSession();
          renderOptions(q, idx);
          renderMathIn(container);
          updateProgressBadge();
        });
      });
      return;
    }

    // C. PGK Kategori (Tabel Benar/Salah atau Sesuai/Tidak Sesuai)
    if (q.tipe === 'PGK_KATEGORI') {
      const cols = q.kolomKategori && q.kolomKategori.length >= 2 ? q.kolomKategori : ['Benar', 'Salah'];
      const ansObj = currentAns && typeof currentAns === 'object' ? currentAns : {};

      const headerCols = cols
        .map((col) => `<th class="text-center whitespace-nowrap">${escapeHtml(col)}</th>`)
        .join('');

      const rowsHtml = q.pernyataan
        .map((stmt, rowIdx) => {
          const chosen = ansObj[String(rowIdx)] || '';
          const radioCells = cols
            .map((col) => {
              const checked = chosen === col ? 'checked' : '';
              return `
                <td class="text-center">
                  <label class="pgk-radio-label">
                    <input type="radio"
                      name="pgk_q${idx}_row${rowIdx}"
                      value="${escapeHtml(col)}"
                      data-pgk-row="${rowIdx}"
                      ${checked} />
                  </label>
                </td>
              `;
            })
            .join('');

          return `
            <tr>
              <td class="option-label-text text-slate-800 leading-relaxed">
                <div class="flex items-start gap-2">
                  <span class="font-bold text-slate-400 text-xs mt-1">${rowIdx + 1}.</span>
                  <div class="flex-1">${renderRichText(stmt, { inline: true })}</div>
                </div>
              </td>
              ${radioCells}
            </tr>
          `;
        })
        .join('');

      container.innerHTML = `
        <div class="pgk-kategori-wrap custom-scroll">
          <table class="pgk-kategori-table">
            <thead>
              <tr>
                <th class="text-left min-w-[220px]">Pernyataan</th>
                ${headerCols}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;

      container.querySelectorAll('input[data-pgk-row]').forEach((radio) => {
        radio.addEventListener('change', (e) => {
          const rowIdx = e.target.getAttribute('data-pgk-row');
          const val = e.target.value;
          const prev =
            session.jawaban[String(idx)] && typeof session.jawaban[String(idx)] === 'object'
              ? { ...session.jawaban[String(idx)] }
              : {};
          prev[String(rowIdx)] = val;
          session.jawaban[String(idx)] = prev;
          saveSession();
          updateProgressBadge();
        });
      });
    }
  }

  /* =======================================================================
     7. MODAL NAVIGASI DAFTAR SOAL & KONFIRMASI SELESAI
     ======================================================================= */
  function openNavModal() {
    const { answered, ragu, empty } = getProgressCounts();
    $('nav-stat-answered').textContent = String(answered);
    $('nav-stat-ragu').textContent = String(ragu);
    $('nav-stat-empty').textContent = String(empty);

    const grid = $('nav-grid');
    grid.innerHTML = questions
      .map((q, idx) => {
        const isCurrent = idx === session.currentIndex;
        const isAns = isQuestionAnswered(q, idx);
        const isRg = isQuestionRagu(idx);

        let cls = 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100';
        if (isRg) {
          cls = 'bg-amber-400 text-slate-950 border-amber-500 hover:bg-amber-300';
        } else if (isAns) {
          cls = 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700';
        }

        const ringCls = isCurrent ? 'ring-2 ring-[#0b3d91] ring-offset-2' : '';

        return `
          <button type="button" data-jump-idx="${idx}"
            class="h-10 rounded-xl border font-extrabold text-xs sm:text-sm tabular-nums transition ${cls} ${ringCls}">
            ${idx + 1}
          </button>
        `;
      })
      .join('');

    grid.querySelectorAll('[data-jump-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        session.currentIndex = Number(btn.getAttribute('data-jump-idx'));
        closeNavModal();
        renderCurrentQuestion();
      });
    });

    const modal = $('modal-nav');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeNavModal() {
    const modal = $('modal-nav');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  function openConfirmModal() {
    const { answered, ragu, empty } = getProgressCounts();

    $('confirm-summary').innerHTML = `
      <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
        <div class="text-[11px] font-semibold text-emerald-700">Dijawab</div>
        <div class="text-xl font-extrabold text-emerald-700 tabular-nums">${answered}</div>
      </div>
      <div class="rounded-xl bg-amber-50 border border-amber-200 p-3">
        <div class="text-[11px] font-semibold text-amber-800">Ragu-Ragu</div>
        <div class="text-xl font-extrabold text-amber-700 tabular-nums">${ragu}</div>
      </div>
      <div class="rounded-xl bg-slate-50 border border-slate-200 p-3">
        <div class="text-[11px] font-semibold text-slate-500">Kosong</div>
        <div class="text-xl font-extrabold text-slate-800 tabular-nums">${empty}</div>
      </div>
    `;

    const warnEl = $('confirm-warning');
    const warnParts = [];
    if (empty > 0) warnParts.push(`masih ada <strong>${empty} soal belum dijawab</strong>`);
    if (ragu > 0) warnParts.push(`ada <strong>${ragu} soal ditandai ragu-ragu</strong>`);

    if (warnParts.length > 0) {
      warnEl.innerHTML = `Perhatian: ${warnParts.join(' dan ')}. Anda masih bisa memeriksa kembali sebelum mengumpulkan.`;
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }

    $('confirm-check').checked = false;
    $('btn-submit-exam').disabled = true;

    const modal = $('modal-confirm');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeConfirmModal() {
    const modal = $('modal-confirm');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  /* =======================================================================
     8. PENILAIAN, PETA RADAR & HALAMAN HASIL
     ======================================================================= */
  function evaluateQuestion(q, userAns) {
    // 1. Pilihan Ganda Tunggal
    if (q.tipe === 'PG') {
      const answered = typeof userAns === 'string' && userAns.trim().length > 0;
      if (!answered) return { status: 'empty', score: 0, detailText: 'Tidak dijawab' };
      const isRight = userAns.toUpperCase() === String(q.kunci || '').toUpperCase();
      return {
        status: isRight ? 'correct' : 'wrong',
        score: isRight ? 1 : 0,
        detailText: userAns
      };
    }

    // 2. PGK MCMA
    if (q.tipe === 'PGK_MCMA') {
      const userArr = Array.isArray(userAns) ? [...userAns].sort() : [];
      if (userArr.length === 0) return { status: 'empty', score: 0, detailText: 'Tidak dijawab' };

      const keyArr = Array.isArray(q.kunci) ? [...q.kunci].sort() : [];
      const exactMatch =
        userArr.length === keyArr.length && userArr.every((val, i) => val === keyArr[i]);

      if (exactMatch) {
        return { status: 'correct', score: 1, detailText: userArr.join(', ') };
      }

      // Skor parsial jika peserta tidak memilih pengecoh salah
      const hasWrongPick = userArr.some((v) => !keyArr.includes(v));
      if (!hasWrongPick && keyArr.length > 0) {
        const ratio = userArr.length / keyArr.length;
        return { status: 'partial', score: ratio, detailText: userArr.join(', ') };
      }

      return { status: 'wrong', score: 0, detailText: userArr.join(', ') };
    }

    // 3. PGK Kategori
    if (q.tipe === 'PGK_KATEGORI') {
      const ansObj = userAns && typeof userAns === 'object' ? userAns : {};
      const totalRows = q.pernyataan.length;
      const filledKeys = Object.keys(ansObj).filter((k) => Boolean(ansObj[k]));

      if (filledKeys.length === 0 || totalRows === 0) {
        return { status: 'empty', score: 0, detailText: 'Tidak dijawab' };
      }

      const keyArr = Array.isArray(q.kunci) ? q.kunci : [];
      let matched = 0;
      const summaryParts = [];

      for (let i = 0; i < totalRows; i++) {
        const uVal = String(ansObj[String(i)] || '-');
        const kVal = String(keyArr[i] || '');
        if (uVal.toLowerCase() === kVal.toLowerCase() && kVal) {
          matched++;
        }
        summaryParts.push(`${i + 1}. ${uVal}`);
      }

      const ratio = matched / totalRows;
      let status = 'wrong';
      if (matched === totalRows) status = 'correct';
      else if (matched > 0) status = 'partial';

      return {
        status,
        score: ratio,
        detailText: summaryParts.join(' | ')
      };
    }

    return { status: 'empty', score: 0, detailText: '-' };
  }

  function evaluateAllQuestions() {
    const items = questions.map((q, idx) => {
      const userAns = getAnswer(idx);
      const result = evaluateQuestion(q, userAns);
      return { q, idx, userAns, ...result };
    });

    const total = items.length || 1;
    const sumScore = items.reduce((acc, it) => acc + it.score, 0);
    const finalScore = Math.round((sumScore / total) * 100);

    const correctCount = items.filter((it) => it.status === 'correct').length;
    const wrongCount = items.filter((it) => it.status === 'wrong' || it.status === 'partial').length;
    const emptyCount = items.filter((it) => it.status === 'empty').length;

    // Agregasi per Sub-Elemen & Level Kognitif
    const subMap = new Map();
    const kogMap = new Map();

    items.forEach((it) => {
      const subName = it.q.subElemen || 'Umum';
      if (!subMap.has(subName)) subMap.set(subName, { label: subName, earned: 0, total: 0 });
      const subEntry = subMap.get(subName);
      subEntry.earned += it.score;
      subEntry.total += 1;

      const kogName = it.q.kognitif || 'Pemahaman';
      if (!kogMap.has(kogName)) kogMap.set(kogName, { label: kogName, earned: 0, total: 0 });
      const kogEntry = kogMap.get(kogName);
      kogEntry.earned += it.score;
      kogEntry.total += 1;
    });

    const subElemenStats = Array.from(subMap.values()).map((s) => ({
      ...s,
      percent: Math.round((s.earned / s.total) * 100)
    }));

    const kognitifStats = Array.from(kogMap.values()).map((k) => ({
      ...k,
      percent: Math.round((k.earned / k.total) * 100)
    }));

    return {
      items,
      finalScore,
      correctCount,
      wrongCount,
      emptyCount,
      subElemenStats,
      kognitifStats
    };
  }

  function getPredicate(score) {
    if (score >= 85) return 'Mahir (Sangat Baik)';
    if (score >= 70) return 'Cakap (Baik)';
    if (score >= 55) return 'Berkembang (Cukup)';
    return 'Perlu Pendampingan';
  }

  function renderRadarChart(subStats) {
    const canvas = $('radar-chart');
    if (!canvas || typeof window.Chart === 'undefined') return;

    if (radarChartInstance) {
      radarChartInstance.destroy();
      radarChartInstance = null;
    }

    const labels = subStats.map((s) => s.label);
    const dataValues = subStats.map((s) => s.percent);

    radarChartInstance = new window.Chart(canvas.getContext('2d'), {
      type: 'radar',
      data: {
        labels,
        datasets: [
          {
            label: 'Ketuntasan (%)',
            data: dataValues,
            fill: true,
            backgroundColor: 'rgba(11, 61, 145, 0.18)',
            borderColor: '#0b3d91',
            borderWidth: 2.5,
            pointBackgroundColor: '#f59e0b',
            pointBorderColor: '#0b3d91',
            pointBorderWidth: 2,
            pointRadius: 4.5,
            pointHoverRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `Ketuntasan: ${ctx.parsed.r}%`
            }
          }
        },
        scales: {
          r: {
            min: 0,
            max: 100,
            ticks: {
              stepSize: 20,
              backdropColor: 'transparent',
              color: '#64748b',
              font: { size: 10 }
            },
            grid: { color: '#e2e8f0' },
            angleLines: { color: '#cbd5e1' },
            pointLabels: {
              color: '#1e293b',
              font: { size: 11, weight: 'bold' }
            }
          }
        }
      }
    });
  }

  function renderProgressList(containerEl, stats) {
    containerEl.innerHTML = stats
      .map((st) => {
        let barColor = 'bg-emerald-500';
        let textColor = 'text-emerald-700';
        if (st.percent < 55) {
          barColor = 'bg-rose-500';
          textColor = 'text-rose-700';
        } else if (st.percent < 75) {
          barColor = 'bg-amber-500';
          textColor = 'text-amber-700';
        }

        return `
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-slate-700 truncate">${escapeHtml(st.label)}</span>
              <span class="font-extrabold tabular-nums shrink-0 ${textColor}">
                ${st.percent}% <span class="text-slate-400 font-normal">(${st.total} soal)</span>
              </span>
            </div>
            <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div class="h-full rounded-full ${barColor} transition-all" style="width: ${st.percent}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderRecommendation(evalData) {
    const sorted = [...evalData.subElemenStats].sort((a, b) => a.percent - b.percent);
    const weakest = sorted.filter((s) => s.percent < 70).slice(0, 2);
    const strongest = [...sorted].reverse().filter((s) => s.percent >= 75).slice(0, 2);

    const lines = [];
    if (strongest.length > 0) {
      lines.push(
        `<p><strong>Kekuatan Utama:</strong> Penguasaan sangat baik pada sub-elemen <strong>${strongest
          .map((s) => escapeHtml(s.label))
          .join('</strong> dan <strong>')}</strong>.</p>`
      );
    }

    if (weakest.length > 0) {
      lines.push(
        `<p><strong>Prioritas Latihan:</strong> Disarankan memperbanyak latihan pada sub-elemen <strong>${weakest
          .map((s) => `${escapeHtml(s.label)} (${s.percent}%)`)
          .join('</strong> dan <strong>')}</strong> serta membaca pembahasan soal di bawah.</p>`
      );
    } else {
      lines.push(
        `<p><strong>Capaian Merata:</strong> Seluruh sub-elemen telah mencapai tingkat ketuntasan baik. Pertahankan ketelitian dengan mencoba variasi paket soal lainnya.</p>`
      );
    }

    $('result-recommendation').innerHTML = lines.join('');
  }

  function formatKunciDisplay(q) {
    if (q.tipe === 'PG') return String(q.kunci || '-');
    if (q.tipe === 'PGK_MCMA') return Array.isArray(q.kunci) ? q.kunci.join(', ') : '-';
    if (q.tipe === 'PGK_KATEGORI') {
      const keyArr = Array.isArray(q.kunci) ? q.kunci : [];
      return keyArr.map((k, i) => `${i + 1}. ${k}`).join(' | ') || '-';
    }
    return '-';
  }

  function renderReviewList() {
    if (!lastEvaluation) return;
    const container = $('review-list');

    const filtered = lastEvaluation.items.filter((it) => {
      if (activeReviewFilter === 'CORRECT') return it.status === 'correct';
      if (activeReviewFilter === 'WRONG') return it.status !== 'correct';
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="p-8 text-center text-sm text-slate-500">
          Tidak ada soal pada kategori filter ini.
        </div>
      `;
      return;
    }

    container.innerHTML = filtered
      .map((it) => {
        const { q, idx, status, detailText } = it;

        let badgeHtml = '';
        if (status === 'correct') {
          badgeHtml = `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Benar</span>`;
        } else if (status === 'partial') {
          badgeHtml = `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">Benar Sebagian (${Math.round(it.score * 100)}%)</span>`;
        } else if (status === 'wrong') {
          badgeHtml = `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800">Salah</span>`;
        } else {
          badgeHtml = `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700">Tidak Dijawab</span>`;
        }

        const keyDisplay = formatKunciDisplay(q);

        return `
          <div class="review-item-card p-5 sm:p-6 space-y-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#0b3d91] text-white tabular-nums">
                  No. ${idx + 1}
                </span>
                ${badgeHtml}
                <span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  ${escapeHtml(q.subElemen)} • ${escapeHtml(q.kognitif)}
                </span>
              </div>
              <span class="text-[11px] font-bold text-slate-400">${escapeHtml(getTipeLabel(q.tipe))}</span>
            </div>

            <div class="text-sm text-slate-800 leading-relaxed space-y-2">
              ${renderRichText(q.soal)}
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div class="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <span class="block text-[11px] font-semibold text-slate-500">Jawaban Anda</span>
                <span class="font-bold text-slate-900 mt-0.5 block">${escapeHtml(detailText)}</span>
              </div>
              <div class="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                <span class="block text-[11px] font-semibold text-emerald-700">Kunci Jawaban</span>
                <span class="font-extrabold text-emerald-900 mt-0.5 block">${escapeHtml(keyDisplay)}</span>
              </div>
            </div>

            ${
              q.pembahasan
                ? `
              <div class="rounded-xl bg-blue-50/60 border border-blue-200 p-3.5 text-xs sm:text-sm text-slate-700 leading-relaxed space-y-1">
                <div class="font-extrabold text-[#0b3d91] text-xs uppercase tracking-wide">Pembahasan</div>
                <div>${renderRichText(q.pembahasan)}</div>
              </div>
            `
                : ''
            }
          </div>
        `;
      })
      .join('');

    renderMathIn(container);
  }

  function renderResultView() {
    lastEvaluation = evaluateAllQuestions();

    $('result-nav-subtitle').textContent = `${paketMeta.judul} • ${session.nama}`;
    $('result-paket-badge').textContent = `${paketMeta.jenjang} • ${paketMeta.mapel}`;
    $('result-peserta-nama').textContent = session.nama;
    $('result-peserta-sekolah').textContent = session.sekolah;
    $('result-token').textContent = session.token;
    $('result-date').textContent = new Date(session.waktuSelesaiAktual || Date.now()).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    $('result-score').textContent = String(lastEvaluation.finalScore);
    $('result-predicate').textContent = getPredicate(lastEvaluation.finalScore);
    $('result-total').textContent = String(questions.length);
    $('result-correct').textContent = String(lastEvaluation.correctCount);
    $('result-wrong').textContent = String(lastEvaluation.wrongCount);
    $('result-empty').textContent = String(lastEvaluation.emptyCount);

    showView('view-result');

    renderRadarChart(lastEvaluation.subElemenStats);
    renderProgressList($('subelemen-breakdown'), lastEvaluation.subElemenStats);
    renderProgressList($('kognitif-breakdown'), lastEvaluation.kognitifStats);
    renderRecommendation(lastEvaluation);
    renderReviewList();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function finishExam(isAutoTimeout = false) {
    stopTimer();
    closeNavModal();
    closeConfirmModal();

    session.statusSelesai = true;
    session.waktuSelesaiAktual = Date.now();
    session.autoTimeout = Boolean(isAutoTimeout);
    saveSession();

    await exitFullscreenSafely();
    renderResultView();
  }

  async function backToHome() {
    stopTimer();
    await exitFullscreenSafely();
    clearSession();
    window.location.href = HOME_URL;
  }

  /* =======================================================================
     9. EVENT LISTENER INTERAKSI UJIAN & MODAL
     ======================================================================= */
  function bindEvents() {
    // Ukuran teks (A-, A, A+)
    document.querySelectorAll('.font-size-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyFontSize(btn.getAttribute('data-font-size'));
      });
    });

    // Fullscreen
    $('btn-fullscreen').addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFullscreenIcons);

    // Navigasi Soal
    $('btn-prev').addEventListener('click', () => {
      if (session.currentIndex > 0) {
        session.currentIndex -= 1;
        renderCurrentQuestion();
      }
    });

    $('btn-next').addEventListener('click', () => {
      if (session.currentIndex < questions.length - 1) {
        session.currentIndex += 1;
        renderCurrentQuestion();
      }
    });

    // Ragu-Ragu
    $('btn-ragu').addEventListener('click', () => {
      const key = String(session.currentIndex);
      if (!session.raguRagu) session.raguRagu = {};
      session.raguRagu[key] = !session.raguRagu[key];
      saveSession();

      const active = Boolean(session.raguRagu[key]);
      $('btn-ragu').classList.toggle('is-ragu', active);
      $('ragu-indicator').textContent = active ? '✓' : '';
    });

    // Modal Daftar Soal
    $('btn-open-nav').addEventListener('click', openNavModal);
    $('btn-close-nav').addEventListener('click', closeNavModal);
    $('btn-close-nav-footer').addEventListener('click', closeNavModal);
    $('modal-nav-backdrop').addEventListener('click', closeNavModal);

    // Modal Konfirmasi Selesai
    $('btn-finish-inline').addEventListener('click', openConfirmModal);
    $('btn-open-confirm-from-nav').addEventListener('click', () => {
      closeNavModal();
      openConfirmModal();
    });
    $('btn-cancel-confirm').addEventListener('click', closeConfirmModal);
    $('modal-confirm-backdrop').addEventListener('click', closeConfirmModal);
    $('confirm-check').addEventListener('change', (e) => {
      $('btn-submit-exam').disabled = !e.target.checked;
    });
    $('btn-submit-exam').addEventListener('click', () => finishExam(false));

    // Tombol Cetak & Kembali ke Halaman Utama
    $('btn-print-result').addEventListener('click', () => window.print());
    $('btn-back-home-top').addEventListener('click', backToHome);
    $('btn-back-home-bottom').addEventListener('click', backToHome);
    $('btn-retry-load').addEventListener('click', () => window.location.reload());

    // Filter Pembahasan
    document.querySelectorAll('.review-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeReviewFilter = btn.getAttribute('data-review-filter');
        document.querySelectorAll('.review-filter-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.classList.toggle('text-slate-600', !active);
        });
        renderReviewList();
      });
    });

    // Perbesar Gambar (Zoom Modal)
    document.addEventListener('click', (e) => {
      const img = e.target.closest('.zoomable-media');
      if (!img) return;
      $('modal-image-src').src = img.getAttribute('src') || '';
      $('modal-image').classList.remove('hidden');
      $('modal-image').classList.add('flex');
    });

    const closeImageModal = () => {
      $('modal-image').classList.add('hidden');
      $('modal-image').classList.remove('flex');
      $('modal-image-src').src = '';
    };
    $('btn-close-image').addEventListener('click', closeImageModal);
    $('modal-image-backdrop').addEventListener('click', closeImageModal);

    // Pintasan Keyboard Panah Kiri/Kanan saat mengerjakan
    document.addEventListener('keydown', (e) => {
      if ($('view-exam').classList.contains('hidden')) return;
      if (!$('modal-nav').classList.contains('hidden')) return;
      if (!$('modal-confirm').classList.contains('hidden')) return;
      if (!$('modal-image').classList.contains('hidden')) {
        if (e.key === 'Escape') closeImageModal();
        return;
      }

      if (e.key === 'ArrowRight' && session.currentIndex < questions.length - 1) {
        session.currentIndex += 1;
        renderCurrentQuestion();
      } else if (e.key === 'ArrowLeft' && session.currentIndex > 0) {
        session.currentIndex -= 1;
        renderCurrentQuestion();
      }
    });

    // Pastikan rumus KaTeX dirender ulang saat skrip defer selesai dimuat
    window.addEventListener('load', () => {
      if (!$('view-exam').classList.contains('hidden')) {
        renderMathIn($('stimulus-content'));
        renderMathIn($('question-content'));
        renderMathIn($('options-container'));
      } else if (!$('view-result').classList.contains('hidden')) {
        renderMathIn($('review-list'));
      }
    });
  }

  /* =======================================================================
     10. INISIALISASI RUANG UJIAN
     ======================================================================= */
  async function init() {
    bindEvents();

    // Pulihkan preferensi ukuran huruf
    try {
      const savedFont = localStorage.getItem(FONT_PREF_KEY);
      applyFontSize(savedFont || 'md');
    } catch {
      applyFontSize('md');
    }

    session = loadSession();

    // Jika halaman ujian dibuka langsung tanpa login dari halaman utama -> arahkan ke ../
    if (!session || !session.token || !session.nama) {
      window.location.replace(HOME_URL);
      return;
    }

    $('loading-message').textContent = `Memuat paket soal (${session.token})...`;

    try {
      const parsed = await loadPaketByToken(session.token);
      paketMeta = parsed.meta;
      questions = parsed.questions;

      if (!questions.length) {
        throw new Error('File paket soal tidak memiliki daftar pertanyaan.');
      }

      // Isi informasi header ruang ujian
      document.title = `${paketMeta.judul} — Kejar TKA`;
      $('exam-paket-title').textContent = paketMeta.judul;
      $('exam-peserta-nama').textContent = session.nama;
      $('exam-peserta-sekolah').textContent = session.sekolah || '-';

      // Jika sesi sudah selesai atau waktu sudah habis, langsung tampilkan hasil
      if (session.statusSelesai || session.waktuSelesaiTimestamp <= Date.now()) {
        session.statusSelesai = true;
        saveSession();
        renderResultView();
        return;
      }

      showView('view-exam');
      renderCurrentQuestion();
      startTimer();

      // Bersihkan flag fullscreen awal (browser hanya mengizinkan fullscreen lewat klik langsung)
      if (session.requestFullscreenOnStart) {
        session.requestFullscreenOnStart = false;
        saveSession();
      }
    } catch (err) {
      showErrorScreen(err.message || 'Gagal memuat file paket soal.');
    }
  }

  init();
})();
