const WD_LABELS = { 1: '월', 2: '화', 3: '수', 4: '목', 5: '금', 6: '토', 7: '일' };
const RENEWAL_OPTIONS = [
  { key: 'BOTH:10:30:220000', label: '10회권 (30일 · 22만)', title: '10회권', pass_type: 'BOTH', add_count: 10, weekly_limit: null, add_days: 30, amount: 220000 },
  { key: 'BOTH:20:60:400000', label: '20회권 (60일 · 40만)', title: '20회권', pass_type: 'BOTH', add_count: 20, weekly_limit: null, add_days: 60, amount: 400000 },
  { key: 'WEEKLY:2:30:140000', label: '주 2회 (30일 · 14만)', title: '주 2회 정기권', pass_type: 'WEEKLY', add_count: null, weekly_limit: 2, add_days: 30, amount: 140000 },
  { key: 'WEEKLY:3:30:180000', label: '주 3회 (30일 · 18만)', title: '주 3회 정기권', pass_type: 'WEEKLY', add_count: null, weekly_limit: 3, add_days: 30, amount: 180000 },
  { key: 'PERIOD:0:30:200000', label: '매일 자유 (30일 · 20만)', title: '매일 자유 1개월', pass_type: 'PERIOD', add_count: null, weekly_limit: null, add_days: 30, amount: 200000 },
];
const TPL_VARS = [
  ['{name}', '회원명'], ['{studio}', '스튜디오'], ['{end_date}', '만료일'],
  ['{remain}', '잔여'], ['{status_label}', '상태'], ['{bank_info}', '계좌'],
  ['{studio_guide}', '위치·주차'], ['{target_date}', '날짜'], ['{start_time}', '시간'],
  ['{class_title}', '수업명'], ['{link}', '링크'], ['{price}', '체험비'],
];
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

const studioKey = base => `${base}:${state.studioCode}`;

function recentStudios() {
  const list = storeGet(RECENT_STUDIOS_KEY);
  return Array.isArray(list) ? list.filter(r => r?.code) : [];
}

function loadStoredTrial() {
  const saved = storeGet(studioKey('goyo_trial'));
  if (saved?.booking?.id && saved.payment_guide) return saved;
  storeSet(studioKey('goyo_trial'), null);
  return null;
}

const urlParams = new URLSearchParams(location.search);
const initialMode = urlParams.get('mode');
const initialTab = urlParams.get('tab');

const state = {
  mode: ['qr', 'trial', 'register', 'admin'].includes(initialMode) ? initialMode : 'qr',
  adminTab: ADMIN_TABS.includes(initialTab) ? initialTab : 'care',
  studio: null,
  studioCode: '',
  isInstructor: false,
  view: null,
  homeQuery: '',
  homeResults: null,
  dashboard: null,
  pin: '',
  debugTime: '',
  needClassSel: null,
  lastCheckin: null,
  showChangeClass: false,
  showRenewalGuide: false,
  renewalKey: RENEWAL_OPTIONS[0].key,
  renewalPayMethod: 'TRANSFER',
  lastApprovalBanner: null,
  // trial mode
  trialSlots: [],
  selectedTrialSlot: null,
  trialSymptoms: new Set(),
  trialResult: null,
  // register mode
  regPass: '10회권',
  regSymptoms: new Set(),
  regSubmitted: null,
  // care
  toneByKey: {},
  rejectTrialId: null,
  rejectReason: '정원 마감',
  // schedule tab
  scheduleMonth: new Date().toISOString().slice(0, 7),
  scheduleSessions: [],
  newClassWeekdays: new Set(['1', '3', '5']),
  // members tab
  memberQuery: '',
  msgTplId: null,
  msgBody: '',
  msgQuery: '',
  msgFilter: 'ALL',
  msgSelected: new Set(),
  msgSent: new Set(),
  addPassType: 'BOTH',
  // history tab
  historyMonth: new Date().toISOString().slice(0, 7),
  historyFilter: 'ALL',
  historyQuery: '',
  // templates
  tplToneFilter: 'soft',
  editingTplId: null,
  // modal
  modal: null,
  wizardStep: 1,
  wizardDraft: null,
};

const jsArg = v => esc(JSON.stringify(v));

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function won(n) {
  return Number(n || 0).toLocaleString('ko-KR') + '원';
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
  const headers = { 'Content-Type': 'application/json' };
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
    throw err;
  }
  return data;
}

function setBrand() {
  document.getElementById('studioBrand').textContent = state.studio ? `${state.studio.name} ▾` : '고요 스튜디오';
}

async function loadDashboard() {
  state.dashboard = await api('/api/dashboard');
  state.studio = { ...state.studio, ...state.dashboard.studio };
  setBrand();
}

async function loadTrialSlots() {
  const data = await api('/api/trials/slots');
  state.trialSlots = data.slots;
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
  Object.assign(state, { studio: null, studioCode: '', isInstructor: false, dashboard: null, view: 'home', homeQuery: '', homeResults: null, modal: null });
  if (forgetLast) storeSet(LAST_STUDIO_KEY, null);
  setBrand();
  renderModal();
  syncUrl();
  render();
}

async function enterStudio(code, mode, studio = null) {
  code = String(code).trim().toLowerCase();
  state.studioCode = code;
  try {
    state.studio = studio || await api('/api/public/studio');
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
    view: null, isInstructor: instructor, dashboard: null, pin: '', debugTime: '', needClassSel: null, lastCheckin: null,
    showChangeClass: false, showRenewalGuide: false, lastApprovalBanner: null, trialSlots: [],
    selectedTrialSlot: null, regSubmitted: null, msgTplId: null, msgBody: '', msgQuery: '', msgFilter: 'ALL', msgSelected: new Set(), msgSent: new Set(), modal: null, trialResult: loadStoredTrial(),
  });
  storeSet(LAST_STUDIO_KEY, code);
  storeSet(RECENT_STUDIOS_KEY, [{ code, name: state.studio.name }, ...recentStudios().filter(r => r.code !== code)].slice(0, 5));
  setBrand();
  renderModal();
  await setMode(mode);
  return true;
}

function pickStudio(code) {
  enterStudio(code, 'qr');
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
  state.view = null;
  document.getElementById('modeQrBtn').classList.toggle('active', mode === 'qr');
  document.getElementById('modeTrialBtn').classList.toggle('active', mode === 'trial');
  document.getElementById('modeRegBtn').classList.toggle('active', mode === 'register');
  document.getElementById('modeAdminBtn').classList.toggle('active', mode === 'admin');
  syncUrl();
  if (mode === 'admin') return openAdmin();
  if (mode === 'trial') return Promise.all([loadTrialSlots(), refreshTrialStatus()]).then(() => render());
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
  return Promise.all(loads).then(() => render());
}

// ---------- QR Check-in ----------
async function doCheckin(last4, memberId = null, opts = {}) {
  try {
    const payload = { phone_last4: last4, member_id: memberId, ...opts };
    if (state.studio.is_demo && state.debugTime) payload.debug_time = state.debugTime;
    const res = await api('/api/checkin', { method: 'POST', body: JSON.stringify(payload) });
    state.pin = '';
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
  }
}

