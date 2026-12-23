const WD_LABELS = { 1: '월', 2: '화', 3: '수', 4: '목', 5: '금', 6: '토', 7: '일' };
const TPL_VARS = [
  ['{name}', '회원명'], ['{studio}', '스튜디오'], ['{end_date}', '만료일'],
  ['{remain}', '잔여'], ['{status_label}', '상태'], ['{bank_info}', '계좌'],
  ['{studio_guide}', '위치·주차'], ['{target_date}', '날짜'], ['{start_time}', '시간'],
  ['{class_title}', '수업명'], ['{reason}', '사유'], ['{link}', '링크'], ['{pass_link}', '내 수강권 링크'], ['{price}', '체험비'],
];
const RENEWAL_REJECT_CUSTOM = '직접 입력';
const RENEWAL_REJECT_REASONS = ['입금이 확인되지 않았어요', '금액이 맞지 않아요', '수강권을 다시 골라 주세요', RENEWAL_REJECT_CUSTOM];
const PAY_LABELS = { TRANSFER: '계좌이체', CARD: '카드', CASH: '현금' };
const CHECK_LABELS = { NORMAL: '정상', EXPIRING: '만료 임박', OVERDUE_VISIT: '만료·초과', MAKEUP_APPROVED: '보강 인정' };
const TRIAL_DECISION_TPL = { CONFIRMED: 'TRIAL_ACCEPT', REJECTED: 'TRIAL_REJECT', NO_SHOW: 'TRIAL_NOSHOW', ATTENDED: 'TRIAL_CONVERT' };
const TRIAL_DECISION_LABEL = { CONFIRMED: '체험 확정', REJECTED: '체험 거절', NO_SHOW: '체험 노쇼 처리', ATTENDED: '체험 출석 처리' };
const ADMIN_TABS = ['care', 'schedule', 'members', 'message', 'history', 'settings'];
const LAST_STUDIO_KEY = 'goyo_last_studio';
const RECENT_STUDIOS_KEY = 'goyo_recent_studios';
const DEMO_STUDIO_CODE = 'goyo-jeju';

function storeGet(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
}

function storeSet(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

const studioKey = (base, code = state.studioCode) => `${base}:${code}`;

function recentStudios() {
  const list = storeGet(RECENT_STUDIOS_KEY);
  return Array.isArray(list) ? list.filter(r => r?.code) : [];
}

function loadStoredTrial() {
  const saved = storeGet(studioKey('goyo_trial'));
  if (saved?.booking?.id && saved.payment_guide && saved.phone) return saved;
  storeSet(studioKey('goyo_trial'), null);
  return null;
}

function loadStoredRegister() {
  const saved = storeGet(studioKey('goyo_register'));
  if (saved?.member_id) return saved;
  storeSet(studioKey('goyo_register'), null);
  return null;
}

const urlParams = new URLSearchParams(location.search);
const initialMode = urlParams.get('mode');
const initialTab = urlParams.get('tab');

// toISOString()은 UTC라 매달 1일 00~09시(한국 시각)에 지난달이 나온다
function localMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const state = {
  mode: ['qr', 'trial', 'register', 'about', 'pass', 'admin'].includes(initialMode) ? initialMode : 'qr',
  adminTab: ADMIN_TABS.includes(initialTab) ? initialTab : 'care',
  studio: null,
  studioCode: '',
  isInstructor: false,
  view: null,
  homeQuery: '',
  homeResults: null,
  dashboard: null,
  about: null,
  pin: '',
  debugTime: '',
  needClassSel: null,
  trialCheckin: null,
  lastCheckin: null,
  showChangeClass: false,
  showRenewalGuide: false,
  products: [],
  passMember: null,
  passCandidates: null,
  checkinCandidates: null,
  renewalProductId: null,
  renewalPayMethod: 'TRANSFER',
  lastApprovalBanner: null,
  roster: null,
  rosterBack: 0,
  rosterOpen: new Set(),
  // trial mode
  trialSlots: [],
  trialDate: null,
  selectedTrialSlot: null,
  trialSymptoms: new Set(),
  trialResult: null,
  // register mode
  regProductId: null,
  regSymptoms: new Set(),
  regSubmitted: null,
  // care
  toneByKey: {},
  rejectTrialId: null,
  rejectReason: '정원 마감',
  rejectRenewalId: null,
  renewalRejectReason: RENEWAL_REJECT_REASONS[0],
  renewalRefund: false,
  // schedule tab
  scheduleMonth: localMonth(),
  scheduleSessions: [],
  // members tab
  memberQuery: '',
  memberFilter: 'ALL',
  msgTplId: null,
  msgBody: '',
  msgQuery: '',
  msgFilter: 'ALL',
  msgSelected: new Set(),
  msgSent: new Set(),
  // history tab
  historyMonth: localMonth(),
  paySummaryOpen: false,
  historyFilter: 'ALL',
  historyKind: 'attendance',
  historyQuery: '',
  // templates
  tplToneFilter: 'soft',
  editingTplId: null,
  // modal
  modal: null,
  flow: null,
};

const jsArg = v => esc(JSON.stringify(v));

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function fmtPhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('82') && d[2] === '1') d = `0${d.slice(2)}`;
  d = d.slice(0, 11);
  if (d.startsWith('02')) return d.length < 3 ? d : d.length < 9 ? `02-${d.slice(2)}` : `02-${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
  if (d.length <= 3) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

function reformatInput(el, event, format) {
  if (event?.isComposing) return;
  const digitsBefore = el.value.slice(0, el.selectionStart).replace(/\D/g, '').length;
  const next = format(el.value);
  if (next === el.value) return;
  el.value = next;
  let pos = 0;
  for (let seen = 0; pos < next.length && seen < digitsBefore;) if (/\d/.test(next[pos++])) seen++;
  el.setSelectionRange(pos, pos);
}
const phoneInput = (el, event) => reformatInput(el, event, fmtPhone);
const digitsInput = (el, event) => reformatInput(el, event, v => v.replace(/\D/g, ''));

function showError(id, msg, above = false, anchorId = id) {
  clearError(id);
  const el = document.getElementById(anchorId);
  if (!el) { toast(msg); return; }
  el.insertAdjacentHTML(above ? 'beforebegin' : 'afterend', `<div class="field-error${above ? ' form' : ''}" data-for="${id}">${esc(msg)}</div>`);
}
const clearError = id => document.querySelector(`.field-error[data-for="${id}"]`)?.remove();
const clearAllErrors = () => document.querySelectorAll('.field-error').forEach(e => e.remove());
const failForm = (e, buttonId) => (e.status === 400 ? showError(buttonId, e.message, true) : toast(e.message));
document.addEventListener('input', e => {
  if (e.target.id) clearError(e.target.id);
  document.querySelectorAll('.field-error.form').forEach(x => x.remove());
});

function isMobile(v) {
  if (!/^[0-9 ()+.-]*$/.test(String(v || ''))) return false;
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('82') && d[2] === '1') d = `0${d.slice(2)}`;
  return /^01\d{8,9}$/.test(d);
}

function isPhone(v) {
  if (!/^[0-9 ()+.-]*$/.test(String(v || ''))) return false;
  const d = String(v || '').replace(/\D/g, '').replace(/^82/, '0');
  return /^0\d{8,10}$/.test(d);
}

function won(n) {
  return Number(n || 0).toLocaleString('ko-KR') + '원';
}

function oneOffText(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getMonth() + 1}/${d.getDate()}(${WD_LABELS[d.getDay() || 7]}) 하루만`;
}

function wdText(csv) {
  const arr = String(csv || '').split(',').map(x => Number(x.trim())).filter(Boolean).sort((a,b) => a - b);
  if (arr.join(',') === '1,2,3,4,5,6') return '매일(월~토)';
  if (arr.join(',') === '1,2,3,4,5') return '평일(월~금)';
  return arr.map(n => WD_LABELS[n] || '').join('·');
}

