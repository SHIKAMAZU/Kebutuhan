/* ============================================================
   timer.js — Timer istirahat workout.
   Mesin timer berbasis timestamp (endTime) + auto-save localStorage.
   ============================================================ */

(function () {
    const PRESETS = {
        failure: {
            label: 'FAILURE',
            rep: 60,
            set: 300,
            desc: 'Latihan sampai mendekati kegagalan otot — istirahat lebih panjang untuk pemulihan.'
        },
        biasa: {
            label: 'BIASA',
            rep: 45,
            set: 280,
            desc: 'Pola istirahat normal untuk latihan dengan intensitas terkontrol.'
        },
        custom: {
            label: 'CUSTOM',
            rep: 120,
            set: 240,
            desc: 'Atur sendiri durasi istirahat repetisi dan set sesuai kebutuhanmu.'
        }
    };

    const DEFAULT_CUSTOM = { rep: 120, set: 240 };
    const CUSTOM_STEP = 5;
    const CUSTOM_MIN_SEC = 1;

    const TYPE_LABEL = {
        rep: 'Istirahat Repetisi',
        set: 'Istirahat Set'
    };

    const STATUS_LABEL = {
        idle: 'SIAP',
        running: 'BERJALAN',
        paused: 'DIJEDA',
        done: 'SELESAI'
    };

    const MIN_SEC = 5;
    const MAX_SEC = 3599;
    const HISTORY_LIMIT = 50;

    let state = null;
    let els = {};
    let tickId = null;
    let toastTimer = null;
    let audioCtx = null;
    let historySignature = '';
    let customSignature = '';

    function pad(n) {
        return String(n).padStart(2, '0');
    }

    function formatTime(sec) {
        const s = Math.max(0, Math.round(Number(sec) || 0));
        return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
    }

    function formatLong(sec) {
        const s = Math.max(0, Math.round(Number(sec) || 0));
        if (s < 60) return `${s} detik`;
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const d = s % 60;
        if (h > 0) return `${h} jam ${m} mnt`;
        const parts = [];
        if (m > 0) parts.push(`${m} mnt`);
        if (d > 0 || m === 0) parts.push(`${d} dtk`);
        return parts.join(' ');
    }

    function formatHistoryDate(iso) {
        const date = new Date(iso);
        if (isNaN(date.getTime())) return '-';
        try {
            return date.toLocaleString('id-ID', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        } catch {
            return date.toLocaleString();
        }
    }

    function defaultState() {
        return {
            mode: 'failure',
            restType: 'set',
            custom: {
                failure: { rep: null, set: null },
                biasa: { rep: null, set: null },
                custom: { rep: DEFAULT_CUSTOM.rep, set: DEFAULT_CUSTOM.set }
            },
            status: 'idle',
            remaining: PRESETS.failure.set,
            total: PRESETS.failure.set,
            endTime: null,
            history: []
        };
    }

    function sanitizeCustomValue(v) {
        if (typeof v !== 'number' || !isFinite(v)) return null;
        const n = Math.round(v);
        if (n < MIN_SEC || n > MAX_SEC) return null;
        return n;
    }

    function sanitizeCustomDuration(v, fallback) {
        if (typeof v !== 'number' || !isFinite(v)) return fallback;
        const n = Math.round(v);
        if (n < CUSTOM_MIN_SEC || n > MAX_SEC) return fallback;
        return n;
    }

    function sanitizeHistoryItem(item) {
        if (!item || typeof item !== 'object') return null;
        const type = item.type === 'rep' ? 'rep' : item.type === 'set' ? 'set' : null;
        const mode = item.mode === 'failure' || item.mode === 'biasa' || item.mode === 'custom' ? item.mode : null;
        if (!type || !mode) return null;
        const duration = typeof item.duration === 'number' && isFinite(item.duration)
            ? Math.max(0, Math.round(item.duration))
            : 0;
        const parsed = Date.parse(item.completedAt);
        const completedAt = Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
        return {
            id: item.id || `h${parsed || Date.now()}`,
            type,
            mode,
            duration,
            completedAt
        };
    }

    function loadState() {
        const d = defaultState();
        try {
            const raw = localStorage.getItem(AURA.TIMER_KEY);
            if (raw) {
                const obj = JSON.parse(raw);
                if (obj && typeof obj === 'object') {
                    if (obj.mode === 'failure' || obj.mode === 'biasa' || obj.mode === 'custom') d.mode = obj.mode;
                    if (obj.restType === 'rep' || obj.restType === 'set') d.restType = obj.restType;
                    if (obj.custom && typeof obj.custom === 'object') {
                        ['failure', 'biasa'].forEach((m) => {
                            const c = obj.custom[m];
                            if (c && typeof c === 'object') {
                                d.custom[m].rep = sanitizeCustomValue(c.rep);
                                d.custom[m].set = sanitizeCustomValue(c.set);
                            }
                        });
                        const cc = obj.custom.custom;
                        if (cc && typeof cc === 'object') {
                            d.custom.custom.rep = sanitizeCustomDuration(cc.rep, DEFAULT_CUSTOM.rep);
                            d.custom.custom.set = sanitizeCustomDuration(cc.set, DEFAULT_CUSTOM.set);
                        }
                    }
                    if (['idle', 'running', 'paused', 'done'].indexOf(obj.status) !== -1) d.status = obj.status;
                    if (typeof obj.remaining === 'number' && isFinite(obj.remaining)) {
                        d.remaining = Math.max(0, Math.min(MAX_SEC, Math.round(obj.remaining)));
                    }
                    if (typeof obj.total === 'number' && isFinite(obj.total) && obj.total > 0) {
                        d.total = Math.max(1, Math.min(MAX_SEC, Math.round(obj.total)));
                    }
                    if (typeof obj.endTime === 'number' && isFinite(obj.endTime)) d.endTime = obj.endTime;
                    if (Array.isArray(obj.history)) {
                        d.history = obj.history
                            .map(sanitizeHistoryItem)
                            .filter(Boolean)
                            .slice(0, HISTORY_LIMIT);
                    }
                }
            }
        } catch {}

        if (d.status === 'running' && !d.endTime) {
            d.endTime = Date.now() + d.remaining * 1000;
        }
        if (d.status === 'idle') {
            const duration = getDurationFor(d, d.mode, d.restType);
            d.remaining = duration;
            d.total = duration;
        }
        if (d.status === 'done') {
            d.remaining = 0;
            if (!d.total) d.total = getDurationFor(d, d.mode, d.restType);
        }
        if (d.total < d.remaining) d.total = d.remaining;
        return d;
    }

    function saveState() {
        try {
            localStorage.setItem(AURA.TIMER_KEY, JSON.stringify(state));
        } catch {}
    }

    function getDurationFor(s, mode, type) {
        if (mode === 'custom') {
            const c = s && s.custom && s.custom.custom ? s.custom.custom[type] : null;
            if (typeof c === 'number' && isFinite(c) && c >= CUSTOM_MIN_SEC && c <= MAX_SEC) {
                return Math.round(c);
            }
            return DEFAULT_CUSTOM[type];
        }
        const custom = s && s.custom && s.custom[mode] ? s.custom[mode][type] : null;
        if (typeof custom === 'number' && isFinite(custom)) return custom;
        return PRESETS[mode][type];
    }

    function getDuration(mode, type) {
        return getDurationFor(state, mode, type);
    }

    function isManual(mode, type) {
        return !!(state.custom && state.custom[mode] && typeof state.custom[mode][type] === 'number');
    }

    function computeRemaining() {
        if (!state) return 0;
        if (state.status === 'running' && state.endTime) {
            return Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
        }
        return Math.max(0, state.remaining);
    }

    function unlockAudio() {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            if (!audioCtx) audioCtx = new Ctx();
            if (audioCtx.state === 'suspended') {
                const p = audioCtx.resume();
                if (p && p.catch) p.catch(() => {});
            }
        } catch {}
    }

    function playTimerSound() {
        unlockAudio();
        if (!audioCtx) return;
        try {
            const now = audioCtx.currentTime + 0.03;
            [0, 0.22, 0.44].forEach((offset, i) => {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(i === 2 ? 1046.5 : 880, now + offset);
                gain.gain.setValueAtTime(0.0001, now + offset);
                gain.gain.exponentialRampToValueAtTime(0.28, now + offset + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.18);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start(now + offset);
                osc.stop(now + offset + 0.2);
            });
        } catch {}
    }

    function requestNotifyPermission() {
        try {
            if ('Notification' in window && Notification.permission === 'default') {
                const p = Notification.requestPermission();
                if (p && p.catch) p.catch(() => {});
            }
        } catch {}
    }

    function showTimerToast(msg) {
        let toast = document.getElementById('timerToast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'timerToast';
            toast.className = 'timer-toast';
            document.body.appendChild(toast);
        }
        toast.innerHTML = `<span class="timer-toast-ico">⏰</span><span>${msg}</span>`;
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('show'), 4500);
    }

    function showDoneFeedback() {
        const typeLabel = TYPE_LABEL[state.restType];
        const modeLabel = PRESETS[state.mode].label;
        showTimerToast(`${typeLabel} (${modeLabel}) selesai — saatnya lanjut latihan!`);
        try {
            if ('Notification' in window && Notification.permission === 'granted') {
                new Notification('⏰ Istirahat selesai!', {
                    body: `${typeLabel} (${modeLabel}) selesai. Saatnya lanjut ke set atau gerakan berikutnya.`
                });
            }
        } catch {}
    }

    function ensureTick() {
        if (!tickId) tickId = setInterval(tick, 250);
    }

    function tick() {
        if (!state || state.status !== 'running' || !state.endTime) return;
        const msLeft = state.endTime - Date.now();
        if (msLeft <= 0) {
            state.remaining = 0;
            completeSession(false, state.endTime);
            return;
        }
        const rem = Math.ceil(msLeft / 1000);
        if (rem !== state.remaining) {
            state.remaining = rem;
            saveState();
            updateTimerUI();
        }
    }

    function completeSession(silent, endedAt) {
        if (!state || state.status !== 'running') return;
        const completedAt = endedAt || state.endTime || Date.now();
        const duration = state.total > 0 ? state.total : getDuration(state.mode, state.restType);
        const entry = {
            id: `h${completedAt}-${Math.random().toString(36).slice(2, 7)}`,
            type: state.restType,
            mode: state.mode,
            duration,
            completedAt: new Date(completedAt).toISOString()
        };
        state.history.unshift(entry);
        if (state.history.length > HISTORY_LIMIT) state.history.length = HISTORY_LIMIT;
        state.status = 'done';
        state.remaining = 0;
        state.endTime = null;
        saveState();
        updateTimerUI();
        if (!silent) {
            unlockAudio();
            playTimerSound();
            showDoneFeedback();
        }
    }

    function startTimer() {
        if (!state || state.status === 'running') return;
        if (state.status === 'done' || state.remaining <= 0) {
            const duration = getDuration(state.mode, state.restType);
            state.remaining = duration;
            state.total = duration;
        } else if (state.status === 'idle') {
            if (state.total <= 0 || state.remaining > state.total) state.total = state.remaining;
        }
        state.status = 'running';
        state.endTime = Date.now() + state.remaining * 1000;
        saveState();
        unlockAudio();
        requestNotifyPermission();
        ensureTick();
        updateTimerUI();
    }

    function pauseTimer() {
        if (!state || state.status !== 'running') return;
        const rem = computeRemaining();
        if (rem <= 0) {
            state.remaining = 0;
            state.endTime = null;
            completeSession(false, state.endTime);
            return;
        }
        state.remaining = rem;
        state.endTime = null;
        state.status = 'paused';
        saveState();
        updateTimerUI();
    }

    function resetTimer() {
        if (!state) return;
        const duration = getDuration(state.mode, state.restType);
        state.status = 'idle';
        state.endTime = null;
        state.remaining = duration;
        state.total = duration;
        saveState();
        updateTimerUI();
    }

    function adjustTimer(delta) {
        if (!state) return;
        if (state.status === 'done') {
            state.status = 'paused';
            state.total = 0;
            state.remaining = 0;
            state.endTime = null;
        }
        const cur = computeRemaining();
        let next = cur + delta;
        if (next < 0) next = 0;
        if (next > MAX_SEC) next = MAX_SEC;
        const diff = next - cur;

        if (state.status === 'running') {
            state.remaining = next;
            state.total = Math.max(next, Math.max(1, state.total + diff));
            if (next <= 0) {
                state.endTime = Date.now();
                saveState();
                completeSession(false, Date.now());
                return;
            }
            state.endTime = Date.now() + next * 1000;
        } else {
            state.remaining = next;
            state.total = Math.max(next, Math.max(1, state.total + diff));
            if (next === 0) state.total = 1;
        }
        saveState();
        updateTimerUI();
    }

    function selectMode(mode) {
        if (!PRESETS[mode] || state.mode === mode) return;
        state.mode = mode;
        resetTimer();
    }

    function selectRestType(type) {
        if (!TYPE_LABEL[type] || state.restType === type) return;
        state.restType = type;
        resetTimer();
    }

    function readManualValue(kind) {
        const minEl = kind === 'rep' ? els.manRepMin : els.manSetMin;
        const secEl = kind === 'rep' ? els.manRepSec : els.manSetSec;
        if (!minEl || !secEl) return;

        let m = parseInt(minEl.value, 10);
        let s = parseInt(secEl.value, 10);
        if (!isFinite(m) || m < 0) m = 0;
        if (!isFinite(s) || s < 0) s = 0;
        if (m > 59) m = 59;
        if (s > 59) s = 59;

        let total = m * 60 + s;
        if (total < MIN_SEC) total = MIN_SEC;
        if (total > MAX_SEC) total = MAX_SEC;

        minEl.value = Math.floor(total / 60);
        secEl.value = total % 60;

        state.custom[state.mode][kind] = total;
        saveState();

        if (state.status === 'idle' && state.restType === kind) {
            state.remaining = total;
            state.total = total;
            saveState();
        }
        updateTimerUI();
    }

    function resetModePreset() {
        if (state.mode === 'custom') return;
        state.custom[state.mode] = { rep: null, set: null };
        if (state.status === 'idle') {
            const duration = getDuration(state.mode, state.restType);
            state.remaining = duration;
            state.total = duration;
        }
        saveState();
        updateTimerUI();
    }

    function customElsForKind(kind) {
        if (kind === 'rep') {
            return { min: els.custRepMin, sec: els.custRepSec, preview: els.custRepPreview };
        }
        return { min: els.custSetMin, sec: els.custSetSec, preview: els.custSetPreview };
    }

    function clampIntValue(value, min, max) {
        let n = parseInt(value, 10);
        if (!isFinite(n)) n = min;
        if (n < min) n = min;
        if (n > max) n = max;
        return n;
    }

    function readCustomKind(kind, writeBack) {
        const refs = customElsForKind(kind);
        if (!refs.min || !refs.sec) return { m: 0, s: 0, total: 0, valid: false };
        const m = clampIntValue(refs.min.value, 0, 59);
        const s = clampIntValue(refs.sec.value, 0, 59);
        const total = m * 60 + s;
        if (writeBack) {
            refs.min.value = String(m);
            refs.sec.value = String(s);
        }
        return { m, s, total, valid: total >= CUSTOM_MIN_SEC };
    }

    function showCustomError(msg) {
        if (!els.customError) return;
        if (msg) {
            els.customError.textContent = msg;
            els.customError.hidden = false;
        } else {
            els.customError.textContent = '';
            els.customError.hidden = true;
        }
    }

    function updateCustomPreview() {
        if (!els.custRepPreview && !els.custSetPreview) return;
        const rep = readCustomKind('rep', false);
        const set = readCustomKind('set', false);
        if (els.custRepPreview) els.custRepPreview.textContent = formatTime(rep.total);
        if (els.custSetPreview) els.custSetPreview.textContent = formatTime(set.total);
    }

    function applyCustomKind(kind) {
        const parsed = readCustomKind(kind, true);
        updateCustomPreview();
        if (!parsed.valid) {
            showCustomError('Durasi harus lebih dari 0 detik. Minimal 00:01.');
            return false;
        }
        showCustomError('');
        state.custom.custom[kind] = parsed.total;
        if (state.mode === 'custom' && state.status === 'idle' && state.restType === kind) {
            state.remaining = parsed.total;
            state.total = parsed.total;
        }
        saveState();
        updateTimerUI();
        return true;
    }

    function stepCustomKind(kind, delta) {
        const refs = customElsForKind(kind);
        if (!refs.min || !refs.sec) return;
        const cur = readCustomKind(kind, false);
        let total = cur.total + delta;
        if (total < CUSTOM_MIN_SEC) total = CUSTOM_MIN_SEC;
        if (total > MAX_SEC) total = MAX_SEC;
        refs.min.value = String(Math.floor(total / 60));
        refs.sec.value = String(total % 60);
        applyCustomKind(kind);
    }

    function validateAllCustom() {
        const rep = readCustomKind('rep', true);
        const set = readCustomKind('set', true);
        updateCustomPreview();
        if (!rep.valid || !set.valid) {
            showCustomError('Durasi harus lebih dari 0 detik. Minimal 00:01.');
            return null;
        }
        showCustomError('');
        return { rep: rep.total, set: set.total };
    }

    function saveCustomSettings(applyMode) {
        const vals = validateAllCustom();
        if (!vals) return false;
        state.custom.custom.rep = vals.rep;
        state.custom.custom.set = vals.set;
        if (applyMode) {
            state.mode = 'custom';
            state.status = 'idle';
            state.endTime = null;
            const duration = getDuration('custom', state.restType);
            state.remaining = duration;
            state.total = duration;
        } else if (state.mode === 'custom' && state.status === 'idle') {
            const duration = getDuration('custom', state.restType);
            state.remaining = duration;
            state.total = duration;
        }
        saveState();
        updateTimerUI();
        showTimerToast(applyMode ? 'Pengaturan custom diterapkan ke timer.' : 'Pengaturan custom tersimpan.');
        return true;
    }

    function resetCustomDefault() {
        if (els.custRepMin) els.custRepMin.value = String(Math.floor(DEFAULT_CUSTOM.rep / 60));
        if (els.custRepSec) els.custRepSec.value = String(DEFAULT_CUSTOM.rep % 60);
        if (els.custSetMin) els.custSetMin.value = String(Math.floor(DEFAULT_CUSTOM.set / 60));
        if (els.custSetSec) els.custSetSec.value = String(DEFAULT_CUSTOM.set % 60);
        state.custom.custom.rep = DEFAULT_CUSTOM.rep;
        state.custom.custom.set = DEFAULT_CUSTOM.set;
        if (state.mode === 'custom' && state.status === 'idle') {
            const duration = getDuration('custom', state.restType);
            state.remaining = duration;
            state.total = duration;
        }
        showCustomError('');
        saveState();
        updateTimerUI();
        showTimerToast('Durasi custom dikembalikan ke default (02:00 / 04:00).');
    }

    function clearHistory() {
        if (!state.history.length) return;
        if (!confirm('Hapus semua riwayat timer? Data Workout tetap aman.')) return;
        state.history = [];
        saveState();
        updateTimerUI();
    }

    function modeCardHTML(id) {
        const p = PRESETS[id];
        const repVal = id === 'custom' ? getDurationFor(state, 'custom', 'rep') : p.rep;
        const setVal = id === 'custom' ? getDurationFor(state, 'custom', 'set') : p.set;
        const repId = id === 'custom' ? ' id="customCardRep"' : '';
        const setId = id === 'custom' ? ' id="customCardSet"' : '';
        return `
            <button type="button" class="timer-mode-card" data-mode="${id}">
                <span class="tmc-top">
                    <span class="tmc-name">${p.label}</span>
                    <span class="tmc-check">✓</span>
                </span>
                <span class="tmc-desc">${p.desc}</span>
                <span class="tmc-times">
                    <span class="tmc-time"><small>Repetisi</small><b${repId}>${formatTime(repVal)}</b></span>
                    <span class="tmc-time"><small>Set</small><b${setId}>${formatTime(setVal)}</b></span>
                </span>
            </button>
        `;
    }

    function renderTimerPage() {
        const mainInner = AURA.els.mainInner;
        if (!mainInner) return;

        historySignature = '';
        customSignature = '';

        mainInner.style.animation = 'none';
        void mainInner.offsetHeight;
        mainInner.style.animation = 'mainFadeIn 0.4s ease forwards';
        mainInner.innerHTML = `
            <div class="timer-page">
                <section class="timer-modes-section">
                    <div class="timer-section-head">
                        <div>
                            <div class="timer-section-kicker">Mode Latihan</div>
                            <h2 class="timer-section-title">Pilih Mode Istirahat</h2>
                        </div>
                        <span class="timer-save-note">💾 Tersimpan otomatis</span>
                    </div>
                    <div class="timer-modes" id="timerModes">
                        ${modeCardHTML('failure')}
                        ${modeCardHTML('biasa')}
                        ${modeCardHTML('custom')}
                    </div>
                </section>

                <section class="timer-panel timer-custom-panel" id="timerCustomPanel" hidden>
                    <div class="timer-section-head">
                        <div>
                            <div class="timer-section-kicker">Custom Timer</div>
                            <h3 class="timer-panel-title">Atur Durasi Sendiri</h3>
                        </div>
                        <span class="timer-save-note">Mode CUSTOM aktif</span>
                    </div>
                    <div class="timer-custom-grid">
                        <div class="timer-custom-item">
                            <div class="timer-custom-item-head">
                                <span class="timer-custom-item-title">Istirahat Setiap Repetisi</span>
                                <span class="timer-custom-preview" id="custRepPreview">02:00</span>
                            </div>
                            <div class="timer-custom-stepper">
                                <button type="button" class="timer-step-btn" id="custRepMinus" aria-label="Kurangi 5 detik istirahat repetisi">−</button>
                                <div class="timer-custom-inputs">
                                    <label>Menit<input type="number" id="custRepMin" min="0" max="59" inputmode="numeric"></label>
                                    <label>Detik<input type="number" id="custRepSec" min="0" max="59" inputmode="numeric"></label>
                                </div>
                                <button type="button" class="timer-step-btn" id="custRepPlus" aria-label="Tambah 5 detik istirahat repetisi">+</button>
                            </div>
                            <div class="timer-custom-step-hint">Tombol − / + mengubah 5 detik</div>
                        </div>
                        <div class="timer-custom-item">
                            <div class="timer-custom-item-head">
                                <span class="timer-custom-item-title">Istirahat Setiap Set</span>
                                <span class="timer-custom-preview" id="custSetPreview">04:00</span>
                            </div>
                            <div class="timer-custom-stepper">
                                <button type="button" class="timer-step-btn" id="custSetMinus" aria-label="Kurangi 5 detik istirahat set">−</button>
                                <div class="timer-custom-inputs">
                                    <label>Menit<input type="number" id="custSetMin" min="0" max="59" inputmode="numeric"></label>
                                    <label>Detik<input type="number" id="custSetSec" min="0" max="59" inputmode="numeric"></label>
                                </div>
                                <button type="button" class="timer-step-btn" id="custSetPlus" aria-label="Tambah 5 detik istirahat set">+</button>
                            </div>
                            <div class="timer-custom-step-hint">Tombol − / + mengubah 5 detik</div>
                        </div>
                    </div>
                    <div class="timer-custom-error" id="timerCustomError" role="alert" hidden></div>
                    <div class="timer-custom-actions">
                        <button type="button" class="tbtn timer-custom-save" id="timerCustomSaveBtn">💾 SIMPAN PENGATURAN</button>
                        <button type="button" class="tbtn timer-custom-reset" id="timerCustomResetBtn">↺ RESET KE DEFAULT</button>
                        <button type="button" class="tbtn tbtn-start timer-custom-apply" id="timerCustomApplyBtn">▶ GUNAKAN TIMER</button>
                    </div>
                    <p class="timer-panel-note">Perubahan saat timer berjalan tidak mengubah hitungan yang sedang berlangsung — pengaturan baru dipakai saat timer di-reset atau sesi berikutnya dimulai.</p>
                </section>

                <section class="timer-card" id="timerCard" data-status="idle">
                    <div class="timer-card-head">
                        <div class="timer-type-badge" id="timerTypeLabel">ISTIRAHAT SET</div>
                        <div class="timer-mode-pill" id="timerModePill">MODE FAILURE</div>
                    </div>
                    <div class="timer-ring" id="timerRing">
                        <div class="timer-ring-inner">
                            <div class="timer-display" id="timerDisplay">05:00</div>
                            <div class="timer-display-sub">menit : detik</div>
                        </div>
                    </div>
                    <div class="timer-progress-row">
                        <div class="timer-progress-track">
                            <div class="timer-progress-fill" id="timerProgressFill"></div>
                        </div>
                        <div class="timer-progress-meta">
                            <span id="timerProgressPercent">0%</span>
                            <span>durasi <b id="timerTotalLabel">05:00</b></span>
                        </div>
                    </div>
                    <div class="timer-status-line">
                        <span class="timer-status-dot"></span>
                        <span>STATUS: <strong id="timerStatus">SIAP</strong></span>
                        <span class="timer-hint">Tekan <kbd>Spasi</kbd> untuk Start / Pause</span>
                    </div>
                    <div class="timer-controls">
                        <div class="timer-controls-main">
                            <button type="button" class="tbtn tbtn-start" id="timerStartBtn">▶ START</button>
                            <button type="button" class="tbtn tbtn-pause" id="timerPauseBtn">⏸ PAUSE</button>
                            <button type="button" class="tbtn tbtn-reset" id="timerResetBtn">↺ RESET</button>
                        </div>
                        <div class="timer-controls-adjust">
                            <button type="button" class="tbtn tbtn-adj" id="timerMinusBtn">−15 DETIK</button>
                            <button type="button" class="tbtn tbtn-adj" id="timerPlusBtn">+15 DETIK</button>
                        </div>
                    </div>
                    <div class="timer-done-banner" id="timerDoneBanner" hidden>
                        <div class="timer-done-text">
                            <span>⏰</span> <strong>Waktu istirahat selesai!</strong> Saatnya lanjut ke set atau gerakan berikutnya.
                        </div>
                        <button type="button" class="tbtn tbtn-start timer-next-btn" id="timerNextBtn">▶ Mulai Istirahat Berikutnya</button>
                    </div>
                </section>

                <div class="timer-two-col" id="timerTwoCol">
                    <section class="timer-panel">
                        <div class="timer-section-kicker">Jenis Istirahat</div>
                        <h3 class="timer-panel-title">Pilih Jenis Istirahat</h3>
                        <div class="timer-type-options">
                            <button type="button" class="timer-type-btn" data-type="rep" id="timerTypeRep">
                                <span class="tto-label">Istirahat Repetisi</span>
                                <span class="tto-time" id="timerTypeRepTime">01:00</span>
                                <span class="tto-sub">Istirahat antar repetisi</span>
                            </button>
                            <button type="button" class="timer-type-btn" data-type="set" id="timerTypeSet">
                                <span class="tto-label">Istirahat Set</span>
                                <span class="tto-time" id="timerTypeSetTime">05:00</span>
                                <span class="tto-sub">Istirahat antar set</span>
                            </button>
                        </div>
                        <p class="timer-panel-note">Durasi otomatis mengikuti mode aktif. Mengganti jenis istirahat akan mereset timer ke durasi awal.</p>
                    </section>

                    <section class="timer-panel" id="timerManualPanel">
                        <div class="timer-section-kicker">Durasi Manual</div>
                        <h3 class="timer-panel-title">Atur Durasi <span class="timer-mode-inline" id="manualModeLabel">FAILURE</span></h3>
                        <div class="timer-manual-grid">
                            <div class="timer-manual-item">
                                <div class="timer-manual-label">Istirahat Repetisi</div>
                                <div class="timer-manual-inputs">
                                    <label>Menit<input type="number" id="manRepMin" min="0" max="59" inputmode="numeric"></label>
                                    <label>Detik<input type="number" id="manRepSec" min="0" max="59" inputmode="numeric"></label>
                                </div>
                            </div>
                            <div class="timer-manual-item">
                                <div class="timer-manual-label">Istirahat Set</div>
                                <div class="timer-manual-inputs">
                                    <label>Menit<input type="number" id="manSetMin" min="0" max="59" inputmode="numeric"></label>
                                    <label>Detik<input type="number" id="manSetSec" min="0" max="59" inputmode="numeric"></label>
                                </div>
                            </div>
                        </div>
                        <button type="button" class="timer-reset-preset" id="timerResetPresetBtn">↺ Kembalikan ke Preset Default</button>
                        <p class="timer-panel-note">Pengaturan manual tersimpan per mode. Preset bawaan FAILURE & BIASA tidak berubah.</p>
                    </section>
                </div>

                <section class="timer-panel timer-stats-panel">
                    <div class="timer-section-kicker">Statistik</div>
                    <h3 class="timer-panel-title">Ringkasan Istirahat</h3>
                    <div class="timer-stats-grid">
                        <div class="timer-stat">
                            <span class="timer-stat-val" id="statTotalSessions">0</span>
                            <span class="timer-stat-label">Total Sesi</span>
                        </div>
                        <div class="timer-stat">
                            <span class="timer-stat-val timer-stat-val-sm" id="statTotalTime">0 detik</span>
                            <span class="timer-stat-label">Total Waktu</span>
                        </div>
                        <div class="timer-stat">
                            <span class="timer-stat-val" id="statRepCount">0</span>
                            <span class="timer-stat-label">Istirahat Repetisi</span>
                        </div>
                        <div class="timer-stat">
                            <span class="timer-stat-val" id="statSetCount">0</span>
                            <span class="timer-stat-label">Istirahat Set</span>
                        </div>
                        <div class="timer-stat">
                            <span class="timer-stat-val timer-stat-val-sm" id="statLatestMode">FAILURE</span>
                            <span class="timer-stat-label">Mode Terbaru</span>
                        </div>
                    </div>
                </section>

                <section class="timer-panel timer-history-panel">
                    <div class="timer-history-head">
                        <div>
                            <div class="timer-section-kicker">Riwayat</div>
                            <h3 class="timer-panel-title">Aktivitas Istirahat</h3>
                        </div>
                        <button type="button" class="timer-clear-btn" id="timerClearHistoryBtn">🗑 Hapus Riwayat</button>
                    </div>
                    <div class="timer-history-list" id="timerHistoryList"></div>
                </section>
            </div>
        `;

        els = {
            card: document.getElementById('timerCard'),
            modes: document.getElementById('timerModes'),
            typeLabel: document.getElementById('timerTypeLabel'),
            modePill: document.getElementById('timerModePill'),
            ring: document.getElementById('timerRing'),
            display: document.getElementById('timerDisplay'),
            progressFill: document.getElementById('timerProgressFill'),
            progressPercent: document.getElementById('timerProgressPercent'),
            totalLabel: document.getElementById('timerTotalLabel'),
            status: document.getElementById('timerStatus'),
            startBtn: document.getElementById('timerStartBtn'),
            pauseBtn: document.getElementById('timerPauseBtn'),
            resetBtn: document.getElementById('timerResetBtn'),
            minusBtn: document.getElementById('timerMinusBtn'),
            plusBtn: document.getElementById('timerPlusBtn'),
            nextBtn: document.getElementById('timerNextBtn'),
            doneBanner: document.getElementById('timerDoneBanner'),
            typeRep: document.getElementById('timerTypeRep'),
            typeSet: document.getElementById('timerTypeSet'),
            typeRepTime: document.getElementById('timerTypeRepTime'),
            typeSetTime: document.getElementById('timerTypeSetTime'),
            manualModeLabel: document.getElementById('manualModeLabel'),
            manRepMin: document.getElementById('manRepMin'),
            manRepSec: document.getElementById('manRepSec'),
            manSetMin: document.getElementById('manSetMin'),
            manSetSec: document.getElementById('manSetSec'),
            resetPresetBtn: document.getElementById('timerResetPresetBtn'),
            manualPanel: document.getElementById('timerManualPanel'),
            twoCol: document.getElementById('timerTwoCol'),
            customPanel: document.getElementById('timerCustomPanel'),
            customCardRep: document.getElementById('customCardRep'),
            customCardSet: document.getElementById('customCardSet'),
            custRepMin: document.getElementById('custRepMin'),
            custRepSec: document.getElementById('custRepSec'),
            custSetMin: document.getElementById('custSetMin'),
            custSetSec: document.getElementById('custSetSec'),
            custRepPreview: document.getElementById('custRepPreview'),
            custSetPreview: document.getElementById('custSetPreview'),
            custRepMinus: document.getElementById('custRepMinus'),
            custRepPlus: document.getElementById('custRepPlus'),
            custSetMinus: document.getElementById('custSetMinus'),
            custSetPlus: document.getElementById('custSetPlus'),
            customError: document.getElementById('timerCustomError'),
            customSaveBtn: document.getElementById('timerCustomSaveBtn'),
            customResetBtn: document.getElementById('timerCustomResetBtn'),
            customApplyBtn: document.getElementById('timerCustomApplyBtn'),
            statTotalSessions: document.getElementById('statTotalSessions'),
            statTotalTime: document.getElementById('statTotalTime'),
            statRepCount: document.getElementById('statRepCount'),
            statSetCount: document.getElementById('statSetCount'),
            statLatestMode: document.getElementById('statLatestMode'),
            historyList: document.getElementById('timerHistoryList'),
            clearBtn: document.getElementById('timerClearHistoryBtn')
        };

        els.modes.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-mode]');
            if (btn) selectMode(btn.dataset.mode);
        });
        els.typeRep.addEventListener('click', () => selectRestType('rep'));
        els.typeSet.addEventListener('click', () => selectRestType('set'));
        els.startBtn.addEventListener('click', startTimer);
        els.pauseBtn.addEventListener('click', pauseTimer);
        els.resetBtn.addEventListener('click', resetTimer);
        els.minusBtn.addEventListener('click', () => adjustTimer(-15));
        els.plusBtn.addEventListener('click', () => adjustTimer(15));
        els.nextBtn.addEventListener('click', startTimer);
        els.resetPresetBtn.addEventListener('click', resetModePreset);
        els.clearBtn.addEventListener('click', clearHistory);

        [els.custRepMin, els.custRepSec, els.custSetMin, els.custSetSec].forEach((input) => {
            input.addEventListener('input', updateCustomPreview);
        });
        [els.custRepMin, els.custRepSec].forEach((input) => {
            input.addEventListener('change', () => applyCustomKind('rep'));
        });
        [els.custSetMin, els.custSetSec].forEach((input) => {
            input.addEventListener('change', () => applyCustomKind('set'));
        });
        els.custRepMinus.addEventListener('click', () => stepCustomKind('rep', -CUSTOM_STEP));
        els.custRepPlus.addEventListener('click', () => stepCustomKind('rep', CUSTOM_STEP));
        els.custSetMinus.addEventListener('click', () => stepCustomKind('set', -CUSTOM_STEP));
        els.custSetPlus.addEventListener('click', () => stepCustomKind('set', CUSTOM_STEP));
        els.customSaveBtn.addEventListener('click', () => saveCustomSettings(false));
        els.customResetBtn.addEventListener('click', resetCustomDefault);
        els.customApplyBtn.addEventListener('click', () => saveCustomSettings(true));

        els.manRepMin.addEventListener('change', () => readManualValue('rep'));
        els.manRepSec.addEventListener('change', () => readManualValue('rep'));
        els.manSetMin.addEventListener('change', () => readManualValue('set'));
        els.manSetSec.addEventListener('change', () => readManualValue('set'));

        updateTimerUI();
    }

    function setInputValue(el, value) {
        if (!el) return;
        if (document.activeElement === el) return;
        el.value = value;
    }

    function renderHistory() {
        if (!els.historyList) return;
        const hist = state.history;
        if (!hist.length) {
            els.historyList.innerHTML = '<div class="timer-history-empty">Belum ada sesi istirahat yang selesai. Mulai timer pertamamu! 💪</div>';
            return;
        }
        els.historyList.innerHTML = hist.map((h) => `
            <div class="timer-history-item">
                <div class="thi-main">
                    <span class="thi-type">${TYPE_LABEL[h.type]}</span>
                    <span class="thi-mode ${h.mode}">${PRESETS[h.mode].label}</span>
                </div>
                <div class="thi-meta">
                    <span class="thi-dur">⏱ ${formatTime(h.duration)}</span>
                    <span class="thi-date">${formatHistoryDate(h.completedAt)}</span>
                </div>
            </div>
        `).join('');
    }

    function updateTimerUI() {
        if (!state || !els.card || !document.body.contains(els.card)) return;

        const status = state.status;
        const remaining = computeRemaining();
        const total = state.total > 0 ? state.total : getDuration(state.mode, state.restType);
        let percent = 0;
        if (status === 'done') percent = 100;
        else if (status === 'idle') percent = 0;
        else if (total > 0) percent = Math.max(0, Math.min(100, ((total - remaining) / total) * 100));

        els.card.dataset.status = status;
        els.card.classList.toggle('is-warning', status === 'running' && remaining > 0 && remaining <= 15);

        if (els.ring) els.ring.style.setProperty('--p', percent.toFixed(1));
        if (els.display) els.display.textContent = formatTime(remaining);
        if (els.progressFill) els.progressFill.style.width = `${percent.toFixed(1)}%`;
        if (els.progressPercent) els.progressPercent.textContent = `${Math.round(percent)}%`;
        if (els.totalLabel) els.totalLabel.textContent = formatTime(total);
        if (els.status) els.status.textContent = STATUS_LABEL[status] || 'SIAP';
        if (els.typeLabel) els.typeLabel.textContent = TYPE_LABEL[state.restType].toUpperCase();
        if (els.modePill) els.modePill.textContent = `MODE ${PRESETS[state.mode].label}`;

        if (els.startBtn) els.startBtn.disabled = status === 'running';
        if (els.pauseBtn) els.pauseBtn.disabled = status !== 'running';
        if (els.doneBanner) els.doneBanner.hidden = status !== 'done';

        const modeCards = els.modes ? els.modes.querySelectorAll('[data-mode]') : [];
        modeCards.forEach((c) => c.classList.toggle('active', c.dataset.mode === state.mode));

        if (els.typeRep) els.typeRep.classList.toggle('active', state.restType === 'rep');
        if (els.typeSet) els.typeSet.classList.toggle('active', state.restType === 'set');

        if (els.customPanel) els.customPanel.hidden = state.mode !== 'custom';
        if (els.manualPanel) els.manualPanel.hidden = state.mode === 'custom';
        if (els.twoCol) els.twoCol.classList.toggle('is-custom', state.mode === 'custom');

        const repDur = getDuration(state.mode, 'rep');
        const setDur = getDuration(state.mode, 'set');
        const repManualTag = state.mode !== 'custom' && isManual(state.mode, 'rep') ? ' · manual' : '';
        const setManualTag = state.mode !== 'custom' && isManual(state.mode, 'set') ? ' · manual' : '';
        if (els.typeRepTime) els.typeRepTime.textContent = `${formatTime(repDur)}${repManualTag}`;
        if (els.typeSetTime) els.typeSetTime.textContent = `${formatTime(setDur)}${setManualTag}`;

        const customRep = getDurationFor(state, 'custom', 'rep');
        const customSet = getDurationFor(state, 'custom', 'set');
        if (els.customCardRep) els.customCardRep.textContent = formatTime(customRep);
        if (els.customCardSet) els.customCardSet.textContent = formatTime(customSet);
        const csig = `${customRep}|${customSet}`;
        if (csig !== customSignature) {
            customSignature = csig;
            setInputValue(els.custRepMin, Math.floor(customRep / 60));
            setInputValue(els.custRepSec, customRep % 60);
            setInputValue(els.custSetMin, Math.floor(customSet / 60));
            setInputValue(els.custSetSec, customSet % 60);
            updateCustomPreview();
        }

        if (els.manualModeLabel) els.manualModeLabel.textContent = PRESETS[state.mode].label;
        setInputValue(els.manRepMin, Math.floor(repDur / 60));
        setInputValue(els.manRepSec, repDur % 60);
        setInputValue(els.manSetMin, Math.floor(setDur / 60));
        setInputValue(els.manSetSec, setDur % 60);

        const hist = state.history;
        const totalDuration = hist.reduce((sum, h) => sum + (Number(h.duration) || 0), 0);
        const repCount = hist.filter((h) => h.type === 'rep').length;
        const setCount = hist.filter((h) => h.type === 'set').length;

        if (els.statTotalSessions) els.statTotalSessions.textContent = String(hist.length);
        if (els.statTotalTime) els.statTotalTime.textContent = formatLong(totalDuration);
        if (els.statRepCount) els.statRepCount.textContent = String(repCount);
        if (els.statSetCount) els.statSetCount.textContent = String(setCount);
        if (els.statLatestMode) els.statLatestMode.textContent = PRESETS[state.mode].label;
        if (els.clearBtn) els.clearBtn.disabled = hist.length === 0;

        const sig = `${hist.length}|${hist[0] ? hist[0].id : ''}`;
        if (sig !== historySignature) {
            historySignature = sig;
            renderHistory();
        }
    }

    function handleKeydown(e) {
        if (!AURA.state || AURA.state.activePage !== 'timer') return;
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        const modal = document.getElementById('pageModal');
        if (modal && modal.classList.contains('show')) return;
        if (e.code === 'Space' || e.key === ' ') {
            e.preventDefault();
            if (state && state.status === 'running') pauseTimer();
            else startTimer();
        }
    }

    function initTimer() {
        state = loadState();

        if (state.status === 'running') {
            if (!state.endTime) state.endTime = Date.now() + state.remaining * 1000;
            const msLeft = state.endTime - Date.now();
            if (msLeft <= 0) {
                const endedAt = state.endTime;
                state.remaining = 0;
                completeSession(true, endedAt);
            } else {
                state.remaining = Math.ceil(msLeft / 1000);
                saveState();
            }
        } else if (state.status === 'idle') {
            const duration = getDuration(state.mode, state.restType);
            state.remaining = duration;
            state.total = duration;
            saveState();
        } else if (state.status === 'done') {
            state.remaining = 0;
            state.endTime = null;
            saveState();
        }

        ensureTick();
        document.addEventListener('keydown', handleKeydown);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                tick();
                updateTimerUI();
            }
        });
        window.addEventListener('focus', () => {
            tick();
            updateTimerUI();
        });
    }

    window.initTimer = initTimer;
    window.renderTimerPage = renderTimerPage;
})();