function pressPin(val) {
  if (val === 'C') state.pin = '';
  else if (val === 'B') state.pin = state.pin.slice(0, -1);
  else if (state.pin.length < 4) state.pin += val;
  render();
  if (state.pin.length === 4) setTimeout(() => doCheckin(state.pin), 120);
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

async function submitRenewalRequest(memberId) {
  const opt = RENEWAL_OPTIONS.find(o => o.key === state.renewalKey) || RENEWAL_OPTIONS[0];
  const depositor_name = document.getElementById('renDepositor')?.value.trim() || '';
  try {
    const res = await api('/api/renewals', {
      method: 'POST',
      body: JSON.stringify({
        member_id: memberId,
        phone_last4: state.lastCheckin?.member?.phone_last4,
        pass_title: opt.title,
        pass_type: opt.pass_type,
        add_count: opt.add_count,
        weekly_limit: opt.weekly_limit,
        add_days: opt.add_days,
        amount: opt.amount,
        payment_method: state.renewalPayMethod,
        depositor_name,
      }),
    });
    toast(res.message);
    state.showRenewalGuide = false;
    if (state.lastCheckin?.member?.id === memberId) {
      state.lastCheckin.member.pending_renewal = res.renewal;
    }
    render();
  } catch (e) {
    toast(e.message);
  }
}

function renderPaymentButtons(amount, bankInfoOverride = '') {
  const s = state.studio;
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

function renderQrView() {
  const s = state.studio;
  const saved = storeGet(studioKey('goyo_last_member'));
  const sel = state.needClassSel;
  const res = state.lastCheckin;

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
      : '출석 기록됨 · 확인 필요';
    const matchedLabel = res.matched_class ? `${res.matched_class.start_time} ${res.matched_class.title}` : '자율/기타 수업';
    const pendingRen = res.member?.pending_renewal;
    const canRenew = res.check_status === 'EXPIRING' || res.check_status === 'OVERDUE_VISIT';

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

    let renewalSection = '';
    if (pendingRen) {
      renewalSection = `
        <div class="msg-box" style="margin-top:10px; background:var(--warn-bg); color:var(--warn-tx);">
          <strong>재등록 확인 대기 중</strong> · ${esc(pendingRen.pass_title)} (${won(pendingRen.amount)} / ${esc(PAY_LABELS[pendingRen.payment_method] || pendingRen.payment_method)})<br/>
          ${esc(s.instructor_name)} 확인 후 잔여 횟수·만료일이 자동 갱신됩니다.
        </div>`;
    } else if (canRenew && state.showRenewalGuide) {
      const selOpt = RENEWAL_OPTIONS.find(o => o.key === state.renewalKey) || RENEWAL_OPTIONS[0];
      const methods = [['TRANSFER', '계좌이체'], ['CARD', '현장 카드'], ['CASH', '현금']];
      renewalSection = `
        <div class="msg-box" style="margin-top:10px; border:1px solid var(--sage);">
          <strong style="color:var(--sage);">재등록 안내 & 확인 요청</strong>
          ${s.renewal_guide ? `<div class="tiny" style="margin-top:4px;">${esc(s.renewal_guide)}</div>` : ''}
          <label>희망 수강권 선택</label>
          <div class="chip-row">
            ${RENEWAL_OPTIONS.map(o => `<button type="button" class="chip ${state.renewalKey === o.key ? 'active' : ''}" onclick="state.renewalKey='${o.key}';render()">${esc(o.label)}</button>`).join('')}
          </div>
          ${renderPaymentButtons(selOpt.amount)}
          <label>결제 수단</label>
          <div class="chip-row">
            ${methods.map(([v, l]) => `<button type="button" class="chip ${state.renewalPayMethod === v ? 'active' : ''}" onclick="state.renewalPayMethod='${v}';render()">${l}</button>`).join('')}
          </div>
          <label>입금자명 (회원명과 다를 때만 입력)</label>
          <input id="renDepositor" placeholder="${esc(res.member.name)}" />
          <div class="btn-row">
            <button class="btn primary sm" style="flex:1;" onclick="submitRenewalRequest(${res.member.id})">입금/재등록 확인 요청</button>
            <button class="btn sm" onclick="state.showRenewalGuide=false;render()">취소</button>
          </div>
        </div>`;
    } else if (canRenew) {
      renewalSection = `<button class="btn primary sm block" style="margin-top:10px;" onclick="state.showRenewalGuide=true;render()">재등록 안내 보기</button>`;
    }

    resultHtml = `
      <div class="card">
        <div class="row">
          <span class="badge ${cls}">${title}</span>
          <span class="tiny">${esc(matchedLabel)}</span>
        </div>
        <h3 style="margin:8px 0 4px;">${esc(res.member.name)}님</h3>
        <p style="margin:0; font-size:13px; color:var(--muted);">${esc(res.message)}</p>
        ${changeClassHtml}
        ${renewalSection}
        <button class="btn sm block" style="margin-top:10px;" onclick="state.lastCheckin=null;state.showRenewalGuide=false;state.showChangeClass=false;render()">닫기</button>
      </div>`;
  }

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
        <button class="chip" onclick="doCheckin('1234')">1234 횟수</button>
        <button class="chip" onclick="doCheckin('5678')">5678 임박</button>
        <button class="chip" onclick="doCheckin('9012')">9012 만료</button>
        <button class="chip" onclick="doCheckin('2468')">2468 주2회</button>
        <button class="chip" onclick="doCheckin('7777')">7777 자유</button>
        <button class="chip" onclick="doCheckin('3456')">3456 홀딩</button>
      </div>
      <div class="tiny" style="margin-top:6px;">데모 시각 (슬롯 매칭 테스트)</div>
      <div class="chip-row" style="justify-content:center;">
        ${times.map(([v, l]) => `<button class="chip ${state.debugTime === v ? 'active' : ''}" onclick="state.debugTime='${v}';render()">${l}</button>`).join('')}
      </div>` : ''}
    </div>
    <div class="card" style="text-align:center;">
      <div style="font-weight:700; font-size:13.5px;">처음 오셨나요?</div>
      <div class="btn-row" style="justify-content:center;">
        <button class="btn sm" onclick="setMode('trial')">1회 체험 신청</button>
        <button class="btn sm" onclick="setMode('register')">등록 카드 작성</button>
        <button class="btn sm" onclick="showHome()">다른 스튜디오 선택</button>
        ${state.isInstructor ? '' : `<button class="btn xs" onclick="state.view='login';render()">강사 로그인</button>`}
      </div>
    </div>
    ${quickBanner}
  `;
}

// ---------- 1회 체험 신청 ----------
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
  if (!state.selectedTrialSlot) { toast('참여할 수업 날짜·시간을 먼저 선택해 주세요.'); return; }
  const name = document.getElementById('trName').value.trim();
  const phone = document.getElementById('trPhone').value.trim();
  const freeMemo = document.getElementById('trMemo').value.trim();
  const privacy_agreed = document.getElementById('trPrivacy').checked;
  const liability_agreed = document.getElementById('trLiability').checked;
  const syms = Array.from(state.trialSymptoms);
  const memo = [syms.length ? `[통증/주의] ${syms.join(', ')}` : '', freeMemo].filter(Boolean).join(' / ');
  try {
    const res = await api('/api/trials', {
      method: 'POST',
      body: JSON.stringify({
        class_id: state.selectedTrialSlot.class_id,
        target_date: state.selectedTrialSlot.target_date,
        name, phone, memo, privacy_agreed, liability_agreed,
      }),
    });
    state.trialResult = res;
    storeSet(studioKey('goyo_trial'), res);
    state.trialSymptoms.clear();
    await loadTrialSlots();
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function reportTrialPaid(trialId) {
  const depositor_name = document.getElementById('trDepositor')?.value.trim() || '';
  try {
    const res = await api(`/api/trials/${trialId}/paid`, {
      method: 'POST',
      body: JSON.stringify({ phone: state.trialResult.booking.phone, depositor_name }),
    });
    state.trialResult.booking = { ...state.trialResult.booking, ...res.booking };
    storeSet(studioKey('goyo_trial'), state.trialResult);
    toast('입금 완료 알림을 보냈어요! 강사님 확인 후 확정됩니다.');
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function refreshTrialStatus() {
  const stored = state.trialResult?.booking;
  if (!stored) return;
  try {
    const res = await api(`/api/trials/${stored.id}/status`, {
      method: 'POST',
      body: JSON.stringify({ phone: stored.phone }),
    });
    state.trialResult.booking = { ...stored, ...res.booking };
    storeSet(studioKey('goyo_trial'), state.trialResult);
  } catch (e) {
    if (e.status !== 404) { toast(e.message); return; }
    state.trialResult = null;
    storeSet(studioKey('goyo_trial'), null);
  }
}

function renderTrialView() {
  const s = state.studio;
  const b = state.trialResult?.booking;
  if (b) {
    const pg = state.trialResult.payment_guide;
    const reported = b.payment_status === 'PAID_REPORTED';
    const rejected = ['REJECTED', 'CANCELLED'].includes(b.status);
    const confirmed = b.status === 'CONFIRMED';
    const done = !rejected && !confirmed && b.status !== 'REQUESTED';
    const [badgeCls, badgeText] = rejected ? ['b-over', '신청 취소 · 마감']
      : confirmed ? ['b-ok', '예약 확정']
      : done ? ['b-muted', '처리 완료']
      : reported ? ['b-ok', '입금 확인 요청 완료'] : ['b-warn', '신청 접수 · 입금 대기'];
    return `
      <div class="card">
        <span class="badge ${badgeCls}">${badgeText}</span>
        <h2 style="margin:10px 0 4px; font-size:18px;">${esc(b.class_title)}</h2>
        <div class="muted">${esc(b.target_date)} ${esc(b.start_time)} · ${esc(b.name)}님 · 체험비 <strong>${won(pg.price)}</strong></div>
        <div class="msg-box" style="margin-top:12px;">
          ${rejected ? `<div class="notice-box">신청이 취소/마감되었어요 · 입금하셨다면 환불 안내를 드려요.</div>`
            : confirmed ? `<div class="notice-box">예약이 확정되었어요. 수업 시간에 맞춰 와 주세요.</div>`
            : done ? `<div class="notice-box">체험이 처리 완료됐어요.</div>` : `
          ${renderPaymentButtons(pg.price, pg.bank_info)}
          ${reported ? `
            <div class="notice-box" style="margin-top:8px;">
              입금자명 <strong>${esc(b.depositor_name)}</strong>으로 확인 요청되었습니다.<br/>
              ${esc(s.instructor_name)} 확인 후 문자로 확정 안내를 드려요!
            </div>` : `
            <label>입금자명 (신청자명과 다를 때만 수정)</label>
            <input id="trDepositor" value="${esc(b.name)}" />
            <button class="btn primary block" style="margin-top:10px;" onclick="reportTrialPaid(${b.id})">입금 완료했어요</button>`}`}
        </div>
        <button class="btn block" style="margin-top:10px;" onclick="state.trialResult=null;state.selectedTrialSlot=null;storeSet(studioKey('goyo_trial'),null);render()">다른 체험 신청하기</button>
      </div>`;
  }

  const slotsHtml = state.trialSlots.slice(0, 12).map(sl => {
    const full = sl.remaining <= 0;
    const active = state.selectedTrialSlot && state.selectedTrialSlot.class_id === sl.class_id && state.selectedTrialSlot.target_date === sl.target_date;
    return `
      <div class="slot-card ${active ? 'selected' : ''} ${full ? 'full' : ''}" onclick="selectTrialSlot(${sl.class_id}, '${sl.target_date}')">
        <div class="row">
          <div>
            <strong>${esc(sl.target_date.slice(5))} (${WD_LABELS[sl.weekday]}) ${esc(sl.start_time)}</strong> · ${esc(sl.title)}
            <div class="tiny">체험비 ${won(sl.trial_price)} · ${sl.duration_min}분</div>
          </div>
          <span class="badge ${full ? 'b-over' : 'b-ok'}">${full ? '마감' : `잔여 ${sl.remaining}/${sl.capacity}`}</span>
        </div>
      </div>`;
  }).join('');

  const syms = ['허리 통증', '목/어깨 긴장', '무릎 불편', '손목 통증', '임신/출산 회복', '운동 처음'];
  return `
    <div class="card">
      <div style="font-size:12px; color:var(--sage); font-weight:700;">${esc(s.name)} · 1회 체험 신청</div>
      <h2 style="margin:5px 0 3px; font-size:19px;">수업을 먼저 경험해 보세요</h2>
      <div class="tiny">날짜·시간을 고르면 다음 화면에서 송금 안내를 바로 볼 수 있어요.</div>
      <div style="margin-top:10px; max-height:250px; overflow-y:auto;">
        ${slotsHtml || '<div class="muted">현재 열린 체험 수업이 없어요.</div>'}
      </div>
      <label>이름 *</label>
      <input id="trName" placeholder="예: 김체험" />
      <label>연락처 *</label>
      <input id="trPhone" placeholder="010-0000-0000" />
      <label>주의 부위 / 경험 여부</label>
      <div class="chip-row">
        ${syms.map(sym => `<button type="button" class="chip ${state.trialSymptoms.has(sym) ? 'active' : ''}" onclick="toggleTrialSym('${sym}')">${sym}</button>`).join('')}
      </div>
      <textarea id="trMemo" rows="2" placeholder="궁금한 점이나 몸 상태를 적어 주세요."></textarea>
      <label class="chk"><input id="trPrivacy" type="checkbox" />[필수] 체험 예약 및 안내를 위한 개인정보 수집·이용 동의</label>
      <label class="chk"><input id="trLiability" type="checkbox" />[필수] 수업 중 통증/어지러움 시 즉시 알리는 등 안전 유의사항 동의</label>
      <button class="btn primary block" style="margin-top:12px;" onclick="submitTrialBooking()">신청하고 입금 안내 보기</button>
    </div>
  `;
}

// ---------- 신규 등록 카드 ----------
function toggleRegSym(label) {
  if (state.regSymptoms.has(label)) state.regSymptoms.delete(label);
  else state.regSymptoms.add(label);
  render();
}

async function submitRegisterCard() {
  const name = document.getElementById('regName').value.trim();
  const phone = document.getElementById('regPhone').value.trim();
  const emergency_contact = document.getElementById('regEmergency').value.trim();
  const freeMemo = document.getElementById('regMemo').value.trim();
  const privacy_agreed = document.getElementById('regPrivacy').checked;
  const liability_agreed = document.getElementById('regLiability').checked;
  const syms = Array.from(state.regSymptoms);
  const memo = [syms.length ? `[통증/주의] ${syms.join(', ')}` : '', freeMemo].filter(Boolean).join(' / ');
  try {
    const res = await api('/api/register', {
      method: 'POST',
      body: JSON.stringify({ name, phone, emergency_contact, preferred_pass: state.regPass, memo, privacy_agreed, liability_agreed }),
    });
    state.regSubmitted = res;
    state.regSymptoms.clear();
    render();
  } catch (e) {
    toast(e.message);
  }
}

function renderRegisterView() {
  const s = state.studio;
  if (state.regSubmitted) {
    return `
      <div class="card" style="text-align:center; padding:24px 16px;">
        <span class="badge b-ok">제출 완료</span>
        <h2 style="margin:10px 0 6px;">등록 카드가 접수되었어요</h2>
        <p class="muted" style="line-height:1.55;">${esc(state.regSubmitted.message)}</p>
        <button class="btn primary block" style="margin-top:12px;" onclick="state.regSubmitted=null;setMode('qr')">출석 화면으로 이동</button>
        <button class="btn block" style="margin-top:8px;" onclick="state.regSubmitted=null;render()">새 등록 카드 작성</button>
      </div>`;
  }
  const passOpts = ['10회권', '주 2회 정기권', '주 3회 정기권', '매일 자유 1개월', '상담 후 결정'];
  const syms = ['허리 통증', '목/어깨 긴장', '무릎 불편', '손목 통증', '임신/출산 회복', '최근 수술 이력'];
  return `
    <div class="card">
      <div style="font-size:12px; color:var(--sage); font-weight:700;">${esc(s.name)} · 신규 회원 등록 카드</div>
      <h2 style="margin:5px 0 3px; font-size:19px;">반가워요 :)</h2>
      <div class="tiny">안전한 수업을 위해 아래 정보를 1분만 입력해 주세요.</div>
      <label>이름 *</label><input id="regName" placeholder="예: 홍길동" />
      <label>연락처 * (QR 뒤 4자리 사용)</label><input id="regPhone" placeholder="010-0000-0000" />
      <label>희망 수강권</label>
      <div class="chip-row">${passOpts.map(p => `<button type="button" class="chip ${state.regPass === p ? 'active' : ''}" onclick="state.regPass='${p}';render()">${p}</button>`).join('')}</div>
      <label>불편한 부위 / 주의 사항</label>
      <div class="chip-row">${syms.map(sym => `<button type="button" class="chip ${state.regSymptoms.has(sym) ? 'active' : ''}" onclick="toggleRegSym('${sym}')">${sym}</button>`).join('')}</div>
      <textarea id="regMemo" rows="2" placeholder="기타 강사님께 알릴 내용을 적어 주세요."></textarea>
      <label>비상 연락처 (선택)</label><input id="regEmergency" placeholder="예: 가족 010-0000-0000" />
      <label class="chk"><input id="regPrivacy" type="checkbox" />[필수] 출석 및 수강 관리를 위한 개인정보 수집·이용 동의</label>
      <label class="chk"><input id="regLiability" type="checkbox" />[필수] 수업 중 통증/어지러움 시 즉시 알리는 등 안전 유의사항 동의</label>
      <button class="btn primary block" style="margin-top:12px;" onclick="submitRegisterCard()">등록 카드 제출하기</button>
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
  }
}

function trialTplVars(t) {
  return { name: t.name, target_date: t.target_date, start_time: t.start_time, class_title: t.class_title, price: won(t.price) };
}

async function markTrialRefunded(trialId) {
  await api(`/api/trials/${trialId}/refunded`, { method: 'POST' });
  toast('환불 완료로 처리했어요.');
  await loadDashboard();
  render();
}

function openConvertModal(trial) {
  state.modal = { type: 'convert', trial };
  renderModal();
}

async function submitConvertTrial() {
  const trial = state.modal.trial;
  const opt = RENEWAL_OPTIONS.find(o => o.key === document.getElementById('convOpt').value) || RENEWAL_OPTIONS[0];
  const payment_method = document.getElementById('convPay').value;
  try {
    const res = await api(`/api/trials/${trial.id}/convert`, {
      method: 'POST',
      body: JSON.stringify({
        pass_type: opt.pass_type,
        total_count: opt.add_count,
        weekly_limit: opt.weekly_limit,
        title: opt.title,
        days: opt.add_days,
        amount: opt.amount,
        payment_method,
      }),
    });
    state.modal = null;
    state.lastApprovalBanner = {
      name: res.member.name,
      phone: res.member.phone,
      msg: renderTpl('RENEWAL_DONE', 'soft', { name: res.member.name, remain: res.member.status.remain_text, end_date: res.member.status.end_date }),
      cashNotice: res.cash_receipt_notice,
      amount: opt.amount,
    };
    toast(`${res.member.name}님이 정식 회원으로 전환됐어요!`);
    await loadDashboard();
    render();
    renderModal();
  } catch (e) {
    toast(e.message);
  }
}

async function approveRenewal(renewalId, memberName, phone) {
  try {
    const res = await api(`/api/renewals/${renewalId}/approve`, { method: 'POST' });
    const m = res.member;
    state.lastApprovalBanner = {
      name: memberName,
      phone,
      msg: renderTpl('RENEWAL_DONE', 'soft', { name: m.name, remain: m.status.remain_text, end_date: m.status.end_date }),
      cashNotice: res.cash_receipt_notice,
      amount: res.amount,
    };
    toast(`${memberName}님 연장 승인 완료!`);
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function rejectRenewal(renewalId) {
  await api(`/api/renewals/${renewalId}/reject`, { method: 'POST' });
  toast('재등록 요청을 반려했어요.');
  await loadDashboard();
  render();
}

function isActiveTrial(t) {
  return ['REQUESTED', 'CONFIRMED', 'ATTENDED'].includes(t.status) || t.payment_status === 'REFUND_NEEDED';
}

function renderCareTab() {
  const { counts, care_list, pending_list, renewal_requests, trial_bookings } = state.dashboard;

  const banner = state.lastApprovalBanner ? `
    <div class="card accent">
      <div class="row">
        <strong style="color:var(--sage);">${esc(state.lastApprovalBanner.title || `${state.lastApprovalBanner.name}님 승인 완료`)}</strong>
        <button class="btn xs" onclick="state.lastApprovalBanner=null;render()">닫기</button>
      </div>
      ${state.lastApprovalBanner.cashNotice ? `
        <div class="tax-box">
          <strong>현금영수증 확인:</strong> ${won(state.lastApprovalBanner.amount)} (10만 원 이상 현금/계좌이체) → 수령일로부터 <strong>5일 이내 발급</strong> 필요 (고객 번호 미확인 시 무기명 자진발급 가능)
        </div>` : ''}
      <div class="msg-box">${esc(state.lastApprovalBanner.msg)}</div>
      <div class="btn-row">
        <button class="btn primary sm" onclick='sendText("SMS",${jsArg(state.lastApprovalBanner.phone)},${jsArg(state.lastApprovalBanner.msg)})'>안내 문자</button>
        <button class="btn sm" onclick='sendText("SHARE",${jsArg(state.lastApprovalBanner.phone)},${jsArg(state.lastApprovalBanner.msg)})'>카톡 공유</button>
        <button class="btn sm" onclick='copyText(${jsArg(state.lastApprovalBanner.msg)})'>복사</button>
      </div>
    </div>` : '';

  const pendingBanner = pending_list.length ? `
    <div class="card accent row">
      <div>
        <strong style="color:var(--sage);">신규 등록 카드 ${pending_list.length}건 도착</strong>
        <div class="tiny">회원 탭에서 수강권을 부여해 주세요.</div>
      </div>
      <button class="btn primary sm" onclick="setAdminTab('members')">확인</button>
    </div>` : '';

  const activeTrials = (trial_bookings || []).filter(isActiveTrial);
  const trialCards = activeTrials.map(t => {
    const payBadge = t.payment_status === 'PAID_REPORTED' ? '<span class="badge b-warn">입금 알림</span>'
      : t.payment_status === 'CONFIRMED' ? '<span class="badge b-ok">입금 확인</span>'
      : t.payment_status === 'REFUND_NEEDED' ? '<span class="badge b-over">환불 필요</span>'
      : '<span class="badge b-muted">미입금</span>';
    const stLabel = { REQUESTED: '신청 대기', CONFIRMED: '확정', ATTENDED: '체험 완료', REJECTED: '거절됨' }[t.status] || t.status;
    const tone = state.toneByKey[`tr_${t.id}`] || 'soft';
    const tplCode = t.status === 'REJECTED' ? 'TRIAL_REJECT' : t.status === 'ATTENDED' ? 'TRIAL_CONVERT' : 'TRIAL_ACCEPT';
    const previewMsg = renderTpl(tplCode, tone, trialTplVars(t));
    const noshowMsg = renderTpl('TRIAL_NOSHOW', tone, trialTplVars(t));

    return `
      <div class="card ${t.payment_status === 'REFUND_NEEDED' ? 'warn-card' : ''}">
        <div class="row">
          <div>
            <strong>체험 · ${esc(t.name)}</strong> <span class="tiny">${esc(t.phone)}</span>
            <div class="muted" style="margin-top:2px;">${esc(t.target_date)} ${esc(t.start_time)} ${esc(t.class_title)} · ${won(t.price)}</div>
            ${t.depositor_name ? `<div class="tiny">입금자명: ${esc(t.depositor_name)}</div>` : ''}
            ${t.memo ? `<div class="tiny" style="color:var(--sage); margin-top:2px;">${esc(t.memo)}</div>` : ''}
          </div>
          <div style="text-align:right; display:flex; flex-direction:column; gap:3px; align-items:flex-end;">
            <span class="badge b-info">${stLabel}</span>
            ${payBadge}
          </div>
        </div>
        ${state.rejectTrialId === t.id ? `
          <div class="msg-box" style="margin-top:8px;">
            <div class="tiny">거절 사유 선택</div>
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
              <button class="btn primary sm" onclick="decideTrial(${t.id}, 'CONFIRMED', '입금 확인')">수락 · 확정</button>
              <button class="btn danger sm" onclick="state.rejectTrialId=${t.id};render()">거절</button>` : ''}
            ${t.status === 'CONFIRMED' ? `
              <button class="btn primary sm" onclick="decideTrial(${t.id}, 'ATTENDED', '')">출석 완료</button>
              <button class="btn sm" onclick="decideTrial(${t.id}, 'NO_SHOW', '노쇼')">노쇼</button>
              <button class="btn sm" onclick='sendText("SMS",${jsArg(t.phone)},${jsArg(noshowMsg)})'>노쇼 문자</button>` : ''}
            ${t.status === 'ATTENDED' ? `
              <button class="btn primary sm" onclick='openConvertModal(${jsArg(t)})'>본 등록 전환</button>` : ''}
            ${t.payment_status === 'REFUND_NEEDED' ? `<button class="btn primary sm" onclick="markTrialRefunded(${t.id})">환불 완료</button>` : ''}
            <button class="btn sm" onclick='sendText("SMS",${jsArg(t.phone)},${jsArg(previewMsg)})'>${t.status === 'REJECTED' ? '환불 문자' : t.status === 'ATTENDED' ? '전환 문자' : '확정 문자'}</button>
            <button class="btn sm" onclick='copyText(${jsArg(previewMsg)})'>복사</button>
          </div>`}
      </div>`;
  }).join('');

  const renewalCards = (renewal_requests || []).map(r => {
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
        <div class="btn-row">
          <button class="btn primary sm" onclick='approveRenewal(${r.id}, ${jsArg(r.member_name)}, ${jsArg(r.phone)})'>입금 확인 · 연장 승인</button>
          <button class="btn sm" onclick="rejectRenewal(${r.id})">반려</button>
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
          <button class="btn sm" onclick="extendMember(${m.id})">+연장</button>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="btn-row" style="margin:0 0 8px;"><button class="btn xs" onclick="openQr('qr')">출석 QR</button></div>
    ${banner}
    <div class="kpi-grid cols-4">
      <div class="kpi"><div class="num">${counts.renewals || 0}</div><div class="lbl">재등록</div></div>
      <div class="kpi"><div class="num">${counts.trials_pending || 0}</div><div class="lbl">체험대기</div></div>
      <div class="kpi"><div class="num">${counts.overdue}</div><div class="lbl">만료 후</div></div>
      <div class="kpi"><div class="num">${counts.today_checkins}</div><div class="lbl">오늘출석</div></div>
    </div>
    ${pendingBanner}
    ${renewalCards ? `<div class="sec-title">재등록 입금 확인</div>${renewalCards}` : ''}
    ${trialCards ? `<div class="sec-title">1회 체험 신청 · 진행</div>${trialCards}` : ''}
    <div class="sec-title">만료 임박 · 만료 후 케어</div>
    ${careCards || '<div class="card muted" style="text-align:center;">오늘 챙길 만료 회원이 없어요 :)</div>'}
  `;
}

// ---------- 강사: 시간표 탭 ----------
function setWdPreset(csv) {
  state.newClassWeekdays = new Set(csv.split(','));
  render();
}

function toggleNewWd(d) {
  if (state.newClassWeekdays.has(d)) state.newClassWeekdays.delete(d);
  else state.newClassWeekdays.add(d);
  render();
}

async function addClassSubmit() {
  const title = document.getElementById('clTitle').value.trim();
  const start_time = document.getElementById('clTime').value;
  const duration_min = Number(document.getElementById('clDur').value || 50);
  const capacity = Number(document.getElementById('clCap').value || 4);
  const trial_price = Number(document.getElementById('clPrice').value || 25000);
  const allow_trial = document.getElementById('clTrial').checked;
  const weekdays = Array.from(state.newClassWeekdays).sort().join(',');
  try {
    await api('/api/classes', {
      method: 'POST',
      body: JSON.stringify({ title, weekdays, start_time, duration_min, capacity, trial_price, allow_trial }),
    });
    document.getElementById('clTitle').value = '';
    toast(`'${title}' 수업이 개설되었어요.`);
    await loadDashboard();
    await loadSchedule();
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function addClosedDate(classId, currentClosed) {
  const input = document.getElementById(`closeInput_${classId}`);
  const dt = input?.value.trim();
  if (!dt) return;
  const merged = Array.from(new Set([...(currentClosed ? currentClosed.split(',') : []), dt].filter(Boolean))).sort().join(',');
  await api(`/api/classes/${classId}`, { method: 'PUT', body: JSON.stringify({ closed_dates: merged }) });
  input.value = '';
  toast(`${dt} 휴강일이 추가됐어요.`);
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
  const classes = state.dashboard.classes || [];
  const trialLink = getLink('trial');
  const shareMsg = `[${state.dashboard.studio.name}] 1회 체험 수업 신청 링크입니다 :)\n${trialLink}`;

  const classCards = classes.map(c => {
    const closedList = (c.closed_dates || '').split(',').filter(Boolean);
    const closedMsg = renderTpl('CLASS_CLOSED', 'soft', { target_date: closedList[closedList.length - 1] || state.dashboard.today, class_title: c.title });
    return `
      <div class="card">
        <div class="row">
          <div>
            <strong>${esc(c.start_time)} ${esc(c.title)}</strong>
            <div class="tiny">${wdText(c.weekdays)} · ${c.duration_min}분 · 정원 ${c.capacity}명 · 체험 ${won(c.trial_price)}</div>
          </div>
          <span class="badge ${c.is_active ? 'b-ok' : 'b-muted'}">${c.is_active ? '운영 중' : '중지'}</span>
        </div>
        <div class="btn-row">
          <button class="btn xs" onclick="toggleClassFlag(${c.id}, 'allow_trial', ${!c.allow_trial})">체험 ${c.allow_trial ? 'ON' : 'OFF'}</button>
          <button class="btn xs" onclick="toggleClassFlag(${c.id}, 'is_active', ${!c.is_active})">${c.is_active ? '휴지' : '재개'}</button>
          <button class="btn xs" onclick='copyText(${jsArg(closedMsg)},"휴강 공지 문구를 복사했어요.")'>휴강 문구</button>
          <button class="btn xs danger" onclick="deleteClass(${c.id})">삭제</button>
        </div>
        <div style="margin-top:8px;">
          <div class="row">
            <input id="closeInput_${c.id}" type="date" style="flex:1; padding:6px 8px; font-size:12px;" />
            <button class="btn xs" onclick="addClosedDate(${c.id}, '${esc(c.closed_dates)}')">휴강 추가</button>
          </div>
          ${closedList.length ? `<div class="chip-row">${closedList.map(dt => `<button class="chip" onclick="removeClosedDate(${c.id}, '${esc(c.closed_dates)}', '${dt}')">${dt} ✕</button>`).join('')}</div>` : ''}
        </div>
      </div>`;
  }).join('');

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
      <strong>반복 수업 개설</strong>
      <label>수업명</label><input id="clTitle" placeholder="예: 저녁 바레 코어" />
      <label>요일 패턴</label>
      <div class="chip-row">
        <button type="button" class="chip" onclick="setWdPreset('1,2,3,4,5,6')">매일(월~토)</button>
        <button type="button" class="chip" onclick="setWdPreset('1,3,5')">주 3회(월수금)</button>
        <button type="button" class="chip" onclick="setWdPreset('2,4')">주 2회(화목)</button>
        <button type="button" class="chip" onclick="setWdPreset('6,7')">주말</button>
      </div>
      <div class="chip-row">
        ${[1,2,3,4,5,6,7].map(d => `<button type="button" class="chip ${state.newClassWeekdays.has(String(d)) ? 'active' : ''}" onclick="toggleNewWd('${d}')">${WD_LABELS[d]}</button>`).join('')}
      </div>
      <div class="row">
        <div style="flex:1;"><label>시작 시간</label><input id="clTime" type="time" value="18:00" /></div>
        <div style="flex:1;"><label>분</label><input id="clDur" type="number" value="50" /></div>
      </div>
      <div class="row">
        <div style="flex:1;"><label>정원(명)</label><input id="clCap" type="number" value="4" /></div>
        <div style="flex:1;"><label>1회 체험비(원)</label><input id="clPrice" type="number" value="25000" /></div>
      </div>
      <label class="chk"><input id="clTrial" type="checkbox" checked />1회 체험 신청 받기 허용</label>
      <button class="btn primary block" style="margin-top:8px;" onclick="addClassSubmit()">수업 추가</button>
    </div>
    <div class="sec-title">개설된 수업 (${classes.length}개)</div>
    ${classCards}
    <div class="card">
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
async function addMemberSubmit() {
  const raw = document.getElementById('smartPaste').value.trim();
  let name = document.getElementById('mName').value.trim();
  let phone = document.getElementById('mPhone').value.trim();
  let count = Number(document.getElementById('mCount')?.value || 10);
  let wlim = Number(document.getElementById('mWlim')?.value || 2);
  let endDate = document.getElementById('mEnd').value;

  if (raw && (!name || !phone)) {
    const parts = raw.split(/\s+/);
    name = name || parts[0] || '';
    phone = phone || (parts.find(p => /01\d/.test(p)) || '');
    const cMatch = raw.match(/(\d+)\s*회/);
    if (cMatch) count = Number(cMatch[1]);
    const dMatch = raw.match(/\d{4}-\d{2}-\d{2}/);
    if (dMatch) endDate = dMatch[0];
  }
  try {
    await api('/api/members', {
      method: 'POST',
      body: JSON.stringify({
        name, phone, pass_type: state.addPassType,
        total_count: count, weekly_limit: wlim, end_date: endDate,
      }),
    });
    ['smartPaste', 'mName', 'mPhone'].forEach(id => { document.getElementById(id).value = ''; });
    toast(`${name}님이 등록됐어요.`);
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function activateMember(memberId, pass_type, total_count, weekly_limit, days = 30) {
  await api(`/api/members/${memberId}/activate`, {
    method: 'POST',
    body: JSON.stringify({ pass_type, total_count, weekly_limit, days }),
  });
  toast('수강권이 부여되어 바로 출석할 수 있어요!');
  await loadDashboard();
  render();
}

async function extendMember(memberId) {
  await api(`/api/members/${memberId}/extend`, {
    method: 'POST',
    body: JSON.stringify({ add_count: 10, add_days: 30 }),
  });
  toast('수강권이 연장됐어요.');
  await loadDashboard();
  render();
}

async function toggleHold(memberId, curStatus) {
  const next = curStatus === 'PAUSED' ? 'ACTIVE' : 'PAUSED';
  await api(`/api/members/${memberId}`, { method: 'PUT', body: JSON.stringify({ pass_status: next }) });
  toast(next === 'PAUSED' ? '홀딩 처리했어요.' : '수강을 재개했어요.');
  await loadDashboard();
  render();
}

async function deleteMember(memberId, name) {
  if (!confirm(`${name}님 정보를 삭제할까요?`)) return;
  await api(`/api/members/${memberId}`, { method: 'DELETE' });
  await loadDashboard();
  render();
}

function renderMembersTab() {
  const regMsg = renderTpl('REGISTER_LINK', 'soft');
  const q = state.memberQuery.trim().toLowerCase();
  const list = state.dashboard.members.filter(m => !q || m.name.toLowerCase().includes(q) || m.phone_last4.includes(q));

  const cards = list.map(m => {
    const isPending = m.status.state === 'PENDING';
    const bCls = isPending ? 'b-warn' : m.status.state === 'NORMAL' ? 'b-ok' : m.status.state === 'EXPIRING' ? 'b-warn' : m.status.state === 'OVERDUE' ? 'b-over' : 'b-muted';
    return `
      <div class="card ${isPending ? 'accent' : ''}">
        <div class="row">
          <div>
            <strong>${esc(m.name)}</strong> <span class="tiny">${esc(m.phone)}</span>
            <div class="muted" style="margin-top:2px;">
              ${isPending ? `희망: ${esc(m.preferred_pass || '-')} · 카드 제출됨` : `${esc(m.pass?.title || '-')} · 만료 ${esc(m.status.end_date)} · ${esc(m.status.remain_text)}`}
            </div>
            ${m.last_renewal ? `<div class="tiny" style="color:var(--ok-tx);">최근 재등록: ${esc(m.last_renewal.confirmed_at?.slice(0,10))} (${esc(m.last_renewal.pass_title)})</div>` : ''}
            ${m.memo ? `<div class="tiny" style="color:var(--sage); margin-top:2px;">${esc(m.memo)}</div>` : ''}
          </div>
          <span class="badge ${bCls}">${esc(m.status.label)}</span>
        </div>
        <div class="btn-row">
          ${isPending ? `
            <button class="btn primary xs" onclick="activateMember(${m.id},'BOTH',10,null,30)">10회권</button>
            <button class="btn xs" onclick="activateMember(${m.id},'WEEKLY',null,2,30)">주 2회</button>
            <button class="btn xs" onclick="activateMember(${m.id},'WEEKLY',null,3,30)">주 3회</button>
            <button class="btn xs" onclick="activateMember(${m.id},'PERIOD',null,null,30)">매일 자유</button>` : `
            <button class="btn xs" onclick="extendMember(${m.id})">+연장</button>
            <button class="btn xs" onclick="toggleHold(${m.id}, '${m.pass?.status || 'ACTIVE'}')">${m.pass?.status === 'PAUSED' ? '홀딩 해제' : '홀딩'}</button>`}
          <button class="btn xs" onclick="openMessageFor(${m.id})">메시지</button>
          <button class="btn xs danger" onclick='deleteMember(${m.id}, ${jsArg(m.name)})'>삭제</button>
        </div>
      </div>`;
  }).join('');

  return `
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
    <div class="card">
      <strong>강사가 직접 회원 추가</strong>
      <label>한 줄 붙여넣기 (선택)</label>
      <input id="smartPaste" placeholder="예: 이수진 010-5555-7777 10회권 2027-01-31" />
      <div class="chip-row">
        ${[['BOTH','횟수권'],['WEEKLY','주 N회'],['PERIOD','매일 자유']].map(([v,l]) => `<button type="button" class="chip ${state.addPassType===v?'active':''}" onclick="state.addPassType='${v}';render()">${l}</button>`).join('')}
      </div>
      <div class="row"><input id="mName" placeholder="이름" /><input id="mPhone" placeholder="연락처" /></div>
      <div class="row" style="margin-top:6px;">
        ${state.addPassType === 'BOTH' ? `<input id="mCount" type="number" value="10" placeholder="횟수" />`
          : state.addPassType === 'WEEKLY' ? `<input id="mWlim" type="number" value="2" placeholder="주당 횟수" />`
          : `<input disabled value="무제한" />`}
        <input id="mEnd" type="date" />
      </div>
      <button class="btn primary block" style="margin-top:8px;" onclick="addMemberSubmit()">회원 등록</button>
    </div>
    <input id="memberSearch" placeholder="이름 또는 번호 뒤 4자리 검색" value="${esc(state.memberQuery)}" oninput="state.memberQuery=this.value;render()" style="margin-bottom:10px;" />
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

async function historyTabHtml() {
  const data = await api(`/api/history?month=${state.historyMonth}&status=${state.historyFilter}&q=${encodeURIComponent(state.historyQuery)}`);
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
    <div class="card row">
      <button class="btn xs" onclick="shiftHistoryMonth(-1)">◀</button>
      <strong>${data.month} 출결 기록</strong>
      <button class="btn xs" onclick="shiftHistoryMonth(1)">▶</button>
    </div>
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
async function saveSettings() {
  const s = state.dashboard.studio;
  try {
    await api('/api/studio', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('sName').value,
        instructor_name: document.getElementById('sInst').value,
        studio_guide: document.getElementById('sGuide').value,
        remind_days: Number(document.getElementById('sDays').value),
        remind_count: Number(document.getElementById('sCnt').value),
        bank_name: document.getElementById('sBankName').value,
        bank_account: document.getElementById('sBankAcc').value,
        bank_holder: document.getElementById('sBankHolder').value,
        toss_link_enabled: document.getElementById('sTossOn').checked,
        kakaopay_url: document.getElementById('sKakaoUrl').value,
        renewal_guide: document.getElementById('sRenewalGuide').value,
        code: s.code,
        categories: s.categories,
        phone: s.phone,
      }),
    });
    toast('스튜디오 설정이 저장됐어요.');
    await loadDashboard();
    render();
  } catch (e) {
    toast(e.message);
  }
}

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
};

function openQr(mode, print = false) {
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
  state.dashboard = null;
  state.isInstructor = false;
  setMode('qr');
}

async function downloadBackup() {
  const data = await api('/api/backup');
  await copyText(JSON.stringify(data, null, 2), '전체 JSON 백업을 클립보드에 복사했어요.');
}

function openWizard() {
  const s = state.dashboard.studio;
  state.wizardStep = 1;
  state.wizardDraft = { ...s };
  state.modal = { type: 'wizard' };
  renderModal();
}

function syncWizardStepInputs() {
  const d = state.wizardDraft;
  if (state.wizardStep === 1) {
    d.name = document.getElementById('wzName')?.value ?? d.name;
    d.instructor_name = document.getElementById('wzInst')?.value ?? d.instructor_name;
    d.studio_guide = document.getElementById('wzGuide')?.value ?? d.studio_guide;
    d.categories = document.getElementById('wzCats')?.value ?? d.categories;
    d.phone = document.getElementById('wzPhone')?.value ?? d.phone;
  } else if (state.wizardStep === 2) {
    d.remind_days = Number(document.getElementById('wzDays')?.value ?? d.remind_days);
    d.remind_count = Number(document.getElementById('wzCnt')?.value ?? d.remind_count);
    d.bank_name = document.getElementById('wzBankName')?.value ?? d.bank_name;
    d.bank_account = document.getElementById('wzBankAcc')?.value ?? d.bank_account;
    d.bank_holder = document.getElementById('wzBankHolder')?.value ?? d.bank_holder;
    d.toss_link_enabled = document.getElementById('wzTossOn')?.checked ?? d.toss_link_enabled;
    d.kakaopay_url = document.getElementById('wzKakaoUrl')?.value ?? d.kakaopay_url;
  } else {
    d.renewal_guide = document.getElementById('wzRenGuide')?.value ?? d.renewal_guide;
  }
}

async function finishWizard() {
  syncWizardStepInputs();
  try {
    await api('/api/studio', { method: 'POST', body: JSON.stringify(state.wizardDraft) });
    state.modal = null;
    toast('스튜디오 설정이 완료됐어요!');
    await loadDashboard();
    render(false);
    renderModal();
  } catch (e) {
    toast(e.message);
  }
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
          <label>문구 이름</label><input id="tplTitle_${tp.id}" value="${esc(tp.title)}" />
          <label>변수 칩 (탭해서 삽입)</label>
          <div class="chip-row">${TPL_VARS.map(([tok, lbl]) => `<button type="button" class="chip" onclick="insertVarAtCursor('tplBody_${tp.id}','${tok}')">${lbl}</button>`).join('')}</div>
          <textarea id="tplBody_${tp.id}" rows="4">${esc(tp.body)}</textarea>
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
      <label>문구 이름</label><input id="newTplTitle" placeholder="예: 1:1 개인레슨 안내" />
      <label>내용</label><textarea id="newTplBody" rows="2" placeholder="{name}님, ..."></textarea>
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
    <div style="max-height:260px; overflow-y:auto;">
      ${rows.map(r => `
        <div class="row" style="padding:8px 0; border-bottom:1px solid var(--line); cursor:pointer;" onclick='toggleMessageRow(${jsArg(r.key)})'>
          <div>
            <strong>${state.msgSelected.has(r.key) ? '☑' : '☐'} ${esc(r.name)}</strong> <span class="tiny">${esc(r.phone)}</span>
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
          <div><strong>${esc(r.name)}</strong> <span class="tiny">${esc(r.phone)}</span></div>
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

function paintMessageParts() {
  const recipients = document.getElementById('msgRecipients');
  const previews = document.getElementById('msgPreviews');
  if (!recipients || !previews) return;
  recipients.innerHTML = renderMessageRecipients();
  previews.innerHTML = renderMessagePreviews();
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

function setMessageFilter(filter) {
  state.msgFilter = filter;
  paintMessageParts();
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
  const templates = (state.dashboard.templates || []).filter(t => t.tone === state.tplToneFilter);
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
      <div class="chip-row">${TPL_VARS.map(([tok, lbl]) => `<button type="button" class="chip" onclick="insertVarAtCursor('msgBody','${tok}')">${lbl}</button>`).join('')}</div>
      <textarea id="msgBody" rows="5" oninput="state.msgBody=this.value;paintMessageParts()">${esc(state.msgBody)}</textarea>
    </div>
    <div class="card">
      <strong>② 받는 사람 고르기</strong>
      <input id="msgQuery" placeholder="이름 또는 번호 뒤 4자리 검색" value="${esc(state.msgQuery)}" oninput="state.msgQuery=this.value;paintMessageParts()" style="margin-top:6px;" />
      <div id="msgRecipients">${renderMessageRecipients()}</div>
    </div>
    <div class="sec-title">③ 보내기</div>
    <div id="msgPreviews">${renderMessagePreviews()}</div>
    ${renderTemplateManager()}
  `;
}

function renderSettingsTab() {
  const s = state.dashboard.studio;
  const qrLink = getLink('qr');
  return `
    <div class="card accent">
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
    <div class="card accent row">
      <div><strong style="color:var(--sage);">3단계 초기 설정 위자드</strong><div class="tiny">기본 정보·송금 계좌·안내 기준을 한 번에 점검해요.</div></div>
      <button class="btn primary sm" onclick="openWizard()">열기</button>
    </div>
    <div class="card">
      <strong>스튜디오 정보 · 송금 연결 · 규칙</strong>
      <label>스튜디오 이름</label><input id="sName" value="${esc(s.name)}" />
      <label>강사 호칭</label><input id="sInst" value="${esc(s.instructor_name)}" />
      <label>위치 · 주차 · 복장 공통 안내 ({studio_guide})</label><textarea id="sGuide" rows="2">${esc(s.studio_guide)}</textarea>
      <div class="row">
        <div style="flex:1;"><label>만료 임박(일)</label><input id="sDays" type="number" value="${s.remind_days}" /></div>
        <div style="flex:1;"><label>잔여 임박(회)</label><input id="sCnt" type="number" value="${s.remind_count}" /></div>
      </div>
      <div class="row">
        <div style="flex:1;"><label>은행명</label><input id="sBankName" value="${esc(s.bank_name)}" placeholder="카카오뱅크" /></div>
        <div style="flex:1;"><label>예금주</label><input id="sBankHolder" value="${esc(s.bank_holder)}" placeholder="김고요" /></div>
      </div>
      <label>계좌번호</label><input id="sBankAcc" value="${esc(s.bank_account)}" placeholder="3333-00-0000000" />
      <label class="chk"><input id="sTossOn" type="checkbox" ${s.toss_link_enabled ? 'checked' : ''} />토스 바로 송금 보조 버튼 표시 (계좌 복사는 항상 기본 노출)</label>
      <label>카카오페이 송금 링크 (선택)</label><input id="sKakaoUrl" value="${esc(s.kakaopay_url)}" placeholder="https://qr.kakaopay.com/..." />
      <label>연장 기준 안내 문구</label><textarea id="sRenewalGuide" rows="2">${esc(s.renewal_guide)}</textarea>
      <button class="btn primary block" style="margin-top:10px;" onclick="saveSettings()">설정 저장</button>
    </div>

    <div class="card accent row">
      <div><strong style="color:var(--sage);">안내 문구</strong><div class="tiny">안내 문구는 [메시지] 탭에서 관리해요.</div></div>
      <button class="btn primary sm" onclick="setAdminTab('message')">이동</button>
    </div>

    ${state.studio.is_demo ? '' : `
    <div class="card">
      <strong>비밀번호 변경</strong>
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

// ---------- Modal (체험 전환 / 온보딩 위자드) ----------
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
        <button class="btn block no-print" style="margin-top:18px; max-width:320px;" onclick="state.modal=null;renderModal()">닫기</button>
      </div>`;
    return;
  }

  if (state.modal.type === 'convert') {
    const t = state.modal.trial;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="if(event.target===this){state.modal=null;renderModal();}">
        <div class="modal-sheet">
          <div class="row"><strong>${esc(t.name)}님 본 등록 전환</strong><button class="btn xs" onclick="state.modal=null;renderModal()">닫기</button></div>
          <div class="tiny" style="margin-top:4px;">체험 정보(이름·연락처·주의 부위)가 정식 회원으로 복사돼요.</div>
          <label>부여할 수강권</label>
          <select id="convOpt">${RENEWAL_OPTIONS.map(o => `<option value="${o.key}">${esc(o.label)}</option>`).join('')}</select>
          <label>결제 수단</label>
          <select id="convPay">
            <option value="TRANSFER">계좌이체</option>
            <option value="CARD">카드</option>
            <option value="CASH">현금</option>
          </select>
          <div class="tax-box">계좌이체·현금으로 10만 원 이상 수령 시 전환 후 현금영수증 발급 안내가 표시돼요.</div>
          <button class="btn primary block" style="margin-top:12px;" onclick="submitConvertTrial()">회원 전환 완료</button>
        </div>
      </div>`;
    return;
  }

  if (state.modal.type === 'wizard') {
    const d = state.wizardDraft;
    const step = state.wizardStep;
    const body = step === 1 ? `
      <label>스튜디오 이름</label><input id="wzName" value="${esc(d.name)}" />
      <label>강사 호칭</label><input id="wzInst" value="${esc(d.instructor_name)}" />
      <label>종목 (예: 필라테스, 요가)</label><input id="wzCats" value="${esc(d.categories)}" />
      <label>연락처</label><input id="wzPhone" value="${esc(d.phone)}" placeholder="010-0000-0000" />
      <label>스튜디오 코드 (개설 후 변경 불가)</label><input id="wzCode" value="${esc(d.code)}" readonly />
      <label>위치·주차·복장 안내</label><textarea id="wzGuide" rows="2">${esc(d.studio_guide)}</textarea>
    ` : step === 2 ? `
      <div class="row">
        <div style="flex:1;"><label>만료 임박(일)</label><input id="wzDays" type="number" value="${d.remind_days}" /></div>
        <div style="flex:1;"><label>잔여 임박(회)</label><input id="wzCnt" type="number" value="${d.remind_count}" /></div>
      </div>
      <div class="row">
        <div style="flex:1;"><label>은행명</label><input id="wzBankName" value="${esc(d.bank_name)}" /></div>
        <div style="flex:1;"><label>예금주</label><input id="wzBankHolder" value="${esc(d.bank_holder)}" /></div>
      </div>
      <label>계좌번호</label><input id="wzBankAcc" value="${esc(d.bank_account)}" />
      <label class="chk"><input id="wzTossOn" type="checkbox" ${d.toss_link_enabled ? 'checked' : ''} />토스 바로 송금 보조 버튼 표시</label>
      <label>카카오페이 송금 링크 (선택)</label><input id="wzKakaoUrl" value="${esc(d.kakaopay_url)}" placeholder="https://qr.kakaopay.com/..." />
    ` : `
      <label>재등록 연장 기준 안내</label><textarea id="wzRenGuide" rows="3">${esc(d.renewal_guide)}</textarea>
      <label>만료 안내 말투 미리보기</label>
      ${[['soft', '부드럽게'], ['plain', '담백하게']].map(([tone, lbl]) => `
        <div class="tiny" style="margin-top:6px;">${lbl}</div>
        <div class="msg-box">${esc(renderTpl('CARE_OVERDUE', tone, { name: '김고요', studio: d.name, end_date: state.dashboard.today, status_label: '만료 임박', remain: '2회' }))}</div>`).join('')}
      <div class="notice-box">저장 후 메시지 탭의 [템플릿 관리]에서 상황별 템플릿 9종을 바로 수정·복사할 수 있어요.</div>
    `;
    root.innerHTML = `
      <div class="modal-backdrop" onclick="if(event.target===this){state.modal=null;renderModal();}">
        <div class="modal-sheet">
          <div class="row"><strong>스튜디오 설정 위자드 (${step}/3)</strong><button class="btn xs" onclick="state.modal=null;renderModal()">닫기</button></div>
          <div class="step-bar"><div class="on"></div><div class="${step>=2?'on':''}"></div><div class="${step>=3?'on':''}"></div></div>
          ${body}
          <div class="btn-row" style="margin-top:14px;">
            ${step > 1 ? `<button class="btn sm" onclick="syncWizardStepInputs();state.wizardStep--;renderModal()">이전</button>` : ''}
            ${step < 3
              ? `<button class="btn primary sm" style="flex:1;" onclick="syncWizardStepInputs();state.wizardStep++;renderModal()">다음</button>`
              : `<button class="btn primary sm" style="flex:1;" onclick="finishWizard()">저장하고 완료</button>`}
          </div>
        </div>
      </div>`;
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
        <button class="btn sm" style="flex:1;" onclick="pickStudio('${DEMO_STUDIO_CODE}')">데모 둘러보기</button>
        <button class="btn primary sm" style="flex:1;" onclick="state.view='create';render()">스튜디오 만들기</button>
      </div>
      <button class="btn sm block" style="margin-top:8px;" onclick="state.view='login';render()">강사 로그인</button>
    </div>`;
}

async function submitCreateStudio() {
  const name = document.getElementById('cName').value.trim();
  const code = document.getElementById('cCode').value.trim().toLowerCase();
  const password = document.getElementById('cPw').value;
  if (password !== document.getElementById('cPw2').value) { toast('비밀번호 확인이 일치하지 않아요.'); return; }
  try {
    const res = await api('/api/studios', { method: 'POST', body: JSON.stringify({ name, code, password }) });
    if (await enterStudio(res.studio.code, 'admin', res.studio) && state.dashboard) openWizard();
  } catch (e) {
    toast(e.message);
  }
}

function renderCreateView() {
  return `
    <div class="card">
      <h2 style="margin:0 0 3px; font-size:19px;">내 스튜디오 만들기</h2>
      <label>스튜디오 이름</label><input id="cName" placeholder="예: 고요 필라테스" />
      <label>스튜디오 코드 (영문 소문자·숫자·하이픈 3~30자)</label><input id="cCode" placeholder="예: goyo-seoul" autocapitalize="off" />
      <div class="tiny">QR·공유 링크에 들어가며 만든 뒤에는 바꿀 수 없어요.</div>
      <label>비밀번호 (8자 이상)</label><input id="cPw" type="password" autocomplete="new-password" />
      <label>비밀번호 확인</label><input id="cPw2" type="password" autocomplete="new-password" />
      <button class="btn primary block" style="margin-top:12px;" onclick="submitCreateStudio()">스튜디오 만들기</button>
      <button class="btn block" style="margin-top:8px;" onclick="state.view='home';render()">처음으로</button>
    </div>`;
}

async function submitLogin() {
  const code = state.studio ? state.studioCode : document.getElementById('loginCode').value.trim().toLowerCase();
  const password = document.getElementById('loginPw').value;
  try {
    const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ code, password }) });
    await enterStudio(res.studio.code, 'admin', res.studio);
  } catch (e) {
    toast(e.message);
  }
}

function renderLoginView() {
  return `
    <div class="card">
      <h2 style="margin:0 0 3px; font-size:19px;">강사 로그인</h2>
      <label>스튜디오 코드</label>
      ${state.studio
        ? `<div style="font-weight:700; padding:4px 0;">${esc(state.studioCode)}</div>`
        : '<input id="loginCode" placeholder="예: goyo-seoul" autocapitalize="off" />'}
      <label>비밀번호</label><input id="loginPw" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')submitLogin()" />
      <button class="btn primary block" style="margin-top:12px;" onclick="submitLogin()">로그인</button>
      <button class="btn block" style="margin-top:8px;" onclick="${state.studio ? "setMode('qr')" : "state.view='home';render()"}">${state.studio ? '출석 화면으로' : '처음으로'}</button>
      <div class="tiny" style="margin-top:8px;">비밀번호를 잊으셨다면 운영자에게 문의해 주세요.</div>
    </div>`;
}

function render(keepForm = true) {
  document.querySelector('.seg').classList.toggle('hidden', !state.studio);
  document.getElementById('modeAdminBtn').classList.toggle('hidden', !state.isInstructor);
  document.getElementById('adminNav').classList.toggle('hidden', !state.studio || !!state.view || state.mode !== 'admin');
  const seq = ++historySeq;
  if (state.view) {
    paintMain({ home: renderHomeView, create: renderCreateView, login: renderLoginView }[state.view](), keepForm);
    return;
  }
  if (!state.studio) return;
  const demoNote = state.studio.is_demo ? '<div class="notice-box" style="margin-bottom:10px;">누구나 볼 수 있는 데모입니다. 실제 개인정보를 입력하지 마세요.</div>' : '';
  const paint = html => paintMain(demoNote + html, keepForm);
  if (state.mode === 'admin' && !state.dashboard) paint('<div class="card muted" style="text-align:center;">불러오는 중...</div>');
  else if (state.mode === 'qr') paint(renderQrView());
  else if (state.mode === 'trial') paint(renderTrialView());
  else if (state.mode === 'register') paint(renderRegisterView());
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
