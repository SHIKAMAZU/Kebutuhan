/* ============================================================
   calculator.js — kalkulator matematika + workout calculator.
   Riwayat perhitungan tersimpan di localStorage.
   ============================================================ */

(function () {
    const HISTORY_KEY = AURA.CALC_HISTORY_KEY || 'auraCalcHistory_v1';
    const HISTORY_LIMIT = 50;
    const OPS = ['+', '-', '×', '÷'];

    const TYPE_META = {
        math: { label: 'Kalkulator', icon: '🧮', cls: 'calc' },
        volume: { label: 'Total Volume', icon: '📦', cls: '' },
        onerm: { label: 'One Rep Max', icon: '🏆', cls: '' },
        weight: { label: 'Berat Barbell / Dumbbell', icon: '🏋️', cls: '' },
        rest: { label: 'Waktu Istirahat', icon: '⏱️', cls: '' }
    };

    const math = {
        current: '0',
        tokens: [],
        waiting: false,
        evaluated: false,
        error: false,
        errorMsg: '',
        exprLabel: ''
    };

    let mathEls = null;
    let historyEls = null;
    let workoutEls = null;
    let calculatorInited = false;

    function isOperator(t) {
        return OPS.indexOf(t) !== -1;
    }

    function numericToRaw(n) {
        if (!isFinite(n)) return '0';
        const rounded = Number(n.toPrecision(12));
        return String(rounded);
    }

    function formatForDisplay(raw) {
        const s = String(raw);
        if (/e/i.test(s)) return s.replace('.', ',');
        const neg = s.charAt(0) === '-';
        const body = neg ? s.slice(1) : s;
        const parts = body.split('.');
        const intPart = (parts[0] || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        const dec = parts[1] !== undefined ? ',' + parts[1] : '';
        return (neg ? '-' : '') + intPart + dec;
    }

    function formatExpression(tokens) {
        return tokens.map(t => isOperator(t) ? t : formatForDisplay(t)).join(' ');
    }

    function formatNumber(n, maxDecimals) {
        const num = Number(n);
        if (!isFinite(num)) return '0';
        try {
            return num.toLocaleString('id-ID', {
                maximumFractionDigits: maxDecimals === undefined ? 2 : maxDecimals,
                minimumFractionDigits: 0
            });
        } catch {
            return String(Number(num.toFixed(maxDecimals === undefined ? 2 : maxDecimals)));
        }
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

    // ---------- riwayat ----------
    function loadHistory() {
        try {
            const raw = localStorage.getItem(HISTORY_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(arr)) return [];
            return arr.filter(item =>
                item && typeof item === 'object' &&
                typeof item.type === 'string' &&
                typeof item.result === 'string'
            ).slice(0, HISTORY_LIMIT);
        } catch {
            return [];
        }
    }

    function saveHistory(list) {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
        } catch {}
    }

    function addHistory(entry) {
        const item = {
            id: `c${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: entry.type,
            input: String(entry.input || ''),
            result: String(entry.result || ''),
            at: new Date().toISOString()
        };
        const list = loadHistory();
        list.unshift(item);
        saveHistory(list.slice(0, HISTORY_LIMIT));
        renderHistory();
    }

    function renderHistory() {
        if (!historyEls || !historyEls.list) return;
        const list = loadHistory();
        if (historyEls.clear) historyEls.clear.disabled = list.length === 0;
        if (!list.length) {
            historyEls.list.innerHTML = '<div class="calc-history-empty">Belum ada perhitungan tersimpan. Hitung sesuatu dari kalkulator matematika atau workout calculator! 🧮💪</div>';
            return;
        }
        historyEls.list.innerHTML = list.map(item => {
            const meta = TYPE_META[item.type] || { label: item.type, icon: '🧮', cls: '' };
            return `
                <div class="calc-history-item">
                    <div class="chi-top">
                        <span class="chi-badge ${meta.cls}">${meta.icon} ${escapeHtml(meta.label)}</span>
                        <span class="chi-date">${escapeHtml(formatHistoryDate(item.at))}</span>
                    </div>
                    <div class="chi-input">${escapeHtml(item.input || '-')}</div>
                    <div class="chi-result">= <b>${escapeHtml(item.result)}</b></div>
                </div>
            `;
        }).join('');
    }

    // ---------- kalkulator matematika ----------
    function resetMath() {
        math.current = '0';
        math.tokens = [];
        math.waiting = false;
        math.evaluated = false;
        math.error = false;
        math.errorMsg = '';
        math.exprLabel = '';
    }

    function renderMath() {
        if (!mathEls || !mathEls.display) return;
        mathEls.display.classList.toggle('is-error', math.error);
        mathEls.main.textContent = math.error ? 'Error' : formatForDisplay(math.current);
        if (math.error) {
            mathEls.expr.textContent = math.errorMsg || 'Terjadi kesalahan';
        } else if (math.exprLabel) {
            mathEls.expr.textContent = math.exprLabel;
        } else if (math.tokens.length) {
            mathEls.expr.textContent = formatExpression(math.tokens);
        } else {
            mathEls.expr.textContent = '';
        }
    }

    function appendDigit(d) {
        if (math.error) resetMath();
        if (math.evaluated) {
            math.tokens = [];
            math.current = '0';
            math.evaluated = false;
            math.exprLabel = '';
        }
        if (math.waiting) {
            math.current = '0';
            math.waiting = false;
        }
        if (math.current === '0') {
            math.current = d;
        } else {
            const digitCount = math.current.replace(/[-.]/g, '').length;
            if (digitCount >= 15) return;
            math.current += d;
        }
        math.exprLabel = '';
    }

    function appendDecimal() {
        if (math.error) resetMath();
        if (math.evaluated) {
            math.tokens = [];
            math.current = '0';
            math.evaluated = false;
            math.exprLabel = '';
        }
        if (math.waiting) {
            math.current = '0';
            math.waiting = false;
        }
        if (/e/i.test(math.current)) math.current = '0';
        if (math.current.indexOf('.') === -1) math.current += '.';
        math.exprLabel = '';
    }

    function deleteDigit() {
        if (math.error) {
            resetMath();
            return;
        }
        if (math.evaluated) {
            resetMath();
            return;
        }
        if (math.waiting) return;
        if (math.current.length > 1) {
            let next = math.current.slice(0, -1);
            if (next === '' || next === '-') next = '0';
            math.current = next;
        } else {
            math.current = '0';
        }
    }

    function pressOperator(op) {
        if (math.error) resetMath();
        if (math.evaluated) {
            math.tokens = [];
            math.evaluated = false;
            math.exprLabel = '';
            math.waiting = false;
        }
        if (math.waiting) {
            if (math.tokens.length && isOperator(math.tokens[math.tokens.length - 1])) {
                math.tokens[math.tokens.length - 1] = op;
            } else {
                math.tokens.push(math.current, op);
            }
            math.waiting = true;
            math.exprLabel = '';
            return;
        }
        math.tokens.push(math.current, op);
        math.waiting = true;
        math.exprLabel = '';
    }

    function pressPercent() {
        if (math.error) resetMath();
        if (math.evaluated) {
            math.tokens = [];
            math.evaluated = false;
            math.exprLabel = '';
        }
        let value = parseFloat(math.current);
        if (!isFinite(value)) value = 0;
        if (math.waiting) {
            value = value / 100;
            math.waiting = false;
        } else {
            const lastOp = math.tokens.length ? math.tokens[math.tokens.length - 1] : null;
            if (lastOp === '+' || lastOp === '-') {
                const base = parseFloat(math.tokens[math.tokens.length - 2]);
                value = (isFinite(base) ? base : 0) * value / 100;
            } else {
                value = value / 100;
            }
        }
        math.current = numericToRaw(value);
        math.exprLabel = '';
    }

    function calcError(code, msg) {
        const err = new Error(msg);
        err.code = code;
        return err;
    }

    function evaluateTokens(tokens) {
        const nums = [];
        const ops = [];
        let expectNum = true;
        for (let i = 0; i < tokens.length; i++) {
            const t = tokens[i];
            if (expectNum) {
                if (isOperator(t)) throw calcError('INVALID', 'Operasi tidak valid');
                const n = parseFloat(t);
                if (!isFinite(n)) throw calcError('INVALID', 'Operasi tidak valid');
                nums.push(n);
                expectNum = false;
            } else {
                if (!isOperator(t)) throw calcError('INVALID', 'Operasi tidak valid');
                ops.push(t);
                expectNum = true;
            }
        }
        if (expectNum || !nums.length) throw calcError('INVALID', 'Operasi tidak valid');

        const stack = [nums[0]];
        const addOps = [];
        for (let i = 0; i < ops.length; i++) {
            const op = ops[i];
            const right = nums[i + 1];
            if (op === '×' || op === '÷') {
                const left = stack.pop();
                if (op === '÷' && right === 0) throw calcError('DIV0', 'Tidak bisa membagi dengan 0');
                stack.push(op === '×' ? left * right : left / right);
            } else {
                stack.push(right);
                addOps.push(op);
            }
        }

        let result = stack[0];
        for (let i = 0; i < addOps.length; i++) {
            result = addOps[i] === '+' ? result + stack[i + 1] : result - stack[i + 1];
        }
        if (!isFinite(result)) throw calcError('INVALID', 'Hasil tidak valid');
        return result;
    }

    function pressEquals() {
        if (math.error) return;
        const exprTokens = math.tokens.slice();
        if (!exprTokens.length) return;
        if (isOperator(exprTokens[exprTokens.length - 1])) {
            exprTokens.push(math.current);
        } else {
            exprTokens.push(math.current);
        }
        try {
            const result = evaluateTokens(exprTokens);
            const resultRaw = numericToRaw(result);
            const inputText = formatExpression(exprTokens);
            math.current = resultRaw;
            math.tokens = [];
            math.waiting = false;
            math.evaluated = true;
            math.exprLabel = `${inputText} =`;
            addHistory({
                type: 'math',
                input: inputText,
                result: formatForDisplay(resultRaw)
            });
        } catch (err) {
            math.error = true;
            math.errorMsg = err && err.code === 'DIV0' ? 'Tidak bisa membagi dengan 0' : 'Operasi tidak valid';
            math.tokens = [];
            math.waiting = false;
            math.evaluated = false;
            math.exprLabel = '';
            math.current = 'Error';
        }
    }

    function pressMath(key) {
        if (key === 'AC') {
            resetMath();
        } else if (key === 'DEL') {
            deleteDigit();
        } else if (key === '=') {
            pressEquals();
        } else if (key === '.') {
            appendDecimal();
        } else if (key === '%') {
            pressPercent();
        } else if (isOperator(key)) {
            pressOperator(key);
        } else if (/^[0-9]$/.test(key)) {
            appendDigit(key);
        }
        renderMath();
    }

    // ---------- workout calculator ----------
    function readNumber(value, fallback) {
        const s = String(value === undefined || value === null ? '' : value).trim().replace(',', '.');
        if (s === '') return fallback;
        const n = Number(s);
        return isFinite(n) ? n : NaN;
    }

    function showFormError(el, msg) {
        if (!el) return;
        if (msg) {
            el.textContent = msg;
            el.hidden = false;
        } else {
            el.textContent = '';
            el.hidden = true;
        }
    }

    function setResult(card, valueEl, subEl, value, sub, filled) {
        if (card) card.dataset.state = filled ? 'filled' : 'empty';
        if (valueEl) valueEl.textContent = value;
        if (subEl) subEl.textContent = sub;
    }

    function runVolume(e, c) {
        e.preventDefault();
        showFormError(c.error, '');
        const weight = readNumber(c.weight.value, NaN);
        const reps = readNumber(c.reps.value, NaN);
        const sets = readNumber(c.sets.value, NaN);

        if (!isFinite(weight) || weight <= 0) {
            showFormError(c.error, 'Berat beban harus diisi dan lebih dari 0 kg.');
            return;
        }
        if (!isFinite(reps) || reps <= 0 || !Number.isInteger(reps)) {
            showFormError(c.error, 'Jumlah repetisi harus bilangan bulat lebih dari 0.');
            return;
        }
        if (!isFinite(sets) || sets <= 0 || !Number.isInteger(sets)) {
            showFormError(c.error, 'Jumlah set harus bilangan bulat lebih dari 0.');
            return;
        }

        const total = weight * reps * sets;
        const resultText = `${formatNumber(total)} kg`;
        const inputText = `${formatNumber(weight)} kg × ${reps} repetisi × ${sets} set`;
        setResult(c.card, c.value, c.sub, resultText, `${inputText} = ${resultText}`, true);
        addHistory({ type: 'volume', input: inputText, result: resultText });
    }

    function runOneRm(e, c) {
        e.preventDefault();
        showFormError(c.error, '');
        const weight = readNumber(c.weight.value, NaN);
        const reps = readNumber(c.reps.value, NaN);

        if (!isFinite(weight) || weight <= 0) {
            showFormError(c.error, 'Berat beban harus diisi dan lebih dari 0 kg.');
            return;
        }
        if (!isFinite(reps) || reps <= 0 || !Number.isInteger(reps)) {
            showFormError(c.error, 'Jumlah repetisi harus bilangan bulat lebih dari 0.');
            return;
        }
        if (reps > 30) {
            showFormError(c.error, 'Rumus Epley paling akurat untuk 1–30 repetisi.');
            return;
        }

        const oneRm = weight * (1 + reps / 30);
        const resultText = `${formatNumber(oneRm, 1)} kg`;
        const inputText = `${formatNumber(weight)} kg × ${reps} repetisi`;
        setResult(
            c.card, c.value, c.sub,
            resultText,
            `Estimasi dari ${inputText} memakai rumus Epley. Angka ini hanya perkiraan, bukan hasil tes maksimal pasti.`,
            true
        );
        addHistory({
            type: 'onerm',
            input: `Beban ${formatNumber(weight)} kg × ${reps} repetisi (Epley)`,
            result: resultText
        });
    }

    function runWeight(e, c) {
        e.preventDefault();
        showFormError(c.error, '');
        const bar = readNumber(c.bar.value, 0);
        const left = readNumber(c.left.value, 0);
        const right = readNumber(c.right.value, 0);
        const qty = readNumber(c.qty.value, 0);

        if (!isFinite(bar) || bar < 0) {
            showFormError(c.error, 'Berat barbell / handle tidak boleh negatif.');
            return;
        }
        if (!isFinite(left) || left < 0 || !isFinite(right) || right < 0) {
            showFormError(c.error, 'Berat plate kiri dan kanan tidak boleh negatif.');
            return;
        }
        if (!isFinite(qty) || qty < 0 || !Number.isInteger(qty)) {
            showFormError(c.error, 'Jumlah plate per sisi harus bilangan bulat 0 atau lebih.');
            return;
        }

        const total = bar + (left + right) * qty;
        if (total <= 0) {
            showFormError(c.error, 'Total berat harus lebih dari 0 kg. Isi minimal salah satu berat.');
            return;
        }

        const resultText = `${formatNumber(total)} kg`;
        const subText = `Barbell ${formatNumber(bar)} kg + (${formatNumber(left)} kg + ${formatNumber(right)} kg) × ${qty} plate per sisi.`;
        setResult(c.card, c.value, c.sub, resultText, subText, true);
        addHistory({
            type: 'weight',
            input: `Barbell ${formatNumber(bar)} kg, plate kiri ${formatNumber(left)} kg, plate kanan ${formatNumber(right)} kg × ${qty} per sisi`,
            result: resultText
        });
    }

    function runRest(e, c) {
        e.preventDefault();
        showFormError(c.error, '');
        const rep = readNumber(c.rep.value, NaN);
        const set = readNumber(c.set.value, NaN);
        const sessions = readNumber(c.sessions.value, NaN);

        if (!isFinite(rep) || rep < 0) {
            showFormError(c.error, 'Durasi istirahat repetisi harus diisi (detik) dan tidak boleh negatif.');
            return;
        }
        if (!isFinite(set) || set < 0) {
            showFormError(c.error, 'Durasi istirahat set harus diisi (detik) dan tidak boleh negatif.');
            return;
        }
        if (!isFinite(sessions) || sessions <= 0 || !Number.isInteger(sessions)) {
            showFormError(c.error, 'Jumlah sesi istirahat harus bilangan bulat lebih dari 0.');
            return;
        }
        const perSession = rep + set;
        if (perSession <= 0) {
            showFormError(c.error, 'Total durasi istirahat harus lebih dari 0 detik.');
            return;
        }

        const totalSec = Math.round(perSession * sessions);
        const minutes = Math.floor(totalSec / 60);
        const seconds = totalSec % 60;
        const clock = `${minutes}:${String(seconds).padStart(2, '0')}`;
        const resultText = `${formatNumber(minutes)} menit ${seconds} detik`;
        const inputText = `(${formatNumber(rep)} dtk + ${formatNumber(set)} dtk) × ${sessions} sesi`;
        setResult(
            c.card, c.value, c.sub,
            resultText,
            `${inputText} · format ${clock} (menit:detik)`,
            true
        );
        addHistory({
            type: 'rest',
            input: `Repetisi ${formatNumber(rep)} dtk + set ${formatNumber(set)} dtk × ${sessions} sesi`,
            result: resultText
        });
    }

    // ---------- render halaman ----------
    function renderCalculatorPage() {
        const mainInner = AURA.els.mainInner;
        if (!mainInner) return;

        mathEls = null;
        historyEls = null;
        workoutEls = null;

        mainInner.style.animation = 'none';
        void mainInner.offsetHeight;
        mainInner.style.animation = 'mainFadeIn 0.4s ease forwards';
        mainInner.innerHTML = `
            <div class="calc-page">
                <section class="calc-math-card" aria-label="Kalkulator Matematika">
                    <div class="calc-math-head">
                        <div>
                            <div class="calc-head-kicker">Kalkulator Utama</div>
                            <h2 class="calc-head-title calc-math-title">Kalkulator Matematika</h2>
                        </div>
                        <span class="calc-math-badge">DIGITAL</span>
                    </div>
                    <div class="calc-display" id="calcDisplay">
                        <div class="calc-display-expr" id="calcDisplayExpr"></div>
                        <div class="calc-display-main" id="calcDisplayMain">0</div>
                    </div>
                    <div class="calc-keypad" id="calcKeypad" role="group" aria-label="Tombol kalkulator">
                        <button type="button" class="calc-key is-fn" data-key="AC" aria-label="Hapus semua">AC</button>
                        <button type="button" class="calc-key is-fn" data-key="DEL" aria-label="Hapus satu angka">DEL</button>
                        <button type="button" class="calc-key is-fn" data-key="%" aria-label="Persen">%</button>
                        <button type="button" class="calc-key is-op" data-key="÷" aria-label="Bagi">÷</button>
                        <button type="button" class="calc-key" data-key="7">7</button>
                        <button type="button" class="calc-key" data-key="8">8</button>
                        <button type="button" class="calc-key" data-key="9">9</button>
                        <button type="button" class="calc-key is-op" data-key="×" aria-label="Kali">×</button>
                        <button type="button" class="calc-key" data-key="4">4</button>
                        <button type="button" class="calc-key" data-key="5">5</button>
                        <button type="button" class="calc-key" data-key="6">6</button>
                        <button type="button" class="calc-key is-op" data-key="-" aria-label="Kurang">−</button>
                        <button type="button" class="calc-key" data-key="1">1</button>
                        <button type="button" class="calc-key" data-key="2">2</button>
                        <button type="button" class="calc-key" data-key="3">3</button>
                        <button type="button" class="calc-key is-op" data-key="+" aria-label="Tambah">+</button>
                        <button type="button" class="calc-key is-zero" data-key="0">0</button>
                        <button type="button" class="calc-key" data-key="." aria-label="Desimal">.</button>
                        <button type="button" class="calc-key is-eq" data-key="=" aria-label="Sama dengan">=</button>
                    </div>
                </section>

                <section class="calc-workout-section" aria-label="Workout Calculator">
                    <div class="calc-head-row">
                        <div>
                            <div class="calc-head-kicker">Workout Tools</div>
                            <h2 class="calc-head-title">Workout Calculator</h2>
                        </div>
                        <span class="calc-note-pill">💾 Riwayat otomatis</span>
                    </div>
                    <div class="calc-workout-tabs" id="calcWorkoutTabs" role="tablist" aria-label="Jenis kalkulator workout">
                        <button type="button" class="calc-tab active" data-tab="volume" role="tab" aria-selected="true">
                            <span class="calc-tab-ico">📦</span>
                            <span class="calc-tab-txt"><b>Total Volume</b><small>Beban × Repetisi × Set</small></span>
                        </button>
                        <button type="button" class="calc-tab" data-tab="onerm" role="tab" aria-selected="false" tabindex="-1">
                            <span class="calc-tab-ico">🏆</span>
                            <span class="calc-tab-txt"><b>One Rep Max</b><small>Estimasi 1RM rumus Epley</small></span>
                        </button>
                        <button type="button" class="calc-tab" data-tab="weight" role="tab" aria-selected="false" tabindex="-1">
                            <span class="calc-tab-ico">🏋️</span>
                            <span class="calc-tab-txt"><b>Berat Barbell / Dumbbell</b><small>Total barbell + plate</small></span>
                        </button>
                        <button type="button" class="calc-tab" data-tab="rest" role="tab" aria-selected="false" tabindex="-1">
                            <span class="calc-tab-ico">⏱️</span>
                            <span class="calc-tab-txt"><b>Rest Time</b><small>Total waktu istirahat</small></span>
                        </button>
                    </div>

                    <div class="calc-panels" id="calcPanels">
                        <section class="calc-panel" data-panel="volume" role="tabpanel" aria-label="Total Volume Latihan">
                            <div class="calc-workout-grid">
                                <form class="calc-form-card" id="volForm" novalidate>
                                    <h3 class="calc-form-title">📦 Total Volume Latihan</h3>
                                    <div class="calc-fields">
                                        <label class="calc-field"><span>Berat Beban (kg)</span><input class="calc-input" id="volWeight" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 20"></label>
                                        <label class="calc-field"><span>Jumlah Repetisi</span><input class="calc-input" id="volReps" type="number" inputmode="numeric" step="1" min="0" placeholder="cth: 12"></label>
                                        <label class="calc-field"><span>Jumlah Set</span><input class="calc-input" id="volSets" type="number" inputmode="numeric" step="1" min="0" placeholder="cth: 4"></label>
                                    </div>
                                    <div class="calc-form-error" id="volError" role="alert" hidden></div>
                                    <button type="submit" class="calc-submit-btn">Hitung Volume</button>
                                </form>
                                <div class="calc-result-card" id="volResult" data-state="empty">
                                    <div class="calc-result-kicker">Hasil Total Volume</div>
                                    <div class="calc-result-value" id="volResultValue">—</div>
                                    <div class="calc-result-sub" id="volResultSub">Isi berat beban, repetisi, dan set lalu tekan Hitung Volume.</div>
                                    <div class="calc-result-note">Total Volume = Berat Beban × Repetisi × Set. Contoh: 20 kg × 12 × 4 set = 960 kg.</div>
                                </div>
                            </div>
                        </section>

                        <section class="calc-panel" data-panel="onerm" role="tabpanel" aria-label="One Rep Max" hidden>
                            <div class="calc-workout-grid">
                                <form class="calc-form-card" id="ormForm" novalidate>
                                    <h3 class="calc-form-title">🏆 One Rep Max (1RM)</h3>
                                    <div class="calc-fields">
                                        <label class="calc-field"><span>Berat Beban (kg)</span><input class="calc-input" id="ormWeight" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 20"></label>
                                        <label class="calc-field"><span>Jumlah Repetisi</span><input class="calc-input" id="ormReps" type="number" inputmode="numeric" step="1" min="0" placeholder="cth: 8"></label>
                                    </div>
                                    <div class="calc-form-error" id="ormError" role="alert" hidden></div>
                                    <button type="submit" class="calc-submit-btn">Hitung 1RM</button>
                                </form>
                                <div class="calc-result-card" id="ormResult" data-state="empty">
                                    <div class="calc-result-kicker">Estimasi One Rep Max</div>
                                    <div class="calc-result-value" id="ormResultValue">—</div>
                                    <div class="calc-result-sub" id="ormResultSub">Isi berat beban dan jumlah repetisi lalu tekan Hitung 1RM.</div>
                                    <div class="calc-result-note">Rumus Epley: Berat Beban × (1 + Repetisi / 30). Hasil hanya estimasi, bukan angka maksimal pasti.</div>
                                </div>
                            </div>
                        </section>

                        <section class="calc-panel" data-panel="weight" role="tabpanel" aria-label="Berat Barbell atau Dumbbell" hidden>
                            <div class="calc-workout-grid">
                                <form class="calc-form-card" id="bwForm" novalidate>
                                    <h3 class="calc-form-title">🏋️ Berat Barbell / Dumbbell</h3>
                                    <div class="calc-fields is-2col">
                                        <label class="calc-field"><span>Berat Barbell / Handle (kg)</span><input class="calc-input" id="bwBar" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 20"></label>
                                        <label class="calc-field"><span>Jumlah Plate per Sisi</span><input class="calc-input" id="bwQty" type="number" inputmode="numeric" step="1" min="0" placeholder="cth: 2"></label>
                                        <label class="calc-field"><span>Berat Plate Kiri (kg)</span><input class="calc-input" id="bwLeft" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 10"></label>
                                        <label class="calc-field"><span>Berat Plate Kanan (kg)</span><input class="calc-input" id="bwRight" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 10"></label>
                                    </div>
                                    <div class="calc-form-error" id="bwError" role="alert" hidden></div>
                                    <button type="submit" class="calc-submit-btn">Hitung Total Berat</button>
                                </form>
                                <div class="calc-result-card" id="bwResult" data-state="empty">
                                    <div class="calc-result-kicker">Total Berat Latihan</div>
                                    <div class="calc-result-value" id="bwResultValue">—</div>
                                    <div class="calc-result-sub" id="bwResultSub">Isi berat barbell/handle, berat plate kiri &amp; kanan, dan jumlah plate per sisi.</div>
                                    <div class="calc-result-note">Total = Berat barbell + (plate kiri + plate kanan) × jumlah plate per sisi.</div>
                                </div>
                            </div>
                        </section>

                        <section class="calc-panel" data-panel="rest" role="tabpanel" aria-label="Rest Time Calculator" hidden>
                            <div class="calc-workout-grid">
                                <form class="calc-form-card" id="restForm" novalidate>
                                    <h3 class="calc-form-title">⏱️ Rest Time Calculator</h3>
                                    <div class="calc-fields">
                                        <label class="calc-field"><span>Durasi Istirahat Repetisi (detik)</span><input class="calc-input" id="rtRep" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 50"></label>
                                        <label class="calc-field"><span>Durasi Istirahat Set (detik)</span><input class="calc-input" id="rtSet" type="number" inputmode="decimal" step="any" min="0" placeholder="cth: 300"></label>
                                        <label class="calc-field"><span>Jumlah Sesi Istirahat</span><input class="calc-input" id="rtSessions" type="number" inputmode="numeric" step="1" min="1" placeholder="cth: 4"></label>
                                    </div>
                                    <div class="calc-form-error" id="rtError" role="alert" hidden></div>
                                    <button type="submit" class="calc-submit-btn">Hitung Waktu Istirahat</button>
                                </form>
                                <div class="calc-result-card" id="rtResult" data-state="empty">
                                    <div class="calc-result-kicker">Total Waktu Istirahat</div>
                                    <div class="calc-result-value" id="rtResultValue">—</div>
                                    <div class="calc-result-sub" id="rtResultSub">Isi durasi istirahat repetisi &amp; set (detik) dan jumlah sesi.</div>
                                    <div class="calc-result-note">Total = (istirahat repetisi + istirahat set) × jumlah sesi. Ditampilkan dalam menit dan detik.</div>
                                </div>
                            </div>
                        </section>
                    </div>
                </section>

                <section class="calc-history-panel" aria-label="Riwayat Perhitungan">
                    <div class="calc-history-head">
                        <div>
                            <div class="calc-head-kicker">Riwayat</div>
                            <h2 class="calc-head-title">Riwayat Perhitungan</h2>
                        </div>
                        <button type="button" class="calc-clear-btn" id="calcClearHistoryBtn">🗑 Hapus Riwayat</button>
                    </div>
                    <div class="calc-history-list" id="calcHistoryList"></div>
                </section>
            </div>
        `;

        mathEls = {
            display: document.getElementById('calcDisplay'),
            expr: document.getElementById('calcDisplayExpr'),
            main: document.getElementById('calcDisplayMain'),
            keypad: document.getElementById('calcKeypad')
        };
        historyEls = {
            list: document.getElementById('calcHistoryList'),
            clear: document.getElementById('calcClearHistoryBtn')
        };
        workoutEls = {
            tabs: document.getElementById('calcWorkoutTabs'),
            panels: document.querySelectorAll('#calcPanels .calc-panel')
        };

        mathEls.keypad.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-key]');
            if (!btn) return;
            pressMath(btn.dataset.key);
            btn.blur();
        });

        workoutEls.tabs.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-tab]');
            if (!btn) return;
            activateTab(btn.dataset.tab, false);
        });

        workoutEls.tabs.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            const tabs = Array.from(workoutEls.tabs.querySelectorAll('[data-tab]'));
            const idx = tabs.indexOf(document.activeElement);
            if (idx === -1) return;
            e.preventDefault();
            const next = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
            activateTab(tabs[next].dataset.tab, true);
        });

        document.getElementById('volForm').addEventListener('submit', (e) => runVolume(e, {
            weight: document.getElementById('volWeight'),
            reps: document.getElementById('volReps'),
            sets: document.getElementById('volSets'),
            error: document.getElementById('volError'),
            card: document.getElementById('volResult'),
            value: document.getElementById('volResultValue'),
            sub: document.getElementById('volResultSub')
        }));

        document.getElementById('ormForm').addEventListener('submit', (e) => runOneRm(e, {
            weight: document.getElementById('ormWeight'),
            reps: document.getElementById('ormReps'),
            error: document.getElementById('ormError'),
            card: document.getElementById('ormResult'),
            value: document.getElementById('ormResultValue'),
            sub: document.getElementById('ormResultSub')
        }));

        document.getElementById('bwForm').addEventListener('submit', (e) => runWeight(e, {
            bar: document.getElementById('bwBar'),
            left: document.getElementById('bwLeft'),
            right: document.getElementById('bwRight'),
            qty: document.getElementById('bwQty'),
            error: document.getElementById('bwError'),
            card: document.getElementById('bwResult'),
            value: document.getElementById('bwResultValue'),
            sub: document.getElementById('bwResultSub')
        }));

        document.getElementById('restForm').addEventListener('submit', (e) => runRest(e, {
            rep: document.getElementById('rtRep'),
            set: document.getElementById('rtSet'),
            sessions: document.getElementById('rtSessions'),
            error: document.getElementById('rtError'),
            card: document.getElementById('rtResult'),
            value: document.getElementById('rtResultValue'),
            sub: document.getElementById('rtResultSub')
        }));

        historyEls.clear.addEventListener('click', () => {
            if (!loadHistory().length) return;
            if (!confirm('Hapus semua riwayat perhitungan? Riwayat workout & timer tidak terpengaruh.')) return;
            saveHistory([]);
            renderHistory();
        });

        renderMath();
        renderHistory();
    }

    function activateTab(tabId, focus) {
        if (!workoutEls || !workoutEls.tabs) return;
        workoutEls.tabs.querySelectorAll('[data-tab]').forEach(btn => {
            const on = btn.dataset.tab === tabId;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            btn.tabIndex = on ? 0 : -1;
            if (on && focus) btn.focus();
        });
        workoutEls.panels.forEach(panel => {
            panel.hidden = panel.dataset.panel !== tabId;
        });
    }

    // ---------- keyboard ----------
    function handleKeydown(e) {
        if (!AURA.state || AURA.state.activePage !== 'calculator') return;
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        const modal = document.getElementById('pageModal');
        if (modal && modal.classList.contains('show')) return;

        let key = null;
        if (/^[0-9]$/.test(e.key)) key = e.key;
        else if (e.key === '.' || e.key === ',') key = '.';
        else if (e.key === '+') key = '+';
        else if (e.key === '-') key = '-';
        else if (e.key === '*' || e.key.toLowerCase() === 'x') key = '×';
        else if (e.key === '/') key = '÷';
        else if (e.key === '%') key = '%';
        else if (e.key === 'Enter' || e.key === '=') key = '=';
        else if (e.key === 'Backspace' || e.key === 'Delete') key = 'DEL';
        else if (e.key === 'Escape') key = 'AC';
        if (!key) return;

        if (e.key === 'Enter' && t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return;

        e.preventDefault();
        pressMath(key);
    }

    function initCalculator() {
        if (calculatorInited) return;
        calculatorInited = true;
        document.addEventListener('keydown', handleKeydown);
    }

    window.initCalculator = initCalculator;
    window.renderCalculatorPage = renderCalculatorPage;
})();