function toast(msg) {
  if (!msg) return;
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

async function api(path, opts = {}) {
  const headers = opts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' };
  if (state.studioCode) headers['X-Studio-Code'] = state.studioCode;
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.code === 'AUTH_REQUIRED') {
      if (state.view !== 'login') {
        state.dashboard = null;
        state.isInstructor = false;
        state.view = 'login';
        state.modal = null;
        renderModal();
        render();
        toast(data.error);
      }
      const err = new Error('');
      err.authRequired = true;
      throw err;
    }
    const err = new Error(data.error || '요청 실패');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

function setBrand() {
  document.getElementById('studioBrand').textContent = state.studio ? `${state.studio.name} ▾` : '고요 스튜디오';
}

function shiftIso(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function loadRoster() {
  state.roster = await api(`/api/attendance/roster?date=${shiftIso(state.dashboard.today, -state.rosterBack)}`);
}

async function loadDashboard() {
  state.dashboard = await api('/api/dashboard');
  await loadRoster().catch(() => { state.roster = null; });
  // state.studio는 수강생 화면도 읽으므로 서버 public_studio와 같은 항목·조건만 담는다
  const s = state.dashboard.studio;
  const verified = s.status === 'VERIFIED';
  state.studio = {
    code: s.code, name: s.name, instructor_name: s.instructor_name, categories: s.categories, verified,
    bank_info: verified ? s.bank_info : '', bank_name: verified ? s.bank_name : '',
    bank_account: verified ? s.bank_account : '', bank_holder: verified ? s.bank_holder : '',
    toss_link_enabled: !!s.toss_link_enabled, kakaopay_url: verified ? s.kakaopay_url : '',
    renewal_guide: s.renewal_guide, hold_guide: s.hold_guide, is_demo: s.is_demo,
    ...(s.phone_public && s.phone ? { phone: s.phone } : {}),
  };
  setBrand();
}

async function loadAbout() {
  state.about = await api('/api/public/about');
}

async function loadTrialSlots() {
  const data = await api('/api/trials/slots');
  state.trialSlots = data.slots;
  const sel = state.selectedTrialSlot;
  if (sel) state.selectedTrialSlot = data.slots.find(x => x.class_id === sel.class_id && x.target_date === sel.target_date && x.remaining > 0) || null;
}

async function loadSchedule() {
  const data = await api(`/api/schedule?month=${state.scheduleMonth}`);
  state.scheduleSessions = data.sessions;
}

function getTpl(code, tone = 'soft') {
  const list = state.dashboard?.templates || [];
  const found = list.find(t => t.code === code && t.tone === tone) || list.find(t => t.code === code);
  if (found) return found.body;
  const s = state.dashboard?.studio || {};
  return tone === 'plain' ? (s.msg_plain || '') : (s.msg_soft || '');
}

function fillTpl(body, vars = {}) {
  const s = state.dashboard?.studio || {};
  const merged = {
    studio: s.name || '',
    bank_info: s.bank_info || '',
    studio_guide: s.studio_guide || '',
    link: getLink('register'),
    pass_link: getLink('pass'),
    ...vars,
  };
  return body.replace(/\{([a-z_]+)\}/g, (token, k) => (Object.prototype.hasOwnProperty.call(merged, k) ? String(merged[k] ?? '-') : token));
}

function renderTpl(code, tone, vars = {}) {
  return fillTpl(getTpl(code, tone), vars);
}

function getLink(mode) {
  return `${location.origin}/?mode=${mode}&studio=${encodeURIComponent(state.studio.code)}`;
}

function buildTossUrl(amount) {
  const s = state.studio;
  if (!s || !s.toss_link_enabled) return '';
  const bank = (s.bank_name || '').trim();
  const acc = String(s.bank_account || '').replace(/\D/g, '');
  if (!bank || !acc) return '';
  let url = `supertoss://send?bank=${encodeURIComponent(bank)}&accountNo=${acc}`;
  if (Number(amount) > 0) url += `&amount=${Number(amount)}`;
  return url;
}

async function sendText(channel, phone, msg, memberId = null, reason = 'GUIDE') {
  let done = true;
  try {
    if (memberId) {
      await api('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ member_id: memberId, channel, reason }),
      });
    }
    if (channel === 'SMS') {
      const digits = String(phone || '').replace(/\D/g, '');
      location.href = `sms:${digits}?body=${encodeURIComponent(msg)}`;
    } else if (channel === 'SHARE' && navigator.share) {
      try { await navigator.share({ text: msg }); } catch (_) { done = false; }
    } else {
      await navigator.clipboard?.writeText(msg);
      toast('문구가 복사됐어요. 카톡/문자에 붙여넣어 주세요.');
    }
    if (memberId) { await loadDashboard(); render(); }
    return done;
  } catch (e) {
    toast(e.message);
  }
}

async function copyText(text, label = '복사됐어요.') {
  try {
    await navigator.clipboard?.writeText(text);
    toast(label);
  } catch (_) {
    toast('복사 권한을 확인해 주세요.');
  }
}

function syncUrl() {
  const params = new URLSearchParams(location.search);
  if (state.studioCode) {
    params.set('mode', state.mode);
    params.set('studio', state.studioCode);
  } else {
    params.delete('mode');
    params.delete('studio');
  }
  if (state.studioCode && state.mode === 'admin') params.set('tab', state.adminTab);
  else params.delete('tab');
  history.replaceState(null, '', `?${params}`);
}

function showHome(forgetLast = true) {
  Object.assign(state, { studio: null, studioCode: '', isInstructor: false, dashboard: null, view: 'home', homeQuery: '', homeResults: null, modal: null, flow: null, roster: null, rosterBack: 0, rosterOpen: new Set() });
  if (forgetLast) storeSet(LAST_STUDIO_KEY, null);
  setBrand();
  renderModal();
  syncUrl();
  render();
}

async function enterStudio(code, mode, studio = null) {
  code = String(code).trim().toLowerCase();
  state.studioCode = code;
  let products;
  try {
    state.studio = studio || await api('/api/public/studio');
    products = await api('/api/public/products');
  } catch (e) {
    if (state.studioCode !== code) return false;
    toast(e.message);
    showHome(e.status === 404);
    return false;
  }
  const instructor = studio ? true : await api('/api/auth/me').then(me => me.authenticated, () => false);
  if (state.studioCode !== code) return false;
  state.trialSymptoms.clear();
  state.regSymptoms.clear();
  Object.assign(state, {
    products, renewalProductId: null, regProductId: null,
    view: null, isInstructor: instructor, dashboard: null, roster: null, rosterBack: 0, rosterOpen: new Set(), about: null, pin: '', debugTime: '', needClassSel: null, trialCheckin: null, lastCheckin: null,
    showChangeClass: false, showRenewalGuide: false, lastApprovalBanner: null, trialSlots: [],
    trialDate: null, selectedTrialSlot: null, regSubmitted: loadStoredRegister(), msgTplId: null, msgBody: '', memberFilter: 'ALL', msgQuery: '', msgFilter: 'ALL', msgSelected: new Set(), msgSent: new Set(), modal: null, flow: null, trialResult: loadStoredTrial(),
  });
  storeSet(LAST_STUDIO_KEY, code);
  storeSet(RECENT_STUDIOS_KEY, [{ code, name: state.studio.name }, ...recentStudios().filter(r => r.code !== code)].slice(0, 5));
  setBrand();
  renderModal();
  await setMode(mode);
  return true;
}

async function pickStudio(code) {
  code = String(code).trim().toLowerCase();
  if (storeGet(studioKey('goyo_last_member', code))) return enterStudio(code, 'qr');
  if (!await enterStudio(code, 'about') || state.studioCode !== code || state.mode !== 'about') return;
  const a = state.about;
  const hasIntro = a.intro_tagline || a.intro_studio || a.intro_instructor || a.studio_guide || a.link_instagram || a.link_kakao || a.link_map || a.photos.profile || a.photos.studio.length || a.classes.length;
  if (!hasIntro) setMode('qr');
}

async function openAdmin() {
  try {
    const me = await api('/api/auth/me');
    if (state.mode !== 'admin') return;
    if (!me.authenticated) {
      state.view = 'login';
      render();
      return;
    }
  } catch (e) {
    toast(e.message);
    return;
  }
  return setAdminTab(state.adminTab);
}

function setMode(mode) {
  state.mode = mode;
  state.checkinCandidates = null;
  state.view = null;
  state.showRenewalGuide = false;
  document.getElementById('modeQrBtn').classList.toggle('active', mode === 'qr');
  document.getElementById('modeTrialBtn').classList.toggle('active', mode === 'trial');
  document.getElementById('modeRegBtn').classList.toggle('active', mode === 'register');
  document.getElementById('modeAdminBtn').classList.toggle('active', mode === 'admin');
  syncUrl();
  if (mode === 'admin') return openAdmin();
  if (mode === 'trial') return Promise.all([loadTrialSlots(), refreshTrialStatus()]).then(() => render());
  if (mode === 'about') return loadAbout().then(() => render());
  if (mode === 'pass') return loadPass().then(() => render());
  render();
}

function setAdminTab(tab) {
  if (state.adminTab !== tab) state.msgSent.clear();
  state.adminTab = tab;
  document.querySelectorAll('#adminNav button').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  syncUrl();
  render();
  const loads = [loadDashboard()];
  if (tab === 'schedule') loads.push(loadSchedule());
  if (tab === 'settings') loads.push(loadAbout());
  return Promise.all(loads).then(() => render());
}

// ---------- QR Check-in ----------
async function doCheckin(last4, memberId = null, opts = {}) {
  try {
    const payload = { phone_last4: last4, member_id: memberId, ...opts };
    if (state.studio.is_demo && state.debugTime) payload.debug_time = state.debugTime;
    const res = await api('/api/checkin', { method: 'POST', body: JSON.stringify(payload) });
    state.pin = '';
    state.checkinCandidates = null;
    state.trialCheckin = null;
    if (res.status === 'NEED_CLASS_SELECTION') {
      state.needClassSel = res;
      state.lastCheckin = null;
      render();
      return;
    }
    state.needClassSel = null;
    state.lastCheckin = res;
    state.showChangeClass = false;
    state.showRenewalGuide = false;
    if (res.member) {
      storeSet(studioKey('goyo_last_member'), { id: res.member.id, name: res.member.name, last4: res.member.phone_last4 });
    }
    render();
  } catch (e) {
    toast(e.message);
    if (memberId && e.status === 404) {
      storeSet(studioKey('goyo_last_member'), null);
      render();
    }
  }
}

async function lookupCheckin(last4) {
  try {
    const { candidates } = await api('/api/pass/lookup', { method: 'POST', body: JSON.stringify({ phone_last4: last4, include_trials: true }) });
    const saved = storeGet(studioKey('goyo_last_member'));
    if (candidates.length === 1 && candidates[0].kind === 'member' && saved?.id === candidates[0].id) {
      await doCheckin(last4, saved.id);
      state.pin = '';
      render();
      return;
    }
    state.lastCheckin = null;
    state.needClassSel = null;
    state.trialCheckin = null;
    state.showChangeClass = false;
    state.showRenewalGuide = false;
    state.checkinCandidates = { last4, list: candidates };
  } catch (e) {
    if (e.status === 404) {
      state.lastCheckin = null;
      state.needClassSel = null;
      state.trialCheckin = null;
      state.checkinCandidates = { last4, list: [] };
    } else {
      toast(e.message);
    }
  }
  state.pin = '';
  render();
}

const checkinPick = c => (c.kind === 'trial' ? `chooseCheckinTrial(${c.id})` : `chooseCheckinMember(${c.id})`);

function chooseCheckinMember(memberId) {
  return doCheckin(state.checkinCandidates.last4, memberId);
}

async function chooseCheckinTrial(trialId) {
  const last4 = state.checkinCandidates.last4;
  try {
    state.trialCheckin = await api('/api/checkin/trial', { method: 'POST', body: JSON.stringify({ trial_id: trialId, phone_last4: last4 }) });
    state.lastCheckin = null;
    state.needClassSel = null;
  } catch (e) {
    toast(e.message);
  }
  state.pin = '';
  state.checkinCandidates = null;
  render();
}

function pressPin(val) {
  if (val === 'C') state.pin = '';
  else if (val === 'B') state.pin = state.pin.slice(0, -1);
  else if (state.pin.length < 4) state.pin += val;
  else return;
  render();
  if (state.pin.length === 4) setTimeout(() => lookupCheckin(state.pin), 120);
}

async function changeCheckinClass(logId, newClassId) {
  try {
    const res = await api(`/api/attendance/${logId}/class`, {
      method: 'POST',
      body: JSON.stringify({ class_id: newClassId, member_id: state.lastCheckin?.member?.id, phone_last4: state.lastCheckin?.member?.phone_last4 }),
    });
    if (state.lastCheckin) {
      state.lastCheckin.matched_class = res.matched_class;
    }
    state.showChangeClass = false;
    toast('수업 시간이 변경되었어요.');
    render();
  } catch (e) {
    toast(e.message);
  }
}

function selectedRenewalProduct() {
  return state.products.find(p => p.id === state.renewalProductId) || state.products[0];
}

const renewalMember = () => (state.mode === 'pass' ? state.passMember : state.lastCheckin?.member);

async function submitRenewalRequest(memberId) {
  const member = renewalMember();
  const opt = selectedRenewalProduct();
  const depositor_name = document.getElementById('renDepositor')?.value.trim() || '';
  clearAllErrors();
  const pendingKey = 'renewal-request';
  if (pendingActions.has(pendingKey)) return;
  pendingActions.add(pendingKey);
  try {
    const res = await api('/api/renewals', {
      method: 'POST',
      body: JSON.stringify({
        member_id: memberId,
        phone_last4: member.phone_last4,
        product_id: opt.id,
        payment_method: state.renewalPayMethod,
        depositor_name,
      }),
    });
    toast(res.message);
    state.showRenewalGuide = false;
    member.pending_renewal = res.renewal;
    if (member.rejected_renewal?.refund_status !== 'NEEDED') member.rejected_renewal = null;
    render();
  } catch (e) {
    failForm(e, 'renSubmit');
  } finally {
    pendingActions.delete(pendingKey);
  }
}

const CLOSED_STUDIO_NOTICE = '<div class="notice-box">스튜디오 확인이 끝난 뒤에 신청할 수 있어요. 강사님께 직접 문의해 주세요.</div>';

const REPORT_MODES = ['qr', 'about', 'pass', 'trial', 'register'];

function reportFooter() {
  if (!REPORT_MODES.includes(state.mode) || state.studio.is_demo) return '';
  if (state.reportSent === state.studio.code) return '<div class="notice-box" style="margin-top:16px;">신고가 접수됐어요. 운영자가 확인할게요.</div>';
  return `
    <div class="tiny muted" style="margin-top:16px; text-align:center;"><a href="#" style="color:inherit;" onclick="document.getElementById('reportBox').classList.toggle('hidden'); return false;">이 스튜디오 신고</a></div>
    <div id="reportBox" class="hidden" style="margin-top:8px;">
      <textarea id="reportReason" maxlength="300" rows="3" placeholder="신고 사유를 적어 주세요 (5자 이상)"></textarea>
      <div class="tiny">연락처 같은 개인정보는 적지 마세요.</div>
      <button class="btn xs" style="margin-top:8px;" onclick="submitReport()">보내기</button>
    </div>`;
}

async function submitReport() {
  try {
    await api('/api/public/report', { method: 'POST', body: JSON.stringify({ reason: document.getElementById('reportReason').value }) });
    state.reportSent = state.studio.code;
    render();
  } catch (e) {
    toast(e.message);
  }
}

const STUDIO_STATUS_NOTES = {
  PENDING: '운영자 확인을 기다리고 있어요. 확인이 끝나면 스튜디오 검색, 수강생의 등록·체험 신청, 송금 안내가 열려요.',
  SUSPENDED: '운영자가 스튜디오 공개를 멈췄어요. 검색, 수강생의 등록·체험 신청, 송금 안내가 닫혀 있어요.',
};

function renderPaymentButtons(amount, bankInfoOverride = '') {
  const s = state.studio;
  if (!s.verified) return '<div class="notice-box">송금 안내는 스튜디오 확인이 끝난 뒤에 열려요. 강사님께 직접 문의해 주세요.</div>';
  const bankInfo = bankInfoOverride || s.bank_info || '';
  const tossUrl = buildTossUrl(amount);
  const kpUrl = (s.kakaopay_url || '').trim();
  return `
    ${bankInfo ? `
      <div class="row" style="background:#fff; padding:9px 10px; border-radius:10px; border:1px solid var(--line); margin:8px 0;">
        <div style="font-size:12px;"><strong>입금 계좌</strong>${amount ? ` · <strong>${won(amount)}</strong>` : ''}<br/>${esc(bankInfo)}</div>
        <button class="btn primary sm" type="button" onclick='copyText(${jsArg(bankInfo)},"계좌번호를 복사했어요.")'>계좌 복사</button>
      </div>` : ''}
    <div class="btn-row" style="margin-top:6px;">
      ${tossUrl ? `<a class="btn toss sm" href="${esc(tossUrl)}">토스로 바로 송금</a>` : ''}
      ${kpUrl ? `<a class="btn kakao sm" href="${esc(kpUrl)}" target="_blank" rel="noopener">카카오페이 송금</a>` : ''}
    </div>
    ${tossUrl ? `<div class="tiny" style="margin-top:4px;">토스 미설치/PC 환경에서는 위 [계좌 복사] 후 평소 쓰시는 은행 앱을 이용해 주세요.</div>` : ''}
  `;
}

function contactButtons(smsBody = '', smsLabel = '문자') {
  const s = state.studio;
  const digits = String(s.phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return `<div class="btn-row"><a class="btn sm" href="${esc(`tel:${digits}`)}">전화</a><a class="btn sm" href="${esc(`sms:${digits}${smsBody ? `?body=${encodeURIComponent(smsBody)}` : ''}`)}">${esc(smsLabel)}</a></div>`;
}

const koMonthDay = iso => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;

function renderRenewalSection(member, canRenew) {
  const s = state.studio;
  const pendingRen = member.pending_renewal;
  const rejected = member.rejected_renewal;
  const refundLine = { NEEDED: '입금하신 금액은 강사님이 확인 후 환불해 드려요.', DONE: '환불이 완료됐어요.' }[rejected?.refund_status];
  let renewalSection = rejected ? `
      <div class="msg-box" style="margin-top:10px; background:var(--over-bg); color:var(--over-tx); white-space:normal;">
        <strong>${pendingRen ? '이전 ' : ''}재등록 요청이 반려됐어요</strong>${rejected.decision_note ? ` · ${esc(rejected.decision_note)}` : ''}${refundLine ? `<br/>${refundLine}` : ''}
        ${contactButtons(`[${member.name}] 재등록 반려 안내를 확인했어요.`, '강사님께 문자로 알리기')}
      </div>` : '';
  if (pendingRen) {
    renewalSection += `
      <div class="msg-box" style="margin-top:10px; background:var(--warn-bg); color:var(--warn-tx);">
        <strong>재등록 확인 대기 중</strong> · ${esc(pendingRen.pass_title)} (${won(pendingRen.amount)} / ${esc(PAY_LABELS[pendingRen.payment_method] || pendingRen.payment_method)})<br/>
        ${esc(s.instructor_name)} 확인 후 잔여 횟수·만료일이 자동 갱신됩니다.
        ${contactButtons(`[${member.name}] 재등록 요청 보냈어요. 확인 부탁드려요.`, '강사님께 문자로 알리기')}
      </div>`;
  } else if (canRenew && state.showRenewalGuide) {
    const selOpt = selectedRenewalProduct();
    const methods = [['TRANSFER', '계좌이체'], ['CARD', '현장 카드'], ['CASH', '현금']];
    renewalSection += !selOpt ? `
      <div class="msg-box" style="margin-top:10px; white-space:normal;">등록된 수강권이 없어요. 강사님께 문의해 주세요.${contactButtons()}</div>` : `
      <div class="msg-box" style="margin-top:10px; border:1px solid var(--sage); white-space:normal;">
        <strong style="color:var(--sage);">재등록 안내 & 확인 요청</strong>
        ${s.renewal_guide ? `<div class="tiny" style="margin-top:4px;">${esc(s.renewal_guide)}</div>` : ''}
        <label>희망 수강권 선택</label>
        <div class="chip-row">
          ${state.products.map(o => `<button type="button" class="chip ${selOpt.id === o.id ? 'active' : ''}" onclick="state.renewalProductId=${o.id};render()">${esc(`${o.title} (${o.days}일 · ${won(o.price)})`)}</button>`).join('')}
        </div>
        ${renderPaymentButtons(selOpt.price)}
        <label>결제 수단</label>
        <div class="chip-row">
          ${methods.map(([v, l]) => `<button type="button" class="chip ${state.renewalPayMethod === v ? 'active' : ''}" onclick="state.renewalPayMethod='${v}';render()">${l}</button>`).join('')}
        </div>
        <label>입금자명 (회원명과 다를 때만 입력)</label>
        <input id="renDepositor" maxlength="30" placeholder="${esc(member.name)}" />
        <div class="btn-row">
          <button id="renSubmit" class="btn primary sm" style="flex:1;" onclick="submitRenewalRequest(${member.id})">입금/재등록 확인 요청</button>
          <button class="btn sm" onclick="state.showRenewalGuide=false;render()">취소</button>
        </div>
      </div>`;
  } else if (canRenew) {
    renewalSection += `<button class="btn primary sm block" style="margin-top:10px;" onclick="state.showRenewalGuide=true;render()">재등록 안내 보기</button>`;
  }
  return renewalSection;
}

const PASS_BADGE = { NORMAL: 'b-ok', EXPIRING: 'b-warn', OVERDUE: 'b-over', PENDING: 'b-warn', PAUSED: 'b-muted' };

async function loadPass() {
  Object.assign(state, { passMember: null, passCandidates: null, showRenewalGuide: false });
  const saved = storeGet(studioKey('goyo_last_member'));
  if (!saved) return;
  try {
    state.passMember = (await api('/api/pass/lookup', { method: 'POST', body: JSON.stringify({ phone_last4: saved.last4, member_id: saved.id }) })).member;
  } catch (e) {
    if (e.status === 404) storeSet(studioKey('goyo_last_member'), null);
    else toast(e.message);
  }
}

async function submitPassLast4() {
  const last4 = document.getElementById('passLast4').value.trim();
  if (!/^[0-9]{4}$/.test(last4)) {
    showError('passLast4', '연락처 뒤 4자리를 숫자로 입력해 주세요.');
    return;
  }
  try {
    state.passCandidates = (await api('/api/pass/lookup', { method: 'POST', body: JSON.stringify({ phone_last4: last4 }) })).candidates;
    state.passLast4 = last4;
    render();
  } catch (e) {
    showError('passLast4', e.message);
  }
}

async function choosePassMember(memberId) {
  try {
    const res = await api('/api/pass/lookup', { method: 'POST', body: JSON.stringify({ phone_last4: state.passLast4, member_id: memberId }) });
    state.passMember = res.member;
    state.passCandidates = null;
    storeSet(studioKey('goyo_last_member'), { id: res.member.id, name: res.member.name, last4: res.member.phone_last4 });
    render();
  } catch (e) {
    toast(e.message);
  }
}

function forgetPassMember() {
  storeSet(studioKey('goyo_last_member'), null);
  Object.assign(state, { passMember: null, passCandidates: null, showRenewalGuide: false });
  render();
}

function renderPassView() {
  const m = state.passMember;
  if (m) {
    const st = m.status;
    const pending = st.state === 'PENDING';
    const cancelled = st.state === 'CANCELLED';
    const carryUntil = st.carry_until ? new Date(`${st.carry_until}T00:00:00`) : null;
    return `
      <div class="card">
        <div class="row">
          <span class="badge ${PASS_BADGE[st.state] || 'b-muted'}">${esc(st.label)}</span>
          <span class="tiny">${esc(m.pass?.title || '')}</span>
        </div>
        <h3 style="margin:8px 0 4px;">${esc(m.name)}님</h3>
        ${pending
          ? '<p style="margin:0; font-size:13px; color:var(--muted);">등록 카드를 확인하고 있어요. 승인되면 바로 출석할 수 있어요.</p>'
          : cancelled
          ? `<div class="msg-box" style="white-space:normal;">수강권이 취소됐어요. ${esc(state.studio.instructor_name)}께 문의해 주세요.${contactButtons(`[${m.name}] 수강권 취소 건으로 문의드려요.`, '문자 문의')}</div>`
          : `<div class="row" style="padding:4px 0;"><span class="muted">이용 현황</span><strong>${esc(st.remain_text)}</strong></div>
        <div class="row" style="padding:4px 0;"><span class="muted">만료일</span><strong>${esc(st.end_date)}</strong></div>`}
        ${carryUntil ? `<div class="notice-box" style="margin-top:8px;">${carryUntil.getMonth() + 1}월 ${carryUntil.getDate()}일까지 재등록하면 남은 ${esc(st.remain)}회를 이어서 쓸 수 있어요.</div>` : ''}
        ${renderRenewalSection(m, !pending)}
        ${!pending && !cancelled && (state.studio.hold_guide || st.paused_at) ? `
        <div class="msg-box" style="margin-top:10px; white-space:normal;">
          <strong>홀딩 안내</strong>
          ${st.paused_at ? `<div style="margin-top:4px;">${esc(koMonthDay(st.paused_at))}부터 홀딩 중 · 해제하면 쉰 날만큼 만료일이 늘어나요</div>` : ''}
          ${state.studio.hold_guide ? `<div class="tiny" style="margin-top:4px;">${esc(state.studio.hold_guide)}</div>` : ''}
          ${contactButtons(`[${m.name}] 홀딩 문의드려요. 기간: `, '홀딩 문의하기')}
        </div>` : cancelled ? '' : contactButtons()}
        <div class="btn-row">
          <button class="btn xs" onclick="forgetPassMember()">다른 사람이에요</button>
          <button class="btn xs" onclick="setMode('qr')">출석하러 가기</button>
        </div>
      </div>`;
  }
  if (state.passCandidates) {
    const list = state.passCandidates;
    return `
      <div class="card">
        ${list.length === 1 ? `
          <h3 style="margin:0 0 8px;">${esc(list[0].name)}님 맞으세요?</h3>
          <div class="btn-row">
            <button class="btn primary sm" onclick="choosePassMember(${list[0].id})">맞아요</button>
            <button class="btn sm" onclick="state.passCandidates=null;render()">아니에요</button>
          </div>` : `
          <h3 style="margin:0 0 8px;">이름을 골라 주세요</h3>
          <div class="btn-row">${list.map(c => `<button class="btn sm" onclick="choosePassMember(${c.id})">${esc(c.name)}</button>`).join('')}</div>
          <div class="btn-row"><button class="btn xs" onclick="state.passCandidates=null;render()">다시 입력</button></div>`}
      </div>`;
  }
  return `
    <div class="card">
      <div style="font-size:12px; color:var(--sage); font-weight:700;">${esc(state.studio.name)} · 내 수강권</div>
      <label>연락처 뒤 4자리</label>
      <input id="passLast4" inputmode="numeric" maxlength="4" placeholder="1234" oninput="digitsInput(this,event)" onkeydown="if(event.key==='Enter'&&!event.isComposing)submitPassLast4()" />
      <div class="btn-row">
        <button class="btn primary sm" onclick="submitPassLast4()">확인</button>
        <button class="btn xs" onclick="setMode('qr')">출석하러 가기</button>
      </div>
    </div>`;
}

function renderQrView() {
  const s = state.studio;
  const saved = storeGet(studioKey('goyo_last_member'));
  const sel = state.needClassSel;
  const res = state.lastCheckin;
  const cand = state.checkinCandidates;

  let overlapCard = '';
  if (sel) {
    overlapCard = `
      <div class="card accent">
        <span class="badge b-info">${sel.reason === 'OVERLAP' ? '연강 전환 시간' : '수업 선택'}</span>
        <h3 style="margin:8px 0 4px; font-size:15px;">${esc(sel.member.name)}님, ${esc(sel.message)}</h3>
        <div class="tiny">기준 시각: ${esc(sel.check_time)}</div>
        <div class="btn-row" style="flex-direction:column;">
          ${sel.candidates.map(c => `
            <button class="btn block" style="justify-content:space-between;" onclick="doCheckin('${esc(sel.member.phone_last4)}', ${sel.member.id}, { class_id: ${c.id}, class_id_explicit: true })">
              <span>${esc(c.start_time)} ${esc(c.title)}</span>
              <span class="tiny">${c.duration_min}분</span>
            </button>
          `).join('')}
          <button class="btn sm block" onclick="doCheckin('${esc(sel.member.phone_last4)}', ${sel.member.id}, { class_id: null, class_id_explicit: true })">시간표 외 / 자율 수업으로 체크</button>
        </div>
      </div>`;
  }

  let resultHtml = '';
  if (res) {
    const cls = res.check_status === 'NORMAL' ? 'b-ok' : res.check_status === 'EXPIRING' ? 'b-warn' : res.check_status === 'DUPLICATE_SLOT' ? 'b-info' : 'b-over';
    const title = res.check_status === 'NORMAL' ? '출석 완료'
      : res.check_status === 'EXPIRING' ? '출석 완료 · 만료 임박'
      : res.check_status === 'DUPLICATE_SLOT' ? '이미 출석한 수업'
      : res.member.status.state === 'CANCELLED' ? '수강권 취소'
      : '출석 기록됨 · 확인 필요';
    const matchedLabel = res.matched_class ? `${res.matched_class.start_time} ${res.matched_class.title}` : '자율/기타 수업';
    const canRenew = res.check_status === 'EXPIRING' || res.check_status === 'OVERDUE_VISIT';
    const carryUntil = res.member?.status?.carry_until ? new Date(`${res.member.status.carry_until}T00:00:00`) : null;

    let changeClassHtml = '';
    if (res.log_id && res.today_classes?.length) {
      if (state.showChangeClass) {
        changeClassHtml = `
          <div class="msg-box" style="margin-top:8px;">
            <div class="tiny" style="margin-bottom:6px;">다른 수업으로 변경하기</div>
            <div class="chip-row">
              ${res.today_classes.map(c => `<button class="chip ${res.matched_class?.id === c.id ? 'active' : ''}" onclick="changeCheckinClass(${res.log_id}, ${c.id})">${esc(c.start_time)} ${esc(c.title)}</button>`).join('')}
              <button class="chip" onclick="changeCheckinClass(${res.log_id}, null)">자율/기타</button>
            </div>
          </div>`;
      } else {
        changeClassHtml = `<div style="margin-top:6px;"><button class="btn xs" onclick="state.showChangeClass=true;render()">다른 수업으로 변경</button></div>`;
      }
    }

    resultHtml = `
      <div class="card">
        <div class="row">
          <span class="badge ${cls}">${title}</span>
          <span class="tiny">${esc(matchedLabel)}</span>
        </div>
        <h3 style="margin:8px 0 4px;">${esc(res.member.name)}님</h3>
        <p style="margin:0; font-size:13px; color:var(--muted);">${esc(res.message)}</p>
        ${res.check_status === 'OVERDUE_VISIT' ? contactButtons() : ''}
        ${carryUntil ? `<div class="notice-box" style="margin-top:8px;">${carryUntil.getMonth() + 1}월 ${carryUntil.getDate()}일까지 재등록하면 남은 ${esc(res.member.status.remain)}회를 이어서 쓸 수 있어요.</div>` : ''}
        ${changeClassHtml}
        ${renderRenewalSection(res.member, canRenew)}
        <button class="btn sm block" style="margin-top:10px;" onclick="state.lastCheckin=null;state.showRenewalGuide=false;state.showChangeClass=false;render()">닫기</button>
      </div>`;
  }

  const trialDone = state.trialCheckin ? `
    <div class="card">
      <span class="badge b-ok">${state.trialCheckin.already ? '이미 체험 출석했어요' : '체험 출석 완료'}</span>
      <h3 style="margin:8px 0 4px;">${esc(state.trialCheckin.trial.name)}님</h3>
      <p style="margin:0; font-size:13px; color:var(--muted);">${esc(state.trialCheckin.trial.start_time)} ${esc(state.trialCheckin.trial.class_title)}</p>
      <button class="btn primary block" style="margin-top:10px;" onclick="state.trialCheckin=null;setMode('register')">이어서 등록 카드 작성</button>
      <button class="btn sm block" style="margin-top:8px;" onclick="state.trialCheckin=null;render()">닫기</button>
    </div>` : '';

  const quickBanner = saved ? `
    <div class="card row">
      <div>
        <div class="tiny">최근 출석</div>
        <div style="font-weight:700; font-size:13.5px;">${esc(saved.name)}님으로 바로 출석</div>
      </div>
      <button class="btn primary sm" onclick="doCheckin('${esc(saved.last4)}', ${saved.id})">1탭 출석</button>
    </div>` : '';

  const times = [['', '현재'], ['06:50', '06:50 새벽'], ['07:55', '07:55 재스캔'], ['09:50', '09:50 연강'], ['19:10', '19:10 저녁']];
  return `
    ${overlapCard}
    ${resultHtml}
    ${trialDone}
    ${quickBanner}
    ${cand ? `
    <div class="card">
      ${cand.list.length === 0 ? `
        <h3 style="margin:0 0 8px;">이 번호로 등록된 회원을 찾지 못했어요</h3>
        <div class="tiny">처음 오셨다면 체험이나 등록 카드로 시작할 수 있어요.</div>
        <div class="btn-row">
          <button class="btn primary sm" onclick="setMode('trial')">1회 체험 신청</button>
          <button class="btn sm" onclick="setMode('register')">등록 카드 작성</button>
          <button class="btn xs" onclick="state.checkinCandidates=null;render()">다시 입력</button>
        </div>` : cand.list.length === 1 ? `
        <h3 style="margin:0 0 8px;">${esc(cand.list[0].name)}님 맞으세요?${cand.list[0].kind === 'trial' ? ' <span class="badge b-info">체험</span>' : ''}</h3>
        <div class="btn-row">
          <button class="btn primary sm" onclick="${checkinPick(cand.list[0])}">출석하기</button>
          <button class="btn sm" onclick="state.checkinCandidates=null;render()">다시 입력</button>
        </div>` : `
        <h3 style="margin:0 0 8px;">이름을 골라 주세요</h3>
        <div class="btn-row">${cand.list.map(c => `<button class="btn sm" onclick="${checkinPick(c)}">${esc(c.name)}${c.kind === 'trial' ? ' · 체험' : ''}</button>`).join('')}</div>
        <div class="btn-row"><button class="btn xs" onclick="state.checkinCandidates=null;render()">다시 입력</button></div>`}
    </div>` : `
    <div class="card" style="text-align:center;">
      <div style="font-size:12px; color:var(--sage); font-weight:700;">${esc(s.name)} · QR 출석</div>
      <h2 style="margin:4px 0 3px; font-size:19px;">전화번호 뒤 4자리</h2>
      <div class="tiny">앱 설치 없이 출석 · 수업 전/후 자유 체크</div>
      <div class="pin-display">${state.pin.padEnd(4, '•')}</div>
      <div class="keypad">
        ${['1','2','3','4','5','6','7','8','9','C','0','B'].map(k => `<button onclick="pressPin('${k}')">${k === 'B' ? '⌫' : k}</button>`).join('')}
      </div>
      ${s.is_demo ? `
      <div class="tiny" style="margin-top:12px;">데모 회원 (1탭 테스트)</div>
      <div class="chip-row" style="justify-content:center;">
        <button class="chip" onclick="lookupCheckin('1234')">1234 횟수</button>
        <button class="chip" onclick="lookupCheckin('5678')">5678 임박</button>
        <button class="chip" onclick="lookupCheckin('9012')">9012 만료</button>
        <button class="chip" onclick="lookupCheckin('2468')">2468 주2회</button>
        <button class="chip" onclick="lookupCheckin('7777')">7777 자유</button>
        <button class="chip" onclick="lookupCheckin('3456')">3456 홀딩</button>
      </div>
      <div class="tiny" style="margin-top:6px;">데모 시각 (슬롯 매칭 테스트)</div>
      <div class="chip-row" style="justify-content:center;">
        ${times.map(([v, l]) => `<button class="chip ${state.debugTime === v ? 'active' : ''}" onclick="state.debugTime='${v}';render()">${l}</button>`).join('')}
      </div>` : ''}
    </div>
`}
    <div class="card" style="text-align:center;">
      <div style="font-weight:700; font-size:13.5px;">처음 오셨나요?</div>
      <div class="btn-row" style="justify-content:center;">
        <button class="btn sm" onclick="setMode('trial')">1회 체험 신청</button>
        <button class="btn sm" onclick="setMode('register')">등록 카드 작성</button>
        <button class="btn sm" onclick="showHome()">다른 스튜디오 선택</button>
        <button class="btn xs" onclick="setMode('about')">시간표 · 소개</button>
        <button class="btn xs" onclick="setMode('pass')">내 수강권</button>
        ${state.isInstructor ? '' : `<button class="btn xs" onclick="state.view='login';render()">강사 로그인</button>`}
      </div>
    </div>
  `;
}

const ABOUT_LINK = '<button class="btn xs" style="margin-bottom:10px;" onclick="setMode(\'about\')">스튜디오 소개 보기</button>';

const photoUrl = id => `/api/public/photos/${id}?studio=${encodeURIComponent(state.studioCode)}`;
const aboutText = v => esc(v).replace(/\n/g, '<br/>');

const ABOUT_PASS_TYPE_NOTES = {
  BOTH: '횟수권 — 정해진 횟수를 기간 안에 써요',
  WEEKLY: '주 N회권 — 매주 정해진 횟수까지 나와요',
  PERIOD: '기간권 — 기간 안에 자유롭게 나와요',
};

const aboutProductCondition = p => (p.pass_type === 'BOTH' ? `${p.total_count}회 · ${p.days}일` : p.pass_type === 'WEEKLY' ? `주 ${p.weekly_limit}회 · ${p.days}일` : `${p.days}일 자유`);

function renderAboutView() {
  const s = state.studio;
  const a = state.about;
  if (!a) return '<div class="card muted" style="text-align:center;">불러오는 중...</div>';
  const section = (title, body) => (body ? `<div class="card"><strong>${esc(title)}</strong><p class="about-text">${aboutText(body)}</p></div>` : '');
  const days = [1, 2, 3, 4, 5, 6, 7].map(d => [d, a.classes.filter(c => String(c.weekdays).split(',').includes(String(d)))]).filter(([, list]) => list.length);
  const links = [['인스타그램', a.link_instagram], ['카카오톡 채널', a.link_kakao], ['지도', a.link_map]].filter(([, url]) => isHttpsLink(url));
  const trialOpen = a.classes.some(c => c.allow_trial);
  const contact = contactButtons();
  return `
    <div class="card" style="text-align:center;">
      ${a.photos.profile ? `<img class="about-avatar" src="${esc(photoUrl(a.photos.profile))}" alt="" />` : ''}
      <h2 style="margin:8px 0 2px; font-size:20px;">${esc(s.name)}</h2>
      ${a.intro_tagline ? `<div style="font-size:13.5px;">${esc(a.intro_tagline)}</div>` : ''}
      ${s.categories ? `<div class="tiny" style="margin-top:4px;">${esc(s.categories)}</div>` : ''}
      ${contact && `<div style="display:flex; justify-content:center;">${contact}</div>`}
    </div>
    ${a.photos.studio.length ? `<div class="about-photos">${a.photos.studio.map(id => `<img src="${esc(photoUrl(id))}" alt="" />`).join('')}</div>` : ''}
    ${section('스튜디오 소개', a.intro_studio)}
    ${section(s.instructor_name || '강사 소개', a.intro_instructor)}
    ${days.length ? `
    <div class="card">
      <strong>주간 수업 시간표</strong>
      ${days.map(([d, list]) => `
        <div style="margin-top:8px;">
          <div class="tiny">${WD_LABELS[d]}요일</div>
          ${list.map(c => {
            const closedToday = c.closed_this_week.some(day => new Date(`${day}T00:00:00`).getDay() === d % 7);
            return `
            <div class="row" style="padding:4px 0;">
              <span>${esc(c.start_time)} ${esc(c.title)} <span class="tiny">${c.duration_min}분${c.one_off_date ? ' · 하루만' : ''}</span></span>
              ${closedToday ? '<span class="badge b-over">이번 주 휴강</span>' : c.allow_trial ? `<span class="badge b-ok">체험 가능 · ${won(c.trial_price)}</span>` : ''}
            </div>`;
          }).join('')}
        </div>`).join('')}
    </div>` : ''}
    ${a.products.length ? `
    <div class="card">
      <strong>수강권 · 요금</strong>
      ${[...new Set(a.products.map(p => p.pass_type))].map(type => `<div class="tiny" style="margin-top:4px;">${ABOUT_PASS_TYPE_NOTES[type]}</div>`).join('')}
      <div style="margin-top:8px;">
      ${a.products.map(p => `
        <div class="row" style="padding:8px 0;">
          <div>${esc(p.title)}<div class="tiny">${esc(aboutProductCondition(p))}</div></div>
          <span style="white-space:nowrap; font-variant-numeric:tabular-nums;">${won(p.price)}</span>
        </div>`).join('')}
      </div>
    </div>` : ''}
    ${section('위치 · 주차 · 복장 안내', a.studio_guide)}
    ${links.length ? `<div class="btn-row" style="margin:0 0 12px;">${links.map(([label, url]) => `<a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join('')}</div>` : ''}
    ${trialOpen
      ? `<button class="btn primary block" onclick="setMode('trial')">1회 체험 신청</button>`
      : '<div class="card muted" style="text-align:center;">지금은 체험 신청을 받지 않아요.</div>'}
  `;
}

function resizeJpeg(file, maxSide) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('사진을 열 수 없어요.'));
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const encode = q => canvas.toBlob(blob => {
        if (!blob) reject(new Error('사진을 처리하지 못했어요.'));
        else if (blob.size > 600 * 1024 && q > 0.5) encode(q - 0.2);
        else resolve(blob);
      }, 'image/jpeg', q);
      encode(0.85);
    };
    img.src = url;
  });
}

async function uploadPhoto(kind, input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const blob = await resizeJpeg(file, kind === 'PROFILE' ? 640 : 1280);
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', blob, 'photo.jpg');
    const res = await api('/api/studio/photos', { method: 'POST', body: form });
    state.about.photos = res.photos;
    toast('사진을 올렸어요.');
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function deletePhoto(id) {
  if (!confirm('이 사진을 삭제할까요?')) return;
  try {
    const res = await api(`/api/studio/photos/${id}`, { method: 'DELETE' });
    state.about.photos = res.photos;
    render();
  } catch (e) {
    toast(e.message);
  }
}

// ---------- 1회 체험 신청 ----------
function selectTrialDate(targetDate) {
  state.trialDate = targetDate;
  if (state.selectedTrialSlot?.target_date !== targetDate) state.selectedTrialSlot = null;
  render();
}

function selectTrialSlot(classId, targetDate) {
  const slot = state.trialSlots.find(x => x.class_id === classId && x.target_date === targetDate);
  if (!slot || slot.remaining <= 0) return;
  state.selectedTrialSlot = slot;
  render();
}

function toggleTrialSym(label) {
  if (state.trialSymptoms.has(label)) state.trialSymptoms.delete(label);
  else state.trialSymptoms.add(label);
  render();
}

async function submitTrialBooking() {
  const name = document.getElementById('trName').value.trim();
  const phone = document.getElementById('trPhone').value.trim();
  const freeMemo = document.getElementById('trMemo').value.trim();
  const privacy_agreed = document.getElementById('trPrivacy').checked;
  const liability_agreed = document.getElementById('trLiability').checked;
  clearAllErrors();
  const problems = [
    !name && ['trName', '이름을 입력해 주세요.'],
    !isMobile(phone) && ['trPhone', '휴대폰 번호(010-1234-5678)로 입력해 주세요.'],
    (!state.selectedTrialSlot && ['trSubmit', '날짜와 수업을 먼저 골라 주세요.', true])
      || (!(privacy_agreed && liability_agreed) && ['trSubmit', '필수 동의 항목에 모두 체크해 주세요.', true]),
  ].filter(Boolean);
  if (problems.length) { problems.forEach(p => showError(...p)); return; }
  const syms = Array.from(state.trialSymptoms);
  // 메모 칸 maxlength 240은 증상 칩 문구(최대 약 60자)와 합쳐서 서버 상한 300자 안에 들게 잡은 값이다
  const memo = [syms.length ? `[통증/주의] ${syms.join(', ')}` : '', freeMemo].filter(Boolean).join(' / ');
  const pendingKey = 'trial-book';
  if (pendingActions.has(pendingKey)) return;
  pendingActions.add(pendingKey);
  try {
    const res = await api('/api/trials', {
      method: 'POST',
      body: JSON.stringify({
        class_id: state.selectedTrialSlot.class_id,
        target_date: state.selectedTrialSlot.target_date,
        name, phone, memo, privacy_agreed, liability_agreed,
      }),
    });
    state.trialResult = { ...res, phone };
    storeSet(studioKey('goyo_trial'), state.trialResult);
    state.trialSymptoms.clear();
    await loadTrialSlots();
    render();
  } catch (e) {
    failForm(e, 'trSubmit');
  } finally {
    pendingActions.delete(pendingKey);
  }
}

async function reportTrialPaid(trialId) {
  const depositor_name = document.getElementById('trDepositor')?.value.trim() || '';
  clearAllErrors();
  const pendingKey = 'trial-paid';
  if (pendingActions.has(pendingKey)) return;
  pendingActions.add(pendingKey);
  try {
    const res = await api(`/api/trials/${trialId}/paid`, {
      method: 'POST',
      body: JSON.stringify({ phone: state.trialResult.phone, depositor_name }),
    });
    state.trialResult.booking = { ...state.trialResult.booking, ...res.booking };
    state.trialResult.depositor_name = depositor_name || state.trialResult.booking.name;
    storeSet(studioKey('goyo_trial'), state.trialResult);
    toast(res.booking.payment_status === 'REFUND_NEEDED'
      ? '이미 취소된 신청이라 환불 대상으로 접수했어요.'
      : '입금 완료 알림을 보냈어요! 강사님 확인 후 확정됩니다.');
    render();
  } catch (e) {
    failForm(e, 'trPaidBtn');
  } finally {
    pendingActions.delete(pendingKey);
  }
}

async function cancelTrial(trialId) {
  if (!confirm('체험 신청을 취소할까요?')) return;
  try {
    const res = await api(`/api/trials/${trialId}/cancel`, { method: 'POST', body: JSON.stringify({ phone: state.trialResult.phone }) });
    state.trialResult.booking = { ...state.trialResult.booking, ...res.booking };
    storeSet(studioKey('goyo_trial'), state.trialResult);
    toast('신청을 취소했어요.');
    render();
  } catch (e) {
    toast(e.message);
    if (e.status === 409) {
      await refreshTrialStatus();
      render();
    }
  }
}

async function refreshTrialStatus() {
  const stored = state.trialResult?.booking;
  if (!stored) return;
  try {
    const res = await api(`/api/trials/${stored.id}/status`, {
      method: 'POST',
      body: JSON.stringify({ phone: state.trialResult.phone }),
    });
    state.trialResult.booking = { ...stored, ...res.booking };
    storeSet(studioKey('goyo_trial'), state.trialResult);
  } catch (e) {
    if (e.status !== 404) { toast(e.message); return; }
    state.trialResult = null;
    storeSet(studioKey('goyo_trial'), null);
  }
}

async function lookupTrial() {
  const phone = document.getElementById('trLookupPhone').value.trim();
  if (!isMobile(phone)) {
    showError('trLookupPhone', '신청 때 남긴 휴대폰 번호(010-1234-5678)를 입력해 주세요.', false, 'trLookupRow');
    return;
  }
  try {
    const res = await api('/api/trials/lookup', { method: 'POST', body: JSON.stringify({ phone }) });
    state.trialResult = { ...res, phone };
    storeSet(studioKey('goyo_trial'), state.trialResult);
    render();
  } catch (e) {
    showError('trLookupPhone', e.message, false, 'trLookupRow');
  }
}

function renderTrialView() {
  const s = state.studio;
  const b = state.trialResult?.booking;
  if (b) {
    const pg = state.trialResult.payment_guide;
    const reported = b.payment_status === 'PAID_REPORTED';
    const rejected = ['REJECTED', 'CANCELLED'].includes(b.status);
    const expired = b.status === 'EXPIRED';
    const confirmed = b.status === 'CONFIRMED';
    const done = !rejected && !expired && !confirmed && b.status !== 'REQUESTED';
    const expiresAt = b.expires_at ? new Date(b.expires_at) : null;
    const expiresText = expiresAt ? `${expiresAt.getMonth() + 1}월 ${expiresAt.getDate()}일 ${expiresAt.getHours() < 12 ? '오전' : '오후'} ${expiresAt.getHours() % 12 || 12}시${expiresAt.getMinutes() ? ` ${expiresAt.getMinutes()}분` : ''}` : '';
    const [badgeCls, badgeText] = expired ? ['b-muted', '자동 취소']
      : rejected ? ['b-over', '신청 취소 · 마감']
      : confirmed ? ['b-ok', '예약 확정']
      : done ? ['b-muted', '처리 완료']
      : reported ? ['b-ok', '입금 확인 요청 완료'] : ['b-warn', '신청 접수 · 입금 대기'];
    return `
      <div class="card">
        <span class="badge ${badgeCls}">${badgeText}</span>
        <h2 style="margin:10px 0 4px; font-size:18px;">${esc(b.class_title)}</h2>
        <div class="muted">${esc(b.target_date)} ${esc(b.start_time)} · ${esc(b.name)}님 · 체험비 <strong>${won(pg.price)}</strong></div>
        <div class="msg-box" style="margin-top:12px; white-space:normal;">
          ${expired && !['REFUND_NEEDED', 'REFUNDED'].includes(b.payment_status) ? `<div class="notice-box">입금 확인 요청이 없어 취소됐어요 · 다시 신청할 수 있어요</div>`
            : b.status === 'CANCELLED' && b.payment_status === 'REFUND_NEEDED' ? `<div class="notice-box">신청을 취소했어요 · 입금하신 금액은 강사님이 확인 후 환불해 드려요</div>${contactButtons()}`
            : rejected || expired ? `<div class="notice-box">신청이 취소/마감되었어요 · 입금하셨다면 환불 안내를 드려요.${b.decision_note ? `<br/>거절 사유: ${esc(b.decision_note)}` : ''}</div>`
            : confirmed ? `<div class="notice-box">예약이 확정되었어요. 수업 시간에 맞춰 와 주세요.</div>`
            : done ? `<div class="notice-box">체험이 처리 완료됐어요.</div>` : `
          ${renderPaymentButtons(pg.price, pg.bank_info)}
          ${reported ? `
            <div class="notice-box" style="margin-top:8px;">
              ${state.trialResult.depositor_name ? `입금자명 <strong>${esc(state.trialResult.depositor_name)}</strong>으로 ` : ''}확인 요청되었습니다.<br/>
              ${esc(s.instructor_name)} 확인 후 문자로 확정 안내를 드려요!
            </div>
            ${contactButtons(`[${b.name}] 체험 신청하고 입금했어요. 확인 부탁드려요.`, '강사님께 문자로 알리기')}` : `
            ${expiresText ? `<div class="tiny" style="margin-top:8px;">${esc(expiresText)}까지 입금 확인 요청이 없으면 신청이 자동으로 취소돼요</div>` : ''}
            <label>입금자명 (신청자명과 다를 때만 수정)</label>
            <input id="trDepositor" maxlength="30" value="${esc(b.name)}" />
            <button id="trPaidBtn" class="btn primary block" style="margin-top:10px;" onclick="reportTrialPaid(${b.id})">입금 완료했어요</button>`}`}
        </div>
        ${['REQUESTED', 'CONFIRMED'].includes(b.status) ? `<button class="btn block" style="margin-top:10px;" onclick="cancelTrial(${b.id})">신청 취소</button>` : ''}
        ${b.status === 'ATTENDED' ? `<button class="btn primary block" style="margin-top:10px;" onclick="setMode('register')">이어서 등록 카드 작성</button>` : ''}
        <button class="btn block" style="margin-top:10px;" onclick="state.trialResult=null;state.selectedTrialSlot=null;storeSet(studioKey('goyo_trial'),null);render()">${expired ? '다시 신청하기' : '다른 체험 신청하기'}</button>
      </div>`;
  }
  if (!s.verified) return CLOSED_STUDIO_NOTICE;

  const dates = [...new Map(state.trialSlots.map(sl => [sl.target_date, sl.weekday]))];
  const datesHtml = dates.map(([d, wd]) => `<button type="button" class="chip ${state.trialDate === d ? 'active' : ''}" onclick='selectTrialDate(${jsArg(d)})'>${esc(d.slice(5).replace('-', '/'))} (${WD_LABELS[wd]})</button>`).join('');
  const slotsHtml = state.trialSlots.filter(sl => sl.target_date === state.trialDate).map(sl => {
    const full = sl.remaining <= 0;
    const active = state.selectedTrialSlot && state.selectedTrialSlot.class_id === sl.class_id && state.selectedTrialSlot.target_date === sl.target_date;
    return `
      <div class="slot-card ${active ? 'selected' : ''} ${full ? 'full' : ''}" onclick="selectTrialSlot(${sl.class_id}, '${sl.target_date}')">
        <div class="row">
          <div>
            <strong>${esc(sl.start_time)}</strong> · ${esc(sl.title)}
            <div class="tiny">체험비 ${won(sl.trial_price)} · ${sl.duration_min}분</div>
          </div>
          <span class="badge ${full ? 'b-over' : 'b-ok'}">${full ? '마감' : `잔여 ${sl.remaining}/${sl.capacity}`}</span>
        </div>
      </div>`;
  }).join('');

  const daySlots = state.trialSlots.filter(sl => sl.target_date === state.trialDate);
  let nearestHtml = '';
  if (daySlots.length && daySlots.every(sl => sl.remaining <= 0)) {
    const picked = Date.parse(state.trialDate);
    const open = state.trialSlots.filter(sl => sl.remaining > 0).sort((x, y) => Math.abs(Date.parse(x.target_date) - picked) - Math.abs(Date.parse(y.target_date) - picked) || x.target_date.localeCompare(y.target_date))[0];
    if (open) nearestHtml = `<button type="button" class="btn sm" style="margin-top:8px;" onclick='selectTrialDate(${jsArg(open.target_date)})'>${esc(open.target_date.slice(5).replace('-', '/'))}(${WD_LABELS[open.weekday]})에는 자리가 있어요</button>`;
  }

  const syms = ['허리 통증', '목/어깨 긴장', '무릎 불편', '손목 통증', '임신/출산 회복', '운동 처음'];
  return `
    <div class="card">
      <div class="tiny">이미 신청하셨나요?</div>
      <div id="trLookupRow" class="row" style="gap:8px; margin-top:6px;">
        <input id="trLookupPhone" placeholder="신청 때 남긴 연락처" type="tel" inputmode="numeric" oninput="phoneInput(this,event)" onkeydown="if(event.key==='Enter')lookupTrial()" />
        <button class="btn sm" style="flex-shrink:0; white-space:nowrap;" onclick="lookupTrial()">신청 내역 찾기</button>
      </div>
    </div>
    <div class="card">
      <div style="font-size:12px; color:var(--sage); font-weight:700;">${esc(s.name)} · 1회 체험 신청</div>
      <h2 style="margin:5px 0 3px; font-size:19px;">수업을 먼저 경험해 보세요</h2>
      <div class="tiny">날짜와 수업을 고르면 다음 화면에서 송금 안내를 바로 볼 수 있어요.</div>
      ${datesHtml ? `
      <label>날짜 *</label>
      <div class="chip-row">${datesHtml}</div>
      <label>수업 *</label>
      ${slotsHtml || '<div class="muted">날짜를 먼저 골라 주세요. 그날 체험할 수 있는 수업이 나와요.</div>'}${nearestHtml}`
      : '<div class="muted" style="margin-top:10px;">현재 열린 체험 수업이 없어요.</div>'}
      <label>이름 *</label>
      <input id="trName" maxlength="30" placeholder="예: 김체험" />
      <label>연락처 *</label>
      <input id="trPhone" placeholder="010-0000-0000" type="tel" inputmode="numeric" oninput="phoneInput(this,event)" />
      <label>주의 부위 / 경험 여부</label>
      <div class="chip-row">
        ${syms.map(sym => `<button type="button" class="chip ${state.trialSymptoms.has(sym) ? 'active' : ''}" onclick="toggleTrialSym('${sym}')">${sym}</button>`).join('')}
      </div>
      <textarea id="trMemo" rows="2" maxlength="240" placeholder="궁금한 점이나 몸 상태를 적어 주세요."></textarea>
      <label class="chk"><input id="trPrivacy" type="checkbox" />[필수] 체험 예약 및 안내를 위한 개인정보 수집·이용 동의</label>
      <label class="chk"><input id="trLiability" type="checkbox" />[필수] 수업 중 통증/어지러움 시 즉시 알리는 등 안전 유의사항 동의</label>
      <button id="trSubmit" class="btn primary block" style="margin-top:12px;" onclick="submitTrialBooking()">신청하고 입금 안내 보기</button>
    </div>
  `;
}

// ---------- 신규 등록 카드 ----------
function toggleRegSym(label) {
  if (state.regSymptoms.has(label)) state.regSymptoms.delete(label);
  else state.regSymptoms.add(label);
  render();
}

async function reportRegisterPaid() {
  const r = state.regSubmitted;
  const depositor_name = document.getElementById('regDepositor')?.value.trim() || '';
  clearAllErrors();
  const pendingKey = 'register-paid';
  if (pendingActions.has(pendingKey)) return;
  pendingActions.add(pendingKey);
  try {
    const res = await api(`/api/register/${r.member_id}/paid`, { method: 'POST', body: JSON.stringify({ phone: r.phone, depositor_name }) });
    state.regSubmitted = { ...r, paid_reported: true, depositor_name: res.depositor_name };
    storeSet(studioKey('goyo_register'), null);
    toast('입금 완료 알림을 보냈어요. 강사님 확인 후 등록됩니다.');
    render();
  } catch (e) {
    if (e.status === 404 || e.status === 409) {
      state.regSubmitted = null;
      storeSet(studioKey('goyo_register'), null);
      render();
      toast(e.message);
      return;
    }
    failForm(e, 'regPaidBtn');
  } finally {
    pendingActions.delete(pendingKey);
  }
}

async function submitRegisterCard() {
  const name = document.getElementById('regName').value.trim();
  const phone = document.getElementById('regPhone').value.trim();
  const emergency_contact = document.getElementById('regEmergency').value.trim();
  const emergency_relation = document.getElementById('regEmergencyRelation').value.trim();
  const freeMemo = document.getElementById('regMemo').value.trim();
  const privacy_agreed = document.getElementById('regPrivacy').checked;
  const liability_agreed = document.getElementById('regLiability').checked;
  clearAllErrors();
  const problems = [
    !name && ['regName', '이름을 입력해 주세요.'],
    !isMobile(phone) && ['regPhone', '휴대폰 번호(010-1234-5678)로 입력해 주세요.'],
    emergency_contact && !isPhone(emergency_contact) && ['regEmergency', '전화번호를 확인해 주세요.', false, 'regEmergencyRow'],
    !(privacy_agreed && liability_agreed) && ['regSubmit', '필수 동의 항목에 모두 체크해 주세요.', true],
  ].filter(Boolean);
  if (problems.length) { problems.forEach(p => showError(...p)); return; }
  const syms = Array.from(state.regSymptoms);
  const memo = [syms.length ? `[통증/주의] ${syms.join(', ')}` : '', freeMemo].filter(Boolean).join(' / ');
  const pendingKey = 'register-card';
  if (pendingActions.has(pendingKey)) return;
  pendingActions.add(pendingKey);
  try {
    const res = await api('/api/register', {
      method: 'POST',
      body: JSON.stringify({ name, phone, emergency_contact, emergency_relation, product_id: state.regProductId, memo, privacy_agreed, liability_agreed }),
    });
    state.trialResult = null;
    storeSet(studioKey('goyo_trial'), null);
    state.regSubmitted = { member_id: res.member.id, name, phone, product: res.product, payment_guide: res.payment_guide, paid_reported: false, depositor_name: '' };
    if (res.payment_guide) storeSet(studioKey('goyo_register'), state.regSubmitted);
    state.regSymptoms.clear();
    render();
  } catch (e) {
    failForm(e, 'regSubmit');
  } finally {
    pendingActions.delete(pendingKey);
  }
}

function renderRegisterView() {
  const s = state.studio;
  const r = state.regSubmitted;
  if (r) {
    const guide = r.payment_guide;
    const [badgeCls, badgeText] = !guide ? ['b-warn', '강사 확인 대기'] : r.paid_reported ? ['b-ok', '입금 확인 요청 완료'] : ['b-warn', '입금 확인 대기'];
    return `
      <div class="card">
        <span class="badge ${badgeCls}">${badgeText}</span>
        <h2 style="margin:10px 0 4px; font-size:18px;">등록 카드를 받았어요 · 아직 등록 전이에요</h2>
        <div class="tiny">① 카드 제출 ✓ → ② 입금 → ③ 강사 확인 후 등록 완료</div>
        <div class="msg-box" style="margin-top:12px; white-space:normal;">
          ${guide ? `
          <div class="muted">${esc(r.product.title)} · <strong>${won(guide.price)}</strong></div>
          ${renderPaymentButtons(guide.price, guide.bank_info)}
          ${r.paid_reported ? `
            <div class="notice-box" style="margin-top:8px;">
              입금자명 <strong>${esc(r.depositor_name)}</strong>으로 확인 요청되었습니다.<br/>
              ${esc(s.instructor_name)} 확인 후 등록이 완료돼요.
            </div>` : `
            <label>입금자명 (신청자명과 다를 때만 수정)</label>
            <input id="regDepositor" maxlength="30" value="${esc(r.name)}" />
            <button id="regPaidBtn" class="btn primary block" style="margin-top:10px;" onclick="reportRegisterPaid()">입금 완료했어요</button>`}`
          : '<div class="notice-box">강사님이 확인한 뒤 수강권을 정해 드려요</div>'}
        </div>
        ${contactButtons(`[${r.name}] ${r.paid_reported ? '등록 카드 제출하고 입금했어요' : '등록 카드 제출했어요'}. 확인 부탁드려요.`, '강사님께 문자로 알리기')}
        <button class="btn ${guide && !r.paid_reported ? '' : 'primary'} block" style="margin-top:10px;" onclick="setMode('pass')">내 등록 상태 보기</button>
        <button class="btn block" style="margin-top:8px;" onclick="state.regSubmitted=null;storeSet(studioKey('goyo_register'),null);render()">새 등록 카드 작성</button>
      </div>`;
  }
  if (!s.verified) return CLOSED_STUDIO_NOTICE;
  const syms = ['허리 통증', '목/어깨 긴장', '무릎 불편', '손목 통증', '임신/출산 회복', '최근 수술 이력'];
  const trial = state.trialResult;
  return `
    <div class="card">
      <div style="font-size:12px; color:var(--sage); font-weight:700;">${esc(s.name)} · 신규 회원 등록 카드</div>
      <h2 style="margin:5px 0 3px; font-size:19px;">반가워요 :)</h2>
      <div class="tiny">안전한 수업을 위해 아래 정보를 1분만 입력해 주세요.</div>
      ${trial ? '<div class="notice-box" style="margin-top:8px;">체험 때 남기신 정보로 채웠어요</div>' : ''}
      <label>이름 *</label><input id="regName" maxlength="30" placeholder="예: 홍길동" value="${esc(trial?.booking.name ?? '')}" />
      <label>연락처 * (QR 뒤 4자리 사용)</label><input id="regPhone" placeholder="010-0000-0000" type="tel" inputmode="numeric" oninput="phoneInput(this,event)" value="${esc(fmtPhone(trial?.phone))}" />
      <label>희망 수강권</label>
      <div class="chip-row">
        ${state.products.map(p => `<button type="button" class="chip ${state.regProductId === p.id ? 'active' : ''}" onclick="state.regProductId=${p.id};render()">${esc(p.title)}</button>`).join('')}
        <button type="button" class="chip ${state.regProductId === null ? 'active' : ''}" onclick="state.regProductId=null;render()">상담 후 결정</button>
      </div>
      <label>불편한 부위 / 주의 사항</label>
      <div class="chip-row">${syms.map(sym => `<button type="button" class="chip ${state.regSymptoms.has(sym) ? 'active' : ''}" onclick="toggleRegSym('${sym}')">${sym}</button>`).join('')}</div>
      <textarea id="regMemo" rows="2" maxlength="240" placeholder="기타 강사님께 알릴 내용을 적어 주세요."></textarea>
      <label>비상 연락처 (선택)</label>
      <div id="regEmergencyRow" class="row" style="gap:8px;">
        <input id="regEmergencyRelation" maxlength="20" placeholder="관계 (예: 어머니)" style="flex:1;" />
        <input id="regEmergency" placeholder="010-0000-0000" type="tel" inputmode="numeric" oninput="phoneInput(this,event)" style="flex:2;" />
      </div>
      <label class="chk"><input id="regPrivacy" type="checkbox" />[필수] 출석 및 수강 관리를 위한 개인정보 수집·이용 동의</label>
      <label class="chk"><input id="regLiability" type="checkbox" />[필수] 수업 중 통증/어지러움 시 즉시 알리는 등 안전 유의사항 동의</label>
      <button id="regSubmit" class="btn primary block" style="margin-top:12px;" onclick="submitRegisterCard()">등록 카드 제출하기</button>
    </div>`;
}

// ---------- 강사: 할 일 탭 ----------
async function decideTrial(trialId, decision, note = '') {
  try {
    const res = await api(`/api/trials/${trialId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    });
    state.rejectTrialId = null;
    const b = res.booking;
    toast(decision === 'CONFIRMED' ? '체험이 확정되었어요. 아래 안내 문자를 보내보세요.'
      : decision === 'REJECTED' ? (b.payment_status === 'REFUND_NEEDED' ? '거절 처리됨 (환불 필요 표기)' : '거절 처리되었어요.')
      : decision === 'ATTENDED' ? '체험 출석 처리했어요.' : '노쇼 처리했어요.');
    state.lastApprovalBanner = {
      title: `${b.name}님 ${TRIAL_DECISION_LABEL[decision]}`,
      name: b.name,
      phone: b.phone,
      msg: renderTpl(TRIAL_DECISION_TPL[decision], 'soft', trialTplVars(b)),
    };
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
    if (e.status === 409) {
      await loadDashboard();
      render();
    }
  }
}

