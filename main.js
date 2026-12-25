/* ========================================
   easy-split — UI / State
   ======================================== */

(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const Bars = window.EasySplitBars;
  const W = Bars.WEIGHT;

  const billTabs = $('billTabs');
  const billNameRow = $('billNameRow');
  const billNameInput = $('billName');
  const removeBillBtn = $('removeBill');
  const attendeeBox = $('attendeeBox');
  const attendeeList = $('attendeeList');
  const totalAmountInput = $('totalAmount');
  const excludedAmountInput = $('excludedAmount');
  const participantsList = $('participantsList');
  const addParticipantBtn = $('addParticipant');
  const addParticipantBottomBtn = $('addParticipantBottom');
  const removeLastBtn = $('removeLast');
  const countLabel = $('countLabel');
  const organizerSelect = $('organizerSelect');
  const unitRadios = document.querySelectorAll('input[name="unit"]');
  const unitHint = $('unitHint');
  const formError = $('formError');
  const resultBody = $('resultBody');
  const resultList = $('resultList');
  const resultNote = $('resultNote');
  const resultTotal = $('resultTotal');
  const collectSummary = $('collectSummary');
  const lineBtn = $('lineBtn');
  const shareBtn = $('shareBtn');
  const copyBtn = $('copyBtn');
  const resetBtn = $('resetBtn');
  const historyToggle = $('historyToggle');
  const historyList = $('historyList');
  const clearHistoryBtn = $('clearHistory');
  const sharedNotice = $('sharedNotice');
  const backupExportBtn = $('backupExport');
  const backupImportBtn = $('backupImport');
  const backupFile = $('backupFile');
  const backupMsg = $('backupMsg');
  const excludedLabel = $('excludedLabel');

  const LS_HISTORY = 'easysplit_history';
  const LS_HISTORY_ON = 'easysplit_history_on';
  const LS_NAMES = 'easysplit_names';
  const LS_DRAFT = 'easysplit_draft';

  const TOOL = 'easy-split';

  const APP_URL = 'https://yorozu-craft.com/easy-split/';
  const COPY_LABEL = '📋 コピー';
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const PRESETS = [['上司', 1.5], ['標準', 1.0], ['飲まない', 0.8], ['若手', 0.7], ['遅刻', 0.5]];

  const person = (id, name) => ({ id, name, weight: 1.0, fixed: null });
  // `absent` (rather than attendees) so newly added participants join every bill by default.
  const newBill = (id, name, total) => ({ id, name, total, excluded: 0, absent: [] });

  const defaultState = () => ({
    bills: [newBill(0, '1次会', 6000)],
    nextBillId: 1,
    activeBillId: 0,
    participants: [person(0, 'Aさん'), person(1, 'Bさん'), person(2, 'Cさん')],
    nextId: 3,
    organizerId: 0,
    unit: 'auto',
    paid: {}
  });

  let state;
  let lastResult = null;

  // ---- 上端の固定バーと「くわしく入れる」の状態表示（screen.js。yorozu-plans の SCREEN.md 1.1） ----
  // 読み込み時から結果が出ているので、利用者がスクロールか入力をするまではバーを出さない（CLS を出さない）
  const bar = window.YorozuScreen.fixedBar({ bar: 'fixbar', watch: 'resultList', jump: 'resultSection', text: 'fixbar-text' });
  let barArmed = false;
  function armBar() {
    if (barArmed) return;
    barArmed = true;
    window.removeEventListener('scroll', armBar);
    document.removeEventListener('input', armBar);
    document.removeEventListener('change', armBar);
    updateBar();
  }
  window.addEventListener('scroll', armBar, { passive: true });
  document.addEventListener('input', armBar);
  document.addEventListener('change', armBar);

  // バーには 1 人あたりの金額（固定の人を除く。全員固定なら全員）を 1 つか幅で出す
  function updateBar() {
    if (!barArmed || !lastResult) { bar.set(''); return; }
    const free = lastResult.results.filter(x => !x.isFixed);
    const amounts = (free.length ? free : lastResult.results).map(x => x.amount);
    const lo = Math.min(...amounts), hi = Math.max(...amounts);
    bar.set('1人 ' + (lo === hi ? yen(lo) : lo.toLocaleString() + '〜' + yen(hi)));
  }

  function updateSummaries() {
    const ps = state.participants;
    const parts = [];
    if (ps.some(p => p.fixed === null && p.weight !== 1)) parts.push('係数あり');
    const fixedCount = ps.filter(p => p.fixed !== null).length;
    if (fixedCount) parts.push('固定 ' + fixedCount + '人');
    const organizer = ps.find(p => p.id === state.organizerId);
    const excluded = state.bills.filter(b => b.excluded > 0);
    const history = lsJson(LS_HISTORY, []);
    window.YorozuScreen.detailsSummary({
      'opt-people': parts.length ? parts.join('・') : '全員 係数 1.0',
      'opt-organizer': organizer ? displayName(organizer) : '—',
      'opt-unit': state.unit === 'auto'
        ? '自動' + (lastResult ? '（' + unitLabel(lastResult.unit) + '）' : '')
        : unitLabel(state.unit),
      'opt-excluded': excluded.length
        ? excluded.map(b => (multi() ? (b.name.trim() || '会計') + ' ' : '') + yen(b.excluded)).join('・')
        : 'なし',
      'opt-history': !historyToggle.checked ? '保存しない' : history.length ? history.length + '件' : 'なし'
    });
    const b = activeBill();
    excludedLabel.textContent = multi() ? '割り勘対象外（' + (b.name.trim() || '会計') + '）' : '割り勘対象外';
  }

  // ---- Storage helpers (storage can throw in private mode) ----
  function lsGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }
  function lsJson(key, fallback) {
    try { return JSON.parse(lsGet(key)) || fallback; } catch { return fallback; }
  }

  // ---- State ----
  function normalizeState(d) {
    const s = Object.assign(defaultState(), d);
    s.participants = s.participants.map(p => ({
      id: p.id,
      name: p.name || '',
      weight: Number(p.weight) || 1.0,
      fixed: Number.isInteger(p.fixed) ? p.fixed : null
    }));
    // Drafts saved before per-person fixed amounts existed
    if (d.organizerFixed) {
      const o = s.participants.find(p => p.id === s.organizerId);
      if (o) o.fixed = d.organizerAmount || 0;
    }
    delete s.organizerFixed;
    delete s.organizerAmount;
    // Drafts / history saved before multiple bills existed
    if (!Array.isArray(d.bills) || d.bills.length === 0) {
      s.bills = [newBill(0, '1次会', Number.isInteger(d.total) ? d.total : 6000)];
      s.bills[0].excluded = d.excluded || 0;
    }
    delete s.total;
    delete s.excluded;
    s.bills = s.bills.map(b => ({
      id: b.id,
      name: b.name || '会計',
      total: Number.isInteger(b.total) ? b.total : 0,
      excluded: Number.isInteger(b.excluded) ? b.excluded : 0,
      absent: Array.isArray(b.absent) ? b.absent : []
    }));
    s.nextBillId = Math.max(s.nextBillId || 0, ...s.bills.map(b => b.id + 1));
    if (!s.bills.some(b => b.id === s.activeBillId)) s.activeBillId = s.bills[0].id;
    s.nextId = Math.max(s.nextId || 0, ...s.participants.map(p => p.id + 1));
    if (!s.paid || typeof s.paid !== 'object') s.paid = {};
    return s;
  }

  function loadDraft() {
    const d = lsJson(LS_DRAFT, null);
    if (!d || !Array.isArray(d.participants) || d.participants.length === 0) return defaultState();
    return normalizeState(d);
  }

  function saveDraft() {
    lsSet(LS_DRAFT, JSON.stringify(state));
  }

  function changed() {
    recalc();
    saveDraft();
  }

  // ---- Share link (inputs encoded in the URL hash; nothing leaves the browser) ----
  function toBase64Url(str) {
    let bin = '';
    new TextEncoder().encode(str).forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  }

  function encodeShare() {
    const idx = new Map(state.participants.map((p, i) => [p.id, i]));
    return toBase64Url(JSON.stringify({
      v: 1,
      b: state.bills.map(b => [b.name, b.total, b.excluded, b.absent.filter(id => idx.has(id)).map(id => idx.get(id))]),
      p: state.participants.map(p => [p.name, p.weight, p.fixed]),
      o: idx.get(state.organizerId),
      u: state.unit
    }));
  }

  function decodeShare(s) {
    const d = JSON.parse(fromBase64Url(s));
    if (!d || d.v !== 1 || !Array.isArray(d.p) || !Array.isArray(d.b) || !d.p.length || !d.b.length) return null;
    const weight = w => Math.min(W.max, Math.max(W.min, Math.round(Number(w) * 10) / 10)) || 1;
    return normalizeState({
      participants: d.p.slice(0, 50).map((x, i) => ({ id: i, name: String(x[0]).slice(0, 40), weight: weight(x[1]), fixed: x[2] })),
      bills: d.b.slice(0, 10).map((x, i) => ({ id: i, name: String(x[0]).slice(0, 20), total: x[1], excluded: x[2], absent: Array.isArray(x[3]) ? x[3] : [] })),
      organizerId: Number.isInteger(d.o) ? d.o : 0,
      unit: [1, 10, 100, 500, 1000].includes(d.u) ? d.u : 'auto',
      paid: {}
    });
  }

  // undefined: no share link / null: broken link / object: decoded state
  function readShareLink() {
    const m = location.hash.match(/^#s=([A-Za-z0-9_-]+)$/);
    if (!m) return undefined;
    window.history.replaceState(null, '', location.pathname + location.search);
    try { return decodeShare(m[1]); } catch { return null; }
  }

  // 旅のしおり（tabi-shiori）の「割り勘（多め・少なめ）で開く」から来たか。
  // しおりは同じサイトから #s= 付きで開くので、同一オリジンの参照元のパスで見分ける
  function cameFromShiori() {
    try {
      const ref = new URL(document.referrer);
      return ref.origin === location.origin && ref.pathname.includes('/tabi-shiori/');
    } catch { return false; }
  }

  function noticeLine(before, href, label) {
    const p = document.createElement('span');
    p.className = 'shared-line';
    p.append(before);
    if (href) {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = label;
      p.append(a);
    }
    return p;
  }

  // withNewLink: 共有リンクで来た人向けに「自分の割り勘を新しく始める」を添える
  // fromShiori: 旅のしおりから来たときは「しおりに戻る」を出す
  function showNotice(text, withNewLink, fromShiori) {
    sharedNotice.textContent = text;
    if (withNewLink) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shared-new';
      btn.textContent = '自分の割り勘を新しく始める';
      btn.addEventListener('click', () => {
        if (!confirm('新しい割り勘を始めますか？（表示中の内容は、共有リンクからいつでも開き直せます）')) return;
        state = defaultState();
        applyStateToForm();
        changed();
        sharedNotice.classList.add('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      sharedNotice.append(document.createElement('br'), btn,
        noticeLine('多め・少なめ・幹事0円・2次会の合算ができます。登録なし。'),
        fromShiori
          ? noticeLine('', '../tabi-shiori/', 'しおりに戻る')
          : noticeLine('旅行なら → ', '../tabi-shiori/', '旅のしおりも作れます'));
    }
    sharedNotice.classList.remove('hidden');
  }

  function initialState() {
    const shared = readShareLink();
    if (shared === null) showNotice('共有リンクを読み込めませんでした。');
    if (!shared) return loadDraft();
    const hasDraft = lsGet(LS_DRAFT) !== null;
    if (hasDraft && !confirm('共有された計算内容を読み込みますか？（今の入力は置き換わります）')) return loadDraft();
    const fromShiori = cameFromShiori();
    showNotice(fromShiori ? '旅のしおりから渡されたメンバーと費用を表示しています' : '共有された計算内容を表示しています', true, fromShiori);
    return shared;
  }

  // ---- Init ----
  function init() {
    historyToggle.checked = lsGet(LS_HISTORY_ON) !== '0';
    shareBtn.classList.toggle('hidden', !navigator.share);

    state = initialState();
    saveDraft();
    applyStateToForm();
    renderHistory();
    bindEvents();
    recalc();
  }

  function applyStateToForm() {
    unitRadios.forEach(r => { r.checked = r.value === String(state.unit); });
    updateUnitHint();
    renderParticipants();
    updateOrganizerSelect();
    renderBills();
  }

  // ---- Bills (1次会・2次会…) ----
  const activeBill = () => state.bills.find(b => b.id === state.activeBillId);
  const multi = () => state.bills.length > 1;

  function renderBills() {
    renderBillTabs();
    const b = activeBill();
    totalAmountInput.value = b.total || '';
    excludedAmountInput.value = b.excluded || 0;
    billNameInput.value = b.name;
    billNameRow.classList.toggle('hidden', !multi());
    attendeeBox.classList.toggle('hidden', !multi());
    renderAttendees();
    updateSummaries();
  }

  function renderBillTabs() {
    billTabs.innerHTML = '';
    state.bills.forEach(b => {
      const tab = document.createElement('button');
      tab.className = 'bill-tab' + (b.id === state.activeBillId ? ' active' : '');
      tab.setAttribute('aria-pressed', String(b.id === state.activeBillId));
      const name = document.createElement('span');
      name.textContent = b.name || '会計';
      const amount = document.createElement('small');
      amount.textContent = b.total ? yen(b.total) : '未入力';
      tab.append(name, amount);
      tab.addEventListener('click', () => {
        state.activeBillId = b.id;
        renderBills();
        saveDraft();
      });
      billTabs.appendChild(tab);
    });

    const add = document.createElement('button');
    add.className = 'bill-tab bill-add';
    add.textContent = '＋ 会計を追加';
    add.addEventListener('click', addBill);
    billTabs.appendChild(add);
  }

  function renderAttendees() {
    if (!multi()) return;
    const b = activeBill();
    attendeeList.innerHTML = '';
    state.participants.forEach(p => {
      const here = !b.absent.includes(p.id);
      const chip = document.createElement('button');
      chip.className = 'chip' + (here ? ' active' : '');
      chip.setAttribute('aria-pressed', String(here));
      chip.textContent = (here ? '✓ ' : '') + displayName(p);
      chip.addEventListener('click', () => {
        b.absent = here ? b.absent.concat(p.id) : b.absent.filter(id => id !== p.id);
        renderAttendees();
        changed();
      });
      attendeeList.appendChild(chip);
    });
  }

  function addBill() {
    const b = newBill(state.nextBillId++, (state.bills.length + 1) + '次会', 0);
    state.bills.push(b);
    state.activeBillId = b.id;
    renderBills();
    changed();
    totalAmountInput.focus();
  }

  function removeBill() {
    const b = activeBill();
    if (!multi() || !confirm('「' + b.name + '」を削除しますか？')) return;
    state.bills = state.bills.filter(x => x.id !== b.id);
    state.activeBillId = state.bills[0].id;
    renderBills();
    changed();
  }

  // ---- Participants ----
  function nextName() {
    const used = new Set(state.participants.map(p => p.name));
    for (const L of LETTERS) if (!used.has(L + 'さん')) return L + 'さん';
    return '参加者' + (state.participants.length + 1);
  }

  function addParticipant() {
    state.participants.push(person(state.nextId++, nextName()));
    renderParticipants();
    updateOrganizerSelect();
    renderAttendees();
    changed();
  }

  function removeParticipant(id) {
    if (state.participants.length <= 1) return;
    state.participants = state.participants.filter(p => p.id !== id);
    state.bills.forEach(b => { b.absent = b.absent.filter(x => x !== id); });
    delete state.paid[id];
    renderParticipants();
    updateOrganizerSelect();
    renderAttendees();
    changed();
  }

  const displayName = p => p.name.trim() || '(名前なし)';

  function renderParticipants() {
    participantsList.innerHTML = '';
    countLabel.textContent = state.participants.length + '人';
    removeLastBtn.disabled = state.participants.length <= 1;

    const datalist = document.createElement('datalist');
    datalist.id = 'savedNames';
    lsJson(LS_NAMES, []).forEach(n => {
      const opt = document.createElement('option');
      opt.value = n;
      datalist.appendChild(opt);
    });
    participantsList.appendChild(datalist);

    state.participants.forEach((p, i) => participantsList.appendChild(participantRow(p, i)));
  }

  function participantRow(p, i) {
    const label = p.name || (i + 1) + '人目';
    const row = document.createElement('div');
    row.className = 'participant-row';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'participant-name';
    nameInput.placeholder = '名前';
    nameInput.value = p.name;
    nameInput.setAttribute('list', 'savedNames');
    nameInput.setAttribute('aria-label', (i + 1) + '人目の名前');
    nameInput.addEventListener('input', () => {
      p.name = nameInput.value;
      updateOrganizerSelect();
      renderAttendees();
    });
    nameInput.addEventListener('blur', () => saveName(p.name));

    const isFixed = p.fixed !== null;
    const fixedBtn = document.createElement('button');
    fixedBtn.className = 'chip' + (isFixed ? ' active' : '');
    fixedBtn.textContent = '固定';
    fixedBtn.setAttribute('aria-pressed', String(isFixed));
    fixedBtn.setAttribute('aria-label', label + 'の金額を固定');
    fixedBtn.addEventListener('click', () => {
      p.fixed = p.fixed === null ? 0 : null;
      renderParticipants();
      changed();
      const input = $('fixed-' + p.id);
      if (input) input.focus();
    });

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-remove';
    removeBtn.textContent = '✕';
    removeBtn.setAttribute('aria-label', label + 'を消す');
    removeBtn.addEventListener('click', () => removeParticipant(p.id));

    row.append(nameInput, fixedBtn, removeBtn);
    if (isFixed) row.appendChild(fixedGroup(p));
    else row.append(...weightControls(p));
    return row;
  }

  function fixedGroup(p) {
    const group = document.createElement('div');
    group.className = 'amount-input-group sub fixed-group';

    const lbl = document.createElement('label');
    lbl.htmlFor = 'fixed-' + p.id;
    lbl.textContent = '固定額';

    const input = document.createElement('input');
    input.type = 'number';
    input.id = 'fixed-' + p.id;
    input.inputMode = 'numeric';
    input.min = '0';
    input.step = '100';
    input.value = p.fixed;
    input.addEventListener('input', () => { p.fixed = toInt(input.value); });

    const cur = document.createElement('span');
    cur.className = 'currency';
    cur.textContent = '円';

    group.append(lbl, input, cur);
    return group;
  }

  function weightControls(p) {
    const weightGroup = document.createElement('div');
    weightGroup.className = 'participant-weight-group';

    const sliderId = 'weight-' + p.id;
    const weightLabel = document.createElement('label');
    weightLabel.textContent = '係数';
    weightLabel.htmlFor = sliderId;

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = sliderId;
    slider.className = 'weight-slider';
    slider.min = String(W.min);
    slider.max = W.max.toFixed(1);
    slider.step = String(W.step);
    slider.value = p.weight;

    const weightValue = document.createElement('span');
    weightValue.className = 'weight-value';

    const presetRow = document.createElement('div');
    presetRow.className = 'preset-row';

    const sync = () => {
      weightValue.textContent = p.weight.toFixed(1);
      presetRow.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', Number(c.dataset.w) === p.weight));
    };

    PRESETS.forEach(([name, w]) => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.dataset.w = w;
      chip.textContent = name + ' ' + w.toFixed(1);
      chip.addEventListener('click', () => {
        p.weight = w;
        slider.value = w;
        sync();
        changed();
      });
      presetRow.appendChild(chip);
    });

    slider.addEventListener('input', () => {
      p.weight = parseFloat(slider.value);
      sync();
    });

    sync();
    weightGroup.append(weightLabel, slider, weightValue);
    return [weightGroup, presetRow];
  }

  function updateOrganizerSelect() {
    if (!state.participants.some(p => p.id === state.organizerId)) {
      state.organizerId = state.participants[0].id;
    }
    organizerSelect.innerHTML = '';
    state.participants.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = displayName(p);
      organizerSelect.appendChild(opt);
    });
    organizerSelect.value = String(state.organizerId);
  }

  function saveName(name) {
    const trimmed = (name || '').trim();
    if (!trimmed) return;
    const names = lsJson(LS_NAMES, []);
    if (names.includes(trimmed)) return;
    names.push(trimmed);
    if (names.length > 50) names.shift();
    lsSet(LS_NAMES, JSON.stringify(names));
  }

  // ---- Unit ----
  function updateUnitHint() {
    unitHint.textContent = state.unit === 'auto'
      ? '1人あたりの金額に合わせて自動で選びます（約3,000円なら100円単位）'
      : state.unit.toLocaleString() + '円単位で集金します';
  }

  // ---- Calculation (runs on every change) ----
  function toInt(value) {
    const n = parseInt(value, 10);
    return Number.isNaN(n) ? 0 : n;
  }

  function recalc() {
    const res = EasySplit.computeMulti({
      bills: state.bills.map(b => ({
        id: b.id,
        name: b.name.trim() || '会計',
        total: b.total,
        excluded: b.excluded,
        attendees: state.participants.filter(p => !b.absent.includes(p.id)).map(p => p.id)
      })),
      people: state.participants.map(p => ({ id: p.id, name: displayName(p), weight: p.weight, fixed: p.fixed })),
      organizerId: state.organizerId,
      unit: state.unit
    });

    formError.classList.toggle('hidden', !res.error);
    resultBody.classList.toggle('hidden', !!res.error);
    if (res.error) {
      formError.textContent = res.error;
      lastResult = null;
      updateBar();
      updateSummaries();
      return;
    }

    lastResult = Object.assign({
      total: res.bills.reduce((s, b) => s + b.total, 0),
      excluded: res.bills.reduce((s, b) => s + b.excluded, 0)
    }, res);
    renderResults(lastResult);
    updateBar();
    updateSummaries();
    window.yzUsed?.();
  }

  const yen = n => n.toLocaleString() + '円';
  const unitLabel = unit => (unit === 1 ? '1円単位' : yen(unit) + '単位');

  function absorberText(r) {
    const a = r.results.find(x => x.id === r.absorberId);
    return a.isOrganizer ? '幹事' : a.name;
  }

  // 結果: 1 人に 1 行。名前（集金済みの切り替え）と、払う額の棒・額。行と棒の印は人ごとに使い回す（引いている印を作り直さない）
  function renderResults(r) {
    const bars = new Map(Bars.barRows(r).map(b => [b.id, b]));
    const old = new Map([...resultList.children].map(el => [Number(el.dataset.id), el]));

    r.results.forEach((x, i) => {
      const item = old.get(x.id) || resultRow(x.id);
      old.delete(x.id);
      fillResultRow(item, x, bars.get(x.id), r);
      if (resultList.children[i] !== item) resultList.insertBefore(item, resultList.children[i] || null);
    });
    old.forEach(el => el.remove());

    if (r.absorberId === null) {
      resultNote.textContent = '全員の金額が固定されています。';
    } else {
      resultNote.textContent = unitLabel(r.unit) + 'で計算しました。' +
        (r.remainder > 0 ? '端数 ' + yen(r.remainder) + ' は ' + absorberText(r) + ' が負担します。' : '');
    }

    const sum = r.results.reduce((s, x) => s + x.amount, 0);
    resultTotal.textContent = '合計: ' + sum.toLocaleString() + ' 円' +
      (r.excluded > 0 ? ' (対象外: ' + r.excluded.toLocaleString() + ' 円)' : '') +
      ' / 総額: ' + r.total.toLocaleString() + ' 円';

    renderCollectSummary(r);
  }

  function resultRow(id) {
    const item = document.createElement('div');
    item.className = 'result-item';
    item.dataset.id = id;

    const head = document.createElement('div');
    head.className = 'result-head';

    const bar = document.createElement('div');
    bar.className = 'result-bar';
    const fill = document.createElement('span');
    fill.className = 'bar-fill';
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'bar-handle';
    handle.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight');
    handle.addEventListener('keydown', handleKey);
    handle.addEventListener('pointerdown', handleDown);
    handle.addEventListener('pointermove', handleMove);
    handle.addEventListener('pointerup', handleUp);
    handle.addEventListener('pointercancel', handleUp);
    bar.append(fill, handle);

    const amount = document.createElement('span');
    amount.className = 'result-amount';

    item.append(head, bar, amount);
    return item;
  }

  function fillResultRow(item, x, b, r) {
    // The organizer collects the money, so only the others get a check mark.
    const collectable = !x.isOrganizer;
    const paid = collectable && !!state.paid[x.id];
    item.classList.toggle('paid', paid);

    const toggle = document.createElement(collectable ? 'button' : 'div');
    toggle.className = 'result-toggle';

    const check = document.createElement('span');
    check.className = 'check' + (collectable ? '' : ' none');
    check.textContent = paid ? '✓' : '';

    const name = document.createElement('span');
    name.className = 'result-name';
    name.textContent = x.name;
    if (x.isOrganizer) name.appendChild(badge('幹事'));
    if (x.isFixed) name.appendChild(badge('固定', 'badge-muted'));
    if (r.bills.length > 1) {
      const sub = document.createElement('small');
      sub.className = 'result-sub';
      sub.textContent = attendedLabel(r, x);
      name.appendChild(sub);
    }
    toggle.append(check, name);

    if (collectable) {
      toggle.type = 'button';
      toggle.setAttribute('aria-pressed', String(paid));
      toggle.setAttribute('aria-label', x.name + ' ' + yen(x.amount) + (paid ? ' 集金済み' : ' 未集金'));
      toggle.addEventListener('click', () => {
        if (state.paid[x.id]) delete state.paid[x.id];
        else state.paid[x.id] = true;
        saveDraft();
        renderResults(lastResult);
      });
    }
    item.querySelector('.result-head').replaceChildren(toggle);

    const p = state.participants.find(q => q.id === x.id);
    item.querySelector('.bar-fill').style.width = b.pct + '%';
    const handle = item.querySelector('.bar-handle');
    handle.hidden = !b.movable || !p;
    handle.style.left = b.pct + '%';
    if (p) handle.setAttribute('aria-label', x.name + 'の係数 ' + p.weight.toFixed(1));
    item.querySelector('.result-amount').textContent = x.amount.toLocaleString() + ' 円';
  }

  // ---- 棒の右端の印（Q-454）: 引く・← → で、その人の係数を欄の step 1 つずつ変える ----
  // 係数の欄（range）に値を入れて input を送る。欄の側の処理（係数の表示・計算・保存）をそのまま通す
  function setWeight(id, w) {
    const p = state.participants.find(q => q.id === id);
    const slider = $('weight-' + id);
    if (!p || p.fixed !== null || !slider || p.weight === w) return;
    slider.value = String(w);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const handleId = el => Number(el.closest('.result-item').dataset.id);
  const weightOf = id => (state.participants.find(q => q.id === id) || {}).weight;

  function handleKey(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const id = handleId(this);
    setWeight(id, Bars.stepWeight(weightOf(id), e.key === 'ArrowRight' ? 1 : -1));
  }

  let drag = null;
  function handleDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.focus();
    this.setPointerCapture(e.pointerId);
    const id = handleId(this);
    drag = { id, pointer: e.pointerId, x0: e.clientX, w0: weightOf(id), width: this.parentNode.getBoundingClientRect().width };
  }
  function handleMove(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    setWeight(drag.id, Bars.stepWeight(drag.w0, Bars.stepsFromDrag(e.clientX - drag.x0, drag.width)));
  }
  function handleUp(e) {
    if (drag && e.pointerId === drag.pointer) drag = null;
  }

  function attendedLabel(r, x) {
    const names = r.bills.filter(b => x.bills.includes(b.id)).map(b => b.name);
    return names.length ? names.join('・') : '不参加';
  }

  function badge(text, extra) {
    const b = document.createElement('span');
    b.className = 'badge' + (extra ? ' ' + extra : '');
    b.textContent = text;
    return b;
  }

  function renderCollectSummary(r) {
    const payers = r.results.filter(x => !x.isOrganizer);
    const paidCount = payers.filter(x => state.paid[x.id]).length;
    const unpaid = payers.filter(x => !state.paid[x.id]).reduce((s, x) => s + x.amount, 0);

    collectSummary.classList.toggle('done', payers.length > 0 && paidCount === payers.length);
    if (payers.length === 0) collectSummary.textContent = '';
    else if (paidCount === payers.length) collectSummary.textContent = '✅ 全員の集金が完了しました';
    else if (paidCount === 0) collectSummary.textContent = '名前をタップすると集金済みにできます（未集金 ' + yen(unpaid) + '）';
    else collectSummary.textContent = '集金済み ' + paidCount + '/' + payers.length + '人 ・ 未集金 ' + yen(unpaid);
  }

  // ---- Share / Copy / LINE ----
  function appUrl() {
    return /^https?:$/.test(location.protocol) ? location.origin + location.pathname : APP_URL;
  }

  function buildShareText(r) {
    const sum = r.results.reduce((s, x) => s + x.amount, 0);
    const lines = ['【割り勘清算】', ''];
    if (r.bills.length > 1) {
      r.bills.forEach(b => {
        const who = b.attendees.length === r.results.length
          ? '全員'
          : r.results.filter(x => b.attendees.includes(x.id)).map(x => x.name).join('・');
        lines.push('■ ' + b.name + ' ' + yen(b.total) + '（' + who + '）');
      });
      lines.push('');
    }
    r.results.forEach(x => {
      lines.push(x.name + (x.isOrganizer ? '（幹事）' : '') + '：' + yen(x.amount));
    });
    lines.push('', '─'.repeat(16), '合計：' + yen(sum));
    if (r.excluded > 0) {
      lines.push('対象外：' + yen(r.excluded));
      lines.push('総額：' + yen(r.total));
    }
    if (r.absorberId !== null) {
      lines.push('', '※' + unitLabel(r.unit) + 'で計算' + (r.remainder > 0 ? '（端数は' + absorberText(r) + 'が調整）' : ''));
    }
    lines.push('', '▼ タップで同じ計算を開けます（easy-split）', appUrl() + '#s=' + encodeShare());
    return lines.join('\n');
  }

  // Sending or copying marks the result as final, so it is recorded in history.
  function withShareText(fn) {
    return () => {
      if (!lastResult) return;
      saveHistory(lastResult);
      fn(buildShareText(lastResult));
    };
  }

  function sendLine(text) {
    window.open('https://line.me/R/share?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }

  function shareNative(text) {
    navigator.share({ title: '割り勘清算', text }).catch(() => {});
  }

  function flashCopyLabel(label) {
    copyBtn.textContent = label;
    setTimeout(() => { copyBtn.textContent = COPY_LABEL; }, 2500);
  }

  function copyText(text) {
    const fallback = () => flashCopyLabel(execCopy(text) ? '✅ コピーしました' : '❌ コピーできませんでした');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(() => flashCopyLabel('✅ コピーしました'), fallback);
    } else {
      fallback();
    }
  }

  function execCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:none;outline:none;background:transparent;font-size:16px;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  // ---- History ----
  function snapshotInput() {
    return {
      bills: state.bills.map(b => Object.assign({}, b, { absent: b.absent.slice() })),
      participants: state.participants.map(p => Object.assign({}, p)),
      organizerId: state.organizerId,
      unit: state.unit
    };
  }

  function saveHistory(r) {
    if (!historyToggle.checked) return;
    const history = lsJson(LS_HISTORY, []);
    const input = snapshotInput();
    if (history[0] && JSON.stringify(history[0].input) === JSON.stringify(input)) return;
    history.unshift({
      date: new Date().toLocaleString('ja-JP'),
      totalAmount: r.total,
      excludedAmount: r.excluded,
      results: r.results.map(x => ({ name: x.name, amount: x.amount })),
      input
    });
    lsSet(LS_HISTORY, JSON.stringify(history.slice(0, 5)));
    renderHistory();
  }

  function restoreHistory(entry) {
    if (!confirm('この内容を入力に復元しますか？（今の入力は置き換わります）')) return;
    state = normalizeState(Object.assign({}, entry.input, { paid: {} }));
    applyStateToForm();
    changed();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderHistory() {
    const history = lsJson(LS_HISTORY, []);
    historyList.innerHTML = '';
    clearHistoryBtn.classList.toggle('hidden', history.length === 0);

    history.forEach(entry => {
      const item = document.createElement('div');
      item.className = 'history-item';

      const date = document.createElement('div');
      date.className = 'history-date';
      date.textContent = entry.date + ' — 合計: ' + (entry.totalAmount || 0).toLocaleString() + '円';
      item.appendChild(date);

      (entry.results || []).forEach(x => {
        const row = document.createElement('div');
        row.className = 'history-detail';
        const n = document.createElement('span');
        n.textContent = x.name;
        const a = document.createElement('span');
        a.textContent = (x.amount || 0).toLocaleString() + '円';
        row.append(n, a);
        item.appendChild(row);
      });

      if (entry.input && Array.isArray(entry.input.participants)) {
        const restore = document.createElement('button');
        restore.className = 'btn btn-restore';
        restore.textContent = '↩ この内容を復元';
        restore.addEventListener('click', () => restoreHistory(entry));
        item.appendChild(restore);
      }

      historyList.appendChild(item);
    });
    if (state) updateSummaries();
  }

  // ---- Events ----
  function bindEvents() {
    totalAmountInput.addEventListener('input', () => {
      activeBill().total = toInt(totalAmountInput.value);
      renderBillTabs();
    });
    excludedAmountInput.addEventListener('input', () => { activeBill().excluded = toInt(excludedAmountInput.value); });
    billNameInput.addEventListener('input', () => {
      activeBill().name = billNameInput.value;
      renderBillTabs();
    });
    removeBillBtn.addEventListener('click', removeBill);
    organizerSelect.addEventListener('change', () => { state.organizerId = Number(organizerSelect.value); });

    unitRadios.forEach(radio => {
      radio.addEventListener('change', () => {
        state.unit = radio.value === 'auto' ? 'auto' : Number(radio.value);
        updateUnitHint();
      });
    });

    // Element-level listeners above update state first; this recalculates and persists.
    const inputs = document.querySelectorAll('#totalAmount, #excludedAmount, #billName, #participantsList, #organizerSelect, input[name="unit"]');
    inputs.forEach(el => {
      el.addEventListener('input', changed);
      el.addEventListener('change', changed);
    });

    addParticipantBtn.addEventListener('click', addParticipant);
    addParticipantBottomBtn.addEventListener('click', addParticipant);
    removeLastBtn.addEventListener('click', () => {
      removeParticipant(state.participants[state.participants.length - 1].id);
    });

    lineBtn.addEventListener('click', withShareText(sendLine));
    shareBtn.addEventListener('click', withShareText(shareNative));
    copyBtn.addEventListener('click', withShareText(copyText));

    resetBtn.addEventListener('click', () => {
      if (!confirm('入力内容をリセットしますか？')) return;
      state = defaultState();
      applyStateToForm();
      changed();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    historyToggle.addEventListener('change', () => {
      lsSet(LS_HISTORY_ON, historyToggle.checked ? '1' : '0');
      if (!historyToggle.checked) {
        lsRemove(LS_HISTORY);
        renderHistory();
      }
      updateSummaries();
    });

    clearHistoryBtn.addEventListener('click', () => {
      if (!confirm('履歴をすべて削除しますか？ 元に戻せません。')) return;
      lsRemove(LS_HISTORY);
      renderHistory();
    });

    // ---- Backup file (README「ツールを追加するとき」20。決定 D31) ----
    // 中身はこの端末の中で作り、どこにも送信しない。機種変更のときはファイルを移して読み込む
    backupExportBtn.addEventListener('click', () => {
      const data = {
        draft: state,
        names: lsJson(LS_NAMES, []),
        history: lsJson(LS_HISTORY, []),
        historyOn: historyToggle.checked
      };
      const blob = new Blob([JSON.stringify(EasySplit.buildBackup(TOOL, data), null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = EasySplit.backupFileName(TOOL);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      backupMsg.textContent = 'ファイルに書き出しました。機種変更のときは、このファイルを新しい端末に移して「ファイルから読み込む」を押してください。';
    });
    backupImportBtn.addEventListener('click', () => backupFile.click());
    backupFile.addEventListener('change', () => {
      const file = backupFile.files && backupFile.files[0];
      backupFile.value = '';
      if (!file) return;
      if (file.size > 1024 * 1024) { backupMsg.textContent = 'ファイルが大きすぎます。このツールで書き出したファイルを選んでください。'; return; }
      file.text().then(text => {
        const r = EasySplit.parseBackup(text, TOOL, ['draft']);
        if (!r.ok) { backupMsg.textContent = r.error; return; }
        const d = r.data.draft;
        let next;
        try {
          // loadDraft と同じ条件で確かめてから normalizeState でそろえる
          if (!d || !Array.isArray(d.participants) || d.participants.length === 0 ||
              !d.participants.every(p => p && Number.isInteger(p.id))) throw new Error('no participants');
          next = normalizeState(d);
        } catch {
          backupMsg.textContent = 'ファイルの中身が正しくないため読み込めません。このツールの「ファイルに書き出す」で保存したファイルを選んでください。';
          return;
        }
        if (!confirm('ファイルの内容で、今の入力・履歴・名前の候補・設定を置き換えます。よろしいですか？')) return;
        state = next;
        lsSet(LS_NAMES, JSON.stringify(EasySplit.normalizeNames(r.data.names)));
        historyToggle.checked = r.data.historyOn !== false;
        lsSet(LS_HISTORY_ON, historyToggle.checked ? '1' : '0');
        const history = historyToggle.checked ? EasySplit.normalizeHistory(r.data.history) : [];
        if (history.length) lsSet(LS_HISTORY, JSON.stringify(history)); else lsRemove(LS_HISTORY);
        applyStateToForm();
        changed();
        renderHistory();
        backupMsg.textContent = 'ファイルから読み込みました。';
      }, () => { backupMsg.textContent = 'ファイルを読み取れませんでした。'; });
    });

    // A share link opened in a tab that already shows the app only changes the hash.
    window.addEventListener('hashchange', () => {
      if (/^#s=/.test(location.hash)) location.reload();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