function trialTplVars(t) {
  return { name: t.name, target_date: t.target_date, start_time: t.start_time, class_title: t.class_title, price: won(t.price) };
}

async function closeTrial(trialId) {
  const key = `close:${trialId}`;
  if (pendingActions.has(key) || !confirm('이 체험 건을 할 일 목록에서 내릴까요?')) return;
  pendingActions.add(key);
  try {
    await api(`/api/trials/${trialId}/close`, { method: 'POST' });
    toast('목록에서 내렸어요.');
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
}

async function markTrialRefunded(trialId) {
  await api(`/api/trials/${trialId}/refunded`, { method: 'POST' });
  toast('환불 완료로 처리했어요.');
  await loadDashboard();
  render();
}

const PASS_MODAL_TEXT = {
  TRIAL: { title: name => `${name}님 본 등록 전환`, note: '체험 정보(이름·연락처·주의 부위)가 정식 회원으로 복사돼요.', submit: '회원 전환 완료', receiptNote: '전환하면 할 일 탭에 현금영수증 발급 카드가 남아요.' },
  REGISTER: { title: name => `${name}님 등록 승인`, note: '승인하면 바로 출석할 수 있어요.', submit: '승인', receiptNote: '승인하면 할 일 탭에 현금영수증 발급 카드가 남아요.' },
  EXTEND: { title: name => `${name}님 수강권 연장`, note: '기존 만료일 뒤로 이어서 연장돼요.', submit: '연장', receiptNote: '연장하면 할 일 탭에 현금영수증 발급 카드가 남아요.' },
};

function extendNotice(member, product) {
  const pass = member.pass;
  if (!pass || pass.pass_type !== 'BOTH') return '';
  const remain = Math.max(0, (pass.total_count || 0) - (pass.used_count || 0));
  if (product.pass_type !== 'BOTH') {
    return remain ? `<div class="tax-box">수강권 종류가 바뀌어 남은 ${remain}회는 사라져요.</div>` : '';
  }
  const daysPast = Math.floor((Date.parse(state.dashboard.today) - Date.parse(member.status.end_date)) / 86400000);
  if (daysPast <= state.dashboard.studio.grace_days) {
    return remain ? `<div class="notice-box">남은 ${remain}회에 ${product.total_count}회를 더해요.</div>` : '';
  }
  return remain ? `<div class="tax-box">유예 기간이 지나 남은 ${remain}회는 이어지지 않아요.</div>` : '';
}

function openPassModal(kind, memberId, trial = null) {
  const products = state.dashboard.products.filter(p => p.is_active);
  if (!products.length) {
    toast('등록된 수강권이 없어요. 설정에서 수강권을 추가해 주세요.');
    return;
  }
  const member = kind === 'TRIAL' ? null : state.dashboard.members.find(m => m.id === memberId);
  const preferred = member ? products.find(p => p.id === member.preferred_product_id) : null;
  state.modal = { type: 'convert', kind, trial, member, name: trial ? trial.name : member.name, productId: (preferred || products[0]).id, pay: 'TRANSFER' };
  renderModal();
}

const openConvertModal = trial => openPassModal('TRIAL', null, trial);

async function submitPassModal() {
  const m = state.modal;
  if (m.busy) return;
  const opt = state.dashboard.products.find(p => p.id === m.productId);
  const url = m.kind === 'TRIAL' ? `/api/trials/${m.trial.id}/convert` : `/api/members/${m.member.id}/${m.kind === 'REGISTER' ? 'activate' : 'extend'}`;
  m.busy = true;
  try {
    const res = await api(url, { method: 'POST', body: JSON.stringify({ product_id: opt.id, payment_method: m.pay }) });
    state.modal = null;
    state.lastApprovalBanner = {
      name: res.member.name,
      phone: res.member.phone,
      msg: renderTpl(m.kind === 'EXTEND' ? 'RENEWAL_DONE' : 'REGISTER_DONE', 'soft', { name: res.member.name, remain: res.member.status.remain_text, end_date: res.member.status.end_date }),
    };
    toast(m.kind === 'TRIAL' ? `${res.member.name}님이 정식 회원으로 전환됐어요!` : m.kind === 'REGISTER' ? '수강권이 부여되어 바로 출석할 수 있어요!' : '수강권이 연장됐어요.');
    await loadDashboard();
    render();
    renderModal();
  } catch (e) {
    m.busy = false;
    toast(e.message);
  }
}

const pendingActions = new Set();

async function approveRenewal(renewalId, memberName, phone) {
  const key = `approve:${renewalId}`;
  if (pendingActions.has(key)) return;
  pendingActions.add(key);
  try {
    const res = await api(`/api/renewals/${renewalId}/approve`, { method: 'POST' });
    const m = res.member;
    state.lastApprovalBanner = {
      name: memberName,
      phone,
      msg: renderTpl('RENEWAL_DONE', 'soft', { name: m.name, remain: m.status.remain_text, end_date: m.status.end_date }),
    };
    toast(`${memberName}님 연장 승인 완료!`);
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
}

async function rejectRenewal(renewalId, memberName, phone) {
  const key = `reject:${renewalId}`;
  if (pendingActions.has(key)) return;
  const note = state.renewalRejectReason === RENEWAL_REJECT_CUSTOM ? document.getElementById('renRejectNote').value.trim() : state.renewalRejectReason;
  if (!note) {
    showError('renRejectNote', '반려 사유를 입력해 주세요.');
    return;
  }
  pendingActions.add(key);
  try {
    await api(`/api/renewals/${renewalId}/reject`, { method: 'POST', body: JSON.stringify({ note, refund_needed: state.renewalRefund }) });
    toast(state.renewalRefund ? '반려 처리됨 (환불 필요 표기)' : '재등록 요청을 반려했어요.');
    state.lastApprovalBanner = {
      title: `${memberName}님 재등록 반려`,
      name: memberName,
      phone,
      msg: renderTpl('RENEWAL_REJECT', 'soft', { name: memberName, reason: note }),
    };
    Object.assign(state, { rejectRenewalId: null, renewalRejectReason: RENEWAL_REJECT_REASONS[0], renewalRefund: false });
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
    if (e.status === 409) {
      await loadDashboard();
      render();
    }
  } finally {
    pendingActions.delete(key);
  }
}

async function markRenewalRefunded(renewalId) {
  const key = `refund:${renewalId}`;
  if (pendingActions.has(key)) return;
  pendingActions.add(key);
  try {
    await api(`/api/renewals/${renewalId}/refunded`, { method: 'POST' });
    toast('환불 완료로 처리했어요.');
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
}

function isActiveTrial(t) {
  return ['REQUESTED', 'CONFIRMED', 'ATTENDED'].includes(t.status) || t.payment_status === 'REFUND_NEEDED';
}

async function issueCashReceipt(paymentId) {
  const key = `receipt:${paymentId}`;
  if (pendingActions.has(key) || !confirm('현금영수증을 발급하셨나요?')) return;
  pendingActions.add(key);
  try {
    await api(`/api/payments/${paymentId}/cash-receipt-issued`, { method: 'POST' });
    toast('현금영수증 발급을 기록했어요.');
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
}

async function shiftRoster(step) {
  state.rosterBack += step;
  state.rosterOpen = new Set();
  try {
    await loadRoster();
  } catch (e) {
    state.rosterBack -= step;
    toast(e.message);
  }
  render();
}

function toggleRosterGroup(key) {
  if (!state.rosterOpen.delete(key)) state.rosterOpen.add(key);
  render();
}

async function cancelAttendance(logId, name) {
  const key = `cancel:${logId}`;
  if (pendingActions.has(key) || !confirm(`${name}님의 출석을 취소할까요? 차감된 횟수는 돌려줘요.`)) return;
  pendingActions.add(key);
  try {
    await api(`/api/attendance/${logId}`, { method: 'DELETE' });
    toast('출석을 취소했어요.');
    await loadDashboard();
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
  render();
}

function openAttendModal(classId) {
  state.modal = { type: 'attend', classId, query: '' };
  renderModal();
  document.getElementById('attendQuery')?.focus();
}

function attendCandidatesHtml() {
  const m = state.modal;
  const q = m.query.trim();
  if (!q) return '<div class="tiny">이름 또는 뒤 4자리를 입력해 주세요.</div>';
  const done = new Set(state.roster.classes.find(c => c.id === m.classId).attendees.map(x => x.member_id));
  const found = state.dashboard.members.filter(x => x.status.state !== 'PENDING' && !done.has(x.id) && (x.name.toLowerCase().includes(q.toLowerCase()) || x.phone_last4.includes(q)));
  if (!found.length) return '<div class="tiny">찾는 회원이 없어요.</div>';
  return found.map(x => `
    <button class="btn block" style="justify-content:space-between; margin-top:6px;" onclick="attendMember(${x.id})">
      <span>${esc(x.name)} (${esc(x.phone_last4)})</span><span class="tiny">${esc(x.status.label)}</span>
    </button>`).join('');
}

async function attendMember(memberId) {
  const classId = state.modal.classId;
  const member = state.dashboard.members.find(x => x.id === memberId);
  const k = state.roster.classes.find(c => c.id === classId);
  const key = `manual:${memberId}:${classId}`;
  const day = `${Number(state.roster.date.slice(5, 7))}/${Number(state.roster.date.slice(8, 10))}`;
  if (pendingActions.has(key) || !confirm(`${member.name}님을 ${day} ${k.start_time} ${k.title}에 출석 처리할까요?`)) return;
  pendingActions.add(key);
  try {
    const res = await api('/api/attendance/manual', { method: 'POST', body: JSON.stringify({ member_id: memberId, date: state.roster.date, class_id: classId }) });
    toast(res.check_status === 'OVERDUE_VISIT' ? '차감 없이 기록만 남겼어요. 수강권 상태를 확인해 주세요.' : '출석 처리했어요.');
    state.modal = null;
    renderModal();
    await loadDashboard();
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
  render();
}

function renderRosterCard() {
  const r = state.roster;
  if (!r) return '';
  const d = new Date(`${r.date}T00:00:00`);
  const isToday = state.rosterBack === 0;
  const dayLabel = isToday ? '오늘' : `${Number(r.date.slice(5, 7))}/${Number(r.date.slice(8, 10))} (${'일월화수목금토'[d.getDay()]})`;
  const attendeeRows = list => list.map(x => `
    <div class="row" style="padding:4px 0; font-size:14px;">
      <span>${esc(x.name)} <span class="tiny">(${esc(x.phone_last4)}) · ${x.checked_at.slice(0, 10) === r.date ? esc(x.checked_at.slice(11, 16)) : '나중에 추가'}</span></span>
      <span class="row-wrap">
        ${x.check_status === 'NORMAL' ? '' : `<span class="badge ${x.check_status === 'EXPIRING' ? 'b-warn' : x.check_status === 'MAKEUP_APPROVED' ? 'b-muted' : 'b-over'}">${esc(CHECK_LABELS[x.check_status] || x.check_status)}</span>`}
        <button class="btn xs" onclick='cancelAttendance(${x.log_id}, ${jsArg(x.name)})'>취소</button>
      </span>
    </div>`).join('');
  const groupHead = (key, title, counts, action) => `
    <div class="row flow-sum" ${state.rosterOpen.has(key) ? 'style="border-bottom:0; padding-bottom:4px;"' : ''} onclick="toggleRosterGroup(${jsArg(key)})">
      <span style="font-size:14px;"><strong style="font-variant-numeric:tabular-nums;">${esc(title)}</strong> <span class="muted">· ${counts}</span></span>
      ${action}
    </div>`;
  const groupBody = rows => `<div style="padding-bottom:8px; border-bottom:1px solid var(--line);">${rows}</div>`;
  const classRows = r.classes.map(k => `
    ${groupHead(k.id, `${k.start_time} ${k.title}`, `출석 ${k.attendees.length}명${k.trials.length ? ` · 체험 ${k.trials.length}명` : ''}`, `<button class="btn xs" onclick="event.stopPropagation();openAttendModal(${k.id})">＋ 출석 추가</button>`)}
    ${state.rosterOpen.has(k.id) ? groupBody(`
      ${attendeeRows(k.attendees)}
      ${k.trials.map(n => `<div class="row" style="padding:4px 0; font-size:14px;"><span>${esc(n)}</span><span class="badge b-info">체험</span></div>`).join('')}
      ${k.attendees.length || k.trials.length ? '' : '<div class="tiny" style="padding:4px 0;">아직 출석한 사람이 없어요</div>'}`) : ''}`).join('');
  const others = r.others.length ? `
    ${groupHead('others', '자율/기타', `출석 ${r.others.length}명`, '')}
    ${state.rosterOpen.has('others') ? groupBody(attendeeRows(r.others)) : ''}` : '';
  return `
    <div class="card wide">
      <div class="row">
        <strong>${isToday ? '오늘 수업' : '지난 수업'}</strong>
        <span class="row-wrap">
          <button class="btn xs" onclick="shiftRoster(1)" ${state.rosterBack >= 6 ? 'disabled' : ''}>‹</button>
          <span class="tiny">${dayLabel}</span>
          <button class="btn xs" onclick="shiftRoster(-1)" ${isToday ? 'disabled' : ''}>›</button>
        </span>
      </div>
      ${r.classes.length ? classRows : '<div class="tiny" style="padding:8px 0;">이날은 수업이 없어요</div>'}
      ${others}
    </div>`;
}

function renderApprovalBanner() {
  return state.lastApprovalBanner ? `
    <div class="card accent">
      <div class="row">
        <strong style="color:var(--sage);">${esc(state.lastApprovalBanner.title || `${state.lastApprovalBanner.name}님 승인 완료`)}</strong>
        <button class="btn xs" onclick="state.lastApprovalBanner=null;render()">닫기</button>
      </div>
      <div class="msg-box">${esc(state.lastApprovalBanner.msg)}</div>
      <div class="btn-row">
        <button class="btn primary sm" onclick='sendText("SMS",${jsArg(state.lastApprovalBanner.phone)},${jsArg(state.lastApprovalBanner.msg)})'>안내 문자</button>
        <button class="btn sm" onclick='sendText("SHARE",${jsArg(state.lastApprovalBanner.phone)},${jsArg(state.lastApprovalBanner.msg)})'>카톡 공유</button>
        <button class="btn sm" onclick='copyText(${jsArg(state.lastApprovalBanner.msg)})'>복사</button>
      </div>
    </div>` : '';
}

function renderStarterChecklist() {
  const { classes, members } = state.dashboard;
  if (state.studio.is_demo || (classes.length && members.length)) return '';
  const steps = [
    ['수업 개설', classes.length > 0, [['수업 개설', "openFlow('class')"]]],
    ['출석 QR 인쇄', !!storeGet(studioKey('goyo_qr_opened')), [['QR 열기', "openQr('qr')"]]],
    ['첫 회원 받기', members.length > 0, [['회원 추가', "openFlow('member')"], ['등록 링크', "setAdminTab('members')"]]],
  ];
  const next = steps.findIndex(([, done]) => !done);
  return `
    <div class="card accent">
      <strong style="color:var(--sage);">시작하기</strong>
      <div class="tiny">세 가지만 하면 수강생이 바로 출석할 수 있어요.</div>
      ${steps.map(([label, done, actions], i) => `
        <div class="row" style="margin-top:8px;">
          <span style="font-size:14px;"><span class="badge ${done ? 'b-ok' : 'b-muted'}">${done ? '완료' : `${i + 1}단계`}</span> ${esc(label)}</span>
          <span class="btn-row" style="margin:0;">${actions.map(([text, onclick]) => `<button class="btn ${i === next ? 'primary' : ''} xs" onclick="${onclick}">${esc(text)}</button>`).join('')}</span>
        </div>`).join('')}
    </div>`;
}

function renderCareTab() {
  const { counts, care_list, pending_list, paused_visits, renewal_requests, trial_bookings } = state.dashboard;
  const banner = renderApprovalBanner();

  const pendingBanner = pending_list.length ? `
    <div class="card accent row">
      <div>
        <strong style="color:var(--sage);">신규 등록 카드 ${pending_list.length}건 도착</strong>
        <div class="tiny">회원 탭에서 수강권을 부여해 주세요.${pending_list.some(m => m.register_paid_at) ? ` 입금 확인 요청 ${pending_list.filter(m => m.register_paid_at).length}건` : ''}</div>
      </div>
      <button class="btn primary sm" onclick="setAdminTab('members')">확인</button>
    </div>` : '';

  const activeTrials = (trial_bookings || []).filter(isActiveTrial);
  const trialCards = activeTrials.map(t => {
    const payBadge = t.payment_status === 'PAID_REPORTED' ? '<span class="badge b-warn">입금 보고</span>'
      : t.payment_status === 'CONFIRMED' ? '<span class="badge b-ok">입금 확인</span>'
      : t.payment_status === 'REFUND_NEEDED' ? '<span class="badge b-over">환불 필요</span>'
      : '<span class="badge b-muted">미입금</span>';
    const stLabel = TRIAL_STATUS_LABELS[t.status] || t.status;
    const tone = state.toneByKey[`tr_${t.id}`] || 'soft';
    const tplCode = ['REJECTED', 'EXPIRED', 'CANCELLED'].includes(t.status) ? 'TRIAL_REJECT' : t.status === 'ATTENDED' ? 'TRIAL_CONVERT' : 'TRIAL_ACCEPT';
    const previewMsg = renderTpl(tplCode, tone, trialTplVars(t));
    const noshowMsg = renderTpl('TRIAL_NOSHOW', tone, trialTplVars(t));
    const cls = (state.dashboard.classes || []).find(c => c.id === t.class_id);
    const closedDay = ['REQUESTED', 'CONFIRMED'].includes(t.status)
      && [...(cls?.closed_dates || '').split(','), ...state.dashboard.studio.closed_dates.split(',')].includes(t.target_date);
    const closedMsg = closedDay ? renderTpl('CLASS_CLOSED', tone, { target_date: t.target_date, class_title: t.class_title }) : '';

    return `
      <div class="card ${t.payment_status === 'REFUND_NEEDED' ? 'warn-card' : ''}">
        <div class="row">
          <div>
            <strong>체험 · ${esc(t.name)}</strong> <span class="tiny">${esc(fmtPhone(t.phone))}</span>
            <div class="muted" style="margin-top:2px;">${esc(t.target_date)} ${esc(t.start_time)} ${esc(t.class_title)} · ${won(t.price)}</div>
            ${t.depositor_name ? `<div class="tiny">입금자명: ${esc(t.depositor_name)}</div>` : ''}
            ${t.memo ? `<div class="tiny" style="color:var(--sage); margin-top:2px;">${esc(t.memo)}</div>` : ''}
          </div>
          <div style="text-align:right; display:flex; flex-direction:column; gap:3px; align-items:flex-end;">
            <span class="badge b-info">${stLabel}</span>
            ${closedDay ? '<span class="badge b-over">휴강일</span>' : ''}
            ${payBadge}
          </div>
        </div>
        ${state.rejectTrialId === t.id ? `
          <div class="msg-box" style="margin-top:8px; white-space:normal;">
            <div class="tiny">거절 사유 선택 · 수강생 화면에 보여요</div>
            <div class="chip-row">
              ${['정원 마감', '일정 불가', '다른 시간 제안'].map(r => `<button class="chip ${state.rejectReason === r ? 'active' : ''}" onclick="state.rejectReason='${r}';render()">${r}</button>`).join('')}
            </div>
            <div class="btn-row">
              <button class="btn danger sm" onclick="decideTrial(${t.id}, 'REJECTED', '${state.rejectReason}')">거절 확정</button>
              <button class="btn sm" onclick="state.rejectTrialId=null;render()">취소</button>
            </div>
          </div>` : `
          <div class="btn-row">
            ${t.status === 'REQUESTED' ? `
              <button class="btn ${closedDay ? '' : 'primary'} sm" onclick="decideTrial(${t.id}, 'CONFIRMED', '입금 확인')">수락 · 확정</button>
              <button class="btn danger sm" onclick="state.rejectTrialId=${t.id};render()">거절</button>` : ''}
            ${t.status === 'CONFIRMED' ? `
              <button class="btn ${closedDay ? '' : 'primary'} sm" onclick="decideTrial(${t.id}, 'ATTENDED', '')">출석 완료</button>
              <button class="btn sm" onclick="decideTrial(${t.id}, 'NO_SHOW', '노쇼')">노쇼</button>
              <button class="btn sm" onclick='sendText("SMS",${jsArg(t.phone)},${jsArg(noshowMsg)})'>노쇼 문자</button>` : ''}
            ${t.status === 'ATTENDED' ? `
              <button class="btn primary sm" onclick='openConvertModal(${jsArg(t)})'>본 등록 전환</button>
              <button class="btn sm" onclick="closeTrial(${t.id})">목록에서 내리기</button>` : ''}
            ${closedDay ? `<button class="btn primary sm" onclick='sendText("SMS",${jsArg(t.phone)},${jsArg(closedMsg)})'>휴강 안내 문자</button>` : ''}
            ${t.payment_status === 'REFUND_NEEDED' ? `<button class="btn primary sm" onclick="markTrialRefunded(${t.id})">환불 완료</button>` : ''}
            <button class="btn sm" onclick='sendText("SMS",${jsArg(t.phone)},${jsArg(previewMsg)})'>${['REJECTED', 'EXPIRED', 'CANCELLED'].includes(t.status) ? '환불 문자' : t.status === 'ATTENDED' ? '전환 문자' : '확정 문자'}</button>
            <button class="btn sm" onclick='copyText(${jsArg(previewMsg)})'>복사</button>
          </div>`}
      </div>`;
  }).join('');

  const renewalCards = (renewal_requests || []).map(r => {
    if (r.status === 'REJECTED') return `
      <div class="card warn-card">
        <div class="row">
          <div>
            <strong>재등록 반려 · ${esc(r.member_name)}</strong>
            <div style="font-size:12px; margin-top:2px;">${esc(r.pass_title)} · ${won(r.amount)} · ${esc(PAY_LABELS[r.payment_method] || r.payment_method)}</div>
            <div class="tiny">입금자: ${esc(r.depositor_name || r.member_name)} · 사유: ${esc(r.decision_note)}</div>
          </div>
          <span class="badge b-over">환불 필요</span>
        </div>
        <div class="btn-row">
          <button class="btn primary sm" onclick="markRenewalRefunded(${r.id})">환불 완료</button>
        </div>
      </div>`;
    const isCashOver = ['TRANSFER', 'CASH'].includes(r.payment_method) && Number(r.amount || 0) >= 100000;
    return `
      <div class="card accent">
        <div class="row">
          <div>
            <strong style="color:var(--sage);">재등록 요청 · ${esc(r.member_name)}</strong>
            <div style="font-size:12px; margin-top:2px;">${esc(r.pass_title)} (+${r.add_days}일) · ${won(r.amount)} · ${esc(PAY_LABELS[r.payment_method] || r.payment_method)}</div>
            <div class="tiny">입금자: ${esc(r.depositor_name || r.member_name)} · ${esc(r.requested_at.slice(0,16).replace('T',' '))}</div>
          </div>
          <span class="badge b-warn">확인 대기</span>
        </div>
        ${isCashOver ? `<div class="tax-box">10만 원 이상 ${r.payment_method === 'CASH' ? '현금' : '계좌이체'} → 승인 후 5일 이내 현금영수증 발급 확인</div>` : ''}
        ${state.rejectRenewalId === r.id ? `
          <div class="msg-box" style="margin-top:8px; white-space:normal;">
            <div class="tiny">반려 사유 선택 · 수강생 화면에 보여요</div>
            <div class="chip-row">
              ${RENEWAL_REJECT_REASONS.map((reason, i) => `<button class="chip ${state.renewalRejectReason === reason ? 'active' : ''}" onclick="state.renewalRejectReason=RENEWAL_REJECT_REASONS[${i}];render()">${reason}</button>`).join('')}
            </div>
            ${state.renewalRejectReason === RENEWAL_REJECT_CUSTOM ? '<input id="renRejectNote" maxlength="50" placeholder="사유를 입력해 주세요" />' : ''}
            <label class="chk"><input type="checkbox" ${state.renewalRefund ? 'checked' : ''} onchange="state.renewalRefund=this.checked" />입금은 받았어요(환불 필요)</label>
            <div class="btn-row">
              <button class="btn danger sm" onclick='rejectRenewal(${r.id}, ${jsArg(r.member_name)}, ${jsArg(r.phone)})'>반려 확정</button>
              <button class="btn sm" onclick="state.rejectRenewalId=null;render()">취소</button>
            </div>
          </div>` : `
          <div class="btn-row">
            <button class="btn primary sm" onclick='approveRenewal(${r.id}, ${jsArg(r.member_name)}, ${jsArg(r.phone)})'>입금 확인 · 연장 승인</button>
            <button class="btn sm" onclick="state.rejectRenewalId=${r.id};state.renewalRejectReason=RENEWAL_REJECT_REASONS[0];state.renewalRefund=false;render()">반려</button>
          </div>`}
      </div>`;
  }).join('');

  const today = state.dashboard.today;
  const monthDay = iso => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const cashReceiptCards = state.dashboard.cash_receipts.map(c => {
    const paidDay = c.paid_at.slice(0, 10);
    const due = new Date(`${paidDay}T00:00:00`);
    due.setDate(due.getDate() + 5);
    const dueIso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
    return `
      <div class="card accent">
        <div class="row">
          <div>
            <strong style="color:var(--sage);">현금영수증 발급 · ${esc(c.member_name)}</strong>
            <div style="font-size:12px; margin-top:2px;">${esc(c.product_title)} · ${won(c.amount)} · ${esc(PAY_LABELS[c.payment_method] || c.payment_method)}</div>
            <div class="tiny">${monthDay(paidDay)} 수령 · ${monthDay(dueIso)}까지 발급</div>
          </div>
          ${dueIso < today ? '<span class="badge b-over">기한 지남</span>' : ''}
        </div>
        <div class="btn-row">
          <button class="btn primary sm" onclick="issueCashReceipt(${c.id})">발급 완료</button>
        </div>
      </div>`;
  }).join('');

  const careCards = care_list.map(m => {
    const tone = state.toneByKey[`m_${m.id}`] || 'soft';
    const msg = renderTpl('CARE_OVERDUE', tone, {
      name: m.name, end_date: m.status.end_date, status_label: m.status.label, remain: m.status.remain_text,
    });
    const bCls = m.status.state === 'OVERDUE' ? 'b-over' : 'b-warn';
    return `
      <div class="card ${m.contacted_today ? 'contacted' : ''}">
        <div class="row">
          <div><strong>${esc(m.name)}</strong> <span class="tiny">(${esc(m.phone_last4)})</span></div>
          <span class="badge ${bCls}">${esc(m.status.label)}</span>
        </div>
        <div class="tiny" style="margin-top:3px;">만료 ${esc(m.status.end_date)} · 잔여 ${esc(m.status.remain_text)} ${m.contacted_today ? '· <strong>오늘 안내함</strong>' : ''}</div>
        <div class="chip-row">
          <button class="chip ${tone === 'soft' ? 'active' : ''}" onclick="state.toneByKey['m_${m.id}']='soft';render()">부드럽게</button>
          <button class="chip ${tone === 'plain' ? 'active' : ''}" onclick="state.toneByKey['m_${m.id}']='plain';render()">담백하게</button>
        </div>
        <div class="msg-box">${esc(msg)}</div>
        <div class="btn-row">
          <button class="btn primary sm" onclick='sendText("SMS",${jsArg(m.phone)},${jsArg(msg)},${m.id},${jsArg(m.status.state)})'>문자</button>
          <button class="btn sm" onclick='sendText("SHARE",${jsArg(m.phone)},${jsArg(msg)},${m.id},${jsArg(m.status.state)})'>카톡 공유</button>
          <button class="btn sm" onclick='sendText("COPY",${jsArg(m.phone)},${jsArg(msg)},${m.id},${jsArg(m.status.state)})'>복사</button>
          <button class="btn sm" onclick="openPassModal('EXTEND', ${m.id})">+연장</button>
        </div>
      </div>`;
  }).join('');

  const pausedCards = paused_visits.map(m => `
      <div class="card">
        <div class="row">
          <div><strong>${esc(m.name)}</strong> <span class="tiny">(${esc(m.phone_last4)})</span></div>
          <span class="badge b-muted">홀딩 중</span>
        </div>
        <div class="tiny" style="margin-top:3px;">오늘 홀딩 중에 출석을 시도했어요.</div>
        <div class="btn-row">
          <button class="btn xs" onclick="toggleHold(${m.id}, 'PAUSED')">홀딩 해제</button>
        </div>
      </div>`).join('');

  return `
    ${renderStarterChecklist()}
    <div class="btn-row" style="margin:0 0 8px;"><button class="btn xs" onclick="openQr('qr')">출석 QR</button></div>
    ${renderRosterCard()}
    ${banner}
    <div class="kpi-grid cols-4">
      <div class="kpi"><div class="num">${counts.renewals || 0}</div><div class="lbl">재등록</div></div>
      <div class="kpi"><div class="num">${counts.trials_pending || 0}</div><div class="lbl">체험대기</div></div>
      <div class="kpi"><div class="num">${counts.overdue}</div><div class="lbl">만료 후</div></div>
      <div class="kpi"><div class="num">${counts.today_checkins}</div><div class="lbl">오늘출석</div></div>
    </div>
    ${pendingBanner}
    ${pausedCards ? `<div class="sec-title">홀딩 중 방문</div>${pausedCards}` : ''}
    ${renewalCards ? `<div class="sec-title">재등록 입금 확인</div>${renewalCards}` : ''}
    ${cashReceiptCards ? `<div class="sec-title">현금영수증 발급</div>${cashReceiptCards}` : ''}
    ${trialCards ? `<div class="sec-title">1회 체험 신청 · 진행</div>${trialCards}` : ''}
    <div class="sec-title">만료 임박 · 만료 후 케어</div>
    ${careCards || '<div class="card muted" style="text-align:center;">오늘 챙길 만료 회원이 없어요 :)</div>'}
    ${counts.dormant ? `<div class="tiny" style="grid-column:1 / -1; margin:8px 2px 0;">휴면 회원 ${counts.dormant}명은 회원 탭에서 볼 수 있어요.</div>` : ''}
  `;
}

// ---------- 강사: 시간표 탭 ----------
async function addClosedDate(classId, currentClosed) {
  const input = document.getElementById(`closeInput_${classId}`);
  const dt = input?.value.trim();
  if (!dt) return;
  const merged = Array.from(new Set([...(currentClosed ? currentClosed.split(',') : []), dt].filter(Boolean))).sort().join(',');
  await api(`/api/classes/${classId}`, { method: 'PUT', body: JSON.stringify({ closed_dates: merged }) });
  input.value = '';
  const trials = (state.dashboard.trial_bookings || []).filter(t => t.class_id === classId && t.target_date === dt && ['REQUESTED', 'CONFIRMED'].includes(t.status)).length;
  toast(trials ? `그날 체험 신청 ${trials}건이 있어요. 할 일 탭에서 안내해 주세요.` : `${dt} 휴강일이 추가됐어요.`);
  await loadDashboard();
  await loadSchedule();
  render();
}

async function removeClosedDate(classId, currentClosed, target) {
  const merged = currentClosed.split(',').filter(x => x && x !== target).join(',');
  await api(`/api/classes/${classId}`, { method: 'PUT', body: JSON.stringify({ closed_dates: merged }) });
  await loadDashboard();
  await loadSchedule();
  render();
}

async function saveStudioClosed(merged) {
  await api('/api/studio', { method: 'POST', body: JSON.stringify({ closed_dates: merged }) });
  await loadDashboard();
  await loadSchedule();
  render();
}

async function addStudioClosedDate() {
  const input = document.getElementById('studioClosedInput');
  const dt = input?.value.trim();
  if (!dt) return;
  const merged = Array.from(new Set([...state.dashboard.studio.closed_dates.split(','), dt].filter(Boolean))).sort().join(',');
  const trials = (state.dashboard.trial_bookings || []).filter(t => t.target_date === dt && ['REQUESTED', 'CONFIRMED'].includes(t.status)).length;
  await saveStudioClosed(merged);
  toast(trials ? `그날 체험 신청 ${trials}건이 있어요. 할 일 탭에서 안내해 주세요.` : `${dt} 휴무일이 추가됐어요.`);
}

function removeStudioClosedDate(target) {
  return saveStudioClosed(state.dashboard.studio.closed_dates.split(',').filter(x => x && x !== target).join(','));
}

async function toggleClassFlag(classId, field, value) {
  await api(`/api/classes/${classId}`, { method: 'PUT', body: JSON.stringify({ [field]: value }) });
  await loadDashboard();
  await loadSchedule();
  render();
}

async function deleteClass(classId) {
  if (!confirm('이 수업을 삭제할까요?')) return;
  await api(`/api/classes/${classId}`, { method: 'DELETE' });
  await loadDashboard();
  await loadSchedule();
  render();
}

function shiftScheduleMonth(delta) {
  const [y, m] = state.scheduleMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.scheduleMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  loadSchedule().then(render);
}

function renderScheduleTab() {
  const today = state.dashboard.today;
  const allClasses = state.dashboard.classes || [];
  const pastOneOff = allClasses.filter(c => c.one_off_date && c.one_off_date < today);
  const classes = allClasses.filter(c => !pastOneOff.includes(c));
  const studioClosed = state.dashboard.studio.closed_dates.split(',').filter(Boolean);
  const trialLink = getLink('trial');
  const shareMsg = `[${state.dashboard.studio.name}] 1회 체험 수업 신청 링크입니다 :)\n${trialLink}`;

  const classCard = c => {
    const closedList = (c.closed_dates || '').split(',').filter(Boolean);
    const closedMsg = renderTpl('CLASS_CLOSED', 'soft', { target_date: closedList[closedList.length - 1] || state.dashboard.today, class_title: c.title });
    return `
      <div class="card">
        <div class="row">
          <div>
            <strong>${esc(c.start_time)} ${esc(c.title)}</strong>
            <div class="tiny">${c.one_off_date ? oneOffText(c.one_off_date) : wdText(c.weekdays)} · ${c.duration_min}분${c.allow_trial ? ` · 체험 자리 ${c.capacity}명 · 체험비 ${won(c.trial_price)}` : ''}</div>
          </div>
          <span class="badge ${c.is_active ? 'b-ok' : 'b-muted'}">${c.is_active ? '운영 중' : '중지'}</span>
        </div>
        <div class="btn-row">
          <button class="btn xs" onclick="toggleClassFlag(${c.id}, 'allow_trial', ${!c.allow_trial})">체험 ${c.allow_trial ? 'ON' : 'OFF'}</button>
          <button class="btn xs" onclick="toggleClassFlag(${c.id}, 'is_active', ${!c.is_active})">${c.is_active ? '휴지' : '재개'}</button>
          <button class="btn xs" onclick='copyText(${jsArg(closedMsg)},"휴강 공지 문구를 복사했어요.")'>휴강 문구</button>
          <button class="btn xs" onclick="openFlow('class', ${c.id})">수정</button>
          <button class="btn xs danger" onclick="deleteClass(${c.id})">삭제</button>
        </div>
        ${c.one_off_date ? '' : `<div style="margin-top:8px;">
          <div class="row">
            <input id="closeInput_${c.id}" type="date" style="flex:1; padding:6px 8px; font-size:12px;" />
            <button class="btn xs" onclick="addClosedDate(${c.id}, '${esc(c.closed_dates)}')">휴강 추가</button>
          </div>
          ${closedList.length ? `<div class="chip-row">${closedList.map(dt => `<button class="chip" onclick="removeClosedDate(${c.id}, '${esc(c.closed_dates)}', '${dt}')">${dt} ✕</button>`).join('')}</div>` : ''}
        </div>`}
      </div>`;
  };
  const classCards = classes.map(classCard).join('');

  const previewRows = state.scheduleSessions.slice(0, 18).map(se => `
    <div class="row" style="padding:6px 0; border-bottom:1px solid var(--line); font-size:12px;">
      <span><strong>${se.date.slice(5)}(${WD_LABELS[se.weekday]})</strong> ${esc(se.start_time)} ${esc(se.title)}</span>
      <span class="badge ${se.remaining > 0 ? 'b-ok' : 'b-over'}">${se.booked}/${se.capacity}</span>
    </div>`).join('');

  return `
    <div class="card accent">
      <strong style="color:var(--sage);">1회 체험 신청 링크 공유</strong>
      <div class="tiny" style="margin-top:3px;">인스타 프로필·네이버 플레이스·카톡에 그대로 걸어 두세요.</div>
      <div class="btn-row">
        <button class="btn primary sm" onclick='sendText("SHARE","",${jsArg(shareMsg)})'>공유</button>
        <button class="btn sm" onclick='sendText("SMS","",${jsArg(shareMsg)})'>문자</button>
        <button class="btn sm" onclick='copyText(${jsArg(shareMsg)},"체험 링크를 복사했어요.")'>링크 복사</button>
        <button class="btn sm" onclick="openQr('trial')">QR</button>
        <button class="btn sm" onclick="setMode('trial')">미리보기</button>
      </div>
    </div>
    <div class="card">
      <strong>스튜디오 휴무일</strong>
      <div class="tiny" style="margin:3px 0 8px;">이 날은 모든 수업이 쉬어요.</div>
      <div class="row">
        <input id="studioClosedInput" type="date" style="flex:1; padding:6px 8px; font-size:12px;" />
        <button class="btn xs" onclick="addStudioClosedDate()">휴무 추가</button>
      </div>
      ${studioClosed.length ? `<div class="chip-row">${studioClosed.map(dt => `<button class="chip" onclick="removeStudioClosedDate('${dt}')">${dt} ✕</button>`).join('')}</div>` : ''}
    </div>
    <button class="btn primary block" style="grid-column:1 / -1; margin-bottom:12px;" onclick="openFlow('class')">＋ 수업 개설</button>
    <div class="sec-title">개설된 수업 (${classes.length}개)</div>
    ${classCards}
    ${pastOneOff.length ? `<details class="past-classes"><summary>지난 하루 수업 ${pastOneOff.length}개</summary>${pastOneOff.map(classCard).join('')}</details>` : ''}
    <div class="card wide">
      <div class="row">
        <button class="btn xs" onclick="shiftScheduleMonth(-1)">◀</button>
        <strong>${state.scheduleMonth} 월간 수업 미리보기</strong>
        <button class="btn xs" onclick="shiftScheduleMonth(1)">▶</button>
      </div>
      <div class="tiny" style="margin:6px 0;">총 ${state.scheduleSessions.length}개 수업 슬롯 (상위 18건 표시)</div>
      ${previewRows || '<div class="muted">해당 월 수업이 없어요.</div>'}
    </div>
  `;
}

// ---------- 강사: 회원 탭 ----------
async function toggleHold(memberId, curStatus) {
  const next = curStatus === 'PAUSED' ? 'ACTIVE' : 'PAUSED';
  try {
    const res = await api(`/api/members/${memberId}`, { method: 'PUT', body: JSON.stringify({ pass_status: next }) });
    toast(next === 'PAUSED' ? '홀딩 처리했어요.' : res.held_days ? `쉰 ${res.held_days}일만큼 만료일이 ${res.pass.end_date}로 늘었어요` : '수강을 재개했어요.');
  } catch (e) {
    toast(e.message);
  }
  await loadDashboard();
  render();
}

async function deleteMember(memberId, name) {
  const refundPending = state.dashboard.renewal_requests.some(r => r.member_id === memberId && r.refund_status === 'NEEDED');
  if (!confirm(`${name}님 정보를 삭제할까요?${refundPending ? '\n환불이 필요한 재등록 반려가 남아 있어요.' : ''}`)) return;
  await api(`/api/members/${memberId}`, { method: 'DELETE' });
  await loadDashboard();
  render();
}

function openCancelModal(memberId) {
  state.modal = { type: 'cancel', member: state.dashboard.members.find(m => m.id === memberId), refund: '0', pay: 'TRANSFER' };
  renderModal();
}

async function submitCancelPass() {
  const m = state.modal;
  if (m.busy) return;
  const refund = Number(m.refund || 0);
  m.busy = true;
  try {
    await api(`/api/members/${m.member.id}/pass/cancel`, { method: 'POST', body: JSON.stringify({ refund_amount: refund, ...(refund > 0 ? { payment_method: m.pay } : {}) }) });
    state.modal = null;
    toast(`${m.member.name}님 수강권을 취소했어요.`);
  } catch (e) {
    m.busy = false;
    toast(e.message);
  }
  await loadDashboard();
  render();
  renderModal();
}

async function restorePass(memberId, name) {
  const key = `restore:${memberId}`;
  if (pendingActions.has(key) || !confirm(`${name}님 수강권을 복원할까요?`)) return;
  pendingActions.add(key);
  try {
    await api(`/api/members/${memberId}/pass/restore`, { method: 'POST' });
    toast('수강권을 복원했어요.');
  } catch (e) {
    toast(e.message);
  } finally {
    pendingActions.delete(key);
  }
  await loadDashboard();
  render();
}

const MEMBER_FILTERS = [['ALL', '전체'], ['NORMAL', '이용 중'], ['EXPIRING', '만료 임박'], ['OVERDUE', '만료'], ['PAUSED', '홀딩'], ['PENDING', '승인 대기'], ['DORMANT', '휴면'], ['CANCELLED', '수강권 취소']];
const memberGroup = m => (m.status.dormant ? 'DORMANT' : m.status.state);

function renderMembersTab() {
  const regMsg = renderTpl('REGISTER_LINK', 'soft');
  const q = state.memberQuery.trim().toLowerCase();
  const members = state.dashboard.members;
  const groupCount = g => (g === 'ALL' ? members.length : members.filter(m => memberGroup(m) === g).length);
  const chips = MEMBER_FILTERS.filter(([g]) => g === 'ALL' || g === state.memberFilter || groupCount(g))
    .map(([g, label]) => `<button class="chip ${state.memberFilter === g ? 'active' : ''}" onclick="state.memberFilter='${g}';render()">${label} ${groupCount(g)}</button>`).join('');
  const list = members.filter(m => (state.memberFilter === 'ALL' || memberGroup(m) === state.memberFilter)
    && (!q || m.name.toLowerCase().includes(q) || m.phone_last4.includes(q)));

  const cards = list.map(m => {
    const isPending = m.status.state === 'PENDING';
    const isCancelled = m.status.state === 'CANCELLED';
    const bCls = isPending ? 'b-warn' : m.status.state === 'NORMAL' ? 'b-ok' : m.status.state === 'EXPIRING' ? 'b-warn' : m.status.state === 'OVERDUE' && !m.status.dormant ? 'b-over' : 'b-muted';
    return `
      <div class="card ${isPending ? 'accent' : ''}">
        <div class="row">
          <div>
            <strong>${esc(m.name)}</strong> <span class="tiny">${esc(fmtPhone(m.phone))}</span>
            <div class="muted" style="margin-top:2px;">
              ${isPending ? `희망: ${esc(m.preferred_pass || '-')} · 카드 제출됨` : isCancelled ? `${esc(m.pass.title)} · ${esc(m.pass.cancelled_at.slice(0, 10))} 취소` : `${esc(m.pass?.title || '-')} · 만료 ${esc(m.status.end_date)} · ${esc(m.status.remain_text)}${m.status.paused_at ? ` · 홀딩 시작 ${esc(m.status.paused_at)}` : ''}`}
            </div>
            ${m.last_renewal ? `<div class="tiny" style="color:var(--ok-tx);">최근 재등록: ${esc(m.last_renewal.confirmed_at?.slice(0,10))} (${esc(m.last_renewal.pass_title)})</div>` : ''}
            ${m.memo ? `<div class="tiny" style="color:var(--sage); margin-top:2px;">${esc(m.memo)}</div>` : ''}
            ${m.emergency_contact ? `<div class="tiny" style="margin-top:2px;">비상 연락처 ${esc([m.emergency_relation, fmtPhone(m.emergency_contact)].filter(Boolean).join(' '))}</div>` : ''}
          </div>
          <span class="badge ${bCls}">${m.status.dormant ? '휴면' : esc(m.status.label)}</span>
        </div>
        ${isPending && m.register_paid_at ? `<div style="margin-top:6px;"><span class="badge b-warn">입금 확인 요청 · 입금자명 ${esc(m.register_depositor)}</span></div>`
          : isPending && m.preferred_product_id ? '<div style="margin-top:6px;"><span class="badge b-muted">미입금</span></div>' : ''}
        <div class="btn-row">
          ${isPending ? `
            <button class="btn primary xs" onclick="openPassModal('REGISTER', ${m.id})">승인</button>` : isCancelled ? `
            <button class="btn primary xs" onclick="restorePass(${m.id}, ${jsArg(m.name)})">복원</button>
            <button class="btn xs" onclick="openPassModal('EXTEND', ${m.id})">+연장</button>` : `
            <button class="btn xs" onclick="openPassModal('EXTEND', ${m.id})">+연장</button>
            <button class="btn xs" onclick="toggleHold(${m.id}, '${m.pass?.status || 'ACTIVE'}')">${m.pass?.status === 'PAUSED' ? '홀딩 해제' : '홀딩'}</button>
            <button class="btn xs" onclick="openCancelModal(${m.id})">수강권 취소</button>`}
          <button class="btn xs" onclick="openFlow('member', ${m.id})">수정</button>
          <button class="btn xs" onclick="openMessageFor(${m.id})">메시지</button>
          <button class="btn xs danger" onclick='deleteMember(${m.id}, ${jsArg(m.name)})'>삭제</button>
        </div>
      </div>`;
  }).join('');

  return `
    ${renderApprovalBanner()}
    <div class="card accent">
      <strong style="color:var(--sage);">신규 등록 카드 링크 보내기</strong>
      <div class="btn-row">
        <button class="btn primary sm" onclick='sendText("SHARE","",${jsArg(regMsg)})'>카톡/공유</button>
        <button class="btn sm" onclick='sendText("SMS","",${jsArg(regMsg)})'>문자</button>
        <button class="btn sm" onclick='copyText(${jsArg(regMsg)},"등록 링크를 복사했어요.")'>복사</button>
        <button class="btn sm" onclick="openQr('register')">QR</button>
        <button class="btn sm" onclick="setMode('register')">미리보기</button>
      </div>
    </div>
    <button class="btn primary block" style="grid-column:1 / -1; margin-bottom:12px;" onclick="openFlow('member')">＋ 회원 직접 추가</button>
    <input id="memberSearch" placeholder="이름 또는 번호 뒤 4자리 검색" value="${esc(state.memberQuery)}" oninput="state.memberQuery=this.value;render()" />
    <div class="chip-row" style="margin:8px 0 12px;">${chips}</div>
    ${cards}
  `;
}

// ---------- 강사: 기록 탭 ----------
async function approveMakeup(logId) {
  await api(`/api/attendance/${logId}/makeup`, { method: 'POST' });
  toast('보강 인정 처리됐어요.');
  await loadDashboard();
  render();
}

function shiftHistoryMonth(delta) {
  const [y, m] = state.historyMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.historyMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  render();
}

const PAID_KIND_LABELS = { REGISTER: '등록', RENEWAL: '재등록', EXTEND: '연장', TRIAL: '체험', REFUND: '환불', REFUND_REVERSAL: '환불 취소' };
const TRIAL_STATUS_LABELS = { REQUESTED: '신청 대기', CONFIRMED: '확정', ATTENDED: '체험 완료', REJECTED: '거절됨', EXPIRED: '자동 취소', CANCELLED: '수강생 취소', NO_SHOW: '노쇼', CONVERTED: '본 등록' };
const TRIAL_PAY_LABELS = { UNPAID: '미입금', PAID_REPORTED: '입금 보고', CONFIRMED: '입금 확인', REFUND_NEEDED: '환불 필요', REFUNDED: '환불 완료' };
const CASH_RECEIPT_LABELS = { NEEDED: '현금영수증 발급 필요', ISSUED: '현금영수증 발급 완료' };
const CONTACT_CHANNEL_LABELS = { SMS: '문자', SHARE: '카톡 공유', COPY: '복사' };
// 회원에게 보낸 연락의 사유는 보낼 당시 회원 상태 코드로 저장된다
const CONTACT_REASON_LABELS = { ...Object.fromEntries(MEMBER_FILTERS), MESSAGE: '메시지 탭', GUIDE: '안내' };
const HISTORY_KINDS = [['attendance', '출석'], ['payments', '결제'], ['trials', '체험'], ['contacts', '메시지']];
const HISTORY_ROWS = {
  payments: i => `
    <div class="card row">
      <div>
        <strong>${esc(i.member_name)}</strong> <span class="tiny">${esc(i.paid_at.slice(0, 16).replace('T', ' '))}</span>
        <div class="tiny" style="margin-top:2px;">${esc(`${PAID_KIND_LABELS[i.kind] || i.kind} · ${i.product_title} · ${PAY_LABELS[i.payment_method] || i.payment_method}${CASH_RECEIPT_LABELS[i.cash_receipt_status] ? ` · ${CASH_RECEIPT_LABELS[i.cash_receipt_status]}` : ''}`)}</div>
      </div>
      <strong>${won(i.amount)}</strong>
    </div>`,
  trials: i => `
    <div class="card row">
      <div>
        <strong>${esc(i.name)}</strong> <span class="tiny">${esc(`${i.target_date} ${i.start_time}`)}</span>
        <div class="tiny" style="margin-top:2px;">${esc(`${i.class_title} · ${won(i.price)} · ${TRIAL_PAY_LABELS[i.payment_status] || i.payment_status}`)}</div>
      </div>
      <span class="badge b-info">${esc(TRIAL_STATUS_LABELS[i.status] || i.status)}</span>
    </div>`,
  contacts: i => `
    <div class="card row">
      <div>
        <strong>${esc(i.member_name)}</strong> <span class="tiny">${esc(i.sent_at.slice(0, 16).replace('T', ' '))}</span>
        <div class="tiny" style="margin-top:2px;">${esc(`${CONTACT_CHANNEL_LABELS[i.channel] || i.channel} · ${CONTACT_REASON_LABELS[i.reason] || i.reason}`)}</div>
      </div>
    </div>`,
};
const RECEIVABLE_LABELS = { REGISTER: '등록 카드', RENEWAL: '재등록', TRIAL: '체험' };

function paySummaryHtml(pay) {
  const thisMonth = state.historyMonth === state.dashboard.today.slice(0, 7);
  const waiting = thisMonth && pay.receivable.count ? ` · 확인 대기 ${pay.receivable.count}건 ${won(pay.receivable.total)}` : '';
  const lines = (sums, labels) => Object.keys(labels).filter(k => sums[k]).map(k => `<div class="row" style="padding:2px 0;"><span class="muted">${labels[k]}</span><strong>${won(sums[k])}</strong></div>`).join('');
  const methodLines = lines(pay.paid.by_method, PAY_LABELS);
  const kindLines = lines(pay.paid.by_kind, PAID_KIND_LABELS);
  const details = !state.paySummaryOpen ? '' : `
    <div class="msg-box" style="margin-top:8px; white-space:normal;">
      ${methodLines ? `<div class="tiny">수단별</div>${methodLines}` : ''}
      ${kindLines ? `<div class="tiny" style="margin-top:8px;">종류별</div>${kindLines}` : ''}
      ${methodLines || kindLines ? '' : '<div class="tiny">이 달에 받은 돈이 없어요</div>'}
      ${thisMonth && pay.receivable.count ? `
        <div class="tiny" style="margin-top:8px;">확인 대기</div>
        ${pay.receivable.items.map(i => `<div class="row" style="padding:2px 0;"><span>${esc(RECEIVABLE_LABELS[i.kind])} · ${esc(i.name)}${i.payment_status ? ` · ${i.payment_status === 'PAID_REPORTED' ? '입금 보고' : '미입금'}` : ''}</span><strong>${won(i.amount)}</strong></div>`).join('')}
        <button class="btn sm block" style="margin-top:8px;" onclick="setAdminTab('care')">할 일에서 확인</button>` : ''}
      ${thisMonth && pay.cash_receipt_needed ? `<div class="tiny" style="margin-top:8px;">현금영수증 미발급 ${pay.cash_receipt_needed}건</div>` : ''}
    </div>`;
  return `
    <div class="card">
      <button class="btn block" style="justify-content:space-between; white-space:normal;" onclick="state.paySummaryOpen=!state.paySummaryOpen;render()">
        <span>${Number(state.historyMonth.slice(5))}월 받은 돈 ${won(pay.paid.total)}${esc(waiting)}</span><span class="tiny">${state.paySummaryOpen ? '접기' : '펼치기'}</span>
      </button>
      ${details}
    </div>`;
}

async function historyTabHtml() {
  const kind = state.historyKind;
  const [data, pay] = await Promise.all([
    api(kind === 'attendance'
      ? `/api/history?month=${state.historyMonth}&status=${state.historyFilter}&q=${encodeURIComponent(state.historyQuery)}`
      : `/api/history?month=${state.historyMonth}&kind=${kind}`),
    api(`/api/payments/summary?month=${state.historyMonth}`),
  ]);
  const kindLabel = HISTORY_KINDS.find(([k]) => k === kind)[1];
  const head = `
    <div class="card row wide">
      <button class="btn xs" onclick="shiftHistoryMonth(-1)">◀</button>
      <strong>${data.month} ${kind === 'attendance' ? '출결' : kindLabel} 기록</strong>
      <button class="btn xs" onclick="shiftHistoryMonth(1)">▶</button>
    </div>
    ${paySummaryHtml(pay)}
    <div class="chip-row">
      ${HISTORY_KINDS.map(([k, label]) => `<button class="chip ${kind === k ? 'active' : ''}" onclick="state.historyKind='${k}';render()">${label}</button>`).join('')}
    </div>`;
  if (kind !== 'attendance') {
    return `${head}${data.items.map(HISTORY_ROWS[kind]).join('') || `<div class="card muted" style="text-align:center;">이 달의 ${kindLabel} 기록이 없어요.</div>`}`;
  }
  const summaryText = `[${state.dashboard.studio.name} ${data.month} 출결 요약]\n전체 ${data.kpi.total}건 / 정상 ${data.kpi.normal} / 만료·초과방문 ${data.kpi.overdue} / 보강인정 ${data.kpi.makeup}`;
  const rows = data.logs.map(l => {
    const cls = l.check_status === 'NORMAL' ? 'b-ok' : l.check_status === 'EXPIRING' ? 'b-warn' : l.check_status === 'MAKEUP_APPROVED' ? 'b-muted' : 'b-over';
    return `
      <div class="card row">
        <div>
          <strong>${esc(l.member_name)}</strong> <span class="tiny">${esc(l.checked_at.slice(0,16).replace('T',' '))}</span>
          <div class="tiny" style="margin-top:2px;">${esc(l.note || '')}</div>
        </div>
        <div style="text-align:right;">
          <span class="badge ${cls}">${esc(CHECK_LABELS[l.check_status] || l.check_status)}</span>
          ${l.check_status === 'OVERDUE_VISIT' ? `<div style="margin-top:4px;"><button class="btn xs" onclick="approveMakeup(${l.id})">보강 인정</button></div>` : ''}
        </div>
      </div>`;
  }).join('');

  return `
    ${head}
    <div class="kpi-grid cols-4">
      <div class="kpi"><div class="num">${data.kpi.total}</div><div class="lbl">전체</div></div>
      <div class="kpi"><div class="num">${data.kpi.normal}</div><div class="lbl">정상</div></div>
      <div class="kpi"><div class="num">${data.kpi.overdue}</div><div class="lbl">만료/초과</div></div>
      <div class="kpi"><div class="num">${data.kpi.makeup}</div><div class="lbl">보강인정</div></div>
    </div>
    <div class="row" style="margin-bottom:8px;">
      <input id="historyQuery" placeholder="이름/뒤 4자리 검색" value="${esc(state.historyQuery)}" onchange="state.historyQuery=this.value;render()" style="flex:1;" />
      <button class="btn sm" onclick='copyText(${jsArg(summaryText)},"월간 요약을 복사했어요.")'>요약 복사</button>
    </div>
    <div class="chip-row">
      ${[['ALL','전체'],['NORMAL','정상'],['OVERDUE_VISIT','만료/초과'],['MAKEUP_APPROVED','보강인정']].map(([v,l]) => `<button class="chip ${state.historyFilter===v?'active':''}" onclick="state.historyFilter='${v}';render()">${l}</button>`).join('')}
    </div>
    ${rows || '<div class="card muted" style="text-align:center;">해당 조건의 출석 기록이 없어요.</div>'}
  `;
}

// ---------- 강사: 설정 & 템플릿 & 위자드 ----------
function insertVarAtCursor(textareaId, token) {
  const el = document.getElementById(textareaId);
  if (!el) return;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  el.value = el.value.slice(0, start) + token + el.value.slice(end);
  el.focus();
  el.selectionStart = el.selectionEnd = start + token.length;
  el.dispatchEvent(new Event('input'));
}

async function saveTemplate(tplId) {
  const body = document.getElementById(`tplBody_${tplId}`).value;
  const title = document.getElementById(`tplTitle_${tplId}`)?.value;
  try {
    await api(`/api/templates/${tplId}`, { method: 'PUT', body: JSON.stringify({ title, body }) });
    toast('템플릿이 저장됐어요.');
    state.editingTplId = null;
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function resetTemplate(tplId) {
  try {
    await api(`/api/templates/${tplId}/reset`, { method: 'POST' });
    toast('기본 문구로 복원했어요.');
    state.editingTplId = null;
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function deleteTemplate(tplId) {
  if (!confirm('이 사용자 문구를 삭제할까요?')) return;
  await api(`/api/templates/${tplId}`, { method: 'DELETE' });
  await loadDashboard();
  render();
}

async function addCustomTemplate() {
  const title = document.getElementById('newTplTitle').value.trim();
  const body = document.getElementById('newTplBody').value.trim();
  try {
    await api('/api/templates', { method: 'POST', body: JSON.stringify({ title, body, tone: state.tplToneFilter }) });
    document.getElementById('newTplTitle').value = '';
    document.getElementById('newTplBody').value = '';
    toast('새 안내 문구가 추가됐어요.');
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  }
}

const QR_TEXT = {
  qr: ['QR 출석', '카메라로 QR을 찍고 휴대폰 뒤 4자리로 출석하세요'],
  trial: ['1회 체험 신청', '카메라로 QR을 찍고 체험 수업을 신청하세요'],
  register: ['수강 등록 카드', '카메라로 QR을 찍고 등록 카드를 작성하세요'],
  about: ['스튜디오 소개', '카메라로 QR을 찍어 스튜디오 소개를 확인하세요'],
};

function openQr(mode, print = false) {
  if (mode === 'qr') storeSet(studioKey('goyo_qr_opened'), true);
  state.modal = { type: 'qr', mode };
  renderModal();
  if (print) window.print();
}

async function changePassword() {
  const current_password = document.getElementById('pwCurrent').value;
  const new_password = document.getElementById('pwNew').value;
  try {
    await api('/api/auth/password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) });
    document.getElementById('pwCurrent').value = '';
    document.getElementById('pwNew').value = '';
    toast('비밀번호를 변경했어요.');
  } catch (e) {
    toast(e.message);
  }
}

async function logout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch (e) {
    toast(e.message);
    return;
  }
  Object.assign(state, { dashboard: null, isInstructor: false, roster: null, rosterBack: 0, rosterOpen: new Set() });
  setMode('qr');
}

async function downloadBackup() {
  const data = await api('/api/backup');
  await copyText(JSON.stringify(data, null, 2), '전체 JSON 백업을 클립보드에 복사했어요.');
}

function renderTemplateManager() {
  const templates = (state.dashboard.templates || []).filter(t => t.tone === state.tplToneFilter);
  const tplCards = templates.map(tp => {
    const isEdit = state.editingTplId === tp.id;
    return `
      <div class="card" style="padding:11px; margin-bottom:8px;">
        <div class="row">
          <div>
            <strong style="font-size:13px;">${esc(tp.title)}</strong>
            ${tp.is_custom ? '<span class="badge b-info" style="margin-left:4px;">수정됨</span>' : ''}
          </div>
          <div class="row-wrap">
            <button class="btn xs" onclick='copyText(${jsArg(tp.body)},"문구를 복사했어요.")'>복사</button>
            <button class="btn xs" onclick="state.editingTplId=${isEdit ? 'null' : tp.id};render()">${isEdit ? '닫기' : '편집'}</button>
          </div>
        </div>
        ${isEdit ? `
          <label>문구 이름</label><input id="tplTitle_${tp.id}" maxlength="40" value="${esc(tp.title)}" />
          <label>변수 칩 (탭해서 삽입)</label>
          <div class="chip-row">${TPL_VARS.filter(([tok]) => tok !== '{reason}' || tp.code === 'RENEWAL_REJECT').map(([tok, lbl]) => `<button type="button" class="chip" onclick="insertVarAtCursor('tplBody_${tp.id}','${tok}')">${lbl}</button>`).join('')}</div>
          <textarea id="tplBody_${tp.id}" rows="4" maxlength="1000">${esc(tp.body)}</textarea>
          <div class="btn-row">
            <button class="btn primary sm" onclick="saveTemplate(${tp.id})">저장</button>
            ${tp.is_builtin ? `<button class="btn sm" onclick="resetTemplate(${tp.id})">기본 복원</button>` : `<button class="btn danger sm" onclick="deleteTemplate(${tp.id})">삭제</button>`}
          </div>` : `<div class="tiny" style="margin-top:5px; white-space:pre-wrap;">${esc(tp.body)}</div>`}
      </div>`;
  }).join('');

  return `
    <div class="sec-title">자주 쓰는 안내 문구 (기본 9종 + 커스텀)</div>
    <div class="chip-row">
      <button class="chip ${state.tplToneFilter==='soft'?'active':''}" onclick="state.tplToneFilter='soft';state.editingTplId=null;render()">부드럽게</button>
      <button class="chip ${state.tplToneFilter==='plain'?'active':''}" onclick="state.tplToneFilter='plain';state.editingTplId=null;render()">담백하게</button>
    </div>
    ${tplCards}
    <div class="card">
      <strong style="font-size:13px;">+ 새 커스텀 문구 추가</strong>
      <label>문구 이름</label><input id="newTplTitle" maxlength="40" placeholder="예: 1:1 개인레슨 안내" />
      <label>내용</label><textarea id="newTplBody" rows="2" maxlength="1000" placeholder="{name}님, ..."></textarea>
      <button class="btn sm block" style="margin-top:8px;" onclick="addCustomTemplate()">문구 추가</button>
    </div>
  `;
}

function messageRows() {
  const members = state.dashboard.members.map(m => ({
    key: `m_${m.id}`, member: m, kind: m.status.state, name: m.name, phone: m.phone,
    sub: `${m.status.label} · 잔여 ${m.status.remain_text} · 만료 ${m.status.end_date || '-'}`,
  }));
  const trials = (state.dashboard.trial_bookings || []).filter(isActiveTrial).map(t => ({
    key: `t_${t.id}`, trial: t, kind: 'TRIAL', name: t.name, phone: t.phone,
    sub: `체험 ${t.target_date} ${t.start_time}`,
  }));
  return [...members, ...trials];
}

function visibleMessageRows() {
  const q = state.msgQuery.trim().toLowerCase();
  return messageRows().filter(r => (state.msgFilter === 'ALL' || r.kind === state.msgFilter)
    && (!q || r.name.toLowerCase().includes(q) || String(r.phone).replace(/\D/g, '').slice(-4).includes(q)));
}

function messageText(r) {
  const vars = r.trial ? trialTplVars(r.trial) : {
    name: r.member.name, remain: r.member.status.remain_text, end_date: r.member.status.end_date, status_label: r.member.status.label,
  };
  return fillTpl(state.msgBody, vars);
}

function renderMessageRecipients() {
  const rows = visibleMessageRows();
  const selectedCount = messageRows().filter(r => state.msgSelected.has(r.key)).length;
  const filters = [['ALL', '전체'], ['EXPIRING', '만료 임박'], ['OVERDUE', '만료 후'], ['TRIAL', '체험 신청자']];
  return `
    <div class="chip-row">
      ${filters.map(([v, l]) => `<button class="chip ${state.msgFilter === v ? 'active' : ''}" onclick="setMessageFilter('${v}')">${l}</button>`).join('')}
    </div>
    <div class="row" style="margin:6px 0;">
      <span class="tiny">${selectedCount}명 선택</span>
      <span class="row-wrap">
        <button class="btn xs" onclick="selectMessageRows(true)">전체 선택</button>
        <button class="btn xs" onclick="selectMessageRows(false)">선택 해제</button>
      </span>
    </div>
    <div id="msgList" style="max-height:260px; overflow-y:auto;">
      ${rows.map(r => `
        <div class="row" style="padding:8px 0; border-bottom:1px solid var(--line); cursor:pointer;" onclick='toggleMessageRow(${jsArg(r.key)})'>
          <div>
            <strong>${state.msgSelected.has(r.key) ? '☑' : '☐'} ${esc(r.name)}</strong> <span class="tiny">${esc(fmtPhone(r.phone))}</span>
            <div class="tiny">${esc(r.sub)}</div>
          </div>
        </div>`).join('') || '<div class="muted" style="padding:8px 0;">해당하는 사람이 없어요.</div>'}
    </div>`;
}

function renderMessagePreviews() {
  const selected = messageRows().filter(r => state.msgSelected.has(r.key));
  if (!state.msgBody.trim() || !selected.length) {
    return '<div class="card tiny">템플릿을 고르고 받는 사람을 선택하면 사람별 미리보기가 여기에 나와요.</div>';
  }
  return selected.map(r => {
    const msg = messageText(r);
    const missing = [...new Set(msg.match(/\{[a-z_]+\}/g) || [])];
    return `
      <div class="card">
        <div class="row">
          <div><strong>${esc(r.name)}</strong> <span class="tiny">${esc(fmtPhone(r.phone))}</span></div>
          ${state.msgSent.has(r.key) ? '<span class="badge b-ok">보냄</span>' : ''}
        </div>
        <div class="msg-box">${esc(msg)}</div>
        ${missing.length ? `<div class="tiny" style="margin-top:4px; color:var(--warn-tx);">채워지지 않은 항목: ${esc(missing.join(' '))}</div>` : ''}
        <div class="btn-row">
          <button class="btn primary sm" onclick='sendMessage(${jsArg(r.key)},"SMS")'>문자</button>
          <button class="btn sm" onclick='sendMessage(${jsArg(r.key)},"SHARE")'>카톡 공유</button>
          <button class="btn sm" onclick='sendMessage(${jsArg(r.key)},"COPY")'>복사</button>
        </div>
      </div>`;
  }).join('');
}

function paintMessageParts(withRecipients = true) {
  const recipients = document.getElementById('msgRecipients');
  const previews = document.getElementById('msgPreviews');
  if (!recipients || !previews) return;
  if (withRecipients) {
    const scrollTop = document.getElementById('msgList')?.scrollTop || 0;
    recipients.innerHTML = renderMessageRecipients();
    const list = document.getElementById('msgList');
    if (list) list.scrollTop = scrollTop;
  }
  previews.innerHTML = renderMessagePreviews();
}

function onMessageBody(value) {
  state.msgBody = value;
  state.msgSent.clear();
  paintMessageParts(false);
}

function pickMessageTpl(id) {
  const tp = (state.dashboard.templates || []).find(t => t.id === id);
  if (!tp) return;
  state.msgTplId = id;
  state.msgBody = tp.body;
  state.msgSent.clear();
  document.getElementById('msgBody').value = tp.body;
  render();
}

function toggleMessageRow(key) {
  if (state.msgSelected.has(key)) state.msgSelected.delete(key);
  else state.msgSelected.add(key);
  paintMessageParts();
}

function selectMessageRows(on) {
  visibleMessageRows().forEach(r => (on ? state.msgSelected.add(r.key) : state.msgSelected.delete(r.key)));
  paintMessageParts();
}

function repaintMessageRows() {
  paintMessageParts();
  document.getElementById('msgList').scrollTop = 0;
}

function setMessageFilter(filter) {
  state.msgFilter = filter;
  repaintMessageRows();
}

function openMessageFor(memberId) {
  state.msgSelected = new Set([`m_${memberId}`]);
  state.msgFilter = 'ALL';
  state.msgQuery = '';
  setAdminTab('message');
}

async function sendMessage(key, channel) {
  const r = messageRows().find(x => x.key === key);
  if (!r) return;
  if (await sendText(channel, r.phone, messageText(r), r.member?.id ?? null, 'MESSAGE')) {
    state.msgSent.add(key);
    render();
  }
}

function renderMessageTab() {
  const templates = (state.dashboard.templates || []).filter(t => t.tone === state.tplToneFilter && t.code !== 'RENEWAL_REJECT');
  return `
    <div class="sec-title">메시지 보내기</div>
    <div class="card">
      <strong>① 템플릿 고르기</strong>
      <div class="chip-row">
        <button class="chip ${state.tplToneFilter === 'soft' ? 'active' : ''}" onclick="state.tplToneFilter='soft';state.editingTplId=null;render()">부드럽게</button>
        <button class="chip ${state.tplToneFilter === 'plain' ? 'active' : ''}" onclick="state.tplToneFilter='plain';state.editingTplId=null;render()">담백하게</button>
      </div>
      <div class="chip-row">
        ${templates.map(tp => `<button class="chip ${state.msgTplId === tp.id ? 'active' : ''}" onclick="pickMessageTpl(${tp.id})">${esc(tp.title)}</button>`).join('')}
      </div>
      <label>보낼 내용 (이번 발송에만 적용돼요)</label>
      <div class="chip-row">${TPL_VARS.filter(([tok]) => tok !== '{reason}').map(([tok, lbl]) => `<button type="button" class="chip" onclick="insertVarAtCursor('msgBody','${tok}')">${lbl}</button>`).join('')}</div>
      <textarea id="msgBody" rows="5" oninput="onMessageBody(this.value)">${esc(state.msgBody)}</textarea>
    </div>
    <div class="card">
      <strong>② 받는 사람 고르기</strong>
      <input id="msgQuery" placeholder="이름 또는 번호 뒤 4자리 검색" value="${esc(state.msgQuery)}" oninput="state.msgQuery=this.value;repaintMessageRows()" style="margin-top:6px;" />
      <div id="msgRecipients">${renderMessageRecipients()}</div>
    </div>
    <div class="sec-title">③ 보내기</div>
    <div id="msgPreviews">${renderMessagePreviews()}</div>
    ${renderTemplateManager()}
  `;
}

function renderAboutSettings() {
  const s = state.dashboard.studio;
  const demo = state.studio.is_demo;
  const link = getLink('about');
  const shareMsg = `[${s.name}] 스튜디오 소개 링크입니다 :)\n${link}`;
  const photos = state.about?.photos;
  const items = demo ? INTRO_STEPS.slice(0, 3) : INTRO_STEPS;
  const thumb = id => `
    <div class="about-thumb">
      <img src="${esc(photoUrl(id))}" alt="" />
      <button class="btn xs danger" onclick="deletePhoto(${id})">삭제</button>
    </div>`;
  const filePick = (kind, label) => `
    <button class="btn sm" onclick="this.nextElementSibling.click()">${label}</button>
    <input type="file" accept="image/*" hidden onchange="uploadPhoto('${kind}', this)" />`;
  const photoCard = demo ? '<div class="tiny" style="margin-top:8px;">사진과 링크는 데모에서는 쓸 수 없어요.</div>' : !photos ? '' : `
    <div class="tiny" style="margin-top:10px;">프로필 사진</div>
    <div class="btn-row" style="margin-top:4px;">
      ${photos.profile ? thumb(photos.profile) : ''}
      ${filePick('PROFILE', photos.profile ? '바꾸기' : '추가')}
    </div>
    <div class="tiny" style="margin-top:10px;">스튜디오 사진 (${photos.studio.length}/5)</div>
    <div class="btn-row" style="margin-top:4px;">
      ${photos.studio.map(thumb).join('')}
      ${photos.studio.length < 5 ? filePick('STUDIO', '추가') : ''}
    </div>`;
  const empty = !s.intro_tagline && !s.intro_studio && !s.intro_instructor;
  return `
    <div class="card accent wide">
      <strong style="color:var(--sage);">소개 페이지 링크</strong>
      <div class="tiny" style="margin-top:3px; word-break:break-all;">${esc(link)}</div>
      <div class="btn-row">
        <button class="btn primary sm" onclick="openQr('about')">QR</button>
        <button class="btn sm" onclick="setMode('about')">미리보기</button>
        <button class="btn sm" onclick='copyText(${jsArg(link)},"소개 링크를 복사했어요.")'>링크 복사</button>
        <button class="btn sm" onclick='sendText("SHARE","",${jsArg(shareMsg)})'>공유</button>
      </div>
    </div>
    <div class="card wide">
      <strong>소개 페이지</strong>
      <div class="tiny">${empty ? '아직 소개글이 없어요. ' : ''}항목을 누르면 그 항목만 고칠 수 있어요.</div>
      ${items.map(st => `
        <div class="row flow-sum" onclick='openFlow("settingsEdit",${jsArg(st.key)})'>
          <span class="muted">${st.label}</span><strong class="flow-val">${esc(flowShow(st, s[st.key]))}</strong>
        </div>`).join('')}
      ${photoCard}
    </div>`;
}

function renderSettingsTab() {
  const s = state.dashboard.studio;
  const qrLink = getLink('qr');
  return `
    <div class="card accent wide">
      <strong style="color:var(--sage);">입구 QR 출석 링크</strong>
      <div class="qr-box" style="width:180px; margin-top:8px;">${qrSvg(qrLink)}</div>
      <div class="tiny" style="margin-top:3px; word-break:break-all;">${esc(qrLink)}</div>
      <div class="btn-row">
        <button class="btn primary sm" onclick="openQr('qr')">크게 보기</button>
        <button class="btn sm" onclick="openQr('qr', true)">인쇄</button>
        <button class="btn sm" onclick='copyText(${jsArg(qrLink)},"출석 링크를 복사했어요.")'>링크 복사</button>
        <button class="btn sm" onclick='sendText("SHARE","",${jsArg(qrLink)})'>공유</button>
        <button class="btn sm" onclick="setMode('qr')">미리보기</button>
      </div>
    </div>
    ${renderAboutSettings()}
    <div class="card accent row">
      <div><strong style="color:var(--sage);">처음부터 다시 설정</strong><div class="tiny">기본 정보·송금 계좌·안내 기준을 차례로 점검해요.</div></div>
      <button class="btn primary sm" onclick="openFlow('settings')">시작</button>
    </div>
    <div class="card wide">
      <strong>스튜디오 정보 · 송금 연결 · 규칙</strong>
      <div class="tiny">항목을 누르면 그 항목만 고칠 수 있어요.</div>
      <div class="row flow-sum" style="cursor:default;"><span class="muted">스튜디오 코드</span><strong class="flow-val">${esc(s.code)}</strong></div>
      ${STUDIO_STEPS.map(st => `
        <div class="row flow-sum" onclick='openFlow("settingsEdit",${jsArg(st.key)})'>
          <span class="muted">${st.label}</span><strong class="flow-val">${esc(flowShow(st, s[st.key]))}</strong>
        </div>`).join('')}
    </div>

    ${renderProductSettings()}

    <div class="card accent row">
      <div><strong style="color:var(--sage);">안내 문구</strong><div class="tiny">안내 문구는 [메시지] 탭에서 관리해요.</div></div>
      <button class="btn primary sm" onclick="setAdminTab('message')">이동</button>
    </div>

    ${state.studio.is_demo ? '' : `
    <div class="card">
      <strong>비밀번호 변경</strong>
      <div class="tiny" style="word-break:break-all;">로그인 이메일: ${esc(state.dashboard.studio.owner_email)}</div>
      <label>현재 비밀번호</label><input id="pwCurrent" type="password" autocomplete="current-password" />
      <label>새 비밀번호 (8자 이상)</label><input id="pwNew" type="password" autocomplete="new-password" />
      <div class="btn-row">
        <button class="btn primary sm" style="flex:1;" onclick="changePassword()">비밀번호 변경</button>
        <button class="btn sm" style="flex:1;" onclick="logout()">로그아웃</button>
      </div>
    </div>`}

    <div class="card">
      <div class="btn-row" style="margin-top:0;">
        <button class="btn sm" style="flex:1;" onclick="downloadBackup()">JSON 백업 복사</button>
        ${state.studio.is_demo ? `<button class="btn danger sm" style="flex:1;" onclick="if(confirm('데모 데이터로 초기화할까요? 현재 데이터가 모두 지워져요.'))api('/api/reset',{method:'POST'}).then(async()=>{await loadDashboard();render(false);toast('데모 데이터로 초기화했어요.');})">데모 초기화</button>` : ''}
      </div>
    </div>
  `;
}

const PASS_TYPE_LABELS = { BOTH: '횟수권', WEEKLY: '주 N회권', PERIOD: '기간권' };
const productSummary = p => [
  p.pass_type === 'BOTH' ? `${p.total_count}회` : p.pass_type === 'WEEKLY' ? `주 ${p.weekly_limit}회` : '',
  `${p.days}일`, won(p.price),
].filter(Boolean).join(' · ');

function renderProductSettings() {
  const rows = state.dashboard.products.map(p => `
    <div class="row flow-sum" onclick="openFlow('product', ${p.id})">
      <span class="muted">${esc(p.title)}${p.is_active ? '' : ' <span class="badge b-muted">숨김</span>'}</span>
      <strong class="flow-val">${esc(productSummary(p))}</strong>
    </div>`).join('');
  return `
    <div class="card wide">
      <strong>수강권과 가격</strong>
      <div class="tiny">항목을 누르면 고칠 수 있어요. 숨긴 수강권은 수강생 화면과 승인 버튼에 나오지 않아요.</div>
      ${rows}
      <button class="btn primary block" style="margin-top:10px;" onclick="openFlow('product')">＋ 수강권 추가</button>
    </div>`;
}

const productBody = (p, is_active) => ({
  title: p.title, pass_type: p.pass_type, days: p.days, price: p.price,
  ...(is_active === undefined ? {} : { is_active }),
  ...(p.pass_type === 'BOTH' ? { total_count: p.total_count } : {}),
  ...(p.pass_type === 'WEEKLY' ? { weekly_limit: p.weekly_limit } : {}),
});

async function finishProductEdit(message) {
  state.flow = null;
  closeFlow();
  toast(message);
  await loadDashboard();
  render();
}

async function toggleProduct(id) {
  const p = state.dashboard.products.find(x => x.id === id);
  try {
    await api(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(productBody(p, !p.is_active)) });
    await finishProductEdit(p.is_active ? '수강권을 숨겼어요.' : '수강권을 다시 보이게 했어요.');
  } catch (e) {
    toast(e.message);
  }
}

async function deleteProduct(id) {
  const p = state.dashboard.products.find(x => x.id === id);
  if (!confirm(`'${p.title}' 수강권을 삭제할까요? 이미 접수된 재등록 요청은 그대로 유지돼요.`)) return;
  try {
    await api(`/api/products/${id}`, { method: 'DELETE' });
    await finishProductEdit('수강권을 삭제했어요.');
  } catch (e) {
    toast(e.message);
  }
}

const intInRange = (low, high, msg) => v => (Number.isInteger(v) && v >= low && v <= high ? '' : msg);
const PRODUCT_STEPS = [
  { key: 'pass_type', label: '유형', title: '어떤 수강권이에요?', hint: '횟수권은 정해진 횟수만큼, 주 N회권은 일주일에 N번까지, 기간권은 기간 동안 자유롭게 다녀요.', kind: 'choice', options: Object.entries(PASS_TYPE_LABELS), show: v => PASS_TYPE_LABELS[v] },
  { key: 'title', label: '이름', title: '수강권 이름을 알려 주세요', hint: '예: 10회권 (20자까지)', kind: 'text', maxlength: 20, check: v => (v.length <= 20 ? '' : '이름은 20자까지예요.') },
  { key: 'total_count', label: '횟수', title: '몇 회권이에요?', kind: 'preset', input: 'number', num: true, when: d => d.pass_type === 'BOTH', options: [10, 20, 30].map(n => [n, `${n}회`]), check: intInRange(1, 999, '1~999 사이 정수로 입력해 주세요.'), show: v => `${v}회` },
  { key: 'weekly_limit', label: '주당 횟수', title: '일주일에 몇 번이에요?', kind: 'preset', input: 'number', num: true, when: d => d.pass_type === 'WEEKLY', options: [2, 3, 5].map(n => [n, `주 ${n}회`]), check: intInRange(1, 7, '1~7 사이 정수로 입력해 주세요.'), show: v => `주 ${v}회` },
  { key: 'days', label: '기간', title: '며칠 동안 쓸 수 있어요?', kind: 'preset', input: 'number', num: true, options: [30, 60, 90].map(n => [n, `${n}일`]), check: intInRange(1, 730, '1~730일 사이 정수로 입력해 주세요.'), show: v => `${v}일` },
  { key: 'price', label: '가격', title: '가격은 얼마예요?', kind: 'preset', input: 'number', num: true, options: [140000, 180000, 220000].map(n => [n, won(n)]), check: intInRange(1000, 10000000, '1,000원~10,000,000원 사이로 입력해 주세요.'), show: won },
];

const PASS_END_MAX_DAYS = 365 * 5;
const dateAfter = days => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const YES_NO = label => [[true, label], [false, '아니요']];

const STUDIO_STEPS = [
  { key: 'name', label: '스튜디오 이름', title: '스튜디오 이름을 알려 주세요', kind: 'text', maxlength: 60, editOnly: true },
  { key: 'instructor_name', label: '강사 호칭', title: '수강생이 부를 강사 호칭이 뭐예요?', hint: '예: 고요 원장, 김고요 선생님', kind: 'text', maxlength: 30 },
  { key: 'categories', label: '종목', title: '어떤 수업을 하세요?', kind: 'preset', maxlength: 60, input: 'text', optional: true, options: [['필라테스', '필라테스'], ['요가', '요가'], ['바레', '바레']] },
  { key: 'phone', label: '연락처', title: '스튜디오 연락처를 알려 주세요', kind: 'tel', optional: true, check: v => (isPhone(v) ? '' : '전화번호(02-123-4567, 010-1234-5678)로 입력해 주세요.'), show: fmtPhone },
  { key: 'phone_public', label: '연락처 공개', title: '수강생에게 연락처를 보여 줄까요?', hint: '켜면 소개 페이지와 내 수강권 화면에 전화·문자 버튼이 나와요.', kind: 'choice', options: YES_NO('예, 보여 줄게요'), show: v => (v ? '공개' : '비공개') },
  { key: 'studio_guide', label: '위치·주차·복장 안내', title: '위치·주차·복장 안내를 적어 주세요', hint: '안내 문자의 {studio_guide}와 스튜디오 소개 페이지에 보여요.', kind: 'textarea', maxlength: 500, optional: true },
  { key: 'bank_name', label: '은행', title: '송금받을 은행을 골라 주세요', kind: 'preset', maxlength: 20, input: 'text', optional: true, options: ['카카오뱅크', '토스뱅크', '케이뱅크', '국민', '신한', '우리', '하나', '농협', '기업', '우체국', '새마을금고', 'SC제일'].map(b => [b, b]) },
  { key: 'bank_account', label: '계좌번호', title: '계좌번호를 입력해 주세요', kind: 'text', digits: true, maxlength: 16, check: v => (/^\d{7,16}$/.test(v) ? '' : '계좌번호는 숫자 7~16자리로 입력해 주세요.'), optional: true },
  { key: 'bank_holder', label: '예금주', title: '예금주 이름을 입력해 주세요', kind: 'text', maxlength: 30, optional: d => !d.bank_account, emptyError: '예금주를 입력해 주세요.' },
  { key: 'toss_link_enabled', label: '토스 송금 버튼', title: '토스 바로 송금 버튼을 보여 줄까요?', hint: '계좌 복사는 항상 보여요.', kind: 'choice', options: YES_NO('예, 보여 줄게요'), show: v => (v ? '표시' : '숨김') },
  { key: 'kakaopay_url', label: '카카오페이 링크', title: '카카오페이 송금 링크가 있나요?', hint: 'https://qr.kakaopay.com/...', kind: 'text', maxlength: 300, check: v => (/^https:\/\/(qr|link)\.kakaopay\.com\/[A-Za-z0-9._~/?=&%-]*$/.test(v) ? '' : 'https://qr.kakaopay.com/ 또는 https://link.kakaopay.com/ 으로 시작하는 주소를 입력해 주세요.'), optional: true },
  { key: 'grace_days', label: '재등록 유예 기간', title: '만료 후 며칠까지 남은 횟수를 이어 줄까요?', hint: '이 기간 안에 재등록하면 남은 횟수가 새 수강권에 더해져요. 0이면 만료일에 바로 소멸해요.', kind: 'preset', input: 'number', num: true, options: [0, 3, 7, 14].map(n => [n, `${n}일`]), check: intInRange(0, 365, '0~365 사이의 정수로 입력해 주세요.'), show: v => `${v}일` },
  { key: 'remind_days', label: '만료 임박 기준', title: '만료 며칠 전부터 알려 드릴까요?', kind: 'preset', input: 'number', num: true, options: [3, 5, 7, 10].map(n => [n, `${n}일`]), check: intInRange(0, 60, '0~60 사이의 정수로 입력해 주세요.'), show: v => `${v}일` },
  { key: 'remind_count', label: '잔여 임박 기준', title: '잔여 몇 회부터 알려 드릴까요?', kind: 'preset', input: 'number', num: true, options: [1, 2, 3].map(n => [n, `${n}회`]), check: intInRange(0, 50, '0~50 사이의 정수로 입력해 주세요.'), show: v => `${v}회` },
  { key: 'renewal_guide', label: '연장 기준 안내', title: '재등록 안내 문구를 적어 주세요', kind: 'textarea', maxlength: 300, optional: true },
  { key: 'hold_guide', label: '홀딩 규칙', title: '홀딩(일시정지) 규칙을 적어 주세요', hint: '300자까지예요. 내 수강권 화면에 보여요.', kind: 'textarea', maxlength: 300, optional: true, placeholder: '수강권 1개당 1회, 최대 2주까지 가능해요. 하루 전까지 알려 주세요.', check: v => (v.length <= 300 ? '' : '300자 이내로 입력해 주세요.') },
];

const isHttpsLink = v => /^https:\/\/[^\s\x00-\x1f\x7f]+$/.test(v);
const linkCheck = v => (isHttpsLink(v) && v.length <= 300 ? '' : 'https://로 시작하는 주소를 300자 이내로 입력해 주세요.');
const VERIFY_CHANNELS = [
  ['instagram', '인스타그램', '인스타그램 프로필', '예: https://www.instagram.com/goyo_studio'],
  ['naver', '네이버 플레이스', '네이버 플레이스', '예: https://naver.me/abc123'],
  ['kakao', '카카오맵', '카카오맵 장소', '예: https://place.map.kakao.com/12345678'],
  ['blog', '블로그', '블로그', '예: https://blog.naver.com/goyo_studio'],
  ['facebook', '페이스북', '페이스북 페이지', '예: https://www.facebook.com/goyo.studio'],
  ['etc', '그 밖의 홈페이지', '홈페이지', 'https://로 시작하는 주소예요.'],
];
const INTRO_STEPS = [
  { key: 'intro_tagline', label: '한 줄 소개', title: '스튜디오를 한 줄로 소개해 주세요', hint: '60자까지예요.', kind: 'text', maxlength: 60, optional: true, check: v => (v.length <= 60 ? '' : '60자 이내로 입력해 주세요.') },
  { key: 'intro_studio', label: '스튜디오 소개글', title: '스튜디오를 소개해 주세요', hint: '1000자까지예요.', kind: 'textarea', maxlength: 1000, optional: true, check: v => (v.length <= 1000 ? '' : '1000자 이내로 입력해 주세요.') },
  { key: 'intro_instructor', label: '강사 소개글', title: '강사를 소개해 주세요', hint: '1000자까지예요.', kind: 'textarea', maxlength: 1000, optional: true, check: v => (v.length <= 1000 ? '' : '1000자 이내로 입력해 주세요.') },
  { key: 'link_instagram', label: '인스타그램', title: '인스타그램 주소가 있나요?', hint: 'https://로 시작하는 주소예요.', kind: 'text', maxlength: 300, optional: true, check: linkCheck },
  { key: 'link_kakao', label: '카카오톡 채널', title: '카카오톡 채널 주소가 있나요?', hint: 'https://로 시작하는 주소예요.', kind: 'text', maxlength: 300, optional: true, check: linkCheck },
  { key: 'link_map', label: '지도', title: '지도 링크가 있나요?', hint: 'https://로 시작하는 주소예요.', kind: 'text', maxlength: 300, optional: true, check: linkCheck },
];

const PAYEE_KEYS = ['bank_name', 'bank_account', 'bank_holder', 'bank_info', 'kakaopay_url'];
const PAYEE_PASSWORD_STEP = {
  key: 'current_password', label: '현재 비밀번호', title: '송금 받는 곳을 바꾸려면 현재 비밀번호를 입력해 주세요', kind: 'password', maxlength: 128, hidden: true,
  when: d => PAYEE_KEYS.some(k => (d[k] ?? '') !== (state.dashboard.studio[k] ?? '')),
};

const CLASS_STEPS = [
  { key: 'title', label: '수업명', title: '수업 이름을 알려 주세요', hint: '예: 저녁 바레 코어', kind: 'text', maxlength: 40 },
  { key: 'repeat', label: '반복', title: '매주 반복하는 수업인가요?', kind: 'choice', options: [[true, '매주 반복'], [false, '하루만']], show: v => (v ? '매주 반복' : '하루만') },
  { key: 'one_off_date', label: '날짜', title: '언제 열어요?', kind: 'date', when: d => d.repeat === false, check: v => (v >= dateAfter(0) ? '' : '오늘 이후 날짜를 골라 주세요.') },
  {
    key: 'weekdays', label: '요일', title: '무슨 요일에 열어요?', when: d => d.repeat !== false, hint: '묶음을 고르면 바로 넘어가요. 하나씩 고르려면 요일을 누른 뒤 [다음]을 눌러 주세요.', kind: 'multi',
    options: [['1,2,3,4,5,6', '매일(월~토)'], ['1,3,5', '주 3회(월수금)'], ['2,4', '주 2회(화목)'], ['6,7', '주말']],
    items: Object.entries(WD_LABELS), show: wdText,
  },
  { key: 'start_time', label: '시작 시간', title: '몇 시에 시작해요?', kind: 'preset', input: 'time', options: ['07:00', '10:00', '19:00'].map(t => [t, t]), check: v => (/^\d{2}:\d{2}$/.test(v) ? '' : '시간을 확인해 주세요.') },
  { key: 'duration_min', label: '수업 길이', title: '수업은 몇 분이에요?', kind: 'preset', input: 'number', num: true, options: [50, 60, 75, 90].map(n => [n, `${n}분`]), check: intInRange(10, 600, '10~600분 사이로 입력해 주세요.'), show: v => `${v}분` },
  { key: 'allow_trial', label: '1회 체험', title: '1회 체험 신청을 받을까요?', kind: 'choice', options: YES_NO('예, 받을게요'), show: v => (v ? '받음' : '안 받음') },
  { key: 'capacity', label: '체험 자리', title: '체험을 몇 명까지 받을까요?', kind: 'preset', input: 'number', num: true, when: d => d.allow_trial, options: [4, 6, 8, 10].map(n => [n, `${n}명`]), check: intInRange(1, 1000, '1~1000명 사이로 입력해 주세요.'), show: v => `${v}명` },
  { key: 'trial_price', label: '체험비', title: '1회 체험비는 얼마예요?', kind: 'preset', input: 'number', num: true, when: d => d.allow_trial, options: [20000, 25000, 30000, 35000].map(n => [n, won(n)]), check: intInRange(0, 10000000, '0~10,000,000원 사이로 입력해 주세요.'), show: won },
];

const memberSteps = () => [
  {
    key: 'paste', title: '한 줄로 붙여넣을까요?', hint: '예: 이수진 010-5555-7777 10회권 2027-01-31 — 없으면 건너뛰세요.', kind: 'text', optional: true, hidden: true,
    parse: d => {
      let rest = d.paste;
      const take = re => {
        const m = rest.match(re);
        rest = rest.replace(re, ' ');
        return m;
      };
      const weekly = take(/주\s*(\d+)\s*회권?/);
      const count = take(/(\d+)\s*회권?/);
      const end = take(/\d{4}-\d{2}-\d{2}/);
      const tokens = rest.split(/\s+/).filter(Boolean);
      const phone = tokens.find(t => /^01\d[\d-]{7,}$/.test(t));
      Object.assign(d, {
        phone: phone || '',
        name: tokens.find(t => /[^\d-]/.test(t)) || '',
        pass_type: weekly ? 'WEEKLY' : count ? 'BOTH' : undefined,
        weekly_limit: weekly ? Number(weekly[1]) : undefined,
        total_count: !weekly && count ? Number(count[1]) : undefined,
        end_date: end ? end[0] : undefined,
      });
    },
  },
  { key: 'name', label: '이름', title: '회원 이름을 알려 주세요', kind: 'text', maxlength: 30 },
  { key: 'phone', label: '연락처', title: '연락처를 입력해 주세요', kind: 'tel', check: v => (isMobile(v) ? '' : '휴대폰 번호(010-1234-5678)로 입력해 주세요.') },
  { key: 'pass_type', label: '수강권', title: '어떤 수강권이에요?', kind: 'choice', options: [['BOTH', '횟수권'], ['WEEKLY', '주 N회'], ['PERIOD', '매일 자유']], show: v => ({ BOTH: '횟수권', WEEKLY: '주 N회', PERIOD: '매일 자유' }[v]) },
  { key: 'total_count', label: '횟수', title: '몇 회권이에요?', kind: 'preset', input: 'number', num: true, when: d => d.pass_type === 'BOTH', options: [10, 20, 30].map(n => [n, `${n}회`]), check: intInRange(1, 999, '1~999 사이 정수로 입력해 주세요.'), show: v => `${v}회` },
  { key: 'remaining_count', label: '남은 횟수', title: '남은 횟수는 몇 회예요?', hint: '새로 등록하는 회원이면 그대로 두세요.', kind: 'number', num: true, optional: true, when: d => d.pass_type === 'BOTH', check: (v, d) => (Number.isInteger(v) && v >= 0 && v <= (d.total_count ?? 10) ? '' : '0회 이상 총 횟수 이하로 입력해 주세요.'), show: v => `${v}회` },
  { key: 'weekly_limit', label: '주당 횟수', title: '일주일에 몇 번이에요?', kind: 'preset', input: 'number', num: true, when: d => d.pass_type === 'WEEKLY', options: [2, 3].map(n => [n, `주 ${n}회`]), check: intInRange(1, 7, '1~7 사이 정수로 입력해 주세요.'), show: v => `주 ${v}회` },
  { key: 'end_date', label: '만료일', title: '만료일은 언제예요?', hint: '직접 고르면 [다음]을 눌러 주세요. 건너뛰면 30일 뒤로 정해져요.', kind: 'preset', input: 'date', optional: true, options: [30, 60, 90].map(n => [dateAfter(n), `${n}일 뒤`]), check: v => (v <= dateAfter(PASS_END_MAX_DAYS) ? '' : '만료일은 오늘 기준 5년 안으로 입력해 주세요.') },
];

const flowEmpty = v => v === undefined || v === null || v === '' || Number.isNaN(v);
const flowOptional = st => (typeof st.optional === 'function' ? st.optional(state.flow.draft) : st.optional);
const flowMissing = () => flowActive().find(st => !flowOptional(st) && flowEmpty(state.flow.draft[st.key]));
const flowActive = () => state.flow.steps.filter(st => !st.when || st.when(state.flow.draft));
const flowStep = () => {
  const act = flowActive();
  return act.find(st => st.key === state.flow.cur) || act[0];
};
const flowShow = (st, v) => (st.show ? (flowEmpty(v) ? '-' : st.show(v)) : (flowEmpty(v) ? '-' : String(v)));

async function saveStudioDraft(d, message) {
  const changed = Object.fromEntries(state.flow.steps.map(st => [st.key, d[st.key]]));
  await api('/api/studio', { method: 'POST', body: JSON.stringify(changed) });
  toast(message);
  await loadDashboard();
  render();
}

function buildFlow(kind, arg) {
  const studio = state.dashboard?.studio;
  if (kind === 'create') {
    return {
      key: 'create', draft: { name: '', code: '', owner_email: '', password: '', password2: '', owner_phone: '', verify_kinds: '' }, noSummary: true, submitLabel: '스튜디오 만들기',
      steps: [
        { key: 'name', title: '스튜디오 이름을 알려 주세요', hint: '예: 고요 필라테스', kind: 'text', maxlength: 60 },
        { key: 'code', title: '스튜디오 코드를 정해 주세요', hint: '영문 소문자·숫자·하이픈 3~30자예요. QR·공유 링크에 들어가며 만든 뒤에는 바꿀 수 없어요.', kind: 'text', maxlength: 30, check: v => (/^[a-z0-9-]{3,30}$/.test(v.toLowerCase()) ? '' : '영문 소문자·숫자·하이픈 3~30자로 입력해 주세요.') },
        { key: 'owner_email', title: '로그인에 쓸 이메일을 알려 주세요', hint: '이 이메일과 비밀번호로 로그인해요. 수강생에게는 보이지 않아요.', kind: 'email', maxlength: 254, check: v => (/^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v) ? '' : '이메일을 name@example.com 형식의 영문 주소로 입력해 주세요.') },
        { key: 'password', title: '비밀번호를 정해 주세요', hint: '8자 이상이에요.', kind: 'password', maxlength: 128, check: v => (v.length >= 8 ? '' : '비밀번호는 8자 이상이어야 해요.') },
        { key: 'password2', title: '비밀번호를 한 번 더 입력해 주세요', kind: 'password', maxlength: 128, check: (v, d) => (v === d.password ? '' : '비밀번호 확인이 일치하지 않아요.') },
        { key: 'owner_phone', title: '강사님 휴대폰 번호를 알려 주세요', hint: '운영자가 본인 확인에만 쓰고 수강생에게는 보이지 않아요.', kind: 'tel', check: v => (isMobile(v) ? '' : '휴대폰 번호(010-1234-5678)로 입력해 주세요.'), show: fmtPhone },
        { key: 'verify_kinds', title: '쓰고 있는 SNS·페이지를 골라 주세요', hint: '여러 곳이면 모두 골라 주세요. 없으면 고르지 않고 [스튜디오 만들기]를 누르면 돼요. 운영자가 스튜디오 확인에만 쓰고 수강생에게는 보이지 않아요.', kind: 'multi', items: VERIFY_CHANNELS, optional: true },
        ...VERIFY_CHANNELS.map(([kind, , noun, hint]) => ({ key: `verify_channel_${kind}`, when: d => d.verify_kinds.split(',').includes(kind), title: `${noun} 링크를 붙여 넣어 주세요`, hint, kind: 'text', maxlength: 300, check: v => linkCheck(v) || (/\p{C}/u.test(v) ? '보이지 않는 문자가 섞여 있어요. 지우고 다시 붙여 넣어 주세요.' : '') })),
      ],
      submit: async d => {
        const kinds = d.verify_kinds.split(',');
        const verify_channels = VERIFY_CHANNELS.filter(([kind]) => kinds.includes(kind)).map(([kind]) => d[`verify_channel_${kind}`]);
        const res = await api('/api/studios', { method: 'POST', body: JSON.stringify({ name: d.name, code: d.code.toLowerCase(), password: d.password, owner_email: d.owner_email, owner_phone: d.owner_phone, verify_channels }) });
        state.flow = null;
        if (await enterStudio(res.studio.code, 'admin', res.studio) && state.dashboard) openFlow('settings');
      },
    };
  }
  if (kind === 'settings') {
    return {
      key: 'settings', draft: { ...studio, phone: fmtPhone(studio.phone) }, steps: [...STUDIO_STEPS.filter(st => !st.editOnly), PAYEE_PASSWORD_STEP], submitLabel: '저장하고 완료',
      summaryExtra: d => `
        <label>만료 안내 말투 미리보기</label>
        ${[['soft', '부드럽게'], ['plain', '담백하게']].map(([tone, lbl]) => `
          <div class="tiny" style="margin-top:6px;">${lbl}</div>
          <div class="msg-box">${esc(renderTpl('CARE_OVERDUE', tone, { name: '김고요', studio: d.name, end_date: state.dashboard.today, status_label: '만료 임박', remain: '2회' }))}</div>`).join('')}`,
      submit: d => saveStudioDraft(d, '스튜디오 설정이 완료됐어요!'),
    };
  }
  if (kind === 'settingsEdit') {
    return {
      key: `settingsEdit:${arg}`, draft: { ...studio, phone: fmtPhone(studio.phone) }, steps: [...[...STUDIO_STEPS, ...INTRO_STEPS].filter(st => st.key === arg || (arg === 'bank_account' && !studio.bank_holder && st.key === 'bank_holder')), ...(PAYEE_KEYS.includes(arg) ? [PAYEE_PASSWORD_STEP] : [])], noSummary: true, submitLabel: '저장',
      submit: d => saveStudioDraft(d, '저장됐어요.'),
    };
  }
  if (kind === 'class') {
    const editing = arg ? state.dashboard.classes.find(c => c.id === Number(arg)) : null;
    if (editing) {
      return {
        key: `class:${editing.id}`, draft: { ...editing, repeat: !editing.one_off_date }, submitLabel: '저장', startAt: '_summary',
        steps: CLASS_STEPS.filter(st => !['repeat', 'one_off_date'].includes(st.key) && !(editing.one_off_date && st.key === 'weekdays')),
        submit: async d => {
          await api(`/api/classes/${editing.id}`, {
            method: 'PUT',
            body: JSON.stringify({ title: d.title, ...(editing.one_off_date ? {} : { weekdays: d.weekdays }), start_time: d.start_time, duration_min: d.duration_min, capacity: d.capacity, trial_price: d.trial_price, allow_trial: !!d.allow_trial }),
          });
          toast('수업을 저장했어요.');
          await loadDashboard();
          await loadSchedule();
          render();
        },
      };
    }
    return {
      key: 'class', draft: { weekdays: '1,3,5' }, steps: CLASS_STEPS, submitLabel: '수업 추가',
      submit: async d => {
        await api('/api/classes', {
          method: 'POST',
          body: JSON.stringify({ title: d.title, ...(d.repeat ? { weekdays: d.weekdays } : { one_off_date: d.one_off_date }), start_time: d.start_time, duration_min: d.duration_min, capacity: d.capacity, trial_price: d.allow_trial ? d.trial_price : 25000, allow_trial: d.allow_trial }),
        });
        toast(`'${d.title}' 수업이 개설되었어요.`);
        await loadDashboard();
        await loadSchedule();
        render();
      },
    };
  }
  if (kind === 'product') {
    const editing = arg ? state.dashboard.products.find(p => p.id === Number(arg)) : null;
    return {
      key: editing ? `product:${editing.id}` : 'product', draft: editing ? { ...editing } : {}, steps: PRODUCT_STEPS, submitLabel: editing ? '저장' : '수강권 추가',
      startAt: editing ? '_summary' : null,
      summaryFooter: editing ? () => `
        <div class="btn-row">
          <button class="btn" onclick="toggleProduct(${editing.id})">${editing.is_active ? '숨기기' : '다시 보이기'}</button>
          <button class="btn danger" onclick="deleteProduct(${editing.id})">삭제</button>
        </div>` : null,
      submit: async d => {
        await api(editing ? `/api/products/${editing.id}` : '/api/products', {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify(productBody(d)),
        });
        toast(editing ? '수강권을 저장했어요.' : `'${d.title}' 수강권을 추가했어요.`);
        await loadDashboard();
        render();
      },
    };
  }
  if (arg) {
    const m = state.dashboard.members.find(x => x.id === Number(arg));
    const approved = !['PENDING', 'CANCELLED'].includes(m.status.state);
    const counted = approved && m.pass.pass_type === 'BOTH';
    const remaining = counted ? m.pass.total_count - m.pass.used_count : undefined;
    return {
      key: `member:${m.id}`, startAt: '_summary', submitLabel: '저장',
      draft: { name: m.name, phone: fmtPhone(m.phone), memo: m.memo, end_date: approved ? m.pass.end_date : undefined, remaining_count: remaining },
      steps: [
        ...memberSteps().filter(st => ['name', 'phone'].includes(st.key)),
        { key: 'memo', label: '메모', title: '메모를 적어 주세요', kind: 'textarea', maxlength: 300, optional: true },
        ...(approved ? [{ key: 'end_date', label: '만료일', title: '만료일은 언제예요?', kind: 'date', check: v => (v <= dateAfter(PASS_END_MAX_DAYS) ? '' : '만료일은 오늘 기준 5년 안으로 입력해 주세요.') }] : []),
        ...(counted ? [{ key: 'remaining_count', label: '남은 횟수', title: '남은 횟수는 몇 회예요?', kind: 'number', num: true, check: v => (Number.isInteger(v) && v >= 0 && v <= m.pass.total_count ? '' : `0회 이상 ${m.pass.total_count}회 이하로 입력해 주세요.`), show: v => `${v}회` }] : []),
      ],
      submit: async d => {
        await api(`/api/members/${m.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: d.name, phone: d.phone, memo: d.memo, ...(approved && d.end_date !== m.pass.end_date ? { end_date: d.end_date } : {}), ...(counted && d.remaining_count !== remaining ? { remaining_count: d.remaining_count } : {}) }),
        });
        toast('회원 정보를 저장했어요.');
        await loadDashboard();
        render();
      },
    };
  }
  return {
    key: 'member', draft: {}, steps: memberSteps(), submitLabel: '회원 등록',
    submit: async d => {
      await api('/api/members', {
        method: 'POST',
        body: JSON.stringify({ name: d.name, phone: d.phone, pass_type: d.pass_type, total_count: d.total_count ?? 10, weekly_limit: d.weekly_limit ?? 2, end_date: d.end_date || '', ...(d.pass_type === 'BOTH' && !flowEmpty(d.remaining_count) ? { remaining_count: d.remaining_count } : {}) }),
      });
      toast(`${d.name}님이 등록됐어요.`);
      await loadDashboard();
      render();
    },
  };
}

function openFlow(kind, arg = '') {
  const key = arg ? `${kind}:${arg}` : kind;
  if (state.flow?.key !== key) {
    state.flow = buildFlow(kind, arg);
    state.flow.cur = state.flow.startAt || state.flow.steps[0].key;
  }
  state.modal = { type: 'flow' };
  renderModal();
}

function closeFlow() {
  if (state.flow?.key === 'create' || state.flow?.key.startsWith('product:') || state.flow?.key.startsWith('class:') || state.flow?.key.startsWith('member:')) state.flow = null;
  state.modal = null;
  renderModal();
}

function flowGo(key) {
  state.flow.cur = key;
  state.flow.error = '';
  renderModal();
}

function flowAdvance() {
  const f = state.flow;
  const act = flowActive();
  if (f.fromSummary) {
    const missing = flowMissing();
    f.fromSummary = !!missing;
    flowGo(missing ? missing.key : '_summary');
    return;
  }
  const i = act.findIndex(st => st.key === f.cur);
  if (i < act.length - 1) flowGo(act[i + 1].key);
  else if (f.noSummary) flowSubmit();
  else flowGo('_summary');
}

function flowBack() {
  const f = state.flow;
  if (f.fromSummary) {
    f.fromSummary = false;
    flowGo('_summary');
    return;
  }
  const act = flowActive();
  const i = f.cur === '_summary' ? act.length : act.findIndex(st => st.key === f.cur);
  if (i > 0) flowGo(act[i - 1].key);
}

function flowType(el, event) {
  const st = flowStep();
  if (st.kind === 'tel') phoneInput(el, event);
  else if (st.digits || (st.kind === 'preset' ? st.input : st.kind) === 'number') digitsInput(el, event);
  flowSet(el.value);
}

function flowSet(raw) {
  const st = flowStep();
  state.flow.error = '';
  state.flow.draft[st.key] = st.num ? (raw === '' ? '' : Number(raw)) : raw;
}

function flowPick(idx) {
  const st = flowStep();
  state.flow.draft[st.key] = st.options[idx][0];
  flowAdvance();
}

function flowToggle(day) {
  const st = flowStep();
  const days = new Set(String(state.flow.draft[st.key] || '').split(',').filter(Boolean));
  if (days.has(day)) days.delete(day);
  else days.add(day);
  state.flow.draft[st.key] = Array.from(days).sort().join(',');
  state.flow.error = '';
  renderModal();
}

function flowNext() {
  const f = state.flow;
  const st = flowStep();
  const d = f.draft;
  if (typeof d[st.key] === 'string' && st.kind !== 'password') d[st.key] = d[st.key].trim();
  if (flowEmpty(d[st.key])) {
    if (!flowOptional(st)) { f.error = st.emptyError || '값을 입력해 주세요.'; renderModal(); return; }
  } else {
    const err = st.check?.(d[st.key], d);
    if (err) { f.error = err; renderModal(); return; }
  }
  if (st.parse && d[st.key]) {
    st.parse(d);
    f.fromSummary = true;
  }
  flowAdvance();
}

function flowEnter(event) {
  // 한글 조합 중의 Enter는 글자 확정용이라, 여기서 넘기면 마지막 글자가 다음 입력 칸에 한 번 더 들어간다
  if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) flowNext();
}

function flowEdit(key) {
  state.flow.fromSummary = true;
  flowGo(key);
}

async function flowSubmit() {
  const f = state.flow;
  if (f.busy) return;
  const missing = flowMissing();
  if (missing) {
    f.fromSummary = true;
    flowGo(missing.key);
    f.error = '빠진 항목이 있어요.';
    renderModal();
    return;
  }
  f.busy = true;
  try {
    await f.submit(f.draft);
    if (state.flow === f) state.flow = null;
    if (!state.flow) closeFlow();
  } catch (e) {
    f.draft.current_password = '';
    if (e.code === 'PASSWORD_REQUIRED') {
      f.cur = 'current_password';
      f.fromSummary = !f.noSummary;
    }
    f.error = e.message;
    renderModal();
  } finally {
    f.busy = false;
  }
}

function flowStepHtml(st, isLast) {
  const f = state.flow;
  const v = f.draft[st.key];
  const selected = o => !flowEmpty(v) && (typeof o[0] === 'boolean' ? !!v === o[0] : v === o[0]);
  const head = `<h2 class="flow-q">${st.title}</h2>${st.hint ? `<div class="muted">${st.hint}</div>` : ''}`;
  if (st.kind === 'choice') {
    return `${head}<div class="flow-opts">${st.options.map((o, i) => `<button class="btn lg block ${selected(o) ? 'primary' : ''}" onclick="flowPick(${i})">${esc(o[1])}</button>`).join('')}</div>`;
  }
  const chips = st.options ? `<div class="chip-row">${st.options.map((o, i) => `<button class="chip ${selected(o) ? 'active' : ''}" onclick="flowPick(${i})">${esc(o[1])}</button>`).join('')}</div>` : '';
  const days = new Set(String(v || '').split(','));
  const toggles = st.items ? `<div class="chip-row">${st.items.map(([k, l]) => `<button class="chip ${days.has(k) ? 'active' : ''}" onclick="flowToggle('${k}')">${l}</button>`).join('')}</div>` : '';
  const typed = st.kind === 'preset' ? st.input : st.kind;
  const numeric = st.kind === 'tel' || st.digits || typed === 'number';
  const common = `id="flowInput" value="${esc(v ?? '')}" oninput="flowType(this,event)" enterkeyhint="next" ${st.maxlength ? `maxlength="${st.maxlength}"` : ''} ${numeric ? 'inputmode="numeric"' : ''}`;
  const error = f.error ? `<div class="field-error" data-for="flowInput">${esc(f.error)}</div>` : '';
  const focus = st.kind === 'preset' || st.kind === 'multi' ? '' : 'data-autofocus';
  let field = '';
  if (st.kind === 'textarea') field = `<textarea id="flowInput" rows="4" ${st.maxlength ? `maxlength="${st.maxlength}"` : ''} ${st.placeholder ? `placeholder="${esc(st.placeholder)}"` : ''} oninput="flowSet(this.value)" ${focus}>${esc(v ?? '')}</textarea>`;
  else if (st.kind !== 'multi') {
    field = `<input ${common} type="${typed === 'number' ? 'text' : typed}" ${typed === 'password' ? 'autocomplete="new-password"' : 'autocapitalize="off"'} onkeydown="flowEnter(event)" ${focus} />`;
  }
  return `
    ${head}${chips}${toggles}${field}${error}
    <button class="btn primary lg block" style="margin-top:16px;" onclick="flowNext()">${isLast && f.noSummary ? f.submitLabel : '다음'}</button>
    ${flowOptional(st) && !f.noSummary ? '<button class="btn block" style="margin-top:8px;" onclick="flowAdvance()">건너뛰기</button>' : ''}`;
}

function flowHtml() {
  const f = state.flow;
  const act = flowActive();
  const onSummary = f.cur === '_summary';
  const st = onSummary ? null : flowStep();
  const idx = onSummary ? act.length : act.indexOf(st);
  const total = act.length + (f.noSummary ? 0 : 1);
  const body = onSummary ? `
    <h2 class="flow-q">이대로 저장할까요?</h2>
    <div class="muted">고치려면 줄을 눌러 주세요.</div>
    <div style="margin-top:12px;">
      ${act.filter(a => !a.hidden).map(a => `
        <div class="row flow-sum" onclick='flowEdit(${jsArg(a.key)})'>
          <span class="muted">${a.label}</span><strong class="flow-val">${esc(flowShow(a, f.draft[a.key]))}</strong>
        </div>`).join('')}
    </div>
    ${f.summaryExtra ? f.summaryExtra(f.draft) : ''}
    ${f.error ? `<div class="field-error form">${esc(f.error)}</div>` : ''}
    <button class="btn primary lg block" style="margin-top:16px;" onclick="flowSubmit()">${f.submitLabel}</button>
    ${f.summaryFooter ? f.summaryFooter() : ''}`
    : flowStepHtml(st, idx === act.length - 1);
  return `
    <div class="flow-screen">
      <div class="flow-card">
        <div class="flow-head">
          <button class="btn xs" style="${idx === 0 && !f.fromSummary ? 'visibility:hidden;' : ''}" onclick="flowBack()">←</button>
          <div class="flow-bar"><div style="width:${Math.round(((idx + 1) / total) * 100)}%"></div></div>
          <button class="btn xs" onclick="closeFlow()">✕</button>
        </div>
        ${body}
      </div>
    </div>`;
}

// ---------- Modal (체험 전환 / 단계별 입력) ----------
function renderModal() {
  const root = document.getElementById('modalRoot');
  if (!state.modal) { root.innerHTML = ''; return; }

  if (state.modal.type === 'qr') {
    const link = getLink(state.modal.mode);
    const [title, guide] = QR_TEXT[state.modal.mode];
    root.innerHTML = `
      <div class="qr-poster">
        <div style="font-size:15px; color:var(--sage); font-weight:700;">${esc(state.studio.name)}</div>
        <h2 style="margin:6px 0 14px; font-size:24px;">${title}</h2>
        <div class="qr-box">${qrSvg(link) || '<div class="muted">QR을 만들 수 없는 링크예요.</div>'}</div>
        <p style="margin:14px 0 6px; font-size:15px;">${guide}</p>
        <div class="tiny" style="word-break:break-all;">${esc(link)}</div>
        <button class="btn block no-print" style="margin-top:18px; max-width:320px;" onclick="state.modal=null;renderModal();render()">닫기</button>
      </div>`;
    return;
  }

  if (state.modal.type === 'flow') {
    root.innerHTML = flowHtml();
    root.querySelector('[data-autofocus]')?.focus();
    return;
  }

  if (state.modal.type === 'attend') {
    const k = state.roster.classes.find(c => c.id === state.modal.classId);
    root.innerHTML = `
      <div class="modal-backdrop" onclick="if(event.target===this){state.modal=null;renderModal();}">
        <div class="modal-sheet">
          <div class="row"><strong>${esc(`${k.start_time} ${k.title}`)} 출석 추가</strong><button class="btn xs" onclick="state.modal=null;renderModal()">닫기</button></div>
          <label>회원 검색</label>
          <input id="attendQuery" placeholder="이름 또는 뒤 4자리" oninput="state.modal.query=this.value;document.getElementById('attendResults').innerHTML=attendCandidatesHtml()" />
          <div id="attendResults" style="margin-top:6px;">${attendCandidatesHtml()}</div>
        </div>
      </div>`;
    return;
  }

  if (state.modal.type === 'cancel') {
    const m = state.modal;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="if(event.target===this){state.modal=null;renderModal();}">
        <div class="modal-sheet">
          <div class="row"><strong>${esc(m.member.name)}님 수강권 취소</strong><button class="btn xs" onclick="state.modal=null;renderModal()">닫기</button></div>
          <div class="tiny" style="margin-top:4px;">회원과 출석 기록은 남아요. 취소한 수강권은 복원할 수 있어요.</div>
          <label>환불 금액 (원)</label>
          <input id="cancelRefund" inputmode="numeric" maxlength="7" value="${esc(m.refund)}" oninput="digitsInput(this,event);state.modal.refund=this.value" />
          <label>환불 수단 (금액이 있을 때)</label>
          <select onchange="state.modal.pay=this.value">
            ${[['TRANSFER', '계좌이체'], ['CARD', '카드'], ['CASH', '현금']].map(([v, l]) => `<option value="${v}" ${v === m.pay ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <button class="btn danger block" style="margin-top:12px;" onclick="submitCancelPass()">수강권 취소</button>
        </div>
      </div>`;
    return;
  }

  if (state.modal.type === 'convert') {
    const m = state.modal;
    const text = PASS_MODAL_TEXT[m.kind];
    const picked = state.dashboard.products.find(p => p.id === m.productId);
    const expired = m.kind === 'EXTEND' && m.member.status.end_date < state.dashboard.today;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="if(event.target===this){state.modal=null;renderModal();}">
        <div class="modal-sheet">
          <div class="row"><strong>${esc(text.title(m.name))}</strong><button class="btn xs" onclick="state.modal=null;renderModal()">닫기</button></div>
          <div class="tiny" style="margin-top:4px;">${expired ? '만료된 수강권이라 오늘부터 기간을 계산해요.' : text.note}</div>
          <label>부여할 수강권</label>
          <select onchange="state.modal.productId=Number(this.value);renderModal()">${state.dashboard.products.filter(p => p.is_active).map(p => `<option value="${p.id}" ${p.id === m.productId ? 'selected' : ''}>${esc(`${p.title} (${p.days}일 · ${won(p.price)})`)}</option>`).join('')}</select>
          <label>결제 수단</label>
          <select onchange="state.modal.pay=this.value;renderModal()">
            ${[['TRANSFER', '계좌이체'], ['CARD', '카드'], ['CASH', '현금']].map(([v, l]) => `<option value="${v}" ${v === m.pay ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          ${m.pay !== 'CARD' && picked.price >= 100000 ? `<div class="tax-box">${text.receiptNote}</div>` : ''}
          ${m.kind === 'EXTEND' ? extendNotice(m.member, picked) : ''}
          <button class="btn primary block" style="margin-top:12px;" onclick="submitPassModal()">${text.submit}</button>
        </div>
      </div>`;
    return;
  }
}

let historySeq = 0;

function paintMain(html, keepForm) {
  const main = document.getElementById('appMain');
  const fields = keepForm ? Array.from(main.querySelectorAll('input[id], textarea[id], select[id]')) : [];
  const saved = fields.map(el => ({ id: el.id, value: el.value, checked: el.checked }));
  const active = document.activeElement;
  let selection = null;
  if (active?.id && main.contains(active)) {
    try { selection = [active.selectionStart, active.selectionEnd]; } catch (_) {}
  }
  const activeId = active?.id && main.contains(active) ? active.id : null;
  main.innerHTML = html;
  saved.forEach(f => {
    const el = document.getElementById(f.id);
    if (!el) return;
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = f.checked;
    else el.value = f.value;
  });
  const target = activeId && document.getElementById(activeId);
  if (!target) return;
  target.focus({ preventScroll: true });
  if (selection) {
    try { target.setSelectionRange(selection[0], selection[1]); } catch (_) {}
  }
}

let searchTimer = 0;

function homeResultsHtml() {
  const results = state.homeResults;
  if (!results) return '';
  if (!results.length) return '<div class="muted" style="margin-top:8px;">검색 결과가 없어요.</div>';
  return `<div class="btn-row" style="flex-direction:column;">${results.map(st => `
    <button class="btn block" style="justify-content:space-between;" onclick='pickStudio(${jsArg(st.code)})'>
      <span>${esc(st.name)}</span><span class="tiny">${esc(st.code)} · ${esc(st.categories)}</span>
    </button>`).join('')}</div>`;
}

function onHomeSearch(value) {
  const q = value.trim();
  state.homeQuery = value;
  clearTimeout(searchTimer);
  const box = document.getElementById('homeResults');
  if (q.length < 2) {
    state.homeResults = null;
    box.innerHTML = '';
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      const data = await api(`/api/studios/search?q=${encodeURIComponent(q)}`);
      if (state.view !== 'home' || state.homeQuery.trim() !== q) return;
      state.homeResults = data.studios;
      box.innerHTML = homeResultsHtml();
    } catch (e) {
      toast(e.message);
    }
  }, 300);
}

function renderHomeView() {
  const recents = recentStudios();
  return `
    <div class="card">
      <h2 style="margin:0 0 3px; font-size:19px;">스튜디오를 찾아 주세요</h2>
      <div class="tiny">다니는 스튜디오 이름을 2글자 이상 입력해 보세요.</div>
      <input id="homeQ" placeholder="스튜디오 이름" value="${esc(state.homeQuery)}" oninput="onHomeSearch(this.value)" style="margin-top:8px;" />
      <div id="homeResults">${homeResultsHtml()}</div>
    </div>
    ${recents.length ? `
    <div class="card">
      <div class="tiny">최근 방문</div>
      <div class="chip-row">${recents.map(r => `<button class="chip" onclick='pickStudio(${jsArg(r.code)})'>${esc(r.name)} <span class="tiny">${esc(r.code)}</span></button>`).join('')}</div>
    </div>` : ''}
    <div class="card">
      <div class="btn-row" style="margin-top:0;">
        <button class="btn sm" style="flex:1;" onclick="enterStudio('${DEMO_STUDIO_CODE}', 'qr')">데모 둘러보기</button>
        <button class="btn primary sm" style="flex:1;" onclick="openFlow('create')">스튜디오 만들기</button>
      </div>
      <button class="btn sm block" style="margin-top:8px;" onclick="state.view='login';render()">강사 로그인</button>
    </div>`;
}

async function submitLogin() {
  const email = document.getElementById('loginEmail').value;
  const password = document.getElementById('loginPw').value;
  try {
    const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    await enterStudio(res.studio.code, 'admin', res.studio);
  } catch (e) {
    toast(e.message);
  }
}

function renderLoginView() {
  return `
    <div class="card">
      <h2 style="margin:0 0 3px; font-size:19px;">강사 로그인</h2>
      <label>이메일</label><input id="loginEmail" type="email" autocomplete="username" autocapitalize="off" />
      <label>비밀번호</label><input id="loginPw" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')submitLogin()" />
      <button class="btn primary block" style="margin-top:12px;" onclick="submitLogin()">로그인</button>
      <button class="btn block" style="margin-top:8px;" onclick="${state.studio ? "setMode('qr')" : "state.view='home';render()"}">${state.studio ? '출석 화면으로' : '처음으로'}</button>
      <div class="tiny" style="margin-top:8px;">비밀번호를 잊으셨다면 운영자에게 문의해 주세요.</div>
    </div>`;
}

function render(keepForm = true) {
  document.querySelector('.seg').classList.toggle('hidden', !state.studio);
  document.getElementById('modeAdminBtn').classList.toggle('hidden', !state.isInstructor);
  const adminShown = !!state.studio && !state.view && state.mode === 'admin';
  document.getElementById('adminNav').classList.toggle('hidden', !adminShown);
  document.querySelector('.phone').classList.toggle('admin', adminShown);
  const seq = ++historySeq;
  if (state.view) {
    paintMain({ home: renderHomeView, login: renderLoginView }[state.view](), keepForm);
    return;
  }
  if (!state.studio) return;
  const createBtn = state.mode === 'admin' ? ` <button class="btn xs" onclick="showHome(false);openFlow('create')">내 스튜디오 만들기</button>` : '';
  const demoNote = state.studio.is_demo ? `<div class="notice-box" style="margin-bottom:10px;">누구나 볼 수 있는 데모입니다. 실제 개인정보를 입력하지 마세요.${createBtn}</div>` : '';
  const statusNote = state.mode === 'admin' && STUDIO_STATUS_NOTES[state.dashboard?.studio.status] ? `<div class="notice-box" style="margin-bottom:10px;">${STUDIO_STATUS_NOTES[state.dashboard?.studio.status]}</div>` : '';
  const paint = html => paintMain(demoNote + statusNote + html + reportFooter(), keepForm);
  if (state.mode === 'admin' && !state.dashboard) paint('<div class="card muted" style="text-align:center;">불러오는 중...</div>');
  else if (state.mode === 'qr') paint(renderQrView());
  else if (state.mode === 'about') paint(renderAboutView());
  else if (state.mode === 'pass') paint(renderPassView());
  else if (state.mode === 'trial') paint(ABOUT_LINK + renderTrialView());
  else if (state.mode === 'register') paint(ABOUT_LINK + renderRegisterView());
  else if (state.adminTab === 'care') paint(renderCareTab());
  else if (state.adminTab === 'schedule') paint(renderScheduleTab());
  else if (state.adminTab === 'members') paint(renderMembersTab());
  else if (state.adminTab === 'message') paint(renderMessageTab());
  else if (state.adminTab === 'history') {
    historyTabHtml().then(html => {
      if (seq === historySeq && state.mode === 'admin' && state.adminTab === 'history') paint(html);
    });
  } else paint(renderSettingsTab());
}

window.addEventListener('unhandledrejection', e => {
  if (!e.reason?.authRequired) toast(e.reason?.message || '요청 실패');
});

(function init() {
  storeSet('goyo_last_member', null);
  storeSet('goyo_trial', null);
  const code = urlParams.get('studio') || storeGet(LAST_STUDIO_KEY);
  if (code) enterStudio(String(code), state.mode);
  else showHome();
})();
