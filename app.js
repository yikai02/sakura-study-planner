/**
 * 小櫻讀書計劃表 🌸 YPT 計時模式 × Numbers 讀書計劃與統計儀表板
 * 計畫期間：11月8日 (Day 80) ~ 1月26日 (Day 1)，共計 80 天
 * 考程目標：1月26日 研究所正式考試！
 */

const TOTAL_SCHEDULE_DAYS = 80;
const PLAN_START_DATE_STR = '2026-11-08'; // 明天 11月8日 第一天
const PLAN_END_DATE_STR = '2027-01-26';   // 1月26日 考試日

const STORAGE_KEY = 'sakura_study_planner_v1';
const ROOM_STORAGE_KEY = 'sakura_shared_room_v2';
const SETTINGS_STORAGE_KEY = 'sakura_user_settings_v1';
const MILESTONES_STORAGE_KEY = 'sakura_study_milestones_v1';
const STUDY_NOTES_STORAGE_KEY = 'sakura_study_notes_v1';

// 使用者偏好設定（5 款現代日系服裝布料配色主題）
const TEXTILE_THEMES = {
  blush: { name: '霧粉生絲 Auralee Blush', meta: '#FAF8F7', isDark: false },
  ink: { name: '石墨水洗黑 Graphpaper Ink', meta: '#161718', isDark: true },
  ecru: { name: '燕麥卡其 Nicholson Ecru', meta: '#F6F4F0', isDark: false },
  sage: { name: '鼠尾草灰綠 Daikanyama Sage', meta: '#F4F5F3', isDark: false },
  navy: { name: '岡山丹寧 Okayama Navy', meta: '#F5F6F8', isDark: false }
};

function normalizeThemeKey(theme) {
  if (theme === 'sakura') return 'blush';
  if (theme === 'dark') return 'ink';
  if (TEXTILE_THEMES[theme]) return theme;
  return 'blush';
}

let appSettings = {
  theme: 'blush', // 預設霧粉生絲 Auralee Blush
  sound: 'on',    // 'on', 'off'
  petals: 'off'   // 'on', 'off'
};

// 計時模式（自由正計時、25分鐘番茄鐘、50分鐘衝刺鐘）
let currentTimerMode = 'stopwatch'; // 'stopwatch', 'pomodoro-25', 'pomodoro-50'
let deferredPwaPrompt = null;

// 多人即時同步房全域變數（免註冊・免 Google 帳號・免兩階段驗證）
const myClientId = 'usr_' + Math.random().toString(36).slice(2, 9);
let roomWs = null;
let isRoomConnected = false;
let currentRoomId = '';
let myNickname = '我';
let roomReconnectTimeout = null;
let isReceivingRemoteUpdate = false;
let roomDebounceTimer = null;

/* ==========================================================================
   🎵 Web Audio API 柔和和弦鐘聲與專注提示音（免外載音檔、零延遲、離線可用）
   ========================================================================== */
let audioCtx = null;
function getAudioContext() {
  if (!audioCtx && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playChime(type = 'complete') {
  if (appSettings.sound === 'off') return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (type === 'start') {
      // 專注開始：微風柔和雙音（上升音階）
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.18);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.42);
    } else if (type === 'pause') {
      // 專注暫停：輕柔微音
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    } else if (type === 'complete' || type === 'pomodoro') {
      // 專注達成：悠揚櫻花四重和弦鐘聲（Crystal Bell: C5, E5, G5, C6）
      const notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const startT = now + idx * 0.1;
        osc.frequency.setValueAtTime(freq, startT);
        gain.gain.setValueAtTime(0, startT);
        gain.gain.linearRampToValueAtTime(0.12, startT + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, startT + 0.9);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startT);
        osc.stop(startT + 0.95);
      });
    }
  } catch (e) {
    console.warn('Audio chime notice:', e);
  }
}

/* ==========================================================================
   現代日系服裝布料多主題管理器（blush / ink / ecru / sage / navy）
   ========================================================================== */
function loadAppSettings() {
  try {
    const s = localStorage.getItem(SETTINGS_STORAGE_KEY) || localStorage.getItem('sakura_planner_settings_v1');
    if (s) {
      appSettings = { ...appSettings, ...JSON.parse(s) };
    }
  } catch (e) {}
  appSettings.theme = normalizeThemeKey(appSettings.theme);
  applyTheme();
  updateAtmosphereUi();
}

function saveAppSettings() {
  appSettings.theme = normalizeThemeKey(appSettings.theme);
  try {
    const serialized = JSON.stringify(appSettings);
    localStorage.setItem(SETTINGS_STORAGE_KEY, serialized);
    localStorage.setItem('sakura_planner_settings_v1', serialized);
  } catch (e) {}
  applyTheme();
  updateAtmosphereUi();
  if (typeof syncSakuraPetalsLoop === 'function') {
    syncSakuraPetalsLoop();
  }
}

function applyTheme() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effective = normalizeThemeKey(appSettings.theme);
  const metaInfo = TEXTILE_THEMES[effective] || TEXTILE_THEMES.blush;
  root.setAttribute('data-theme', effective);
  if (document.body) {
    document.body.setAttribute('data-theme', effective);
  }

  const meta = document.getElementById('themeColorMeta');
  if (meta) {
    meta.content = metaInfo.meta;
  }

  const swatches = document.querySelectorAll('#themeSwatchSwitcher .theme-swatch-btn');
  swatches.forEach(btn => {
    const active = btn.dataset.themeChoice === effective;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
}

function updateAtmosphereUi() {
  if (typeof document === 'undefined') return;
  const effective = normalizeThemeKey(appSettings.theme);

  const swatches = document.querySelectorAll('#themeSwatchSwitcher .theme-swatch-btn');
  swatches.forEach(btn => {
    const active = btn.dataset.themeChoice === effective;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  const themeSel = document.getElementById('settingThemeSelect');
  if (themeSel) themeSel.value = effective;
  const soundSel = document.getElementById('settingSoundSelect');
  if (soundSel) soundSel.value = appSettings.sound === 'off' ? 'off' : 'on';
  const petalSel = document.getElementById('settingPetalsSelect');
  if (petalSel) petalSel.value = appSettings.petals === 'on' ? 'on' : 'off';
}

function switchThemeMode(themeChoice) {
  try {
    const effective = normalizeThemeKey(themeChoice);
    const isDark = Boolean(TEXTILE_THEMES[effective] && TEXTILE_THEMES[effective].isDark);
    appSettings.theme = effective;
    if (appState && (!appState.homeCover || appState.homeCover === 'cover-sakura' || appState.homeCover === 'cover-antigravity')) {
      appState.homeCover = isDark ? 'cover-antigravity' : 'cover-sakura';
      appState.updatedAt = Date.now();
      saveState(false, false);
    }
    saveAppSettings();
    if (typeof applyHomeCover === 'function') applyHomeCover();
  } catch (err) {
    console.error('switchThemeMode error:', err);
  }
}
if (typeof window !== 'undefined') {
  window.switchThemeMode = switchThemeMode;
}

/* ==========================================================================
   微飄落背景 Canvas 動效 (僅於淺色主題且手動開啟時啟用)
   ========================================================================== */
let sakuraPetalRafId = null;
let syncSakuraPetalsLoop = null;

function initSakuraPetalsCanvas() {
  try {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const canvas = document.getElementById('sakuraCanvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    window.addEventListener('resize', () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    });

    const petals = [];
    const TOTAL = 18;
    for (let i = 0; i < TOTAL; i++) {
      petals.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 6 + 5,
        speedX: Math.random() * 0.8 - 0.1,
        speedY: Math.random() * 0.9 + 0.5,
        rotation: Math.random() * 360,
        rotSpeed: Math.random() * 1.4 - 0.7,
        opacity: Math.random() * 0.25 + 0.22
      });
    }

    function shouldAnimatePetals() {
      return appSettings.petals === 'on'
        && normalizeThemeKey(appSettings.theme) !== 'ink'
        && !document.hidden;
    }

    function stopPetalsLoop() {
      if (sakuraPetalRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(sakuraPetalRafId);
      }
      sakuraPetalRafId = null;
      ctx.clearRect(0, 0, width, height);
    }

    function renderPetals() {
      if (!shouldAnimatePetals()) {
        stopPetalsLoop();
        return;
      }

      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < petals.length; i++) {
        const p = petals[i];
        p.x += p.speedX;
        p.y += p.speedY;
        p.rotation += p.rotSpeed;

        if (p.y > height + 25) {
          p.y = -25;
          p.x = Math.random() * width;
        }
        if (p.x > width + 25) p.x = -25;
        if (p.x < -25) p.x = width + 25;

        if (ctx.save) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.fillStyle = `rgba(184, 132, 136, ${p.opacity})`;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(p.size / 2, -p.size / 2, p.size, 0, 0, p.size * 1.5);
          ctx.bezierCurveTo(-p.size, 0, -p.size / 2, -p.size / 2, 0, 0);
          ctx.fill();
          ctx.restore();
        }
      }
      if (typeof requestAnimationFrame !== 'undefined') {
        sakuraPetalRafId = requestAnimationFrame(renderPetals);
      }
    }

    syncSakuraPetalsLoop = function () {
      if (shouldAnimatePetals()) {
        if (sakuraPetalRafId === null && typeof requestAnimationFrame !== 'undefined') {
          sakuraPetalRafId = requestAnimationFrame(renderPetals);
        }
      } else {
        stopPetalsLoop();
      }
    };

    syncSakuraPetalsLoop();
  } catch (err) {
    console.warn('Canvas init non-critical error:', err);
  }
}

// 科目布料色票與科目實體預設設定 (Subject Entities)
const SUBJECT_FASHION_SWATCHES = [
  { key: 'rose', label: '煙燻玫瑰' },
  { key: 'denim', label: '冷調丹寧' },
  { key: 'olive', label: '橄欖軍綠' },
  { key: 'suede', label: '焦糖麂皮' },
  { key: 'cement', label: '水泥冷灰' },
  { key: 'cocoa', label: '深焙可可' }
];

const DEFAULT_SUBJECTS = [
  { id: 'subj_micro', name: '個經', swatch: 'rose', statGroup: '經濟', examDate: '2027-01-26', notionUrl: '', updatedAt: 0 },
  { id: 'subj_macro', name: '總經', swatch: 'denim', statGroup: '經濟', examDate: '2027-01-26', notionUrl: '', updatedAt: 0 },
  { id: 'subj_stat', name: '統計', swatch: 'olive', statGroup: '統計', examDate: '2027-01-26', notionUrl: '', updatedAt: 0 },
  { id: 'subj_fin', name: '財管', swatch: 'suede', statGroup: '財管', examDate: '2027-01-26', notionUrl: '', updatedAt: 0 },
  { id: 'subj_class', name: '上課', swatch: 'cocoa', statGroup: '上課', examDate: '2027-01-26', notionUrl: '', updatedAt: 0 },
  { id: 'subj_other', name: '其他', swatch: 'cement', statGroup: '其他', examDate: '2027-01-26', notionUrl: '', updatedAt: 0 }
];

const DEFAULT_PLAN_TITLE = '2026 衝刺讀書計畫';
const DEFAULT_SECTION_SUBTITLES = {
  subtitleCountdown: '衝刺倒數進度',
  subtitleTimer: '即時專注計時',
  subtitleSubjects: '科目清單',
  subtitleDailyPlan: '每日專注大表',
  subtitleCalendar: '專屬行事曆',
  subtitleHome: '今日讀書安排',
  subtitleMemoGoals: '備忘錄與目標',
  subtitleStats: '專注數據與達成統計'
};

function getSubjectEntities() {
  if (appState && Array.isArray(appState.subjects) && appState.subjects.length > 0) {
    return appState.subjects;
  }
  return DEFAULT_SUBJECTS;
}

function getSubjectOptionsList() {
  const names = getSubjectEntities().map(s => s.name).filter(Boolean);
  return ['', ...names];
}

function findSubjectEntity(idOrName) {
  if (!idOrName) return null;
  const list = getSubjectEntities();
  return list.find(s => s.id === idOrName || s.name === idOrName) || null;
}

function getSubjectSwatchKey(idOrName) {
  if (!idOrName) return 'cement';
  const found = findSubjectEntity(idOrName);
  if (found && SUBJECT_FASHION_SWATCHES.some(sw => sw.key === found.swatch)) {
    return found.swatch;
  }
  if (idOrName === '經濟') return (findSubjectEntity('subj_micro') || {}).swatch || 'rose';
  if (idOrName === '個經') return 'rose';
  if (idOrName === '總經') return 'denim';
  if (idOrName === '統計') return 'olive';
  if (idOrName === '財管') return 'suede';
  if (idOrName === '上課') return 'cocoa';
  return 'cement';
}

// 相容舊版全域參照
const SUBJECT_OPTIONS = ['', '個經', '總經', '經濟', '統計', '財管', '上課', '其他'];

// 統計表歸類科目名稱清單
const STAT_SUBJECTS = ['個經', '總經', '統計', '財管', '上課', '其他'];

// 目標表縱軸科目
const GOAL_SUBJECTS = ['經濟', '統計', '財管', '其他'];

// 三大時段定義（早上 05:00~12:00、下午 12:00~19:00、晚上 19:00~05:00）
const SLOT_KEYS = [
  { key: 'morning', label: '早上', timeRange: '05:00 ~ 12:00', icon: '' },
  { key: 'afternoon', label: '下午', timeRange: '12:00 ~ 19:00', icon: '' },
  { key: 'evening', label: '晚上', timeRange: '19:00 ~ 05:00', icon: '' }
];

/**
 * 依開始時間判定歸屬時段（最重要依據）
 * 早上: 05:00 ~ 12:00
 * 下午: 12:00 ~ 19:00
 * 晚上: 19:00 ~ 05:00
 */
function getSlotKeyFromStartTime(timeInput = new Date()) {
  let hr = 0;
  if (typeof timeInput === 'string' && timeInput.includes(':')) {
    hr = parseInt(timeInput.split(':')[0], 10) || 0;
  } else if (timeInput instanceof Date) {
    hr = timeInput.getHours();
  } else {
    hr = (new Date()).getHours();
  }

  if (hr >= 5 && hr < 12) {
    return 'morning';
  } else if (hr >= 12 && hr < 19) {
    return 'afternoon';
  } else {
    return 'evening';
  }
}

// 預設三階段設定 (Day 80-56, Day 55-28, Day 27-1，共 80 天)
const DEFAULT_PHASES = [
  { id: 'phase1', name: '第一階段', startDay: 80, endDay: 56 },
  { id: 'phase2', name: '第二階段', startDay: 55, endDay: 28 },
  { id: 'phase3', name: '第三階段', startDay: 27, endDay: 1 }
];

// 預設小櫻分階段目標內容（參考原 Numbers 目標表並支援自由編輯）
const DEFAULT_GOALS = {
  '經濟': {
    phase1: '個經、總經各一遍\n線上小考、整理觀念架構',
    phase2: '刷楊莉題庫本\n強化申論與計算題型',
    phase3: '歷屆考古題計時演練\n用經濟模型整理時事'
  },
  '統計': {
    phase1: '提綱一遍＋700題 (0*、1*)\n打穩機率與推論統計底子',
    phase2: '計量經濟學重點整理\n700題 (2*) 進階題刷題',
    phase3: '各校歷屆考古題實戰\n錯題本與易忘公式總複習'
  },
  '財管': {
    phase1: '實戰書重要單元複習\n核心公式與觀念推導',
    phase2: '實戰書二刷＋題庫演練\n投資與公司理財整合',
    phase3: '歷屆考古題計時演練\n高頻考點與計算速度強化'
  },
  '其他': {
    phase1: '閱讀財金時事、顧好學校期中考與課業報告',
    phase2: '定期整理時事筆記、維持規律作息與體力',
    phase3: '考古題手感維持、調整考前作息時間表'
  }
};

// 從原 Numbers PDF 擷取之 11/1 ~ 12/7 預排科目、範圍與行事曆（所有時間與打勾皆重置為 0）
const PDF_PREPLANNED_DATA = {
  '11-01': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['財管', '複習 實戰書'], evening: ['總經', 'Ch11影片完'] },
  '11-02': { calendar: '回南投', morning: ['其他', '坐火車'], afternoon: ['其他', '學校報告'], evening: ['個經', 'Ch5影片'] },
  '11-03': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['財管', '複習 實戰書'], evening: ['總經', 'Ch12兩部影片'] },
  '11-04': { calendar: '', morning: ['上課', '財金計量方法'], afternoon: ['個經', 'Ch6.1~6.3半'], evening: ['統計', '700題＋計量'] },
  '11-05': { calendar: '', morning: ['財管', '複習 實戰書'], afternoon: ['上課', '富邦投信'], evening: ['統計', '700題＋計量'] },
  '11-06': { calendar: '', morning: ['上課', '投資學'], afternoon: ['總經', 'Ch12兩部影片'], evening: ['統計', '700題＋計量'] },
  '11-07': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['財管', '複習 實戰書'], evening: ['個經', 'ch6完'] },
  '11-08': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['其他', '學校報告'], evening: ['總經', 'Ch12兩部影片'] },
  '11-09': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['其他', '學校報告'], evening: ['個經', '8.1~8.3'] },
  '11-10': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['財管', '複習 實戰書'], evening: ['總經', 'Ch13完'] },
  '11-11': { calendar: '', morning: ['上課', '財金計量方法'], afternoon: ['個經', 'Ch8完'], evening: ['統計', '700題＋計量'] },
  '11-12': { calendar: '', morning: ['財管', '複習 實戰書'], afternoon: ['上課', '富邦投信'], evening: ['統計', '700題＋計量'] },
  '11-13': { calendar: '', morning: ['上課', '投資學'], afternoon: ['總經', 'Ch14影片完'], evening: ['統計', '700題＋計量'] },
  '11-14': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['財管', '複習 實戰書'], evening: ['個經', 'Ch9.1~9.3'] },
  '11-15': { calendar: '', morning: ['統計', '700題＋計量'], afternoon: ['其他', '學校報告'], evening: ['個經', 'Ch9.4~9.5影片＋9.9'] },
  '11-16': { calendar: '', morning: ['統計', ''], afternoon: ['其他', '學校報告'], evening: ['個經', '9.6'] },
  '11-17': { calendar: '', morning: ['統計', ''], afternoon: ['財管', '複習 實戰書'], evening: ['個經', '9.7'] },
  '11-18': { calendar: '', morning: ['上課', '財金計量方法'], afternoon: ['個經', '10.1'], evening: ['統計', ''] },
  '11-19': { calendar: '', morning: ['統計', ''], afternoon: ['上課', '富邦投信'], evening: ['統計', ''] },
  '11-20': { calendar: '投資學期中考', morning: ['上課', '投資學'], afternoon: ['個經', 'ch10完'], evening: ['統計', ''] },
  '11-21': { calendar: '', morning: ['統計', ''], afternoon: ['財管', '複習 實戰書'], evening: ['個經', 'ch11完'] },
  '11-22': { calendar: '', morning: ['統計', ''], afternoon: ['其他', '學校報告'], evening: ['個經', 'Ch12完'] },
  '11-23': { calendar: '', morning: ['統計', ''], afternoon: ['其他', '學校報告'], evening: ['個經', 'Ch14.1~14.2'] },
  '11-24': { calendar: '', morning: ['統計', ''], afternoon: ['財管', '複習 實戰書'], evening: ['個經', 'Ch14.3~14.4'] },
  '11-25': { calendar: '', morning: ['上課', '財金計量方法'], afternoon: ['個經', '14.5~14.6'], evening: ['統計', ''] },
  '11-26': { calendar: '', morning: ['財管', '複習 實戰書'], afternoon: ['上課', '富邦投信'], evening: ['統計', ''] },
  '11-27': { calendar: '', morning: ['上課', '投資學'], afternoon: ['個經', '14完'], evening: ['統計', ''] },
  '11-28': { calendar: '', morning: ['統計', ''], afternoon: ['財管', '複習 實戰書'], evening: ['個經', 'Ch15影片完'] },
  '11-29': { calendar: '', morning: ['統計', ''], afternoon: ['其他', ''], evening: ['個經', ''] },
  '11-30': { calendar: '經濟和計量死線', morning: ['統計', ''], afternoon: ['其他', ''], evening: ['個經', ''] },
  '12-01': { calendar: '開始寫考古題', morning: ['', ''], afternoon: ['', ''], evening: ['', ''] },
  '12-03': { calendar: '', morning: ['', ''], afternoon: ['上課', '富邦投信'], evening: ['', ''] },
  '12-04': { calendar: '投資學報告', morning: ['', ''], afternoon: ['', ''], evening: ['', ''] },
  '12-06': { calendar: '', morning: ['', ''], afternoon: ['其他', ''], evening: ['', ''] },
  '12-07': { calendar: '', morning: ['', ''], afternoon: ['其他', ''], evening: ['', ''] }
};

const WEEKDAY_NAMES = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

// 每日行程標籤 / 狀態小記預設選項
const DAY_STATUS_PRESETS = [
  { key: '', label: '無標籤', tone: 'none' },
  { key: '衝刺日', label: '衝刺日', tone: 'sprint' },
  { key: '上課日', label: '上課日', tone: 'class' },
  { key: '模擬考', label: '模擬考', tone: 'exam' },
  { key: '複習日', label: '複習日', tone: 'review' },
  { key: '休息日', label: '休息日', tone: 'rest' },
  { key: '外務日', label: '外務日', tone: 'errand' }
];

function getDayStatusTone(tagStr) {
  const found = DAY_STATUS_PRESETS.find(p => p.key === (tagStr || ''));
  return found ? found.tone : (tagStr ? 'custom' : 'none');
}

function isClassicTimerLayout() {
  return typeof document !== 'undefined' && Boolean(document.querySelector('.workspace-rail'));
}

// 全域狀態
let appState = null;
let currentPhaseFilter = 'all'; // 純粹行事曆階段篩選
let currentSearchQuery = '';     // 純粹行事曆關鍵字搜尋
let currentDailyPhaseFilter = 'all';  // 每日專注總表階段篩選
let currentDailySubjectFilter = '';   // 每日專注總表科目篩選
let currentDailySearchQuery = '';     // 每日專注總表關鍵字搜尋
let isSideBySideLayout = false;
let isDashboardCollapsed = false;
let timerIntervalId = null;

/**
 * 歷史讀書進度儲存槽（依使用者指示：舊紀錄已全數清空，從 11/8 明天第一天全新開始）
 */
const RESTORED_USER_DATA = {};

/**
 * 建立空白時段物件（所有時間與紀錄從 0 開始，支援 YPT 專注與休息雙重時間追蹤）
 */
function createEmptySlot(subject = '', task = '') {
  return {
    subject: subject || '',
    task: task || '',
    startTime: '',
    endTime: '',
    durationMinutes: 0,        // 鎖定或手動設定之真實專注讀書時長（分鐘）
    accumulatedMs: 0,          // YPT 專注累計毫秒數
    timerStatus: 'idle',       // 'idle' | 'running' | 'paused' | 'ended'
    lastResumeTimestamp: null,   // 進入專注的系統時間戳記 Date.now()
    restMinutes: 0,            // ☕ YPT 累計休息時間（分鐘）
    restAccumulatedMs: 0,      // ☕ YPT 累計休息毫秒數
    lastPauseTimestamp: null,  // ☕ 進入暫停（休息）當下的系統時間戳記
    completed: false,
    rolledOverTo: '',          // 過期未完成順延目標日期 (例如 '2026-11-17')
    updatedAt: 0               // 最後異動時間戳記 Date.now()
  };
}

/**
 * 自動生成 11月8日 (Day 80) 至 1月26日 (Day 1) 共 80 天衝刺資料（以明天 11/8 設為第一天，1/26 考試！）
 */
function generate80DaysSchedule(withPreplanned = true) {
  const days = [];
  const startDate = new Date(2026, 10, 8); // Month 10 = November, 8 = 11月8日 (明天第一天！)
  const totalDays = 80;

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const month = d.getMonth() + 1;
    const dateNum = d.getDate();
    const weekday = WEEKDAY_NAMES[d.getDay()];
    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
    const dayCountdown = totalDays - i; // 80 down to 1

    const mmddKey = `${String(month).padStart(2, '0')}-${String(dateNum).padStart(2, '0')}`;
    const pre = withPreplanned ? PDF_PREPLANNED_DATA[mmddKey] : null;

    let calNote = pre ? pre.calendar : '';
    if (mmddKey === '01-26') {
      calNote = '🎯 研究所正式考試！平常心發揮';
    }

    const dayObj = {
      id: `day-${dayCountdown}`,
      isoDate: `${d.getFullYear()}-${String(month).padStart(2, '0')}-${String(dateNum).padStart(2, '0')}`,
      dateDisplay: `${month}月${dateNum}日`,
      weekdayDisplay: weekday,
      isWeekend,
      dayCountdown,
      calendar: calNote,
      calendarUpdatedAt: 0,
      dayTag: '',
      dayTagUpdatedAt: 0,
      extraTasks: [],
      morning: createEmptySlot(pre && pre.morning ? pre.morning[0] : '', pre && pre.morning ? pre.morning[1] : ''),
      afternoon: createEmptySlot(pre && pre.afternoon ? pre.afternoon[0] : '', pre && pre.afternoon ? pre.afternoon[1] : ''),
      evening: createEmptySlot(pre && pre.evening ? pre.evening[0] : '', pre && pre.evening ? pre.evening[1] : '')
    };

    if (mmddKey === '01-26' && !pre) {
      dayObj.morning.subject = '經濟';
      dayObj.morning.task = '考前重點總整理';
      dayObj.afternoon.subject = '統計';
      dayObj.afternoon.task = '核心公式閉眼默背';
      dayObj.evening.subject = '財管';
      dayObj.evening.task = '穩定發揮平常心應考';
    }

    days.push(dayObj);
  }
  return days;
}

/**
 * 為 80 天倒數區間外之月曆日期（例如 11/1~11/7 或 1/27~1/31）建立或取得單日資料物件
 */
function createExtraDayObject(isoDate, withPreplanned = true) {
  const parts = String(isoDate).split('-');
  const y = parseInt(parts[0], 10) || 2026;
  const m = parseInt(parts[1], 10) || 11;
  const dNum = parseInt(parts[2], 10) || 1;
  const d = new Date(y, m - 1, dNum);
  const weekday = WEEKDAY_NAMES[d.getDay()];
  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
  const mmddKey = `${String(m).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
  const pre = withPreplanned ? PDF_PREPLANNED_DATA[mmddKey] : null;

  return {
    id: `day-${isoDate}`,
    isoDate,
    dateDisplay: `${m}月${dNum}日`,
    weekdayDisplay: weekday,
    isWeekend,
    dayCountdown: isoDate, // 非倒數區間使用 isoDate 作為唯一識別碼
    calendar: pre ? (pre.calendar || '') : '',
    calendarUpdatedAt: 0,
    dayTag: '',
    dayTagUpdatedAt: 0,
    extraTasks: [],
    morning: createEmptySlot(pre && pre.morning ? pre.morning[0] : '', pre && pre.morning ? pre.morning[1] : ''),
    afternoon: createEmptySlot(pre && pre.afternoon ? pre.afternoon[0] : '', pre && pre.afternoon ? pre.afternoon[1] : ''),
    evening: createEmptySlot(pre && pre.evening ? pre.evening[0] : '', pre && pre.evening ? pre.evening[1] : '')
  };
}

function generateInitialExtraDays(withPreplanned = true) {
  const map = {};
  for (let d = 1; d <= 7; d++) {
    const iso = `2026-11-${String(d).padStart(2, '0')}`;
    map[iso] = createExtraDayObject(iso, withPreplanned);
  }
  return map;
}

/**
 * 統一依據 dayCountdown (80~1) 或 isoDate ('2026-11-07') 取得對應日期資料物件
 */
function findDayByKey(dayKey) {
  if (!appState || dayKey === null || dayKey === undefined || dayKey === '') return null;
  const str = String(dayKey).trim();
  if (str.includes('-')) {
    const inMain = appState.days.find(d => d.isoDate === str);
    if (inMain) return inMain;
    if (!appState.extraDays) appState.extraDays = {};
    if (!appState.extraDays[str]) {
      appState.extraDays[str] = createExtraDayObject(str, true);
    }
    return appState.extraDays[str];
  }
  const num = Number(str);
  if (!Number.isNaN(num)) {
    return appState.days.find(d => Number(d.dayCountdown) === num) || null;
  }
  return null;
}

/**
 * 正規化單日額外任務清單 (extraTasks)
 */
function normalizeExtraTasksList(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(t => t && typeof t === 'object' && t.id)
    .map(t => ({
      id: String(t.id),
      subject: typeof t.subject === 'string' ? t.subject.trim() : '',
      task: typeof t.task === 'string' ? t.task : '',
      completed: Boolean(t.completed),
      fromDate: typeof t.fromDate === 'string' ? t.fromDate : '',
      fromSlot: typeof t.fromSlot === 'string' ? t.fromSlot : '',
      updatedAt: Number(t.updatedAt) || 0,
      deleted: Boolean(t.deleted)
    }));
}

// 目標與里程碑雙階段定義：35 天以前 (Day 80–36) vs 35 天以後 (Day 35–1)
const MILESTONE_STAGES = [
  { id: 'pre35', name: '35天以前', rangeLabel: 'Day 80~36', subtitle: '觀念打底與題庫強化' },
  { id: 'post35', name: '35天以後', rangeLabel: 'Day 35~1', subtitle: '歷屆實戰與考前衝刺' }
];

function normalizeMilestoneStageId(rawPhaseId) {
  if (rawPhaseId === 'post35' || rawPhaseId === 'phase3') return 'post35';
  return 'pre35';
}

function getTwoStageLabelForDay(dayCountdown) {
  const num = Number(dayCountdown);
  if (!Number.isNaN(num) && num <= 35 && num >= 1) return '35天以後 (Day 35~1)';
  return '35天以前 (Day 80~36)';
}

function resolveSafeNotionUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || /^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^(https?:\/\/|notion:\/\/)[^\s"'<>]+$/i.test(trimmed)) return trimmed;
  if (/^(?:www\.)?notion\.(?:so|site)\/[^\s"'<>]+$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return '';
}

function extractFirstNotionUrl(text) {
  if (!text || typeof text !== 'string') return '';
  const match = text.match(/https?:\/\/(?:www\.)?notion\.(?:so|site)\/[^\s"'<>)\]]+/i);
  return match ? resolveSafeNotionUrl(match[0]) : '';
}

/**
 * 由舊版 goals (經濟/統計/財管/其他 × 三階段) 自動無損整併為雙階段里程碑：
 * - phase1 + phase2 -> pre35 (35天以前 · Day 80–36)
 * - phase3 -> post35 (35天以後 · Day 35–1)
 */
function createInitialMilestonesFromGoals(goalsObj = DEFAULT_GOALS, phasesArr = DEFAULT_PHASES) {
  const milestones = [];
  const safeGoals = (goalsObj && typeof goalsObj === 'object') ? goalsObj : DEFAULT_GOALS;

  GOAL_SUBJECTS.forEach(subj => {
    const g = safeGoals[subj];
    if (!g || typeof g !== 'object') return;
    const mappedSubj = subj === '經濟' ? '個經' : subj;

    // 1. 35天以前 (整併 phase1 + phase2，去重並完整保留項目)
    const preSubItems = [];
    const seenPreText = new Set();
    ['phase1', 'phase2'].forEach(phaseKey => {
      const rawText = typeof g[phaseKey] === 'string' ? g[phaseKey].trim() : '';
      if (!rawText) return;
      rawText.split(/\r?\n/).map(s => s.trim()).filter(Boolean).forEach((line, lineIdx) => {
        if (!seenPreText.has(line)) {
          seenPreText.add(line);
          preSubItems.push({
            id: `sub_${subj}_${phaseKey}_${lineIdx}`,
            text: line,
            done: false
          });
        }
      });
    });
    if (preSubItems.length > 0) {
      milestones.push({
        id: `ms_seed_${subj}_pre35`,
        subject: mappedSubj,
        phaseId: 'pre35',
        title: `${subj} · 35天以前目標`,
        subItems: preSubItems,
        notionUrl: '',
        linkedDay: '',
        updatedAt: 0,
        deleted: false
      });
    }

    // 2. 35天以後 (由 phase3 無損轉換)
    const rawPost = typeof g.phase3 === 'string' ? g.phase3.trim() : '';
    if (rawPost) {
      const postLines = rawPost.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      if (postLines.length > 0) {
        milestones.push({
          id: `ms_seed_${subj}_post35`,
          subject: mappedSubj,
          phaseId: 'post35',
          title: `${subj} · 35天以後目標`,
          subItems: postLines.map((line, lineIdx) => ({
            id: `sub_${subj}_phase3_${lineIdx}`,
            text: line,
            done: false
          })),
          notionUrl: '',
          linkedDay: '',
          updatedAt: 0,
          deleted: false
        });
      }
    }
  });
  return milestones;
}

/**
 * 正規化階段性里程碑清單 (milestones)，向下相容舊三階段種子並無損收斂至雙階段 (pre35 / post35)
 */
function normalizeMilestonesList(rawList, goalsFallback = DEFAULT_GOALS, phasesFallback = DEFAULT_PHASES) {
  let source = Array.isArray(rawList) ? rawList : null;
  if (!source) {
    try {
      const cached = localStorage.getItem(MILESTONES_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) source = parsed;
      }
    } catch (e) {}
  }
  if (!source || source.length === 0) {
    return createInitialMilestonesFromGoals(goalsFallback, phasesFallback);
  }

  const normalized = [];
  const legacyPreBuckets = new Map(); // subj -> { items: [], notionUrls: [] }

  const normalizeSubItems = (rawSubs) => Array.isArray(rawSubs)
    ? rawSubs
        .filter(sub => sub && typeof sub === 'object' && sub.id)
        .map(sub => ({
          id: String(sub.id),
          text: typeof sub.text === 'string' ? sub.text : '',
          done: Boolean(sub.done)
        }))
    : [];

  source.forEach(m => {
    if (!m || typeof m !== 'object' || !m.id) return;
    const rawId = String(m.id);

    // 偵測舊版 ms_seed_<subj>_phase1 / phase2 -> 暫存並無損整併成 ms_seed_<subj>_pre35
    const preMatch = rawId.match(/^ms_seed_(.+)_(phase1|phase2)$/);
    if (preMatch) {
      const subjKey = preMatch[1];
      if (!legacyPreBuckets.has(subjKey)) legacyPreBuckets.set(subjKey, []);
      legacyPreBuckets.get(subjKey).push(m);
      return;
    }

    // 偵測舊版 ms_seed_<subj>_phase3 -> 轉為 ms_seed_<subj>_post35
    const postMatch = rawId.match(/^ms_seed_(.+)_phase3$/);
    const resolvedId = postMatch ? `ms_seed_${postMatch[1]}_post35` : rawId;
    let resolvedTitle = typeof m.title === 'string' && m.title.trim() ? m.title.trim() : '未命名目標';
    if (postMatch && /第三階段核心目標$/.test(resolvedTitle)) {
      resolvedTitle = `${postMatch[1]} · 35天以後目標`;
    }

    normalized.push({
      id: resolvedId,
      subject: typeof m.subject === 'string' && m.subject.trim() ? m.subject.trim() : '其他',
      phaseId: normalizeMilestoneStageId(m.phaseId),
      title: resolvedTitle,
      subItems: normalizeSubItems(m.subItems),
      notionUrl: typeof m.notionUrl === 'string' ? m.notionUrl.trim() : '',
      linkedDay: (typeof m.linkedDay === 'string' || typeof m.linkedDay === 'number') ? String(m.linkedDay).trim() : '',
      updatedAt: Number(m.updatedAt) || 0,
      deleted: Boolean(m.deleted)
    });
  });

  // 將舊版 phase1 + phase2 種子合併為單一 pre35 目標卡片
  legacyPreBuckets.forEach((bucketList, subjKey) => {
    const newId = `ms_seed_${subjKey}_pre35`;
    if (normalized.some(item => item.id === newId)) return;

    // 排序讓 phase1 在 phase2 前面
    bucketList.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const activeEntries = bucketList.filter(item => !item.deleted);
    const chosenSource = activeEntries.length > 0 ? activeEntries : bucketList;

    const mergedSubs = [];
    const seenSubIds = new Set();
    const seenTexts = new Set();
    let maxTs = 0;
    let pickedNotionUrl = '';
    let pickedLinkedDay = '';
    let customTitle = '';
    let resolvedSubj = subjKey === '經濟' ? '個經' : subjKey;

    bucketList.forEach(item => {
      maxTs = Math.max(maxTs, Number(item.updatedAt) || 0);
      if (item.subject && typeof item.subject === 'string') resolvedSubj = item.subject.trim();
      if (!pickedNotionUrl && typeof item.notionUrl === 'string' && item.notionUrl.trim()) {
        pickedNotionUrl = item.notionUrl.trim();
      }
      if (!pickedLinkedDay && (typeof item.linkedDay === 'string' || typeof item.linkedDay === 'number')) {
        const dStr = String(item.linkedDay).trim();
        if (dStr) pickedLinkedDay = dStr;
      }
      if (item.title && !/第[一二三]階段核心目標$/.test(item.title.trim()) && !customTitle) {
        customTitle = item.title.trim();
      }
    });

    chosenSource.forEach(item => {
      normalizeSubItems(item.subItems).forEach(sub => {
        if (seenSubIds.has(sub.id) || (sub.text && seenTexts.has(sub.text))) return;
        seenSubIds.add(sub.id);
        if (sub.text) seenTexts.add(sub.text);
        mergedSubs.push(sub);
      });
    });

    normalized.push({
      id: newId,
      subject: resolvedSubj,
      phaseId: 'pre35',
      title: customTitle || `${subjKey} · 35天以前目標`,
      subItems: mergedSubs,
      notionUrl: pickedNotionUrl,
      linkedDay: pickedLinkedDay,
      updatedAt: maxTs,
      deleted: activeEntries.length === 0
    });
  });

  return normalized;
}

/**
 * 正規化分科備忘錄清單 (studyNotes)，保留 notionUrl 與關聯日期 linkedDay
 */
function normalizeStudyNotesList(rawList) {
  let source = Array.isArray(rawList) ? rawList : null;
  if (!source) {
    try {
      const cached = localStorage.getItem(STUDY_NOTES_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) source = parsed;
      }
    } catch (e) {}
  }
  if (!source) return [];
  return source
    .filter(n => n && typeof n === 'object' && n.id)
    .map(n => ({
      id: String(n.id),
      subject: typeof n.subject === 'string' && n.subject.trim() ? n.subject.trim() : '一般事項',
      title: typeof n.title === 'string' ? n.title : '',
      content: typeof n.content === 'string' ? n.content : '',
      notionUrl: typeof n.notionUrl === 'string' ? n.notionUrl.trim() : '',
      linkedDay: (typeof n.linkedDay === 'string' || typeof n.linkedDay === 'number') ? String(n.linkedDay).trim() : '',
      pinned: Boolean(n.pinned),
      createdAt: Number(n.createdAt) || Number(n.updatedAt) || 0,
      updatedAt: Number(n.updatedAt) || 0,
      deleted: Boolean(n.deleted)
    }));
}

/**
 * 建立初始完整 App 狀態
 */
function createDefaultState(withPreplanned = true) {
  const defaultPhases = JSON.parse(JSON.stringify(DEFAULT_PHASES));
  const defaultGoals = JSON.parse(JSON.stringify(DEFAULT_GOALS));
  return {
    version: 2,
    anchorStartDate: '2026-11-08',
    anchorEndDate: '2027-01-26',
    totalDays: 80,
    updatedAt: 0,
    planTitle: DEFAULT_PLAN_TITLE,
    planTitleUpdatedAt: 0,
    sectionSubtitles: { ...DEFAULT_SECTION_SUBTITLES },
    subtitlesUpdatedAt: 0,
    subjects: JSON.parse(JSON.stringify(DEFAULT_SUBJECTS)),
    homeCover: normalizeThemeKey(appSettings.theme) === 'ink' ? 'cover-antigravity' : 'cover-sakura',
    notionHubUrl: '',
    notionHubUrlUpdatedAt: 0,
    phases: defaultPhases,
    goals: defaultGoals,
    milestones: createInitialMilestonesFromGoals(defaultGoals, defaultPhases),
    studyNotes: [],
    days: generate80DaysSchedule(withPreplanned),
    extraDays: generateInitialExtraDays(withPreplanned)
  };
}

/**
 * 檢查並自動補回遺失之歷史讀書進度
 */
function applyRestoredDataIfMissing(state) {
  if (!state || !Array.isArray(state.days)) return;
  Object.keys(RESTORED_USER_DATA).forEach(dayCountdownStr => {
    const dayCountdown = Number(dayCountdownStr);
    const day = state.days.find(d => d.dayCountdown === dayCountdown);
    const restored = RESTORED_USER_DATA[dayCountdown];
    if (!day || !restored) return;

    if (restored.calendar && !day.calendar && !day.calendarUpdatedAt) {
      day.calendar = restored.calendar;
    }
    SLOT_KEYS.forEach(({ key }) => {
      const rSlot = restored[key];
      const lSlot = day[key];
      if (rSlot && lSlot) {
        if ((!lSlot.durationMinutes || lSlot.durationMinutes === 0) && (rSlot.durationMinutes > 0 || rSlot.task)) {
          Object.assign(lSlot, rSlot);
        }
      }
    });
  });
}

/**
 * 🌸 時段智慧校正守護：
 * 依開始時間判定規範（早上 05:00~12:00, 下午 12:00~19:00, 晚上 19:00~05:00）
 * 檢核所有時段（早、午、晚），若其 startTime 屬於其他時段且目標時段尚未被填寫，自動智慧遷移！
 */
function healMisplacedTimeSlots(state) {
  if (!state || !Array.isArray(state.days)) return;
  const slotList = ['morning', 'afternoon', 'evening'];
  state.days.forEach(day => {
    slotList.forEach(currSlotKey => {
      const currSlot = day[currSlotKey];
      if (currSlot && currSlot.startTime && (currSlot.durationMinutes > 0 || currSlot.timerStatus !== 'idle')) {
        const correctSlotKey = getSlotKeyFromStartTime(currSlot.startTime);
        if (correctSlotKey !== currSlotKey) {
          const targetSlot = day[correctSlotKey];
          if (targetSlot && (!targetSlot.durationMinutes || targetSlot.durationMinutes === 0) && targetSlot.timerStatus === 'idle') {
            const mmdd = day.isoDate ? day.isoDate.slice(5) : '';
            const pre = PDF_PREPLANNED_DATA[mmdd];
            const restoredEmpty = createEmptySlot(
              pre && pre[currSlotKey] ? pre[currSlotKey][0] : '',
              pre && pre[currSlotKey] ? pre[currSlotKey][1] : ''
            );
            day[correctSlotKey] = { ...currSlot };
            day[correctSlotKey].updatedAt = Date.now();
            day[currSlotKey] = restoredEmpty;
          }
        }
      }
    });
  });
}

/**
 * 載入或初始化狀態（含歷史進度自動補回與時段校正）
 */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      appState = createDefaultState(true);
      healMisplacedTimeSlots(appState);
      saveState(false);
      return;
    }
    const parsed = JSON.parse(raw);
    const isOldSchedule = !parsed.days || parsed.days.length !== 80 || !parsed.days[0] || parsed.days[0].isoDate !== '2026-11-08';
    if (isOldSchedule) {
      console.log('🌸 依使用者指示全新重置：以明天 (11/8) 為 Day 80 第一天，1/26 考試！所有舊紀錄已清空');
      appState = createDefaultState(true);
      healMisplacedTimeSlots(appState);
      saveState(true);
      return;
    }
    const normalized = normalizeState(parsed);
    if (!normalized) {
      appState = createDefaultState(true);
      healMisplacedTimeSlots(appState);
      saveState(false);
      return;
    }
    appState = normalized;
    healMisplacedTimeSlots(appState);
    saveState(false);
  } catch (err) {
    console.error('Failed to load state from localStorage:', err);
    appState = createDefaultState(true);
    healMisplacedTimeSlots(appState);
  }
}

/**
 * 驗證並補齊狀態欄位（用於 localStorage 載入與 JSON 匯入，避免缺欄位造成整頁崩潰）
 * 回傳 null 代表格式不符
 */
function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.days) || raw.days.length !== 80) {
    return null;
  }
  // 嚴格拒絕舊版以非 11/8 起始之資料，確保明天 11/8 (Day 80) 作為第一天之乾淨狀態
  if (raw.days[0] && raw.days[0].isoDate && raw.days[0].isoDate !== '2026-11-08') {
    return null;
  }
  const template = generate80DaysSchedule(false);
  const validStatus = ['idle', 'running', 'paused', 'ended'];

  const days = template.map((tpl, i) => {
    const src = raw.days.find(d => d && Number(d.dayCountdown) === tpl.dayCountdown) || raw.days[i] || {};
    const day = {
      ...tpl,
      calendar: typeof src.calendar === 'string' ? src.calendar : tpl.calendar,
      calendarUpdatedAt: Number(src.calendarUpdatedAt) || 0,
      dayTag: typeof src.dayTag === 'string' ? src.dayTag.trim() : '',
      dayTagUpdatedAt: Number(src.dayTagUpdatedAt) || 0,
      extraTasks: normalizeExtraTasksList(src.extraTasks)
    };
    SLOT_KEYS.forEach(({ key }) => {
      const s = src[key] && typeof src[key] === 'object' ? src[key] : {};
      const slot = createEmptySlot();
      slot.subject = typeof s.subject === 'string' ? s.subject.trim() : (tpl[key] ? tpl[key].subject : '');
      slot.task = typeof s.task === 'string' ? s.task : (tpl[key] ? tpl[key].task : '');
      slot.startTime = typeof s.startTime === 'string' ? s.startTime : '';
      slot.endTime = typeof s.endTime === 'string' ? s.endTime : '';
      slot.durationMinutes = Math.min(720, Math.max(0, Math.round(Number(s.durationMinutes) || 0)));
      slot.accumulatedMs = Math.min(720 * 60000, Math.max(0, Number(s.accumulatedMs) || 0));
      slot.timerStatus = validStatus.includes(s.timerStatus) ? s.timerStatus : 'idle';
      slot.lastResumeTimestamp = Number(s.lastResumeTimestamp) || null;
      slot.restMinutes = Math.max(0, Math.round(Number(s.restMinutes) || 0));
      slot.restAccumulatedMs = Math.max(0, Number(s.restAccumulatedMs) || 0);
      slot.lastPauseTimestamp = Number(s.lastPauseTimestamp) || null;
      slot.completed = Boolean(s.completed);
      slot.rolledOverTo = typeof s.rolledOverTo === 'string' ? s.rolledOverTo : '';
      slot.updatedAt = Number(s.updatedAt) || (slot.lastResumeTimestamp || 0);
      if (slot.timerStatus === 'running' && !slot.lastResumeTimestamp) {
        slot.timerStatus = 'paused';
      }
      day[key] = slot;
    });
    return day;
  });

  let phases = JSON.parse(JSON.stringify(DEFAULT_PHASES));
  if (Array.isArray(raw.phases) && raw.phases.length === 3) {
    phases = raw.phases.map((p, i) => ({
      id: DEFAULT_PHASES[i].id,
      name: (p && typeof p.name === 'string' && p.name.trim()) ? p.name : DEFAULT_PHASES[i].name,
      startDay: clampDay(p && p.startDay, DEFAULT_PHASES[i].startDay),
      endDay: clampDay(p && p.endDay, DEFAULT_PHASES[i].endDay)
    }));
  }

  const goals = JSON.parse(JSON.stringify(DEFAULT_GOALS));
  if (raw.goals && typeof raw.goals === 'object') {
    GOAL_SUBJECTS.forEach(subj => {
      const g = raw.goals[subj];
      if (!g || typeof g !== 'object') return;
      ['phase1', 'phase2', 'phase3'].forEach(k => {
        if (typeof g[k] === 'string') goals[subj][k] = g[k];
      });
    });
  }

  // 確保同一時間只有一個時段在「計時中」（挑選最新啟動的一個保持 running，其餘轉為暫停）
  let latestRunningSlot = null;
  days.forEach(d => SLOT_KEYS.forEach(({ key }) => {
    const s = d[key];
    if (s.timerStatus === 'running' && s.lastResumeTimestamp) {
      if (!latestRunningSlot || (s.updatedAt || s.lastResumeTimestamp) >= (latestRunningSlot.updatedAt || latestRunningSlot.lastResumeTimestamp)) {
        latestRunningSlot = s;
      }
    }
  }));
  days.forEach(d => SLOT_KEYS.forEach(({ key }) => {
    const s = d[key];
    if (s.timerStatus === 'running' && s !== latestRunningSlot) {
      s.accumulatedMs += Math.max(0, Date.now() - (s.lastResumeTimestamp || Date.now()));
      s.durationMinutes = s.accumulatedMs > 0 ? Math.max(1, Math.round(s.accumulatedMs / 60000)) : 0;
      s.lastResumeTimestamp = null;
      s.timerStatus = 'paused';
    }
  }));

  let homeCover = (typeof raw.homeCover === 'string' && raw.homeCover.trim()) ? raw.homeCover.trim() : '';
  if (!homeCover || homeCover === 'cover-sakura' || homeCover === 'cover-antigravity') {
    try {
      const cachedCover = localStorage.getItem('sakura_custom_cover_v1');
      if (cachedCover && (cachedCover.startsWith('data:') || cachedCover.startsWith('url:'))) {
        homeCover = cachedCover;
      }
    } catch (e) {}
  }
  if (!homeCover) {
    homeCover = (normalizeThemeKey(appSettings.theme) === 'ink' ? 'cover-antigravity' : 'cover-sakura');
  }
  const homeCoverUpdatedAt = Number(raw.homeCoverUpdatedAt) || (homeCover.startsWith('data:') || homeCover.startsWith('url:') ? (Number(raw.updatedAt) || 1) : 0);

  const extraDays = generateInitialExtraDays(true);
  if (raw.extraDays && typeof raw.extraDays === 'object') {
    Object.keys(raw.extraDays).forEach(iso => {
      const src = raw.extraDays[iso];
      if (!src || typeof src !== 'object') return;
      const baseExtra = extraDays[iso] || createExtraDayObject(iso, true);
      if (typeof src.calendar === 'string') baseExtra.calendar = src.calendar;
      baseExtra.calendarUpdatedAt = Number(src.calendarUpdatedAt) || 0;
      if (typeof src.dayTag === 'string') baseExtra.dayTag = src.dayTag.trim();
      baseExtra.dayTagUpdatedAt = Number(src.dayTagUpdatedAt) || 0;
      baseExtra.extraTasks = normalizeExtraTasksList(src.extraTasks);
      SLOT_KEYS.forEach(({ key }) => {
        if (src[key] && typeof src[key] === 'object') {
          baseExtra[key] = { ...baseExtra[key], ...src[key] };
          baseExtra[key].subject = typeof baseExtra[key].subject === 'string' ? baseExtra[key].subject.trim() : '';
          baseExtra[key].rolledOverTo = typeof baseExtra[key].rolledOverTo === 'string' ? baseExtra[key].rolledOverTo : '';
        }
      });
      extraDays[iso] = baseExtra;
    });
  }

  const validSwatchKeys = SUBJECT_FASHION_SWATCHES.map(sw => sw.key);
  let subjects = JSON.parse(JSON.stringify(DEFAULT_SUBJECTS));
  if (Array.isArray(raw.subjects) && raw.subjects.length > 0) {
    subjects = DEFAULT_SUBJECTS.map(def => {
      const match = raw.subjects.find(item => item && item.id === def.id);
      if (!match) return { ...def };
      const rawExamDate = typeof match.examDate === 'string' ? match.examDate.trim() : '';
      return {
        id: def.id,
        name: (typeof match.name === 'string' && match.name.trim()) ? match.name.trim() : def.name,
        swatch: validSwatchKeys.includes(match.swatch) ? match.swatch : def.swatch,
        statGroup: def.statGroup,
        examDate: /^\d{4}-\d{2}-\d{2}$/.test(rawExamDate) ? rawExamDate : (def.examDate || PLAN_END_DATE_STR),
        notionUrl: typeof match.notionUrl === 'string' ? match.notionUrl.trim() : (def.notionUrl || ''),
        updatedAt: Number(match.updatedAt) || 0
      };
    });
  }

  const milestones = normalizeMilestonesList(raw.milestones, goals, phases);
  const studyNotes = normalizeStudyNotesList(raw.studyNotes);

  const planTitle = (typeof raw.planTitle === 'string' && raw.planTitle.trim()) ? raw.planTitle.trim() : DEFAULT_PLAN_TITLE;
  const planTitleUpdatedAt = Number(raw.planTitleUpdatedAt) || 0;
  const sectionSubtitles = { ...DEFAULT_SECTION_SUBTITLES };
  if (raw.sectionSubtitles && typeof raw.sectionSubtitles === 'object') {
    Object.keys(DEFAULT_SECTION_SUBTITLES).forEach(k => {
      if (typeof raw.sectionSubtitles[k] === 'string' && raw.sectionSubtitles[k].trim()) {
        sectionSubtitles[k] = raw.sectionSubtitles[k].trim();
      }
    });
  }
  const subtitlesUpdatedAt = Number(raw.subtitlesUpdatedAt) || 0;

  const homeCoverFit = raw.homeCoverFit === 'cover' ? 'cover' : 'contain';
  const homeCoverPosition = (raw.homeCoverPosition === 'top' || raw.homeCoverPosition === 'bottom') ? raw.homeCoverPosition : 'center';

  return {
    version: 2,
    anchorStartDate: '2026-11-08',
    anchorEndDate: '2027-01-26',
    totalDays: 80,
    updatedAt: Number(raw.updatedAt) || 0,
    planTitle,
    planTitleUpdatedAt,
    sectionSubtitles,
    subtitlesUpdatedAt,
    subjects,
    homeCover,
    homeCoverUpdatedAt,
    homeCoverFit,
    homeCoverPosition,
    notionHubUrl: typeof raw.notionHubUrl === 'string' ? raw.notionHubUrl.trim() : '',
    notionHubUrlUpdatedAt: Number(raw.notionHubUrlUpdatedAt) || 0,
    phases,
    goals,
    milestones,
    studyNotes,
    days,
    extraDays
  };
}

function clampDay(v, fallback) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(1, Math.min(80, n));
}

/**
 * 檢查三階段是否完整涵蓋 Day 1~80 且彼此不重疊
 */
function validatePhases() {
  const coverage = new Array(81).fill(0);
  appState.phases.forEach(p => {
    const high = Math.max(p.startDay, p.endDay);
    const low = Math.min(p.startDay, p.endDay);
    for (let d = low; d <= high; d++) coverage[d] += 1;
  });
  const gaps = [];
  const overlaps = [];
  for (let d = 1; d <= 80; d++) {
    if (coverage[d] === 0) gaps.push(d);
    if (coverage[d] > 1) overlaps.push(d);
  }
  return { gaps, overlaps };
}

function compressDayList(list) {
  if (list.length === 0) return '';
  const sorted = [...list].sort((a, b) => b - a);
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev - 1) { prev = cur; continue; }
    ranges.push(start === prev ? `Day ${start}` : `Day ${start}-${prev}`);
    start = cur;
    prev = cur;
  }
  return ranges.join('、');
}

function renderPhaseWarning() {
  const el = document.getElementById('phaseWarning');
  if (!el) return;
  const { gaps, overlaps } = validatePhases();
  const msgs = [];
  if (overlaps.length) msgs.push(`⚠️ 階段範圍重疊：${compressDayList(overlaps)}（重疊天數會被重複計入多個階段統計）`);
  if (gaps.length) msgs.push(`⚠️ 未被任何階段涵蓋：${compressDayList(gaps)}（這些天數不會計入分階段統計，但仍計入全期總計）`);
  el.innerHTML = msgs.map(m => `<div>${escapeHtml(m)}</div>`).join('');
  el.style.display = msgs.length ? 'block' : 'none';
}

/**
 * 將使用者輸入的時間正規化為 HH:MM（支援 830、0830、8:30、8.30、08：30）
 * 無法解析時回傳 null，空字串回傳 ''
 */
function normalizeTimeInput(str) {
  const s = String(str || '').trim().replace(/[：.．]/g, ':');
  if (s === '') return '';
  let h;
  let m;
  let match = /^(\d{1,2}):(\d{1,2})$/.exec(s);
  if (match) {
    h = parseInt(match[1], 10);
    m = parseInt(match[2], 10);
  } else if (/^\d{3,4}$/.test(s)) {
    h = parseInt(s.slice(0, s.length - 2), 10);
    m = parseInt(s.slice(-2), 10);
  } else if (/^\d{1,2}$/.test(s)) {
    h = parseInt(s, 10);
    m = 0;
  } else {
    return null;
  }
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// 效能與中文輸入法 (IME) 保護工具：防抖寫入本機、防組字誤送、防背景同步覆蓋焦點
let pendingSaveTimer = null;
let pendingSaveArgs = null;
let pendingRemoteRender = false;
const deferredUiTimers = {};

function isImeComposingEvent(e) {
  return Boolean(e && (e.isComposing || e.keyCode === 229));
}

function isUserEditingText() {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return false;
  const tag = (active.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (active.isContentEditable) return true;
  if (tag === 'INPUT') {
    const type = String(active.type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
  }
  return false;
}

function isElementContainingActiveFocus(containerId) {
  if (typeof document === 'undefined' || !containerId) return false;
  const active = document.activeElement;
  if (!active) return false;
  const el = document.getElementById(containerId);
  if (!el) return false;
  return el === active || (typeof el.contains === 'function' && el.contains(active));
}

function scheduleDeferredSecondaryUiSync(key, fn, delayMs = 220) {
  if (deferredUiTimers[key]) {
    clearTimeout(deferredUiTimers[key]);
  }
  deferredUiTimers[key] = setTimeout(() => {
    delete deferredUiTimers[key];
    try { fn(); } catch (err) { console.warn('Deferred UI sync warning:', err); }
  }, delayMs);
}

function saveStateDebounced(showIndicator = true, broadcastToRoom = true, delayMs = 280) {
  pendingSaveArgs = {
    showIndicator: pendingSaveArgs ? (pendingSaveArgs.showIndicator || showIndicator) : showIndicator,
    broadcastToRoom: pendingSaveArgs ? (pendingSaveArgs.broadcastToRoom || broadcastToRoom) : broadcastToRoom
  };
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
  }
  pendingSaveTimer = setTimeout(() => {
    const args = pendingSaveArgs || { showIndicator: true, broadcastToRoom: true };
    pendingSaveTimer = null;
    pendingSaveArgs = null;
    saveState(args.showIndicator, args.broadcastToRoom);
  }, delayMs);
}

function flushPendingSaveState() {
  if (!pendingSaveTimer && !pendingSaveArgs) return;
  const args = pendingSaveArgs || { showIndicator: true, broadcastToRoom: true };
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  pendingSaveArgs = null;
  saveState(args.showIndicator, args.broadcastToRoom);
}

function renderActiveVisibleViewOnly() {
  if (typeof document === 'undefined') return;
  renderEditableMetadataDom();
  if (isClassicTimerLayout()) {
    renderQuickTimerView();
    updateActiveTimerBanner();
  }
  if (currentActiveTab === 'home') {
    if (!isElementContainingActiveFocus('homeSlotsList') && !isElementContainingActiveFocus('homeExtraTasksList')) {
      renderHomeView();
    }
  } else if (currentActiveTab === 'calendar-schedule') {
    if (currentCalendarViewMode === 'week') {
      if (!isElementContainingActiveFocus('calendarWeekGrid')) renderCalendarWeekView();
    } else {
      if (!isElementContainingActiveFocus('notionCalendarGrid')) renderPureCalendarTable();
    }
  } else if (currentActiveTab === 'memo-goals') {
    if (!isElementContainingActiveFocus('milestonesGrid') && !isElementContainingActiveFocus('studyNotesGrid')) {
      renderMemoGoalsView();
    }
  } else if (currentActiveTab === 'daily-plan') {
    if (!isElementContainingActiveFocus('dailyFocusTableBody')) renderDailyFocusScheduleTable();
  } else if (currentActiveTab === 'statistics-dashboard') {
    renderAllStatistics();
  }
  const dayModal = document.getElementById('notionDayModal');
  if (dayModal && !dayModal.classList.contains('hidden') && !isElementContainingActiveFocus('notionDayModal')) {
    renderDailyPlanView();
  }
}

function applyPendingRemoteRenderIfIdle() {
  if (!pendingRemoteRender || isUserEditingText()) return;
  pendingRemoteRender = false;
  renderActiveVisibleViewOnly();
}

/**
 * 儲存狀態至 localStorage，若已進入共同讀書房則自動即時廣播給所有成員
 */
function saveState(showIndicator = true, broadcastToRoom = true) {
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  pendingSaveArgs = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    if (appState && Array.isArray(appState.milestones)) {
      localStorage.setItem(MILESTONES_STORAGE_KEY, JSON.stringify(appState.milestones));
    }
    if (appState && Array.isArray(appState.studyNotes)) {
      localStorage.setItem(STUDY_NOTES_STORAGE_KEY, JSON.stringify(appState.studyNotes));
    }
    if (showIndicator) {
      updateSaveStatusDisplay();
    }
  } catch (err) {
    console.error('Failed to save state:', err);
    if (err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || (err.message && err.message.toLowerCase().includes('quota')))) {
      try {
        // 若因自訂圖片過大導致瀏覽器配額超限，優先移除暫存圖片以保全讀書與考試的核心進度！
        const safeState = Object.assign({}, appState);
        if (safeState.homeCover && safeState.homeCover.startsWith('data:')) {
          safeState.homeCover = appSettings.theme === 'dark' ? 'cover-antigravity' : 'cover-sakura';
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(safeState));
        if (showIndicator) {
          updateSaveStatusDisplay();
        }
        showToast('⚠️ 儲存空間接近上限，已優先保護讀書時段與考試進度！');
      } catch (innerErr) {
        showToast('⚠️ 儲存失敗：瀏覽器儲存空間已滿');
      }
    } else {
      showToast('⚠️ 儲存失敗：瀏覽器儲存空間可能已滿');
    }
  }

  // 自動同步至共同房間（多人即時連線）
  if (broadcastToRoom && currentRoomId && !isReceivingRemoteUpdate) {
    queueRoomFullBroadcast();
  }
}

function updateSaveStatusDisplay(roomStatusMessage = null) {
  const statusEl = document.getElementById('saveStatusText');
  const dotEl = document.getElementById('saveIndicatorDot');
  if (!statusEl) return;

  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');

  if (roomStatusMessage) {
    statusEl.textContent = roomStatusMessage;
  } else if (isRoomConnected) {
    statusEl.textContent = `房間已同步 ${hh}:${mm}`;
    if (dotEl) dotEl.className = 'save-dot';
  } else {
    statusEl.textContent = `本機儲存 ${hh}:${mm}`;
    if (dotEl) dotEl.className = 'save-dot';
  }
}

/**
 * 同步渲染頂部計畫標題、各區副標題與篩選選單之科目名稱
 */
function renderEditableMetadataDom() {
  if (typeof document === 'undefined' || !appState) return;
  const titleEl = document.getElementById('planTitleEditable');
  if (titleEl && !titleEl.querySelector('input')) {
    titleEl.textContent = appState.planTitle || DEFAULT_PLAN_TITLE;
  }
  const subs = appState.sectionSubtitles || DEFAULT_SECTION_SUBTITLES;
  Object.keys(DEFAULT_SECTION_SUBTITLES).forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.querySelector('input')) {
      el.textContent = subs[id] || DEFAULT_SECTION_SUBTITLES[id];
    }
  });
  const subjFilter = document.getElementById('dailySubjectFilterSelect');
  if (subjFilter) {
    const prev = subjFilter.value || '';
    const entities = getSubjectEntities();
    subjFilter.innerHTML = `<option value="">全部科目</option>` +
      entities.map(s => `<option value="${escapeHtml(s.name)}" ${prev === s.name ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('');
  }
}

/**
 * 全域重新命名主標題 / 副標題 / 科目實體（立即同步側欄、大表、計時器、月曆與統計）
 */
function commitInlineRenameTarget(targetEl, rawNewValue) {
  if (!targetEl || !appState) return;
  const trimmed = String(rawNewValue || '').trim();
  const inlineTarget = targetEl.dataset.inlineTarget;
  const subjectId = targetEl.dataset.subjectId;
  const nowTs = Date.now();

  if (inlineTarget === 'planTitle') {
    const nextTitle = trimmed || DEFAULT_PLAN_TITLE;
    if (nextTitle !== appState.planTitle) {
      appState.planTitle = nextTitle;
      appState.planTitleUpdatedAt = nowTs;
      appState.updatedAt = nowTs;
      saveState();
      if (currentRoomId && !isReceivingRemoteUpdate) {
        broadcastRoomDelta({ kind: 'planTitle', val: nextTitle, updatedAt: nowTs });
      }
    }
    renderEditableMetadataDom();
    return;
  }

  if (inlineTarget && Object.prototype.hasOwnProperty.call(DEFAULT_SECTION_SUBTITLES, inlineTarget)) {
    const nextSub = trimmed || DEFAULT_SECTION_SUBTITLES[inlineTarget];
    if (!appState.sectionSubtitles) appState.sectionSubtitles = { ...DEFAULT_SECTION_SUBTITLES };
    if (nextSub !== appState.sectionSubtitles[inlineTarget]) {
      appState.sectionSubtitles[inlineTarget] = nextSub;
      appState.subtitlesUpdatedAt = nowTs;
      appState.updatedAt = nowTs;
      saveState();
      if (currentRoomId && !isReceivingRemoteUpdate) {
        broadcastRoomDelta({ kind: 'subtitle', key: inlineTarget, val: nextSub, updatedAt: nowTs });
      }
    }
    renderEditableMetadataDom();
    return;
  }

  if (subjectId) {
    renameSubjectEntity(subjectId, trimmed);
  }
}

function renameSubjectEntity(subjectId, newName) {
  if (!appState || !subjectId) return;
  const cleanName = String(newName || '').trim();
  if (!cleanName) return;
  if (!Array.isArray(appState.subjects)) {
    appState.subjects = JSON.parse(JSON.stringify(DEFAULT_SUBJECTS));
  }
  const entity = appState.subjects.find(s => s.id === subjectId);
  if (!entity) return;
  const oldName = entity.name;
  if (oldName === cleanName) return;

  const nowTs = Date.now();
  entity.name = cleanName;
  entity.updatedAt = nowTs;
  appState.updatedAt = nowTs;

  // 同步更新所有天與時段、額外待辦、里程碑與備忘錄中使用舊名稱的紀錄（以及篩選器）
  getAllDaysList().forEach(day => {
    SLOT_KEYS.forEach(({ key }) => {
      const slot = day[key];
      if (slot && slot.subject === oldName) {
        slot.subject = cleanName;
        slot.updatedAt = nowTs;
      }
    });
    if (Array.isArray(day.extraTasks)) {
      day.extraTasks.forEach(t => {
        if (t && t.subject === oldName) {
          t.subject = cleanName;
          t.updatedAt = nowTs;
        }
      });
    }
  });

  if (Array.isArray(appState.milestones)) {
    appState.milestones.forEach(ms => {
      if (ms && ms.subject === oldName) {
        ms.subject = cleanName;
        ms.updatedAt = nowTs;
      }
    });
  }
  if (Array.isArray(appState.studyNotes)) {
    appState.studyNotes.forEach(note => {
      if (note && note.subject === oldName) {
        note.subject = cleanName;
        note.updatedAt = nowTs;
      }
    });
  }

  if (currentDailySubjectFilter === oldName) {
    currentDailySubjectFilter = cleanName;
  }
  if (typeof currentCalendarSubjectFilter !== 'undefined' && currentCalendarSubjectFilter === oldName) {
    currentCalendarSubjectFilter = cleanName;
  }
  if (typeof currentMilestoneSubjectFilter !== 'undefined' && currentMilestoneSubjectFilter === oldName) {
    currentMilestoneSubjectFilter = cleanName;
  }
  if (typeof currentNoteCategoryFilter !== 'undefined' && currentNoteCategoryFilter === oldName) {
    currentNoteCategoryFilter = cleanName;
  }

  saveState();
  renderEditableMetadataDom();
  renderQuickTimerView();
  renderDailyPlanView();
  renderPureCalendarTable();
  if (typeof renderCalendarWeekView === 'function') renderCalendarWeekView();
  renderHomeView();
  if (typeof renderMemoGoalsView === 'function') renderMemoGoalsView();
  renderFullDashboard();
  updateActiveTimerBanner();

  if (currentRoomId && !isReceivingRemoteUpdate) {
    broadcastRoomDelta({ kind: 'subjectEntity', id: subjectId, oldName, name: cleanName, swatch: entity.swatch, examDate: entity.examDate, updatedAt: nowTs });
  }
}

function setSubjectEntitySwatch(subjectId, swatchKey) {
  if (!appState || !subjectId) return;
  if (!SUBJECT_FASHION_SWATCHES.some(sw => sw.key === swatchKey)) return;
  if (!Array.isArray(appState.subjects)) {
    appState.subjects = JSON.parse(JSON.stringify(DEFAULT_SUBJECTS));
  }
  const entity = appState.subjects.find(s => s.id === subjectId);
  if (!entity || entity.swatch === swatchKey) return;

  const nowTs = Date.now();
  entity.swatch = swatchKey;
  entity.updatedAt = nowTs;
  appState.updatedAt = nowTs;

  saveState();
  renderQuickTimerView();
  renderDailyPlanView();
  renderPureCalendarTable();
  if (typeof renderCalendarWeekView === 'function') renderCalendarWeekView();
  renderHomeView();
  if (typeof renderMemoGoalsView === 'function') renderMemoGoalsView();
  renderFullDashboard();

  if (currentRoomId && !isReceivingRemoteUpdate) {
    broadcastRoomDelta({ kind: 'subjectEntity', id: subjectId, name: entity.name, swatch: swatchKey, examDate: entity.examDate, updatedAt: nowTs });
  }
}

/**
 * 共同房間全量防抖廣播（延遲 600ms 批次上傳連續輸入，避免頻繁發送）
 */
function queueRoomFullBroadcast() {
  if (roomDebounceTimer) {
    clearTimeout(roomDebounceTimer);
  }
  setRoomNavbarStatus('syncing');

  roomDebounceTimer = setTimeout(() => {
    broadcastFullStateToRoom();
    updateSaveStatusDisplay();
    setRoomNavbarStatus('connected');
  }, 600);
}

/**
 * 取得統計表各欄位追蹤的科目清單與歸類對應
 */
function getStatSubjectsList() {
  return getSubjectEntities().map(s => s.name);
}

function mapSubjectToStatCategory(subject) {
  if (!subject) return '';
  const list = getSubjectEntities();
  const direct = list.find(s => s.name === subject);
  if (direct) return direct.name;
  if (subject === '經濟') {
    const micro = list.find(s => s.id === 'subj_micro');
    return micro ? micro.name : '個經';
  }
  return subject;
}

/**
 * 取得某個時段目前的真實淨毫秒數（含正在計時中的差值 Date.now() - lastResumeTimestamp）
 */
function getSlotLiveMs(slot) {
  if (slot.timerStatus === 'running' && slot.lastResumeTimestamp) {
    const rawDelta = Math.max(0, Date.now() - slot.lastResumeTimestamp);
    // 永久防護：單次計時最高上限 14 小時 (840 分鐘)，防止忘記關閉導致累計數百小時
    const delta = Math.min(rawDelta, 14 * 3600 * 1000);
    return Math.min((slot.accumulatedMs || 0) + delta, 14 * 3600 * 1000);
  }
  if (slot.timerStatus === 'paused') {
    return Math.min(slot.accumulatedMs || 0, 14 * 3600 * 1000);
  }
  return Math.min((slot.durationMinutes || 0) * 60000, 14 * 3600 * 1000);
}

/**
 * 取得某個時段用於統計與每日加總的「真實讀書分鐘數」
 * 若計時器正在執行或暫停，也會即時換算為分鐘數以同步更新統計表
 */
function getSlotEffectiveMinutes(slot) {
  if (!slot) return 0;
  if (slot.timerStatus === 'running' || slot.timerStatus === 'paused') {
    const liveMs = getSlotLiveMs(slot);
    if (liveMs <= 0) return 0;
    return Math.max(1, Math.round(liveMs / 60000));
  }
  return Math.max(0, Number(slot.durationMinutes) || 0);
}

/**
 * 取得某個時段當前「單次短期休息（本次按下暫停後）」的即時毫秒數
 */
function getSlotShortRestLiveMs(slot) {
  if (!slot) return 0;
  if (slot.timerStatus === 'paused' && slot.lastPauseTimestamp) {
    const elapsed = Math.max(0, Date.now() - slot.lastPauseTimestamp);
    return Math.min(elapsed, 14 * 3600 * 1000);
  }
  return 0;
}

/**
 * 取得某個時段當前即時的「YPT 累積休息毫秒數」（歷次暫停累計 + 本次短期休息）
 */
function getSlotRestLiveMs(slot) {
  if (!slot) return 0;
  return (slot.restAccumulatedMs || 0) + getSlotShortRestLiveMs(slot);
}

/**
 * 取得某一天早中晚三個時段的「當日總累積休息毫秒數」
 */
function getDayTotalRestLiveMs(day) {
  if (!day) return 0;
  return SLOT_KEYS.reduce((sum, { key }) => sum + getSlotRestLiveMs(day[key]), 0);
}

/**
 * 取得某個時段的「YPT 累計休息分鐘數」
 */
function getSlotRestEffectiveMinutes(slot) {
  if (!slot) return 0;
  const liveRestMs = getSlotRestLiveMs(slot);
  if (liveRestMs <= 0) return 0;
  return Math.round(liveRestMs / 60000);
}

/**
 * 取得某一天早中晚三個時段的累計休息總分鐘數
 */
function getDayTotalRestMinutes(day) {
  if (!day) return 0;
  return SLOT_KEYS.reduce((sum, { key }) => sum + getSlotRestEffectiveMinutes(day[key]), 0);
}

/**
 * 格式化分鐘數為「X小時 Y分」
 */
function formatMinutesToHM(totalMinutes) {
  const mins = Math.round(Number(totalMinutes) || 0);
  if (mins <= 0) return '0小時 0分';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `0小時 ${m}分`;
  return `${h}小時 ${m}分`;
}

/**
 * 格式化毫秒數為 YPT 計時器顯示「HH:MM:SS」
 */
function formatMsToClock(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * 取得當下系統時間字串 "HH:MM"
 */
function getCurrentTimeHM() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/**
 * 計算中位數（僅針對 > 0 的有效數值陣列由小到大排序計算）
 */
function calculateMedian(values) {
  const valid = values.filter(v => typeof v === 'number' && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return valid[mid];
  }
  return (valid[mid - 1] + valid[mid]) / 2;
}

/**
 * 計算算術平均數（僅針對 > 0 的有效數值陣列計算）
 */
function calculateMean(values) {
  const valid = values.filter(v => typeof v === 'number' && v > 0);
  if (valid.length === 0) return 0;
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return sum / valid.length;
}

/**
 * 判斷某個倒數天數 (dayCountdown) 屬於哪一個階段索引 (0, 1, 2)
 */
function getPhaseIndexForDay(dayCountdown) {
  for (let i = 0; i < appState.phases.length; i++) {
    const p = appState.phases[i];
    const high = Math.max(p.startDay, p.endDay);
    const low = Math.min(p.startDay, p.endDay);
    if (dayCountdown <= high && dayCountdown >= low) {
      return i;
    }
  }
  return -1;
}

/**
 * 取得某個倒數天數對應的顯示日期字串
 */
function getDateLabelForCountdown(dayCountdown) {
  const found = appState.days.find(d => d.dayCountdown === Number(dayCountdown));
  return found ? found.dateDisplay : '';
}

/* ==========================================================================
   UI 渲染：三階段設定卡片與篩選按鈕
   ========================================================================== */

function renderPhasesConfig() {
  const container = document.getElementById('phasesConfigContainer');
  if (!container) return;

  container.innerHTML = appState.phases.map((phase, idx) => {
    const high = Math.max(phase.startDay, phase.endDay);
    const low = Math.min(phase.startDay, phase.endDay);
    const dayCount = Math.max(0, high - low + 1);
    const startDateStr = getDateLabelForCountdown(high);
    const endDateStr = getDateLabelForCountdown(low);

    return `
      <div class="phase-config-item" data-phase-idx="${idx}">
        <div class="phase-config-top">
          <span class="phase-badge">階段 ${idx + 1}</span>
          <input
            type="text"
            class="phase-name-input"
            data-phase-idx="${idx}"
            value="${escapeHtml(phase.name)}"
            placeholder="輸入階段名稱"
            title="點擊修改階段名稱"
          />
        </div>
        <div class="phase-range-row">
          <span>Day</span>
          <input
            type="number"
            min="1"
            max="80"
            class="phase-day-input"
            data-phase-idx="${idx}"
            data-bound="startDay"
            value="${phase.startDay}"
            title="起始倒數天數 (1~80)"
          />
          <span>～ Day</span>
          <input
            type="number"
            min="1"
            max="80"
            class="phase-day-input"
            data-phase-idx="${idx}"
            data-bound="endDay"
            value="${phase.endDay}"
            title="結束倒數天數 (1~80)"
          />
          <span class="phase-date-hint">${startDateStr}~${endDateStr} (${dayCount}天)</span>
        </div>
      </div>
    `;
  }).join('');

  // 同步更新篩選分頁按鈕文字
  appState.phases.forEach((p, idx) => {
    const btn = document.getElementById(`filterTabPhase${idx}`);
    if (btn) {
      btn.textContent = `${p.name} (Day ${p.startDay}-${p.endDay})`;
    }
    const dailyBtn = document.getElementById(`dailyFilterTabPhase${idx}`);
    if (dailyBtn) {
      dailyBtn.textContent = `${p.name} (Day ${p.startDay}-${p.endDay})`;
    }
  });
}

/* ==========================================================================
   UI 渲染：五張即時連動統計量表與頂部 KPI
   ========================================================================== */

/**
 * 重新計算並渲染統計表（不重繪小櫻目標表，避免正在輸入的目標文字失焦）
 */
function renderAllStatistics() {
  const stats = computeDashboardStatistics();
  renderTopKpis(stats);
  renderCompletionTable(stats);
  renderSubjectCountTable(stats);
  renderSubjectTimeTable(stats);
  renderAdvancedStatTable(stats);
  renderStudyDiagnostics(stats);
}

/**
 * 🌸 80 天衝刺智能讀書診斷報告卡片渲染
 */
function renderStudyDiagnostics(stats) {
  if (typeof document === 'undefined') return;
  const diagText = document.getElementById('diagAdviceText');
  const paceBadge = document.getElementById('diagPaceBadge');
  const morningBar = document.getElementById('ratioMorningBar');
  const noonBar = document.getElementById('ratioNoonBar');
  const nightBar = document.getElementById('ratioNightBar');
  const balanceEl = document.getElementById('diagSubjectBalance');

  if (!diagText || !stats) return;

  // 1. 計算早中晚三時段累積時長比例
  let mTotal = 0, nTotal = 0, eTotal = 0;
  appState.days.forEach(d => {
    mTotal += getSlotEffectiveMinutes(d.morning);
    nTotal += getSlotEffectiveMinutes(d.afternoon);
    eTotal += getSlotEffectiveMinutes(d.evening);
  });
  const sumPeriod = mTotal + nTotal + eTotal;
  let mPct = 33, nPct = 33, ePct = 34;
  if (sumPeriod > 0) {
    mPct = Math.round((mTotal / sumPeriod) * 100);
    nPct = Math.round((nTotal / sumPeriod) * 100);
    ePct = Math.max(0, 100 - mPct - nPct);
  }

  if (morningBar) {
    morningBar.style.width = `${sumPeriod > 0 ? mPct : 33}%`;
    morningBar.textContent = '';
    morningBar.title = `早上 ${mPct}% (${formatMinutesToHM(mTotal)})`;
  }
  if (noonBar) {
    noonBar.style.width = `${sumPeriod > 0 ? nPct : 33}%`;
    noonBar.textContent = '';
    noonBar.title = `下午 ${nPct}% (${formatMinutesToHM(nTotal)})`;
  }
  if (nightBar) {
    nightBar.style.width = `${sumPeriod > 0 ? ePct : 34}%`;
    nightBar.textContent = '';
    nightBar.title = `晚上 ${ePct}% (${formatMinutesToHM(eTotal)})`;
  }

  // 2. 核心考科均衡度與早中晚完整圖例分析
  const subjMins = (stats.overall && stats.overall.overallSubjectMinutes) || {};
  const mainSubjs = getStatSubjectsList().filter(s => s !== '其他' && s !== '上課');
  const compareSubjs = mainSubjs.length ? mainSubjs : getStatSubjectsList();
  let maxSubj = compareSubjs[0] || '', maxM = subjMins[maxSubj] || 0;
  let minSubj = compareSubjs[0] || '', minM = subjMins[minSubj] || 0;
  compareSubjs.forEach(s => {
    const val = subjMins[s] || 0;
    if (val > maxM) { maxM = val; maxSubj = s; }
    if (val < minM) { minM = val; minSubj = s; }
  });

  if (balanceEl) {
    const periodLegends = `
      <span class="diag-legend-pill mono-tabular"><span class="diag-legend-dot is-morning"></span>早上 ${sumPeriod > 0 ? mPct : 0}% (${formatMinutesToHM(mTotal)})</span>
      <span class="diag-legend-pill mono-tabular"><span class="diag-legend-dot is-noon"></span>下午 ${sumPeriod > 0 ? nPct : 0}% (${formatMinutesToHM(nTotal)})</span>
      <span class="diag-legend-pill mono-tabular"><span class="diag-legend-dot is-night"></span>晚上 ${sumPeriod > 0 ? ePct : 0}% (${formatMinutesToHM(eTotal)})</span>
    `;
    if (sumPeriod === 0) {
      balanceEl.innerHTML = `${periodLegends}<span class="diag-legend-pill">累計專注紀錄後將顯示科目比重</span>`;
    } else {
      balanceEl.innerHTML = `${periodLegends}<span class="diag-legend-pill">最高時數 ${escapeHtml(maxSubj)} (${formatMinutesToHM(maxM)}) / 待補強 ${escapeHtml(minSubj)} (${formatMinutesToHM(minM)})</span>`;
    }
  }

  // 3. 目前衝刺階段與節奏說明
  const todayCd = getTodayDayCountdown();
  const phaseIdx = getPhaseIndexForDay(todayCd);
  const currentPhase = appState.phases[phaseIdx] || DEFAULT_PHASES[0];
  const phaseDaysLeft = Math.max(0, todayCd - (currentPhase.endDay || 1) + 1);

  if (paceBadge) {
    paceBadge.textContent = `${currentPhase.name} · 倒數 ${phaseDaysLeft} 天`;
  }

  if (sumPeriod === 0) {
    diagText.textContent = `今日為 Day ${todayCd}（${currentPhase.name}），點擊左側科目即可啟動專注計時。`;
  } else {
    const totalHours = (sumPeriod / 60).toFixed(1);
    let bestPeriodName = '早晨時段';
    if (nTotal >= mTotal && nTotal >= eTotal) bestPeriodName = '下午時段';
    if (eTotal >= mTotal && eTotal >= nTotal) bestPeriodName = '晚間時段';

    let advice = `80 天累計專注 <strong class="mono-tabular">${totalHours}</strong> 小時，以 <strong>${bestPeriodName}</strong> 專注比例最高。`;
    if (maxM > 0 && minM === 0) {
      advice += ` ${escapeHtml(maxSubj)} 投入時數最多，建議排入 <strong>${escapeHtml(minSubj)}</strong> 維持均衡節奏。`;
    } else if (maxM > minM * 2.5 && minM > 0) {
      advice += ` ${escapeHtml(maxSubj)} 進度領先，建議適量分配時間予 <strong>${escapeHtml(minSubj)}</strong> 複習。`;
    } else {
      advice += ` 各科目投入均衡，請維持「${escapeHtml(currentPhase.name)}」穩定步調。`;
    }
    diagText.innerHTML = advice;
  }
}

/**
 * 完整重繪儀表板（含小櫻目標表與階段警示），用於初始化、階段變更、匯入與重置
 */
function renderFullDashboard() {
  renderGoalTable();
  renderPhaseWarning();
  renderAllStatistics();
}

/**
 * 表 1：小櫻目標（分階段目標表）
 * 橫軸為三個倒數階段，縱軸為 經濟、統計、財管、其他
 */
function renderGoalTable() {
  const table = document.getElementById('goalTable');
  if (!table) return;

  const p0 = appState.phases[0];
  const p1 = appState.phases[1];
  const p2 = appState.phases[2];

  const thead = `
    <thead>
      <tr>
        <th style="width: 90px;">科目 \\ 階段</th>
        <th>${escapeHtml(p0.name)}<span class="stat-sub-val">Day ${p0.startDay}–${p0.endDay}</span></th>
        <th>${escapeHtml(p1.name)}<span class="stat-sub-val">Day ${p1.startDay}–${p1.endDay}</span></th>
        <th>${escapeHtml(p2.name)}<span class="stat-sub-val">Day ${p2.startDay}–${p2.endDay}</span></th>
      </tr>
    </thead>
  `;

  const tbodyRows = GOAL_SUBJECTS.map(subj => {
    const g = appState.goals[subj] || { phase1: '', phase2: '', phase3: '' };
    const swatch = getSubjectSwatchKey(subj);
    return `
      <tr>
        <td><span class="subj-pill" data-swatch="${swatch}">${escapeHtml(subj)}</span></td>
        <td>
          <textarea class="goal-textarea" data-goal-subj="${subj}" data-goal-phase="phase1" placeholder="輸入${escapeHtml(p0.name)}${subj}目標...">${escapeHtml(g.phase1 || '')}</textarea>
        </td>
        <td>
          <textarea class="goal-textarea" data-goal-subj="${subj}" data-goal-phase="phase2" placeholder="輸入${escapeHtml(p1.name)}${subj}目標...">${escapeHtml(g.phase2 || '')}</textarea>
        </td>
        <td>
          <textarea class="goal-textarea" data-goal-subj="${subj}" data-goal-phase="phase3" placeholder="輸入${escapeHtml(p2.name)}${subj}目標...">${escapeHtml(g.phase3 || '')}</textarea>
        </td>
      </tr>
    `;
  }).join('');

  table.innerHTML = `${thead}<tbody>${tbodyRows}</tbody>`;
}

/**
 * 計算五張統計表所需之所有彙整指標
 */
function computeDashboardStatistics() {
  const activeStatSubjs = getStatSubjectsList();
  const phaseStats = appState.phases.map((p, idx) => {
    const high = Math.max(p.startDay, p.endDay);
    const low = Math.min(p.startDay, p.endDay);
    const daysInPhase = appState.days.filter(d => d.dayCountdown <= high && d.dayCountdown >= low);

    const subjectCounts = {};
    const subjectMinutes = {};
    const subjectSessionDurations = {};
    activeStatSubjs.forEach(s => {
      subjectCounts[s] = 0;
      subjectMinutes[s] = 0;
      subjectSessionDurations[s] = [];
    });

    let completedSlotsCount = 0;
    let activeDaysCount = 0;
    const dailyTotalMinutesList = [];

    daysInPhase.forEach(day => {
      let dayTotalMins = 0;
      let dayHasActivity = false;

      SLOT_KEYS.forEach(({ key }) => {
        const slot = day[key];
        const mins = getSlotEffectiveMinutes(slot);
        const isChecked = Boolean(slot.completed);

        if (isChecked) {
          completedSlotsCount += 1;
          dayHasActivity = true;
        }
        if (mins > 0) {
          dayTotalMins += mins;
          dayHasActivity = true;
        }

        const mappedSubj = mapSubjectToStatCategory(slot.subject);
        if (mappedSubj && activeStatSubjs.includes(mappedSubj)) {
          if (mins > 0 || isChecked) {
            subjectCounts[mappedSubj] += 1;
          }
          if (mins > 0) {
            subjectMinutes[mappedSubj] += mins;
            subjectSessionDurations[mappedSubj].push(mins);
          }
        }
      });

      if (dayHasActivity) activeDaysCount += 1;
      if (dayTotalMins > 0) {
        dailyTotalMinutesList.push(dayTotalMins);
      }
    });

    const totalDays = daysInPhase.length;
    const totalSlots = totalDays * 3;
    const completionRate = totalSlots > 0 ? (completedSlotsCount / totalSlots) * 100 : 0;
    const avgCompletedPerDay = totalDays > 0 ? completedSlotsCount / totalDays : 0;
    const avgCompletedPerActiveDay = activeDaysCount > 0 ? completedSlotsCount / activeDaysCount : 0;

    const totalStatSubjectCount = activeStatSubjs.reduce((acc, s) => acc + subjectCounts[s], 0);
    const totalStatSubjectMinutes = activeStatSubjs.reduce((acc, s) => acc + subjectMinutes[s], 0);

    return {
      phaseIndex: idx,
      name: p.name,
      rangeLabel: `Day ${p.startDay} ~ ${p.endDay}`,
      totalDays,
      totalSlots,
      activeDaysCount,
      completedSlotsCount,
      completionRate,
      avgCompletedPerDay,
      avgCompletedPerActiveDay,
      subjectCounts,
      totalStatSubjectCount,
      subjectMinutes,
      totalStatSubjectMinutes,
      subjectSessionDurations,
      dailyTotalMinutesList
    };
  });

  const overallSubjectCounts = {};
  const overallSubjectMinutes = {};
  const overallSubjectSessionDurations = {};
  activeStatSubjs.forEach(s => {
    overallSubjectCounts[s] = 0;
    overallSubjectMinutes[s] = 0;
    overallSubjectSessionDurations[s] = [];
  });

  let overallCompletedSlots = 0;
  let overallStudyMinutesAll = 0;
  let overallActiveStudyDays = 0;
  const overallDailyTotalMinutesList = [];

  appState.days.forEach(day => {
    let dayMins = 0;
    SLOT_KEYS.forEach(({ key }) => {
      const slot = day[key];
      const mins = getSlotEffectiveMinutes(slot);
      const isChecked = Boolean(slot.completed);

      if (isChecked) overallCompletedSlots += 1;
      if (mins > 0) {
        dayMins += mins;
        overallStudyMinutesAll += mins;
      }

      const mappedSubj = mapSubjectToStatCategory(slot.subject);
      if (mappedSubj && activeStatSubjs.includes(mappedSubj)) {
        if (mins > 0 || isChecked) {
          overallSubjectCounts[mappedSubj] += 1;
        }
        if (mins > 0) {
          overallSubjectMinutes[mappedSubj] += mins;
          overallSubjectSessionDurations[mappedSubj].push(mins);
        }
      }
    });

    if (dayMins > 0) {
      overallActiveStudyDays += 1;
      overallDailyTotalMinutesList.push(dayMins);
    }
  });

  const overallStatSubjectCount = activeStatSubjs.reduce((acc, s) => acc + overallSubjectCounts[s], 0);
  const overallStatSubjectMinutes = activeStatSubjs.reduce((acc, s) => acc + overallSubjectMinutes[s], 0);

  return {
    phaseStats,
    overall: {
      totalDays: 80,
      totalSlots: 240,
      overallCompletedSlots,
      overallCompletionRate: (overallCompletedSlots / 240) * 100,
      overallAvgCompletedPerDay: overallCompletedSlots / 80,
      overallStudyMinutesAll,
      overallActiveStudyDays,
      overallSubjectCounts,
      overallStatSubjectCount,
      overallSubjectMinutes,
      overallStatSubjectMinutes,
      overallSubjectSessionDurations,
      overallDailyTotalMinutesList
    }
  };
}

/**
 * 更新頂部 4 個總覽 KPI 卡片
 */
function renderTopKpis(stats) {
  const { overall } = stats;
  const elTotalTime = document.getElementById('kpiTotalStudyTime');
  const elActiveDays = document.getElementById('kpiActiveDaysSub');
  const elTotalComp = document.getElementById('kpiTotalCompletion');
  const elAvgSlot = document.getElementById('kpiAvgSlotPerDay');
  const elDailyMean = document.getElementById('kpiDailyMeanTime');
  const elDailyMeanAll = document.getElementById('kpiDailyMeanAllSub');
  const elDailyMedian = document.getElementById('kpiDailyMedianTime');

  if (elTotalTime) elTotalTime.textContent = formatMinutesToHM(overall.overallStudyMinutesAll);
  if (elActiveDays) elActiveDays.textContent = `有效讀書天數：${overall.overallActiveStudyDays} / 80 天`;
  if (elTotalComp) {
    elTotalComp.textContent = `${overall.overallCompletedSlots} / 240 (${Math.round(overall.overallCompletionRate)}%)`;
  }
  if (elAvgSlot) {
    elAvgSlot.textContent = `每日平均完成：${overall.overallAvgCompletedPerDay.toFixed(2)} 時段`;
  }

  const activeDayMean = calculateMean(overall.overallDailyTotalMinutesList);
  const all80DayMean = overall.overallStudyMinutesAll / 80;
  const activeDayMedian = calculateMedian(overall.overallDailyTotalMinutesList);

  if (elDailyMean) elDailyMean.textContent = formatMinutesToHM(activeDayMean);
  if (elDailyMeanAll) elDailyMeanAll.textContent = `全80天日均：${formatMinutesToHM(all80DayMean)}`;
  if (elDailyMedian) elDailyMedian.textContent = formatMinutesToHM(activeDayMedian);
}

/**
 * 表 2：完成率表單
 * 依三個階段分別統計：總完成度（累計打勾次數）、總完成率（打勾數 ÷ 該階段總時段數）、每日平均完成度
 */
function renderCompletionTable(stats) {
  const table = document.getElementById('completionTable');
  if (!table) return;

  const rowsHtml = stats.phaseStats.map(p => `
    <tr>
      <td>
        ${escapeHtml(p.name)}
        <span class="stat-sub-val">${p.rangeLabel} (${p.totalDays}天 / ${p.totalSlots}時段)</span>
      </td>
      <td>
        <strong>${p.completedSlotsCount}</strong>
        <span class="stat-sub-val">共 ${p.totalSlots} 時段</span>
      </td>
      <td>
        <span class="stat-pct-badge">${p.completionRate.toFixed(1)}%</span>
      </td>
      <td>
        <strong>${p.avgCompletedPerDay.toFixed(2)}</strong> 時段/日
        <span class="stat-sub-val">有效日均：${p.avgCompletedPerActiveDay.toFixed(2)}</span>
      </td>
    </tr>
  `).join('');

  const ov = stats.overall;
  const tfootHtml = `
    <tfoot>
      <tr class="total-row">
        <td>全期總計<span class="stat-sub-val">Day 80–1 (80天 / 240時段)</span></td>
        <td><strong>${ov.overallCompletedSlots}</strong><span class="stat-sub-val">共 240 時段</span></td>
        <td><span class="stat-pct-badge">${ov.overallCompletionRate.toFixed(1)}%</span></td>
        <td><strong>${ov.overallAvgCompletedPerDay.toFixed(2)}</strong> 時段/日</td>
      </tr>
    </tfoot>
  `;

  table.innerHTML = `
    <thead>
      <tr>
        <th>衝刺階段區間</th>
        <th>總完成度 (累計打勾數)</th>
        <th>總完成率</th>
        <th>每日平均完成度</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    ${tfootHtml}
  `;
}

/**
 * 表 3：各科讀書次數 & 百分比表
 * 統計科目：經濟(含個經/總經)、統計、財管、英文、上課
 */
function buildStatSubjectHeaderHtml(entity, includeSubLabel = false) {
  return `<th><span class="subj-pill inline-editable" data-swatch="${entity.swatch}" data-subject-id="${entity.id}" tabindex="0" role="textbox" title="點擊可直接重新命名">${escapeHtml(entity.name)}</span>${includeSubLabel ? '<span class="stat-sub-val">單次有效紀錄</span>' : ''}</th>`;
}

function renderSubjectCountTable(stats) {
  const table = document.getElementById('subjectCountTable');
  if (!table) return;

  const entities = getSubjectEntities();
  const subjectHeaders = entities.map(e => buildStatSubjectHeaderHtml(e, false)).join('');

  const bodyRows = stats.phaseStats.map(p => {
    const cells = entities.map(e => {
      const count = p.subjectCounts[e.name] || 0;
      const pct = p.totalStatSubjectCount > 0 ? Math.round((count / p.totalStatSubjectCount) * 100) : 0;
      return `
        <td class="num">
          <strong>${count}</strong> 次
          <span class="stat-sub-val">${pct}%</span>
        </td>
      `;
    }).join('');

    return `
      <tr>
        <td>${escapeHtml(p.name)}<span class="stat-sub-val mono-tabular">${p.rangeLabel}</span></td>
        ${cells}
        <td class="num"><strong>${p.totalStatSubjectCount}</strong> 次<span class="stat-sub-val">100%</span></td>
      </tr>
    `;
  }).join('');

  const ov = stats.overall;
  const totalCountCells = entities.map(e => {
    const count = ov.overallSubjectCounts[e.name] || 0;
    const pct = ov.overallStatSubjectCount > 0 ? Math.round((count / ov.overallStatSubjectCount) * 100) : 0;
    return `
      <td class="num">
        <strong>${count}</strong> 次
        <span class="stat-pct-badge">${pct}%</span>
      </td>
    `;
  }).join('');

  table.innerHTML = `
    <thead>
      <tr>
        <th>階段 \\ 科目</th>
        ${subjectHeaders}
        <th class="num">合計</th>
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>
    <tfoot>
      <tr class="total-row">
        <td>各科讀書次數總計<span class="stat-sub-val">含總次數百分比</span></td>
        ${totalCountCells}
        <td class="num"><strong>${ov.overallStatSubjectCount}</strong> 次<span class="stat-sub-val">100%</span></td>
      </tr>
    </tfoot>
  `;
}

function renderSubjectTimeTable(stats) {
  const table = document.getElementById('subjectTimeTable');
  if (!table) return;

  const entities = getSubjectEntities();
  const subjectHeaders = entities.map(e => buildStatSubjectHeaderHtml(e, false)).join('');

  const bodyRows = stats.phaseStats.map(p => {
    const cells = entities.map(e => {
      const mins = p.subjectMinutes[e.name] || 0;
      const pct = p.totalStatSubjectMinutes > 0 ? Math.round((mins / p.totalStatSubjectMinutes) * 100) : 0;
      return `
        <td class="num">
          <strong>${formatMinutesToHM(mins)}</strong>
          <span class="stat-sub-val">${pct}%</span>
        </td>
      `;
    }).join('');

    return `
      <tr>
        <td>${escapeHtml(p.name)}<span class="stat-sub-val mono-tabular">${p.rangeLabel}</span></td>
        ${cells}
        <td class="num"><strong>${formatMinutesToHM(p.totalStatSubjectMinutes)}</strong><span class="stat-sub-val">100%</span></td>
      </tr>
    `;
  }).join('');

  const ov = stats.overall;
  const totalTimeCells = entities.map(e => {
    const mins = ov.overallSubjectMinutes[e.name] || 0;
    const pct = ov.overallStatSubjectMinutes > 0 ? Math.round((mins / ov.overallStatSubjectMinutes) * 100) : 0;
    return `
      <td class="num">
        <strong>${formatMinutesToHM(mins)}</strong>
        <span class="stat-pct-badge">${pct}%</span>
      </td>
    `;
  }).join('');

  table.innerHTML = `
    <thead>
      <tr>
        <th>階段 \\ 科目</th>
        ${subjectHeaders}
        <th class="num">合計</th>
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>
    <tfoot>
      <tr class="total-row">
        <td>各科讀書時間總計<span class="stat-sub-val">含總時間佔比</span></td>
        ${totalTimeCells}
        <td class="num"><strong>${formatMinutesToHM(ov.overallStatSubjectMinutes)}</strong><span class="stat-sub-val">100%</span></td>
      </tr>
    </tfoot>
  `;
}

function renderAdvancedStatTable(stats) {
  const table = document.getElementById('advancedStatTable');
  if (!table) return;

  const entities = getSubjectEntities();
  const subjectHeaders = entities.map(e => buildStatSubjectHeaderHtml(e, true)).join('');
  const ov = stats.overall;

  const overallMeanCells = entities.map(e => {
    const arr = ov.overallSubjectSessionDurations[e.name] || [];
    const meanVal = calculateMean(arr);
    return `
      <td class="num">
        <strong>${formatMinutesToHM(meanVal)}</strong>
        <span class="stat-sub-val">n=${arr.length}</span>
      </td>
    `;
  }).join('');

  const overallDailyActiveMean = calculateMean(ov.overallDailyTotalMinutesList);
  const overallDailyAllMean = ov.overallStudyMinutesAll / 80;

  const overallMedianCells = entities.map(e => {
    const arr = ov.overallSubjectSessionDurations[e.name] || [];
    const medianVal = calculateMedian(arr);
    return `
      <td class="num">
        <strong>${formatMinutesToHM(medianVal)}</strong>
        <span class="stat-sub-val">${arr.length > 0 ? `n=${arr.length}` : '無紀錄'}</span>
      </td>
    `;
  }).join('');

  const overallDailyMedian = calculateMedian(ov.overallDailyTotalMinutesList);

  const phaseDetailRows = stats.phaseStats.map(p => {
    const cells = entities.map(e => {
      const arr = p.subjectSessionDurations[e.name] || [];
      const meanVal = calculateMean(arr);
      const medVal = calculateMedian(arr);
      return `
        <td class="num">
          <span>均 ${formatMinutesToHM(meanVal)}</span>
          <span class="stat-sub-val">中 ${formatMinutesToHM(medVal)} (n=${arr.length})</span>
        </td>
      `;
    }).join('');

    const pDailyMean = calculateMean(p.dailyTotalMinutesList);
    const pDailyAllMean = p.totalDays > 0 ? p.dailyTotalMinutesList.reduce((a, b) => a + b, 0) / p.totalDays : 0;
    const pDailyMedian = calculateMedian(p.dailyTotalMinutesList);

    return `
      <tr>
        <td>
          ${escapeHtml(p.name)}
          <span class="stat-sub-val mono-tabular">${p.rangeLabel}</span>
        </td>
        ${cells}
        <td class="num">
          <span>日均 <strong>${formatMinutesToHM(pDailyMean)}</strong></span>
          <span class="stat-sub-val">中位 ${formatMinutesToHM(pDailyMedian)} / 全 ${formatMinutesToHM(pDailyAllMean)}</span>
        </td>
      </tr>
    `;
  }).join('');

  table.innerHTML = `
    <thead>
      <tr>
        <th>指標 \\ 科目與總計</th>
        ${subjectHeaders}
        <th class="num">每日總時長<span class="stat-sub-val">早+午+晚</span></th>
      </tr>
    </thead>
    <tbody>
      <tr class="total-row">
        <td>
          各科單次平均 (Mean)
          <span class="stat-sub-val">全期單次平均與日均</span>
        </td>
        ${overallMeanCells}
        <td class="num">
          <strong>${formatMinutesToHM(overallDailyActiveMean)}</strong>
          <span class="stat-sub-val">有效 n=${ov.overallActiveStudyDays}天 / 全期 ${formatMinutesToHM(overallDailyAllMean)}</span>
        </td>
      </tr>
      <tr class="total-row">
        <td>
          各科單次中位數 (Median)
          <span class="stat-sub-val">排除極端值</span>
        </td>
        ${overallMedianCells}
        <td class="num">
          <strong>${formatMinutesToHM(overallDailyMedian)}</strong>
          <span class="stat-sub-val">日總計中位數 (n=${ov.overallDailyTotalMinutesList.length}天)</span>
        </td>
      </tr>
      ${phaseDetailRows}
    </tbody>
  `;
}

/* ==========================================================================
   全新 5 大分頁導航與視圖管理模組（首頁、計時器、行事曆、每日專注、統計列表）
   ========================================================================== */

let currentActiveTab = 'home';
let currentActiveDayCountdown = 80;
let homeActiveDayCountdown = null;
let calendarEditorDayKey = null;
let currentCalendarMonth = '2026-11';
let isCalendarDayEditorOpen = false;
let currentCalendarViewMode = 'month';       // 'month' | 'week'
let currentCalendarSubjectFilter = '';       // '' (全部) 或考科名稱
let currentCalendarWeekStartIso = '';        // 週視圖起始週一 ISO 日期
let currentRolloverTargetMode = 'today';     // 'today' | 'tomorrow' | 'day-after' | 'custom'
let currentRolloverCustomIso = '';           // 自訂順延目標日期 (YYYY-MM-DD)
let lastFocusedBeforeModal = null;           // 開啟彈窗前的焦點元素（關閉時無障礙還原焦點）
let currentMilestoneSubjectFilter = '';      // '' (全部) 或考科名稱
let currentMilestoneStageFilter = '';        // '' (全部階段) | 'pre35' | 'post35'
let openSubAddMilestoneId = null;            // 展開子項目輸入列之里程碑 ID
let currentNoteCategoryFilter = '';          // '' (全部) | '__pinned__' | '一般事項' | 考科名稱
let currentNoteSearchQuery = '';             // 備忘錄搜尋關鍵字
let editingNotionLinkTarget = null;          // null | 'hub' | subjectId
let currentEditingNoteModalId = null;        // 目前開啟 Notion 筆記編輯彈窗之 ID
let openSwatchPickerSubjectId = null;        // 考科代表色票選擇器展開目標 ID

/**
 * 取得任一日期或 ISO 字串所屬週的「週一」ISO 日期字串 (YYYY-MM-DD)
 */
function getMondayIsoForDate(input = new Date()) {
  let d;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, day] = input.trim().split('-').map(Number);
    d = new Date(y, m - 1, day);
  } else if (input instanceof Date) {
    d = new Date(input.getFullYear(), input.getMonth(), input.getDate());
  } else {
    const eff = getEffectiveStudyDate();
    d = new Date(eff.getFullYear(), eff.getMonth(), eff.getDate());
  }
  const dayOfWeekMon0 = (d.getDay() + 6) % 7; // 週一=0 ... 週日=6
  d.setDate(d.getDate() - dayOfWeekMon0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 取得自指定週一 ISO 起算連續 7 天之日期資訊與對應單日物件
 */
function getWeekDaysFromMondayIso(mondayIso) {
  const baseIso = (mondayIso && /^\d{4}-\d{2}-\d{2}$/.test(mondayIso)) ? mondayIso : getMondayIsoForDate(getEffectiveStudyDate());
  const [y, m, dNum] = baseIso.split('-').map(Number);
  const list = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(y, m - 1, dNum + i);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const dayObj = findDayByKey(iso);
    list.push({
      isoDate: iso,
      dateObj: dt,
      dayObj
    });
  }
  return list;
}

/**
 * 取得當前學習日基準日期（嚴格以凌晨 05:00 作為一日之分界）
 * 規則：00:00:00 ~ 04:59:59.999 跨午夜時段，一律歸入前一日之學習日（晚上時段 19:00~05:00）！
 */
function getEffectiveStudyDate(baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  if (d.getHours() < 5) {
    d.setDate(d.getDate() - 1);
  }
  return d;
}

function getTodayIsoString(baseDate = new Date()) {
  const eff = getEffectiveStudyDate(baseDate);
  const y = eff.getFullYear();
  const m = String(eff.getMonth() + 1).padStart(2, '0');
  const d = String(eff.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayDayCountdown(baseDate = new Date()) {
  const eff = getEffectiveStudyDate(baseDate);
  const m = eff.getMonth() + 1;
  const d = eff.getDate();
  const match = (appState && appState.days) ? appState.days.find(item => item.dateDisplay === `${m}月${d}日`) : null;
  return match ? match.dayCountdown : 80;
}

/**
 * 取得計時器專屬之目標學習日：
 * 鎖定當下即時時刻！若有正在計時或暫停之時段，以該時段之學習日為準；
 * 若無，則始終以當下即時學習日 (getTodayDayCountdown) 為準，絕不受行事曆或每日專注其他天點選影響！
 */
function getTimerTargetDay() {
  const active = findActiveTimerSlot();
  if (active) return active.day;
  const todayCd = getTodayDayCountdown();
  return findDayByKey(todayCd) || (appState && appState.days ? appState.days[0] : null);
}

function getHomeActiveDay() {
  if (homeActiveDayCountdown) {
    const d = findDayByKey(homeActiveDayCountdown);
    if (d) return d;
  }
  const todayCd = getTodayDayCountdown();
  return findDayByKey(todayCd) || appState.days[0];
}

function getCalendarEditorDay() {
  if (calendarEditorDayKey) {
    const d = findDayByKey(calendarEditorDayKey);
    if (d) return d;
  }
  const todayCd = getTodayDayCountdown();
  return findDayByKey(todayCd) || appState.days[0];
}

function initCurrentActiveDay() {
  const eff = getEffectiveStudyDate();
  const m = eff.getMonth() + 1;
  const d = eff.getDate();
  const match = appState.days.find(item => item.dateDisplay === `${m}月${d}日`);
  currentActiveDayCountdown = match ? match.dayCountdown : 80;
  homeActiveDayCountdown = currentActiveDayCountdown;
  calendarEditorDayKey = currentActiveDayCountdown;

  const ym = `${eff.getFullYear()}-${String(m).padStart(2, '0')}`;
  if (['2026-11', '2026-12', '2027-01'].includes(ym)) {
    currentCalendarMonth = ym;
  } else {
    currentCalendarMonth = '2026-11';
  }
  currentCalendarWeekStartIso = getMondayIsoForDate(eff);
}

function switchMainTab(tabId) {
  flushPendingSaveState();
  currentActiveTab = tabId;
  const navBtns = document.querySelectorAll('.tab-nav-btn');
  navBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  const views = {
    'home': document.getElementById('tabHome'),
    'quick-timer': document.getElementById('tabQuickTimer'),
    'calendar-schedule': document.getElementById('tabCalendarSchedule'),
    'memo-goals': document.getElementById('tabMemoGoals'),
    'daily-plan': document.getElementById('tabDailyPlan'),
    'statistics-dashboard': document.getElementById('tabStatisticsDashboard')
  };

  Object.keys(views).forEach(key => {
    if (views[key]) {
      views[key].classList.toggle('active', key === tabId);
    }
  });

  const railEl = document.querySelector('.workspace-rail');
  if (railEl) {
    railEl.classList.toggle('mobile-rail-active', tabId === 'quick-timer');
  }

  // 僅於經典計時版更新左欄計時文字，純淨行事曆版避免多餘 DOM 掃描
  if (isClassicTimerLayout()) {
    renderQuickTimerView();
  }

  if (tabId === 'home') {
    renderHomeView();
  } else if (tabId === 'calendar-schedule') {
    renderMainScheduleTable();
  } else if (tabId === 'memo-goals') {
    renderMemoGoalsView();
  } else if (tabId === 'daily-plan') {
    renderDailyFocusScheduleTable();
  } else if (tabId === 'statistics-dashboard') {
    renderAllStatistics();
  }
}

function changeDailyPlanDay(targetDayKey) {
  if (typeof targetDayKey === 'number' || (!String(targetDayKey).includes('-') && !Number.isNaN(Number(targetDayKey)))) {
    let num = Number(targetDayKey);
    if (num > 80) num = 80;
    if (num < 1) num = 1;
    calendarEditorDayKey = num;
  } else {
    calendarEditorDayKey = String(targetDayKey);
  }
  renderDailyPlanView(calendarEditorDayKey);
}

function highlightSelectedCalendarDayCell(dayKey) {
  const gridEl = document.getElementById('notionCalendarGrid');
  if (!gridEl) return;
  gridEl.querySelectorAll('.notion-cal-cell.is-selected-day').forEach(el => {
    el.classList.remove('is-selected-day');
  });
  const targetCell = gridEl.querySelector(`[data-cal-cell-day="${CSS.escape(String(dayKey))}"]`);
  if (targetCell) {
    targetCell.classList.add('is-selected-day');
  }
}

function syncModalBodyScrollLock() {
  if (typeof document === 'undefined' || !document.body) return;
  const modalIds = ['notionDayModal', 'notionNoteModal', 'settingsModal', 'roomSyncModal'];
  const anyOpen = modalIds.some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  document.body.classList.toggle('modal-open', anyOpen);
}

function captureModalOpenerFocus() {
  if (typeof document === 'undefined') return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) {
    lastFocusedBeforeModal = active;
  }
}

function restoreModalOpenerFocus() {
  const prev = lastFocusedBeforeModal;
  lastFocusedBeforeModal = null;
  if (prev && typeof prev.focus === 'function') {
    try { prev.focus(); } catch (e) {}
  }
}

function openCalendarDayEditor(dayKey) {
  flushPendingSaveState();
  captureModalOpenerFocus();
  calendarEditorDayKey = dayKey;
  highlightSelectedCalendarDayCell(dayKey);
  renderDailyPlanView(dayKey);
  const modal = document.getElementById('notionDayModal');
  if (modal) {
    modal.classList.remove('hidden');
    syncModalBodyScrollLock();
    const memo = document.getElementById('dailyCalendarInput');
    if (memo) setTimeout(() => memo.focus(), 60);
  }
}

function closeCalendarDayEditor() {
  flushPendingSaveState();
  const modal = document.getElementById('notionDayModal');
  if (modal) {
    modal.classList.add('hidden');
  }
  syncModalBodyScrollLock();
  restoreModalOpenerFocus();
  if (currentActiveTab === 'calendar-schedule') {
    if (currentCalendarViewMode === 'week') {
      renderCalendarWeekView();
    } else {
      renderPureCalendarTable();
    }
  } else if (currentActiveTab === 'home') {
    renderHomeView();
  } else if (currentActiveTab === 'memo-goals') {
    renderMemoGoalsView();
  } else if (currentActiveTab === 'daily-plan') {
    renderDailyFocusScheduleTable();
  }
}

/* ==========================================================================
   第 1 頁：🏠 極簡首頁（Notion 背板、日期、考試倒數、當日待辦、行事曆）
   ========================================================================== */

function updateCoverControlsUi(isCustom, fitMode, posMode) {
  if (typeof document === 'undefined') return;
  const card = document.getElementById('coverSettingsCard');
  if (card) {
    card.style.display = isCustom ? 'flex' : 'none';
  }
  const fitPills = document.querySelectorAll('#coverFitPills .cover-pill-btn');
  fitPills.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.fitChoice === fitMode);
  });

  const posRow = document.getElementById('coverPositionRow');
  if (posRow) {
    posRow.style.display = (fitMode === 'cover') ? 'flex' : 'none';
  }

  const posPills = document.querySelectorAll('#coverPositionPills .cover-pill-btn');
  posPills.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.posChoice === posMode);
  });
}

/**
 * 驗證是否為安全之圖片 URL 或 Base64 Data URI，防止 XSS 或協定偽造
 */
function isValidImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (/^https?:\/\/[^\s"']+/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) return true;
  return false;
}

function applyHomeCover() {
  if (typeof document === 'undefined' || !appState) return;
  const banner = document.getElementById('homeCoverBanner');
  if (!banner) return;
  const backdrop = document.getElementById('homeCoverBackdrop');
  const foreground = document.getElementById('homeCoverForeground');

  let cover = appState.homeCover;
  if (!cover || cover === 'cover-sakura' || cover === 'cover-antigravity') {
    try {
      const cached = localStorage.getItem('sakura_custom_cover_v1');
      if (cached && (cached.startsWith('data:') || cached.startsWith('url:'))) {
        cover = cached;
        appState.homeCover = cached;
      }
    } catch (e) {}
  }
  if (!cover || cover === 'cover-sakura' || cover === 'cover-antigravity') {
    cover = normalizeThemeKey(appSettings.theme) === 'ink' ? 'cover-antigravity' : 'cover-sakura';
  }

  const isCustom = cover.startsWith('url:') || cover.startsWith('data:');
  const fitMode = appState.homeCoverFit || (isCustom ? 'contain' : 'cover');
  const posMode = appState.homeCoverPosition || 'center';

  updateCoverControlsUi(isCustom, fitMode, posMode);

  if (isCustom) {
    const rawUrl = cover.startsWith('url:') ? cover.slice(4).trim() : cover.trim();
    if (!isValidImageUrl(rawUrl)) {
      console.warn('[Security] Ignored unsafe or invalid cover URL:', rawUrl);
      cover = normalizeThemeKey(appSettings.theme) === 'ink' ? 'cover-antigravity' : 'cover-sakura';
      appState.homeCover = cover;
      return applyHomeCover();
    }
    const cssUrl = `url("${rawUrl.replace(/"/g, '\\"')}")`;

    banner.removeAttribute('data-cover');
    banner.style.backgroundImage = '';

    if (backdrop) {
      if (fitMode === 'contain') {
        backdrop.style.display = 'block';
        backdrop.style.backgroundImage = cssUrl;
      } else {
        backdrop.style.display = 'none';
        backdrop.style.backgroundImage = '';
      }
    }

    if (foreground) {
      foreground.style.display = 'block';
      foreground.style.backgroundImage = cssUrl;
      foreground.style.backgroundSize = (fitMode === 'contain') ? 'contain' : 'cover';

      let bgPos = 'center center';
      if (posMode === 'top') bgPos = 'center 15%';
      else if (posMode === 'bottom') bgPos = 'center 85%';
      foreground.style.backgroundPosition = bgPos;
    }
  } else {
    if (backdrop) {
      backdrop.style.display = 'none';
      backdrop.style.backgroundImage = '';
    }
    if (foreground) {
      foreground.style.display = 'none';
      foreground.style.backgroundImage = '';
    }
    banner.style.backgroundImage = '';
    banner.setAttribute('data-cover', cover);
  }

  const presetBtns = document.querySelectorAll('.cover-preset-item');
  presetBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.coverId === cover);
  });
}

function updateExamCountdownUi(day) {
  if (typeof document === 'undefined') return;
  const isNumericCountdown = Boolean(day && typeof day.dayCountdown === 'number');
  const examDate = new Date(2027, 0, 26);
  const effDate = getEffectiveStudyDate(new Date());
  const todayMidnight = new Date(effDate.getFullYear(), effDate.getMonth(), effDate.getDate());
  const diffDaysReal = Math.max(1, Math.min(80, Math.round((examDate - todayMidnight) / 86400000) + 1));
  const displayCountdown = isNumericCountdown ? day.dayCountdown : diffDaysReal;

  const countdownNumEl = document.getElementById('homeExamCountdownNum');
  const countdownMetaEl = document.getElementById('homeExamCountdownMeta');
  const progressBarEl = document.getElementById('homeExamProgressBar');

  if (countdownNumEl) countdownNumEl.textContent = String(displayCountdown);
  const elapsedDays = Math.max(1, Math.min(80, 81 - displayCountdown));
  const completedDaysPct = Math.max(0, Math.min(100, Math.round(((80 - displayCountdown) / 80) * 100)));
  if (countdownMetaEl) {
    countdownMetaEl.textContent = `Day ${displayCountdown} / 80 · 進度 ${completedDaysPct}%`;
  }
  if (progressBarEl) {
    progressBarEl.style.setProperty('--progress-scale', String((elapsedDays / 80).toFixed(3)));
  }
}

function renderHomeUpcomingList() {
  const upcomingListEl = document.getElementById('homeUpcomingList');
  if (!upcomingListEl) return;
  const milestones = appState.days.filter(d => d.calendar && d.calendar.trim());
  if (milestones.length === 0) {
    upcomingListEl.innerHTML = `<div class="settings-note">尚無備忘行程，可於上方或行事曆新增</div>`;
  } else {
    upcomingListEl.innerHTML = milestones.slice(0, 8).map(m => `
      <div class="home-upcoming-item" data-home-jump-day="${m.dayCountdown}">
        <span>${m.dateDisplay} ${m.weekdayDisplay} — ${escapeHtml(m.calendar)}</span>
        <span class="day-tag mono-tabular">Day ${m.dayCountdown}</span>
      </div>
    `).join('');
  }
}

function renderHomeView() {
  if (typeof document === 'undefined' || !appState) return;
  applyHomeCover();
  renderEditableMetadataDom();

  const day = getHomeActiveDay();
  if (!day) return;

  updateExamCountdownUi(day);

  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const liveClockEl = document.getElementById('homeLiveClock');
  if (liveClockEl) liveClockEl.textContent = `${hh}:${mm}:${ss}`;

  const dateHeadingEl = document.getElementById('homeDateHeading');
  const selectedLabelEl = document.getElementById('homeSelectedDayLabel');
  const todayTagEl = document.getElementById('homeTodayTag');
  const todayIso = getTodayIsoString();

  if (dateHeadingEl) {
    dateHeadingEl.textContent = `${day.dateDisplay} ${day.weekdayDisplay}`;
  }

  const isNumericCountdown = typeof day.dayCountdown === 'number';
  if (selectedLabelEl) {
    if (isNumericCountdown) {
      if (!isClassicTimerLayout()) {
        const stageShort = day.dayCountdown <= 35 ? '35天以後' : '35天以前';
        selectedLabelEl.textContent = `Day ${day.dayCountdown} · ${stageShort}`;
      } else {
        const pIdx = getPhaseIndexForDay(day.dayCountdown);
        const pName = pIdx >= 0 ? appState.phases[pIdx].name : '衝刺階段';
        selectedLabelEl.textContent = `Day ${day.dayCountdown} · ${pName}`;
      }
    } else {
      selectedLabelEl.textContent = `${day.dateDisplay} 暖身行程`;
    }
  }
  if (todayTagEl) {
    todayTagEl.textContent = day.isoDate === todayIso ? '今日' : (isNumericCountdown ? `Day ${day.dayCountdown}` : '行事曆');
  }

  const classicMode = isClassicTimerLayout();
  const slotsListEl = document.getElementById('homeSlotsList');
  const extraTasksListEl = document.getElementById('homeExtraTasksList');
  const doneCounterEl = document.getElementById('homeDoneCounter');
  const pctLabelEl = document.getElementById('homeCompletionPctLabel');
  const progressBarEl = document.getElementById('homeCompletionProgressBar');
  const examInlineEl = document.getElementById('homeExamCountdownInline');
  const dayTagPillsEl = document.getElementById('homeDayTagPills');

  const activeExtraTasks = Array.isArray(day.extraTasks) ? day.extraTasks.filter(t => t && !t.deleted) : [];
  const doneSlotCount = SLOT_KEYS.filter(({ key }) => day[key].completed).length;
  const doneExtraCount = activeExtraTasks.filter(t => t.completed).length;
  const totalTaskCount = 3 + activeExtraTasks.length;
  const totalDoneCount = doneSlotCount + doneExtraCount;
  const completionPct = totalTaskCount > 0 ? Math.round((totalDoneCount / totalTaskCount) * 100) : 0;

  if (doneCounterEl) doneCounterEl.textContent = `${totalDoneCount} / ${totalTaskCount}`;
  if (pctLabelEl) pctLabelEl.textContent = `${completionPct}% (${totalDoneCount}/${totalTaskCount})`;
  if (progressBarEl) {
    progressBarEl.style.setProperty('--progress-scale', String((completionPct / 100).toFixed(3)));
  }
  if (examInlineEl) {
    const examDate = new Date(2027, 0, 26);
    const effDate = getEffectiveStudyDate(new Date());
    const todayMidnight = new Date(effDate.getFullYear(), effDate.getMonth(), effDate.getDate());
    const realDaysLeft = Math.max(0, Math.round((examDate - todayMidnight) / 86400000));
    const cdText = typeof day.dayCountdown === 'number' ? `Day ${day.dayCountdown}` : '暖身期';
    examInlineEl.textContent = `${cdText} · 倒數 ${realDaysLeft} 天`;
  }
  if (dayTagPillsEl) {
    dayTagPillsEl.innerHTML = buildDayTagPillsHtml(day.dayTag || '', day.dayCountdown);
  }

  // 同步更新快速排程 (Quick Add) 預設日期與考科選單
  const quickDateInp = document.getElementById('quickAddDateInput');
  if (quickDateInp && !quickDateInp.value) {
    quickDateInp.value = day.isoDate || todayIso;
  }
  const quickSubjSel = document.getElementById('quickAddSubjectSelect');
  if (quickSubjSel) {
    const entities = getSubjectEntities();
    const prevVal = quickSubjSel.value;
    quickSubjSel.innerHTML = entities.map(s => `
      <option value="${escapeHtml(s.name)}" ${prevVal === s.name ? 'selected' : ''}>${escapeHtml(s.name)}</option>
    `).join('');
  }

  const subjectOptionsList = getSubjectOptionsList();
  if (slotsListEl) {
    const isPastDay = Boolean(day.isoDate && day.isoDate < todayIso);
    slotsListEl.innerHTML = SLOT_KEYS.map(({ key, label, timeRange }) => {
      const s = day[key];
      const effMins = getSlotEffectiveMinutes(s);
      const isRunning = classicMode && s.timerStatus === 'running';
      const isPaused = classicMode && s.timerStatus === 'paused';
      const swatch = getSubjectSwatchKey(s.subject);
      const allOpts = s.subject && !subjectOptionsList.includes(s.subject)
        ? [...subjectOptionsList, s.subject]
        : subjectOptionsList;
      const subjOpts = allOpts.map(opt => `
        <option value="${escapeHtml(opt)}" ${s.subject === opt ? 'selected' : ''}>${escapeHtml(opt || '選擇科目')}</option>
      `).join('');
      const stateTag = isRunning ? '計時中' : (isPaused ? '暫停中' : '');
      const canRollover = isPastDay && !s.completed && !s.rolledOverTo && Boolean((s.task && s.task.trim()) || (s.subject && s.subject !== '上課'));

      return `
        <div class="home-slot-item ${s.completed ? 'is-completed' : ''}" data-swatch="${escapeHtml(swatch)}">
          <div class="home-slot-top">
            <div class="home-slot-period">
              <input
                type="checkbox"
                class="done-checkbox home-slot-checkbox"
                data-day="${day.dayCountdown}"
                data-slot="${key}"
                ${s.completed ? 'checked' : ''}
              />
              <span>${label}時段</span>
              <span class="phase-date-hint mono-tabular">${timeRange}</span>
            </div>
            <div class="rail-day-meta">
              ${canRollover ? `<button type="button" class="rollover-action-btn" data-rollover-day="${day.dayCountdown}" data-rollover-slot="${key}">順延至今日</button>` : ''}
              ${stateTag ? `<span class="phase-tag">${stateTag}</span>` : ''}
              ${classicMode ? `<span class="stat-sub-val mono-tabular">${effMins > 0 ? formatMinutesToHM(effMins) : '0分'}</span>` : ''}
            </div>
          </div>
          <div class="home-slot-controls-row">
            <select class="subject-select home-slot-subj" data-day="${day.dayCountdown}" data-slot="${key}" data-subj="${escapeHtml(s.subject)}">
              ${subjOpts}
            </select>
            <input
              type="text"
              class="task-input home-slot-task"
              data-day="${day.dayCountdown}"
              data-slot="${key}"
              value="${escapeHtml(s.task)}"
              placeholder="輸入${label}目標事項..."
            />
          </div>
        </div>
      `;
    }).join('');
  }

  if (extraTasksListEl) {
    extraTasksListEl.innerHTML = buildDayExtraTasksHtml(day, todayIso);
  }

  renderHomeSubjectStatusGrid();

  const overdueHintEl = document.getElementById('homeOverdueQuickHint');
  if (overdueHintEl && typeof getOverdueIncompleteItems === 'function') {
    const overdueList = getOverdueIncompleteItems();
    if (overdueList.length > 0) {
      overdueHintEl.classList.remove('hidden');
      overdueHintEl.innerHTML = `尚有 <strong>${overdueList.length}</strong> 項過期未完成排程 · <button type="button" class="quiet-text-btn" data-jump-overdue-cal="1">前往行事曆順延</button>`;
    } else {
      overdueHintEl.classList.add('hidden');
      overdueHintEl.textContent = '';
    }
  }

  const memoInput = document.getElementById('homeCalendarMemoInput');
  if (memoInput && document.activeElement !== memoInput) {
    memoInput.value = day.calendar || '';
    memoInput.dataset.day = day.dayCountdown;
  }

  renderHomeUpcomingList();

  const focusEl = document.getElementById('homeStatFocusTime');
  const shortRestEl = document.getElementById('homeStatShortRest');
  const active = findActiveTimerSlot();

  if (focusEl) focusEl.textContent = formatMinutesToHM(getDayTotalEffectiveMinutes(day));
  if (shortRestEl) {
    const shortMs = (active && active.slot.timerStatus === 'paused') ? getSlotShortRestLiveMs(active.slot) : 0;
    shortRestEl.textContent = formatMsToClock(shortMs);
  }
}

/**
 * 渲染單日額外待辦事項列表 (extraTasks) HTML
 */
function buildDayExtraTasksHtml(day, todayIso = getTodayIsoString()) {
  if (!day || !Array.isArray(day.extraTasks)) return '';
  const activeTasks = day.extraTasks.filter(t => t && !t.deleted);
  if (activeTasks.length === 0) return '';

  const isPastDay = Boolean(day.isoDate && day.isoDate < todayIso);
  return activeTasks.map(t => {
    const swatch = getSubjectSwatchKey(t.subject);
    const canRollover = isPastDay && !t.completed;
    return `
      <div class="extra-task-item ${t.completed ? 'is-completed' : ''}" data-swatch="${escapeHtml(swatch)}">
        <div class="extra-task-left">
          <input
            type="checkbox"
            class="done-checkbox extra-task-checkbox"
            data-day="${day.dayCountdown}"
            data-extra-task-id="${escapeHtml(t.id)}"
            ${t.completed ? 'checked' : ''}
          />
          <span class="subj-pill" data-swatch="${escapeHtml(swatch)}">${escapeHtml(t.subject || '一般')}</span>
          <input
            type="text"
            class="extra-task-input"
            data-day="${day.dayCountdown}"
            data-extra-task-id="${escapeHtml(t.id)}"
            value="${escapeHtml(t.task)}"
            placeholder="輸入待辦事項..."
          />
        </div>
        <div class="extra-task-meta">
          ${t.fromDate ? `<span class="day-tag">順延自 ${escapeHtml(t.fromDate)}</span>` : ''}
          ${canRollover ? `<button type="button" class="rollover-action-btn" data-rollover-day="${day.dayCountdown}" data-rollover-extra-id="${escapeHtml(t.id)}">順延至今日</button>` : ''}
          <button type="button" class="quiet-text-btn" data-del-extra-day="${day.dayCountdown}" data-del-extra-id="${escapeHtml(t.id)}" title="刪除此項目">刪除</button>
        </div>
      </div>
    `;
  }).join('');
}

/**
 * 建立每日行程狀態標籤按鈕群 HTML
 */
function buildDayTagPillsHtml(currentTag, dayKey) {
  return DAY_STATUS_PRESETS.map(preset => {
    const active = (currentTag || '') === preset.key;
    return `
      <button
        type="button"
        class="day-tag-pill ${active ? 'active' : ''}"
        data-set-day-tag="${escapeHtml(preset.key)}"
        data-day="${escapeHtml(dayKey)}"
        data-tone="${escapeHtml(preset.tone)}"
      >${escapeHtml(preset.label)}</button>
    `;
  }).join('');
}

/**
 * 取得指定 ISO 日期的隔天 ISO 日期字串
 */
function getNextIsoDate(isoDate) {
  const parts = String(isoDate || getTodayIsoString()).split('-').map(Number);
  const dt = new Date(parts[0] || 2026, (parts[1] || 11) - 1, (parts[2] || 1) + 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

/**
 * 更新單日行程標籤 / 狀態小記
 */
function updateDayStatusTag(dayKey, newTag) {
  const day = findDayByKey(dayKey);
  if (!day) return false;
  const cleanTag = String(newTag || '').trim();
  const nowTs = Date.now();
  day.dayTag = cleanTag;
  day.dayTagUpdatedAt = nowTs;
  appState.updatedAt = nowTs;
  saveState();
  renderHomeView();
  renderMainScheduleTable();
  renderDailyPlanView();
  if (currentRoomId && !isReceivingRemoteUpdate) {
    broadcastRoomDelta({ kind: 'dayTag', day: day.dayCountdown, val: cleanTag, updatedAt: nowTs });
  }
  showToast(cleanTag ? `已設定 ${day.dateDisplay} 狀態為「${cleanTag}」` : `已清除 ${day.dateDisplay} 狀態標籤`);
  return true;
}

/**
 * 快速複製指定日期的讀書排程（早／午／晚與額外待辦）到另一指定日期
 * 原則：絕不清除或覆蓋目標日期任何既有歷史專注秒數 (`durationMinutes` / `accumulatedMs`)
 */
function duplicateDayScheduleToDate(sourceDayKey, targetDateOrKey) {
  const srcDay = findDayByKey(sourceDayKey);
  const targetDay = findDayByKey(targetDateOrKey);
  if (!srcDay || !targetDay) {
    showToast('請選擇有效的目標日期');
    return false;
  }
  if (srcDay.isoDate === targetDay.isoDate) {
    showToast('目標日期與來源日期相同，請選擇其他日期');
    return false;
  }

  const nowTs = Date.now();
  let copiedCount = 0;

  SLOT_KEYS.forEach(({ key }) => {
    const srcSlot = srcDay[key];
    const dstSlot = targetDay[key];
    if (!srcSlot || !dstSlot) return;
    if (srcSlot.subject || (srcSlot.task && srcSlot.task.trim())) {
      dstSlot.subject = srcSlot.subject || '';
      dstSlot.task = srcSlot.task || '';
      dstSlot.completed = false;
      dstSlot.rolledOverTo = '';
      dstSlot.updatedAt = nowTs;
      // 注意：故意不動 dstSlot.durationMinutes 與 accumulatedMs，完整保留歷史紀錄
      copiedCount += 1;
    }
  });

  if (Array.isArray(srcDay.extraTasks)) {
    const srcExtras = srcDay.extraTasks.filter(t => t && !t.deleted);
    if (srcExtras.length > 0) {
      if (!Array.isArray(targetDay.extraTasks)) targetDay.extraTasks = [];
      srcExtras.forEach((t, idx) => {
        const cleanSubj = t.subject || '';
        const cleanTask = t.task || '';
        const alreadyExists = targetDay.extraTasks.some(
          et => et && !et.deleted && (et.subject || '') === cleanSubj && (et.task || '') === cleanTask
        );
        if (!alreadyExists) {
          targetDay.extraTasks.push({
            id: `et_dup_${nowTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            subject: cleanSubj,
            task: cleanTask,
            completed: false,
            fromDate: '',
            fromSlot: '',
            updatedAt: nowTs,
            deleted: false
          });
          copiedCount += 1;
        }
      });
    }
  }

  if (srcDay.dayTag && !targetDay.dayTag) {
    targetDay.dayTag = srcDay.dayTag;
    targetDay.dayTagUpdatedAt = nowTs;
  }

  if (copiedCount === 0) {
    showToast(`${srcDay.dateDisplay} 目前沒有可複製的排程項目`);
    return false;
  }

  appState.updatedAt = nowTs;
  saveState();
  renderHomeView();
  renderMainScheduleTable();
  renderDailyPlanView();
  showToast(`已將 ${srcDay.dateDisplay} 的 ${copiedCount} 項排程複製到 ${targetDay.dateDisplay}`);
  return true;
}

/**
 * 渲染第一頁「考試倒數與考科本週排程狀態」卡片網格（含考科換色與原地改名）
 */
function renderHomeSubjectStatusGrid() {
  const gridEl = document.getElementById('homeSubjectStatusGrid');
  if (!gridEl || !appState || gridEl.querySelector('.inline-edit-input')) return;

  const effDate = getEffectiveStudyDate(new Date());
  const todayMidnight = new Date(effDate.getFullYear(), effDate.getMonth(), effDate.getDate());
  const weekDays = getWeekDaysFromMondayIso(getMondayIsoForDate(effDate));
  const entities = getSubjectEntities();

  gridEl.innerHTML = entities.map(entity => {
    const examIso = (entity.examDate && /^\d{4}-\d{2}-\d{2}$/.test(entity.examDate)) ? entity.examDate : PLAN_END_DATE_STR;
    const [ey, em, ed] = examIso.split('-').map(Number);
    const examDt = new Date(ey, em - 1, ed);
    const diffDays = Math.max(0, Math.round((examDt - todayMidnight) / 86400000));
    const isPaletteOpen = openSwatchPickerSubjectId === entity.id;

    let weekScheduled = 0;
    let weekCompleted = 0;
    weekDays.forEach(({ dayObj }) => {
      if (!dayObj) return;
      SLOT_KEYS.forEach(({ key }) => {
        const s = dayObj[key];
        if (!s) return;
        const matchSubj = s.subject === entity.name || (entity.id === 'subj_micro' && s.subject === '經濟');
        if (matchSubj && (s.task || s.subject || s.completed || getSlotEffectiveMinutes(s) > 0)) {
          weekScheduled += 1;
          if (s.completed) weekCompleted += 1;
        }
      });
      if (Array.isArray(dayObj.extraTasks)) {
        dayObj.extraTasks.forEach(t => {
          if (t && !t.deleted && (t.subject === entity.name || (entity.id === 'subj_micro' && t.subject === '經濟'))) {
            weekScheduled += 1;
            if (t.completed) weekCompleted += 1;
          }
        });
      }
    });

    const paletteHtml = isPaletteOpen ? `
      <div class="subj-swatch-palette" role="group" aria-label="選擇${escapeHtml(entity.name)}代表色票">
        ${SUBJECT_FASHION_SWATCHES.map(sw => `
          <button
            type="button"
            class="swatch-choice-dot ${entity.swatch === sw.key ? 'is-selected' : ''}"
            data-swatch="${sw.key}"
            data-set-swatch-subject="${escapeHtml(entity.id)}"
            data-swatch-choice="${sw.key}"
            title="${escapeHtml(sw.label)}"
            aria-label="${escapeHtml(sw.label)}"
          ></button>
        `).join('')}
      </div>
    ` : '';

    return `
      <div class="subject-status-card" data-swatch="${escapeHtml(entity.swatch)}">
        <div class="subject-status-top">
          <div class="subject-entity-left">
            <button
              type="button"
              class="subj-swatch-trigger"
              data-toggle-swatch-picker="${escapeHtml(entity.id)}"
              title="點擊切換代表色票"
              aria-label="切換${escapeHtml(entity.name)}代表色"
              aria-expanded="${isPaletteOpen ? 'true' : 'false'}"
            ></button>
            <span
              class="subj-entity-name inline-editable"
              data-subject-id="${escapeHtml(entity.id)}"
              tabindex="0"
              role="textbox"
              title="點擊編輯科目名稱"
            >${escapeHtml(entity.name)}</span>
          </div>
          <span class="subject-countdown-badge mono-tabular">${diffDays > 0 ? `倒數 ${diffDays} 天` : '考試當日'}</span>
        </div>
        ${paletteHtml}
        <div class="subject-status-metrics">
          <span>本週已排 <strong class="mono-tabular">${weekScheduled}</strong> 項</span>
          <span>已完成 <strong class="mono-tabular">${weekCompleted}</strong> 項</span>
        </div>
        <div class="subject-exam-date-row">
          <span>目標考期</span>
          <input
            type="date"
            class="subject-exam-date-inp mono-tabular"
            data-subject-exam-id="${escapeHtml(entity.id)}"
            value="${escapeHtml(examIso)}"
            aria-label="${escapeHtml(entity.name)}考試日期"
          />
        </div>
      </div>
    `;
  }).join('');
}

/**
 * 快速新增排程任務並同步寫入指定日期之行事曆（不覆蓋已有任務）
 */
function addQuickScheduleTask(targetDateOrKey, slotChoice = 'auto', subjectName = '', taskText = '') {
  const cleanTask = String(taskText || '').trim();
  if (!cleanTask) {
    showToast('請輸入要排入行事曆的讀書任務內容');
    return null;
  }
  const day = findDayByKey(targetDateOrKey) || getHomeActiveDay();
  if (!day) return null;

  const subj = String(subjectName || '').trim() || (getSubjectEntities()[0] ? getSubjectEntities()[0].name : '其他');
  const nowTs = Date.now();
  let placedInSlot = null;

  if (slotChoice === 'morning' || slotChoice === 'afternoon' || slotChoice === 'evening') {
    const slot = day[slotChoice];
    const hasExistingTask = Boolean(slot && slot.task && slot.task.trim());
    if (slot && !hasExistingTask) {
      slot.subject = subj;
      slot.task = cleanTask;
      slot.completed = false;
      slot.rolledOverTo = '';
      slot.updatedAt = nowTs;
      placedInSlot = slotChoice;
    }
  } else if (slotChoice === 'auto') {
    // 優先尋找完全空白的時段，或同科目但尚未填寫任務文字的時段
    for (const { key } of SLOT_KEYS) {
      const s = day[key];
      if (s && !s.subject && !s.task && !s.completed && getSlotEffectiveMinutes(s) === 0) {
        s.subject = subj;
        s.task = cleanTask;
        s.rolledOverTo = '';
        s.updatedAt = nowTs;
        placedInSlot = key;
        break;
      }
    }
    if (!placedInSlot) {
      for (const { key } of SLOT_KEYS) {
        const s = day[key];
        if (s && s.subject === subj && (!s.task || !s.task.trim()) && !s.completed) {
          s.task = cleanTask;
          s.rolledOverTo = '';
          s.updatedAt = nowTs;
          placedInSlot = key;
          break;
        }
      }
    }
  }

  if (!placedInSlot) {
    if (!Array.isArray(day.extraTasks)) day.extraTasks = [];
    day.extraTasks.push({
      id: `et_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
      subject: subj,
      task: cleanTask,
      completed: false,
      fromDate: '',
      fromSlot: '',
      updatedAt: nowTs,
      deleted: false
    });
  }

  appState.updatedAt = nowTs;
  saveState();
  renderHomeView();
  renderMainScheduleTable();
  renderQuickTimerView();
  renderAllStatistics();
  const slotLabel = placedInSlot ? `${getSlotLabel(placedInSlot)}時段` : '額外待辦';
  showToast(`已新增至 ${day.dateDisplay}（${slotLabel}）：${subj} — ${cleanTask}`);
  return { day, placedInSlot };
}

/* ==========================================================================
   第 2 頁：⏱️ 計時器（YPT 模式：依開始時間自動判定時段，下方顯示休息時間）
   ========================================================================== */

function getDayTotalEffectiveMinutes(day) {
  if (!day) return 0;
  return SLOT_KEYS.reduce((acc, { key }) => acc + getSlotEffectiveMinutes(day[key]), 0);
}

function renderQuickTimerView() {
  const day = getTimerTargetDay();
  if (!day) return;

  updateExamCountdownUi(day);

  const quickDayBadge = document.getElementById('quickDayBadge');
  const quickDateTitle = document.getElementById('quickDateTitle');
  const quickPhaseTag = document.getElementById('quickPhaseTag');
  const quickTodayTotalTime = document.getElementById('quickTodayTotalTime');

  const isNumeric = typeof day.dayCountdown === 'number';
  if (quickDayBadge) quickDayBadge.textContent = isNumeric ? `Day ${day.dayCountdown}` : day.dateDisplay;
  if (quickDateTitle) quickDateTitle.textContent = `${day.dateDisplay} ${day.weekdayDisplay}`;
  if (quickPhaseTag) {
    if (isNumeric) {
      const phaseIdx = getPhaseIndexForDay(day.dayCountdown);
      const p = appState.phases[phaseIdx] || DEFAULT_PHASES[phaseIdx] || { name: '衝刺階段' };
      quickPhaseTag.textContent = p.name;
    } else {
      quickPhaseTag.textContent = '考前暖身';
    }
  }
  if (quickTodayTotalTime) {
    quickTodayTotalTime.textContent = formatMinutesToHM(getDayTotalEffectiveMinutes(day));
  }

  updateQuickTimerDom();
  renderQuickSubjectsGrid(day);
  renderQuickSlotsOverview(day);
}

function updateQuickTimerDom() {
  const clockEl = document.getElementById('quickClockDisplay');
  const dotEl = document.getElementById('quickStatusDot');
  const textEl = document.getElementById('quickStatusText');
  const pauseResumeBtn = document.getElementById('quickPauseResumeBtn');
  const stopBtn = document.getElementById('quickStopBtn');

  const restPanel = document.getElementById('quickRestTimerPanel');
  const shortRestDot = document.getElementById('quickShortRestDot');
  const shortRestClockEl = document.getElementById('quickShortRestClock');
  const shortRestHintEl = document.getElementById('quickShortRestHint');

  if (!clockEl || !textEl) return;

  const active = findActiveTimerSlot();

  if (active) {
    const isRunning = active.slot.timerStatus === 'running';
    const isPaused = active.slot.timerStatus === 'paused';
    const liveFocusMs = getSlotLiveMs(active.slot);
    const shortRestMs = getSlotShortRestLiveMs(active.slot);

    if (currentTimerMode === 'pomodoro-25') {
      const targetMs = 25 * 60 * 1000;
      clockEl.textContent = formatMsToClock(Math.max(0, targetMs - liveFocusMs));
    } else if (currentTimerMode === 'pomodoro-50') {
      const targetMs = 50 * 60 * 1000;
      clockEl.textContent = formatMsToClock(Math.max(0, targetMs - liveFocusMs));
    } else {
      clockEl.textContent = formatMsToClock(liveFocusMs);
    }

    if (dotEl) {
      dotEl.className = 'status-dot ' + (isRunning ? 'is-running' : (isPaused ? 'is-paused' : ''));
    }

    const slotObj = SLOT_KEYS.find(k => k.key === active.slotKey);
    const slotLabel = slotObj ? `${slotObj.label}時段` : active.slotLabel;
    const modeName = currentTimerMode === 'pomodoro-25' ? ' · 25m' : (currentTimerMode === 'pomodoro-50' ? ' · 50m' : '');
    const effFocusMins = getSlotEffectiveMinutes(active.slot);

    if (isRunning) {
      textEl.innerHTML = `專注中 · <strong>${escapeHtml(active.slot.subject || '自訂科目')}</strong>${modeName} · 歸於${slotLabel}`;
    } else if (isPaused) {
      textEl.innerHTML = `暫停休息 · <strong>${escapeHtml(active.slot.subject || '自訂科目')}</strong> · 已專注 ${formatMinutesToHM(effFocusMins)}`;
    } else {
      textEl.textContent = `計時結束 · ${active.slot.subject || '自訂科目'}`;
    }

    if (pauseResumeBtn) {
      pauseResumeBtn.disabled = false;
      pauseResumeBtn.textContent = isRunning ? '暫停專注' : '繼續專注';
      pauseResumeBtn.className = 'btn-primary-solid';
    }
    if (stopBtn) {
      stopBtn.disabled = false;
    }

    if (restPanel) restPanel.classList.toggle('is-resting', isPaused);
    if (shortRestDot) shortRestDot.classList.toggle('is-resting', isPaused);
    if (shortRestClockEl) shortRestClockEl.textContent = formatMsToClock(shortRestMs);
    if (shortRestHintEl) {
      shortRestHintEl.textContent = isPaused
        ? '本次休息計時中，繼續專注後結算'
        : '暫停後將自動從 00:00:00 開始計時';
    }
  } else {
    if (currentTimerMode === 'pomodoro-25') {
      clockEl.textContent = '00:25:00';
      textEl.textContent = '番茄 25 分模式就緒，點選科目開始';
    } else if (currentTimerMode === 'pomodoro-50') {
      clockEl.textContent = '00:50:00';
      textEl.textContent = '深度 50 分模式就緒，點選科目開始';
    } else {
      clockEl.textContent = '00:00:00';
      textEl.textContent = '待機中 · 點選下方科目開始';
    }
    if (dotEl) dotEl.className = 'status-dot';
    if (pauseResumeBtn) {
      pauseResumeBtn.disabled = true;
      pauseResumeBtn.textContent = '暫停專注';
    }
    if (stopBtn) stopBtn.disabled = true;

    if (restPanel) restPanel.classList.remove('is-resting');
    if (shortRestDot) shortRestDot.classList.remove('is-resting');
    if (shortRestClockEl) shortRestClockEl.textContent = '00:00:00';
    if (shortRestHintEl) shortRestHintEl.textContent = '專注暫停或結束後開始計算';
  }
}

function renderQuickSubjectsGrid(day) {
  const container = document.getElementById('quickSubjectsGrid');
  if (!container || container.querySelector('.inline-edit-input')) return;

  const active = findActiveTimerSlot();
  const activeSubject = active ? active.slot.subject : null;
  const activeStatus = active ? active.slot.timerStatus : null;

  const entities = getSubjectEntities();
  const subjTodayMinutes = {};
  SLOT_KEYS.forEach(({ key }) => {
    const s = day[key];
    if (s && s.subject) {
      const mins = getSlotEffectiveMinutes(s);
      subjTodayMinutes[s.subject] = (subjTodayMinutes[s.subject] || 0) + mins;
      if (s.subject === '經濟' && entities[0]) {
        subjTodayMinutes[entities[0].name] = (subjTodayMinutes[entities[0].name] || 0) + mins;
      }
    }
  });

  container.innerHTML = entities.map(entity => {
    const isEditingThis = container.querySelector(`input[data-subject-id="${CSS.escape(entity.id)}"]`);
    const isRunningThis = activeSubject === entity.name && activeStatus === 'running';
    const isPausedThis = activeSubject === entity.name && activeStatus === 'paused';
    const mins = subjTodayMinutes[entity.name] || 0;
    const timeLabel = mins > 0 ? formatMinutesToHM(mins) : '0分';
    const actionLabel = isRunningThis ? '計時中' : (isPausedThis ? '繼續' : '開始');
    const isPaletteOpen = openSwatchPickerSubjectId === entity.id;

    const paletteHtml = isPaletteOpen ? `
      <div class="subj-swatch-palette" role="group" aria-label="選擇${escapeHtml(entity.name)}代表色票">
        ${SUBJECT_FASHION_SWATCHES.map(sw => `
          <button
            type="button"
            class="swatch-choice-dot ${entity.swatch === sw.key ? 'is-selected' : ''}"
            data-swatch="${sw.key}"
            data-set-swatch-subject="${escapeHtml(entity.id)}"
            data-swatch-choice="${sw.key}"
            title="${escapeHtml(sw.label)}"
            aria-label="${escapeHtml(sw.label)}"
          ></button>
        `).join('')}
      </div>
    ` : '';

    return `
      <div class="subject-entity-item ${isRunningThis || isPausedThis ? 'is-active' : ''}" data-swatch="${escapeHtml(entity.swatch)}" role="listitem">
        <div class="subject-entity-row">
          <div class="subject-entity-left">
            <button
              type="button"
              class="subj-swatch-trigger"
              data-toggle-swatch-picker="${escapeHtml(entity.id)}"
              title="點擊切換代表色票"
              aria-label="切換${escapeHtml(entity.name)}代表色"
              aria-expanded="${isPaletteOpen ? 'true' : 'false'}"
            ></button>
            <span
              class="subj-entity-name inline-editable"
              data-subject-id="${escapeHtml(entity.id)}"
              tabindex="0"
              role="textbox"
              title="點擊編輯科目名稱"
            >${isEditingThis ? '' : escapeHtml(entity.name)}</span>
          </div>
          <div class="subj-entity-actions">
            <span class="subj-today-time mono-tabular">${timeLabel}</span>
            <button
              type="button"
              class="quick-subj-btn ${isRunningThis ? 'active' : ''}"
              data-quick-subject="${escapeHtml(entity.name)}"
            >${actionLabel}</button>
          </div>
        </div>
        ${paletteHtml}
      </div>
    `;
  }).join('');
}

function renderQuickSlotsOverview(day) {
  const container = document.getElementById('quickSlotsGrid');
  if (!container) return;

  container.innerHTML = SLOT_KEYS.map(({ key, label }) => {
    const s = day[key];
    const effMins = getSlotEffectiveMinutes(s);
    const subjLabel = s.subject || '未記錄';
    const swatch = getSubjectSwatchKey(s.subject);
    const statusLabel = s.timerStatus === 'running'
      ? '計時中'
      : (s.timerStatus === 'paused' ? '暫停中' : (effMins > 0 ? formatMinutesToHM(effMins) : '待記錄'));

    return `
      <div class="rail-slot-summary-item" data-swatch="${escapeHtml(swatch)}">
        <span>${label} · ${escapeHtml(subjLabel)}</span>
        <span class="mono-tabular">${statusLabel}</span>
      </div>
    `;
  }).join('');
}

function handleQuickSubjectClick(subjectName) {
  openSwatchPickerSubjectId = null;
  const active = findActiveTimerSlot();
  const now = new Date();
  const currentSlotKey = getSlotKeyFromStartTime(now);
  const realTodayDay = findDayByKey(getTodayDayCountdown()) || appState.days[0];
  if (!realTodayDay) return;

  if (active && active.slot.timerStatus === 'running') {
    if (active.slot.subject === subjectName) {
      handleYptTimerAction('ypt-pause', active.day.dayCountdown, active.slotKey);
      renderQuickTimerView();
      return;
    } else {
      handleYptTimerAction('ypt-pause', active.day.dayCountdown, active.slotKey);
    }
  } else if (
    active &&
    active.slot.timerStatus === 'paused' &&
    active.slot.subject === subjectName
  ) {
    handleYptTimerAction('ypt-resume', active.day.dayCountdown, active.slotKey);
    renderQuickTimerView();
    return;
  }

  // 依當前即時學習日與開始時間嚴格判定時段（鎖定當下即時時刻，絕不跳到其他天）
  const slotKey = currentSlotKey;
  const slot = realTodayDay[slotKey];

  slot.subject = subjectName;
  slot.updatedAt = Date.now();
  if (!slot.startTime || slot.timerStatus === 'idle' || slot.timerStatus === 'ended') {
    slot.startTime = getCurrentTimeHM();
  }

  handleYptTimerAction('ypt-start', realTodayDay.dayCountdown, slotKey);
  renderQuickTimerView();
}

/* ==========================================================================
   第 3 頁子視圖 B：當日行事曆與三時段詳細編輯畫面（點擊 Notion 月曆第一格進入）
   ========================================================================== */

function renderDailyPlanView(optionalDayKey) {
  if (optionalDayKey) {
    calendarEditorDayKey = optionalDayKey;
  }
  const day = getCalendarEditorDay();
  if (!day) return;

  const badgeEl = document.getElementById('dailyDayBadge');
  const headingEl = document.getElementById('dailyDateHeading');
  const phaseBadgeEl = document.getElementById('dailyPhaseBadge');
  const calendarInput = document.getElementById('dailyCalendarInput');
  const selectEl = document.getElementById('dailyDaySelect');

  const isNumeric = typeof day.dayCountdown === 'number';
  if (badgeEl) badgeEl.textContent = isNumeric ? `Day ${day.dayCountdown}` : day.dateDisplay;
  if (headingEl) headingEl.textContent = `${day.dateDisplay}（${day.weekdayDisplay}）`;
  if (phaseBadgeEl) {
    if (isNumeric) {
      if (!isClassicTimerLayout()) {
        phaseBadgeEl.textContent = getTwoStageLabelForDay(day.dayCountdown);
      } else {
        const phaseIdx = getPhaseIndexForDay(day.dayCountdown);
        const p = appState.phases[phaseIdx] || DEFAULT_PHASES[phaseIdx] || { name: '衝刺階段' };
        phaseBadgeEl.textContent = p.name;
      }
    } else {
      phaseBadgeEl.textContent = !isClassicTimerLayout() ? '35天以前 (課前預排)' : '月曆自訂日';
    }
  }
  if (calendarInput && document.activeElement !== calendarInput) {
    calendarInput.value = day.calendar || '';
  }

  const dailyTagPillsEl = document.getElementById('dailyDayTagPills');
  if (dailyTagPillsEl) {
    dailyTagPillsEl.innerHTML = buildDayTagPillsHtml(day.dayTag || '', day.dayCountdown);
  }
  const dupTargetInp = document.getElementById('duplicateTargetDateInput');
  if (dupTargetInp && document.activeElement !== dupTargetInp) {
    dupTargetInp.value = getNextIsoDate(day.isoDate);
  }

  if (selectEl) {
    const extraOpts = appState.extraDays
      ? Object.keys(appState.extraDays).sort().map(iso => {
          const ed = appState.extraDays[iso];
          return `<option value="${ed.dayCountdown}" ${String(ed.dayCountdown) === String(day.dayCountdown) ? 'selected' : ''}>${ed.dateDisplay} (${ed.weekdayDisplay})</option>`;
        }).join('')
      : '';
    const mainOpts = appState.days.map(d => `
      <option value="${d.dayCountdown}" ${String(d.dayCountdown) === String(day.dayCountdown) ? 'selected' : ''}>
        Day ${d.dayCountdown} - ${d.dateDisplay} (${d.weekdayDisplay})
      </option>
    `).join('');
    selectEl.innerHTML = extraOpts + mainOpts;
  }

  renderDailySlotsDetailed(day);
  renderDailyFocusScheduleTable();

  const doneCount = SLOT_KEYS.filter(({ key }) => day[key].completed).length;
  const rate = Math.round((doneCount / 3) * 100);
  const totalMins = getDayTotalEffectiveMinutes(day);

  const doneCountEl = document.getElementById('dailyDoneCount');
  const doneRateEl = document.getElementById('dailyDoneRate');
  const totalTimeEl = document.getElementById('dailyTotalTime');
  const totalRestTimeEl = document.getElementById('dailyTotalRestTime');

  if (doneCountEl) doneCountEl.textContent = `${doneCount} / 3`;
  if (doneRateEl) doneRateEl.textContent = `${rate}%`;
  if (totalTimeEl) totalTimeEl.textContent = formatMinutesToHM(totalMins);
  if (totalRestTimeEl) totalRestTimeEl.textContent = formatMinutesToHM(getDayTotalRestMinutes(day));
}

function renderDailySlotsDetailed(day) {
  const container = document.getElementById('dailySlotsContainer');
  if (!container) return;

  const classicMode = isClassicTimerLayout();
  const subjectOptionsList = getSubjectOptionsList();
  container.innerHTML = SLOT_KEYS.map(({ key, label, timeRange }) => {
    const s = day[key];
    const swatch = getSubjectSwatchKey(s.subject);
    const effMins = getSlotEffectiveMinutes(s);
    const hrs = Math.floor(effMins / 60);
    const mins = effMins % 60;
    const allOpts = s.subject && !subjectOptionsList.includes(s.subject)
      ? [...subjectOptionsList, s.subject]
      : subjectOptionsList;

    const subjectOptionsHtml = allOpts.map(opt => `
      <option value="${escapeHtml(opt)}" ${s.subject === opt ? 'selected' : ''}>${escapeHtml(opt || '— 選擇科目 —')}</option>
    `).join('');

    const timeFieldsHtml = classicMode ? `
        <div class="notion-slot-fields">
          <input
            type="text"
            class="input-hairline mono-tabular daily-time-input"
            data-day="${day.dayCountdown}"
            data-slot="${key}"
            data-field="startTime"
            value="${escapeHtml(s.startTime || '')}"
            placeholder="開始 HH:MM"
            maxlength="5"
            aria-label="${label}開始時間"
          />
          <input
            type="text"
            class="input-hairline mono-tabular daily-time-input"
            data-day="${day.dayCountdown}"
            data-slot="${key}"
            data-field="endTime"
            value="${escapeHtml(s.endTime || '')}"
            placeholder="結束 HH:MM"
            maxlength="5"
            aria-label="${label}結束時間"
          />
          <input
            type="number"
            min="0"
            max="24"
            class="input-hairline mono-tabular daily-dur-input"
            id="modal-dur-hr-${day.dayCountdown}-${key}"
            data-day="${day.dayCountdown}"
            data-slot="${key}"
            data-field="durationHours"
            value="${hrs}"
            aria-label="${label}小時"
          />
          <span class="daily-field-label">時</span>
          <input
            type="number"
            min="0"
            max="59"
            class="input-hairline mono-tabular daily-dur-input"
            id="modal-dur-min-${day.dayCountdown}-${key}"
            data-day="${day.dayCountdown}"
            data-slot="${key}"
            data-field="durationMins"
            value="${mins}"
            aria-label="${label}分鐘"
          />
          <span class="daily-field-label">分</span>
        </div>
    ` : '';

    return `
      <div class="daily-slot-card ${s.completed ? 'completed' : ''}" id="daily-card-${day.dayCountdown}-${key}" data-swatch="${escapeHtml(swatch)}">
        <div class="daily-slot-card-header">
          <div class="daily-slot-card-title">
            <span>${label}時段</span>
            <span class="daily-slot-time-range">${timeRange}</span>
          </div>
          <div class="slot-done-wrap">
            <label class="done-checkbox-label">
              <input
                type="checkbox"
                class="done-checkbox daily-done-checkbox"
                data-day="${day.dayCountdown}"
                data-slot="${key}"
                ${s.completed ? 'checked' : ''}
              />
              <span class="done-text">${s.completed ? '已完成' : '標記完成'}</span>
            </label>
          </div>
        </div>

        <div class="daily-slot-card-body">
          <div class="daily-field-group">
            <label class="daily-field-label">讀書科目</label>
            <select class="subject-select daily-subject-select" data-day="${day.dayCountdown}" data-slot="${key}">
              ${subjectOptionsHtml}
            </select>
          </div>

          <div class="daily-field-group">
            <label class="daily-field-label">範圍 / 任務目標</label>
            <input
              type="text"
              class="task-input daily-task-input"
              data-day="${day.dayCountdown}"
              data-slot="${key}"
              value="${escapeHtml(s.task)}"
              placeholder="例如：Ch14 複習、700 題與計量..."
            />
          </div>
        </div>

        ${timeFieldsHtml}
      </div>
    `;
  }).join('');

  const extraContainer = document.getElementById('dailyExtraTasksContainer');
  if (extraContainer) {
    extraContainer.innerHTML = buildDayExtraTasksHtml(day, getTodayIsoString());
  }
}

function updateDailyPlanLiveClocks(active) {
  const viewedDay = getCalendarEditorDay();
  if (!active || !viewedDay || String(active.day.dayCountdown) !== String(viewedDay.dayCountdown)) return;
  const clockEl = document.getElementById(`daily-clock-${active.day.dayCountdown}-${active.slotKey}`);
  if (clockEl) {
    if (active.slot.timerStatus === 'paused') {
      const focusStr = formatMsToClock(getSlotLiveMs(active.slot));
      const restStr = formatMsToClock(getSlotShortRestLiveMs(active.slot));
      clockEl.textContent = `⏸ 專注 ${focusStr}（☕ 休息 ${restStr}）`;
    } else {
      clockEl.textContent = formatMsToClock(getSlotLiveMs(active.slot));
    }
  }
}

/* ==========================================================================
   第 2 頁：專屬行事曆（月視圖 / 週視圖切換 + 考科色標篩選 + 過期順延至今日）
   ========================================================================== */

function doesSubjectMatchFilter(subjectName, filterSubj) {
  if (!filterSubj) return true;
  if (!subjectName) return false;
  if (subjectName === filterSubj) return true;
  if (filterSubj === '個經' && subjectName === '經濟') return true;
  return false;
}

function renderCalendarSubjectFilterBar() {
  const barEl = document.getElementById('calSubjectFilterBar');
  if (!barEl) return;
  const entities = getSubjectEntities();
  const allBtn = `
    <button
      type="button"
      class="subj-filter-pill ${!currentCalendarSubjectFilter ? 'active' : ''}"
      data-cal-subj=""
    >全部考科</button>
  `;
  const subjBtns = entities.map(entity => {
    const isActive = currentCalendarSubjectFilter === entity.name;
    return `
      <button
        type="button"
        class="subj-filter-pill ${isActive ? 'active' : ''}"
        data-cal-subj="${escapeHtml(entity.name)}"
        data-swatch="${escapeHtml(entity.swatch)}"
      >
        <span class="subj-filter-dot" data-swatch="${escapeHtml(entity.swatch)}"></span>
        <span>${escapeHtml(entity.name)}</span>
      </button>
    `;
  }).join('');
  barEl.innerHTML = allBtn + subjBtns;
}

/**
 * 掃描所有早於今日 (isoDate < todayIso) 但尚未完成、且尚未順延的排程項目
 */
function getOverdueIncompleteItems(filterSubj = '') {
  if (!appState) return [];
  const todayIso = getTodayIsoString();
  const allDays = getAllDaysList()
    .filter(d => d && d.isoDate && d.isoDate < todayIso)
    .sort((a, b) => (a.isoDate < b.isoDate ? -1 : 1));

  const items = [];
  allDays.forEach(day => {
    SLOT_KEYS.forEach(({ key, label }) => {
      const s = day[key];
      if (!s || s.completed || s.rolledOverTo) return;
      if (s.timerStatus === 'running' || s.timerStatus === 'paused') return;
      const hasTaskText = Boolean(s.task && s.task.trim());
      const hasStudySubj = Boolean(s.subject && s.subject !== '上課');
      if (!hasTaskText && !hasStudySubj) return;
      // 若僅有預排科目但無具體任務文字且時長 > 0，代表已讀過，不列入未完成順延
      if (!hasTaskText && getSlotEffectiveMinutes(s) > 0) return;
      if (filterSubj && !doesSubjectMatchFilter(s.subject, filterSubj)) return;

      items.push({
        kind: 'slot',
        dayKey: day.dayCountdown,
        isoDate: day.isoDate,
        dateDisplay: day.dateDisplay,
        slotKey: key,
        slotLabel: label,
        subject: s.subject || '其他',
        task: (s.task && s.task.trim()) ? s.task.trim() : `${s.subject}複習`
      });
    });

    if (Array.isArray(day.extraTasks)) {
      day.extraTasks.forEach(t => {
        if (!t || t.deleted || t.completed) return;
        if (filterSubj && !doesSubjectMatchFilter(t.subject, filterSubj)) return;
        items.push({
          kind: 'extra',
          dayKey: day.dayCountdown,
          isoDate: day.isoDate,
          dateDisplay: day.dateDisplay,
          extraId: t.id,
          slotLabel: '待辦',
          subject: t.subject || '其他',
          task: (t.task && t.task.trim()) ? t.task.trim() : '待辦事項'
        });
      });
    }
  });
  return items;
}

function getOffsetIsoDate(baseIso, offsetDays = 0) {
  const safeBase = (typeof baseIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(baseIso.trim()))
    ? baseIso.trim()
    : getTodayIsoString();
  const [y, m, d] = safeBase.split('-').map(Number);
  const dt = new Date(y, m - 1, d + Number(offsetDays || 0));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function resolveRolloverTargetIso(mode = currentRolloverTargetMode, customIso = currentRolloverCustomIso) {
  const todayIso = getTodayIsoString();
  if (mode === 'tomorrow') return getOffsetIsoDate(todayIso, 1);
  if (mode === 'day-after') return getOffsetIsoDate(todayIso, 2);
  if (mode === 'custom' && typeof customIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(customIso.trim())) {
    return customIso.trim();
  }
  return todayIso;
}

function getRolloverTargetShortLabel(mode = currentRolloverTargetMode, customIso = currentRolloverCustomIso) {
  if (mode === 'tomorrow') return '明天';
  if (mode === 'day-after') return '後天';
  if (mode === 'custom' && typeof customIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(customIso.trim())) {
    const parts = customIso.trim().split('-').map(Number);
    return `${parts[1]}月${parts[2]}日`;
  }
  return '今日';
}

function renderOverdueRolloverBanner() {
  const bannerEl = document.getElementById('calOverdueRolloverBanner');
  if (!bannerEl) return;
  const overdueItems = getOverdueIncompleteItems(currentCalendarSubjectFilter);
  if (overdueItems.length === 0) {
    bannerEl.classList.add('hidden');
    bannerEl.innerHTML = '';
    return;
  }

  bannerEl.classList.remove('hidden');
  const todayIso = getTodayIsoString();
  if (!currentRolloverCustomIso) {
    currentRolloverCustomIso = getOffsetIsoDate(todayIso, 3);
  }
  const targetLabel = getRolloverTargetShortLabel(currentRolloverTargetMode, currentRolloverCustomIso);
  const previewItems = overdueItems.slice(-6).reverse();
  const chipsHtml = previewItems.map(item => {
    const swatch = getSubjectSwatchKey(item.subject);
    const btnAttrs = item.kind === 'slot'
      ? `data-rollover-day="${escapeHtml(item.dayKey)}" data-rollover-slot="${escapeHtml(item.slotKey)}"`
      : `data-rollover-day="${escapeHtml(item.dayKey)}" data-rollover-extra-id="${escapeHtml(item.extraId)}"`;
    return `
      <div class="rollover-item-chip" data-swatch="${escapeHtml(swatch)}">
        <span>${escapeHtml(item.dateDisplay)} ${escapeHtml(item.slotLabel)} · <strong>${escapeHtml(item.subject)}</strong> ${escapeHtml(item.task)}</span>
        <button type="button" class="rollover-action-btn" ${btnAttrs}>順延至${escapeHtml(targetLabel)}</button>
      </div>
    `;
  }).join('');

  bannerEl.innerHTML = `
    <div class="rollover-banner-head">
      <span>貼心進度提醒：偵測到 <strong>${overdueItems.length}</strong> 項過期未完成排程（若目標日時段已滿將自動放入額外待辦，絕不覆蓋既有排程）</span>
      <div class="rollover-target-bar" role="group" aria-label="選擇順延目標日期">
        <button type="button" class="rollover-target-pill ${currentRolloverTargetMode === 'today' ? 'active' : ''}" data-rollover-mode="today">今日</button>
        <button type="button" class="rollover-target-pill ${currentRolloverTargetMode === 'tomorrow' ? 'active' : ''}" data-rollover-mode="tomorrow">明天</button>
        <button type="button" class="rollover-target-pill ${currentRolloverTargetMode === 'day-after' ? 'active' : ''}" data-rollover-mode="day-after">後天</button>
        <button type="button" class="rollover-target-pill ${currentRolloverTargetMode === 'custom' ? 'active' : ''}" data-rollover-mode="custom">自訂日期</button>
        <input type="date" id="rolloverCustomDateInput" class="input-hairline mono-tabular rollover-custom-date-inp ${currentRolloverTargetMode === 'custom' ? '' : 'hidden'}" value="${escapeHtml(currentRolloverCustomIso)}" aria-label="自訂順延日期" />
        <button type="button" id="calRolloverAllBtn" class="quiet-outline-btn" data-rollover-all="1">全部順延至${escapeHtml(targetLabel)} (${overdueItems.length})</button>
      </div>
    </div>
    <div class="rollover-items-list">${chipsHtml}</div>
  `;
}

/**
 * 安全將過期未完成之時段或額外任務順延至指定日期（今日／明天／後天／自訂日期）：
 * - 若目標日對應時段完全空白，放入目標日對應時段；否則尋找目標日其他空時段，若皆有排程則放入 targetDay.extraTasks
 * - 原過期時段保留曾計時過的歷史秒數與科目，清空未完成任務文字並標記 rolledOverTo 防止重複出現
 */
function rolloverTaskToTargetDate(sourceDayKey, targetDateOrKey, slotKey = '', extraTaskId = '', silentToast = false) {
  const sourceDay = findDayByKey(sourceDayKey);
  const targetDay = findDayByKey(targetDateOrKey);
  if (!sourceDay || !targetDay || sourceDay.isoDate === targetDay.isoDate) {
    if (!silentToast && sourceDay && targetDay && sourceDay.isoDate === targetDay.isoDate) {
      showToast('目標日期與原排程日期相同，請選擇其他日期');
    }
    return false;
  }

  const nowTs = Date.now();
  let subj = '其他';
  let taskText = '';
  let preferredSlot = slotKey || '';

  if (extraTaskId && Array.isArray(sourceDay.extraTasks)) {
    const targetExtra = sourceDay.extraTasks.find(t => t && t.id === extraTaskId && !t.deleted);
    if (!targetExtra) return false;
    subj = targetExtra.subject || '其他';
    taskText = (targetExtra.task && targetExtra.task.trim()) ? targetExtra.task.trim() : `${subj}待辦`;
    targetExtra.deleted = true;
    targetExtra.updatedAt = nowTs;
  } else if (slotKey && sourceDay[slotKey]) {
    const srcSlot = sourceDay[slotKey];
    subj = srcSlot.subject || '其他';
    taskText = (srcSlot.task && srcSlot.task.trim()) ? srcSlot.task.trim() : `${subj}複習`;
    const hadHistoryTime = getSlotEffectiveMinutes(srcSlot) > 0 || (srcSlot.accumulatedMs || 0) > 0;
    srcSlot.task = '';
    if (!hadHistoryTime) {
      srcSlot.subject = '';
    }
    srcSlot.rolledOverTo = targetDay.isoDate;
    srcSlot.updatedAt = nowTs;
  } else {
    return false;
  }

  // 檢查目標日對應時段或空時段是否完全空白（不覆蓋目標日已有科目或任務的時段）
  const isSlotCompletelyEmpty = (s) => Boolean(s && !s.subject && !s.task && !s.completed && getSlotEffectiveMinutes(s) === 0 && s.timerStatus === 'idle');
  let placedSlotKey = '';

  if (preferredSlot && targetDay[preferredSlot] && isSlotCompletelyEmpty(targetDay[preferredSlot])) {
    placedSlotKey = preferredSlot;
  } else {
    for (const { key } of SLOT_KEYS) {
      if (isSlotCompletelyEmpty(targetDay[key])) {
        placedSlotKey = key;
        break;
      }
    }
  }

  if (placedSlotKey) {
    targetDay[placedSlotKey].subject = subj;
    targetDay[placedSlotKey].task = taskText;
    targetDay[placedSlotKey].completed = false;
    targetDay[placedSlotKey].rolledOverTo = '';
    targetDay[placedSlotKey].updatedAt = nowTs;
  } else {
    if (!Array.isArray(targetDay.extraTasks)) targetDay.extraTasks = [];
    targetDay.extraTasks.push({
      id: `et_roll_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
      subject: subj,
      task: taskText,
      completed: false,
      fromDate: sourceDay.dateDisplay,
      fromSlot: preferredSlot ? getSlotLabel(preferredSlot) : '待辦',
      updatedAt: nowTs,
      deleted: false
    });
  }

  appState.updatedAt = nowTs;
  saveState();

  if (!silentToast) {
    renderHomeView();
    renderMainScheduleTable();
    if (isClassicTimerLayout()) {
      renderQuickTimerView();
      renderAllStatistics();
    }
    const dayPrefix = targetDay.isoDate === getTodayIsoString() ? '今日' : targetDay.dateDisplay;
    const destDesc = placedSlotKey ? `${dayPrefix}${getSlotLabel(placedSlotKey)}時段` : `${dayPrefix}額外待辦清單`;
    showToast(`已將「${subj}：${taskText}」自 ${sourceDay.dateDisplay} 順延至${destDesc}`);
  }
  return true;
}

function rolloverTaskToToday(sourceDayKey, slotKey = '', extraTaskId = '', silentToast = false) {
  const todayTarget = findDayByKey(getTodayDayCountdown()) || findDayByKey(getTodayIsoString());
  if (!todayTarget) return false;
  return rolloverTaskToTargetDate(sourceDayKey, todayTarget.isoDate, slotKey, extraTaskId, silentToast);
}

function rolloverAllOverdueToTargetDate(targetIso = resolveRolloverTargetIso()) {
  const list = getOverdueIncompleteItems(currentCalendarSubjectFilter);
  if (list.length === 0) return 0;
  let count = 0;
  list.forEach(item => {
    const ok = item.kind === 'slot'
      ? rolloverTaskToTargetDate(item.dayKey, targetIso, item.slotKey, '', true)
      : rolloverTaskToTargetDate(item.dayKey, targetIso, '', item.extraId, true);
    if (ok) count += 1;
  });
  if (count > 0) {
    renderHomeView();
    renderMainScheduleTable();
    if (isClassicTimerLayout()) {
      renderQuickTimerView();
      renderAllStatistics();
    }
    const targetDay = findDayByKey(targetIso);
    const destLabel = targetIso === getTodayIsoString() ? '今日' : (targetDay ? targetDay.dateDisplay : targetIso);
    showToast(`已將 ${count} 項過期未完成排程安全順延至 ${destLabel}！`);
  }
  return count;
}

function rolloverAllOverdueToToday() {
  return rolloverAllOverdueToTargetDate(getTodayIsoString());
}

function setCalendarViewMode(mode) {
  currentCalendarViewMode = mode === 'week' ? 'week' : 'month';
  const monthBtn = document.getElementById('calViewMonthBtn');
  const weekBtn = document.getElementById('calViewWeekBtn');
  const monthViewEl = document.getElementById('calendarMonthGridView');
  const weekViewEl = document.getElementById('calendarWeekView');
  const monthStepper = document.getElementById('calMonthStepperWrap');
  const weekStepper = document.getElementById('calWeekStepperWrap');

  if (monthBtn) monthBtn.classList.toggle('active', currentCalendarViewMode === 'month');
  if (weekBtn) weekBtn.classList.toggle('active', currentCalendarViewMode === 'week');
  if (monthViewEl) monthViewEl.classList.toggle('hidden', currentCalendarViewMode !== 'month');
  if (weekViewEl) weekViewEl.classList.toggle('hidden', currentCalendarViewMode !== 'week');
  if (monthStepper) monthStepper.classList.toggle('hidden', currentCalendarViewMode !== 'month');
  if (weekStepper) weekStepper.classList.toggle('hidden', currentCalendarViewMode !== 'week');

  if (currentCalendarViewMode === 'week') {
    renderCalendarWeekView();
  } else {
    renderPureCalendarTable();
  }
}

/**
 * 渲染專屬行事曆頂部「本週考科配比色條」（依本週各考科已安排任務數呈現佔比）
 */
function renderCalendarWeeklyRatioBar() {
  const trackEl = document.getElementById('calWeeklyRatioTrack');
  const legendEl = document.getElementById('calWeeklyRatioLegend');
  const totalLabelEl = document.getElementById('calRatioTotalLabel');
  const titleEl = document.getElementById('calRatioTitle');
  if (!trackEl || !legendEl || !appState) return;

  const baseMonday = currentCalendarWeekStartIso || getMondayIsoForDate(getEffectiveStudyDate());
  const weekDays = getWeekDaysFromMondayIso(baseMonday);
  const firstDay = weekDays[0] && weekDays[0].dayObj;
  const lastDay = weekDays[6] && weekDays[6].dayObj;
  if (titleEl && firstDay && lastDay) {
    titleEl.textContent = `本週考科排程配比（${firstDay.dateDisplay} ~ ${lastDay.dateDisplay}）`;
  }

  const entities = getSubjectEntities();
  const counts = {};
  entities.forEach(e => { counts[e.name] = 0; });
  let totalScheduled = 0;

  weekDays.forEach(({ dayObj }) => {
    if (!dayObj) return;
    SLOT_KEYS.forEach(({ key }) => {
      const s = dayObj[key];
      if (!s || (!s.subject && !(s.task && s.task.trim()))) return;
      const matched = entities.find(e => e.name === s.subject || (e.id === 'subj_micro' && s.subject === '經濟'));
      const targetName = matched ? matched.name : (entities[entities.length - 1] ? entities[entities.length - 1].name : '其他');
      counts[targetName] = (counts[targetName] || 0) + 1;
      totalScheduled += 1;
    });
    if (Array.isArray(dayObj.extraTasks)) {
      dayObj.extraTasks.forEach(t => {
        if (!t || t.deleted) return;
        const matched = entities.find(e => e.name === t.subject || (e.id === 'subj_micro' && t.subject === '經濟'));
        const targetName = matched ? matched.name : (entities[entities.length - 1] ? entities[entities.length - 1].name : '其他');
        counts[targetName] = (counts[targetName] || 0) + 1;
        totalScheduled += 1;
      });
    }
  });

  if (totalLabelEl) {
    totalLabelEl.textContent = `本週共 ${totalScheduled} 項排程`;
  }

  if (totalScheduled === 0) {
    trackEl.innerHTML = `<div class="cal-ratio-empty">本週尚未安排讀書任務</div>`;
    legendEl.innerHTML = entities.map(e => `
      <span class="cal-ratio-legend-item">
        <span class="subj-filter-dot" data-swatch="${escapeHtml(e.swatch)}"></span>
        <span>${escapeHtml(e.name)} 0%</span>
      </span>
    `).join('');
    return;
  }

  const activeEntities = entities.filter(e => (counts[e.name] || 0) > 0);
  trackEl.innerHTML = activeEntities.map(e => {
    const cnt = counts[e.name] || 0;
    const pct = Math.round((cnt / totalScheduled) * 100);
    return `
      <div
        class="cal-ratio-segment"
        data-swatch="${escapeHtml(e.swatch)}"
        style="flex: ${cnt} 1 0%;"
        title="${escapeHtml(e.name)}：${cnt} 項 (${pct}%)"
      ></div>
    `;
  }).join('');

  legendEl.innerHTML = entities.map(e => {
    const cnt = counts[e.name] || 0;
    const pct = totalScheduled > 0 ? Math.round((cnt / totalScheduled) * 100) : 0;
    return `
      <span class="cal-ratio-legend-item ${cnt === 0 ? 'is-zero' : ''}">
        <span class="subj-filter-dot" data-swatch="${escapeHtml(e.swatch)}"></span>
        <span>${escapeHtml(e.name)}</span>
        <strong class="mono-tabular">${cnt}項 (${pct}%)</strong>
      </span>
    `;
  }).join('');
}

function renderPureCalendarTable() {
  renderCalendarSubjectFilterBar();
  renderCalendarWeeklyRatioBar();
  renderOverdueRolloverBanner();

  const gridEl = document.getElementById('notionCalendarGrid');
  if (!gridEl) return;

  // 更新月份切換按鈕狀態
  const monthTabs = document.querySelectorAll('#calMonthTabs .month-tab');
  monthTabs.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.month === currentCalendarMonth);
  });

  const [yrStr, moStr] = currentCalendarMonth.split('-');
  const year = parseInt(yrStr, 10) || 2026;
  const month = parseInt(moStr, 10) || 11; // 1..12

  // 計算該月第一天與最後一天（以週一為每週第一欄：週一=0 ... 週日=6）
  const firstDate = new Date(year, month - 1, 1);
  const lastDate = new Date(year, month, 0);
  const daysInMonth = lastDate.getDate();

  const firstWeekdayMon0 = (firstDate.getDay() + 6) % 7; // Sun(0)->6, Mon(1)->0
  const totalCells = Math.ceil((firstWeekdayMon0 + daysInMonth) / 7) * 7;
  const startCellDate = new Date(year, month - 1, 1 - firstWeekdayMon0);

  const todayIso = getTodayIsoString();
  const classicMode = isClassicTimerLayout();
  const q = (currentSearchQuery || '').trim().toLowerCase();

  const cellsHtml = [];
  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(startCellDate.getFullYear(), startCellDate.getMonth(), startCellDate.getDate() + i);
    const cY = cellDate.getFullYear();
    const cM = cellDate.getMonth() + 1;
    const cD = cellDate.getDate();
    const isoDate = `${cY}-${String(cM).padStart(2, '0')}-${String(cD).padStart(2, '0')}`;
    const isOutsideMonth = cM !== month;
    const isToday = isoDate === todayIso;

    const dayObj = findDayByKey(isoDate);
    const dayKey = dayObj ? dayObj.dayCountdown : isoDate;
    const isNumericCountdown = dayObj && typeof dayObj.dayCountdown === 'number';
    const totalMins = dayObj ? getDayTotalEffectiveMinutes(dayObj) : 0;
    const activeExtras = (dayObj && Array.isArray(dayObj.extraTasks)) ? dayObj.extraTasks.filter(t => t && !t.deleted) : [];

    // 關鍵字搜尋與考科篩選高光過濾
    let matchesFilter = true;
    if (q && dayObj) {
      const extraHay = activeExtras.map(t => `${t.subject} ${t.task}`).join(' ');
      const hay = [
        dayObj.dateDisplay,
        dayObj.dayTag || '',
        dayObj.calendar || '',
        dayObj.morning.subject, dayObj.morning.task,
        dayObj.afternoon.subject, dayObj.afternoon.task,
        dayObj.evening.subject, dayObj.evening.task,
        extraHay
      ].join(' ').toLowerCase();
      matchesFilter = hay.includes(q);
    }
    if (matchesFilter && currentCalendarSubjectFilter && dayObj) {
      const hasSubjInSlots = SLOT_KEYS.some(({ key }) => doesSubjectMatchFilter(dayObj[key].subject, currentCalendarSubjectFilter));
      const hasSubjInExtra = activeExtras.some(t => doesSubjectMatchFilter(t.subject, currentCalendarSubjectFilter));
      matchesFilter = hasSubjInSlots || hasSubjInExtra;
    }

    const dateLabel = cD === 1 ? `${cM}月1日` : String(cD);

    const slotRowsHtml = [
      { key: 'morning', shortLabel: '早' },
      { key: 'afternoon', shortLabel: '午' },
      { key: 'evening', shortLabel: '晚' }
    ].map(({ key, shortLabel }) => {
      const s = dayObj ? dayObj[key] : { subject: '', task: '', completed: false };
      const tagText = s.subject ? s.subject : shortLabel;
      const swatch = getSubjectSwatchKey(s.subject);
      return `
        <div class="cal-cell-slot-row">
          <span
            class="cal-slot-tag ${s.subject ? 'has-subj' : ''}"
            data-swatch="${escapeHtml(swatch)}"
            data-cycle-subj-day="${dayKey}"
            data-cycle-subj-slot="${key}"
            title="點擊切換科目（${shortLabel}）"
          >${escapeHtml(tagText)}</span>
          <input
            type="text"
            class="cal-slot-input"
            data-day="${dayKey}"
            data-slot="${key}"
            value="${escapeHtml(s.task || '')}"
            placeholder="${shortLabel}：輸入工作..."
          />
          ${s.completed ? '<span class="cal-slot-done-dot" title="已完成">✓</span>' : ''}
        </div>
      `;
    }).join('');

    const extraRowsHtml = activeExtras.slice(0, 2).map(t => {
      const swatch = getSubjectSwatchKey(t.subject);
      return `
        <div class="cal-cell-slot-row">
          <span class="cal-slot-tag has-subj" data-swatch="${escapeHtml(swatch)}" data-open-day-editor="${dayKey}">${escapeHtml(t.subject || '待辦')}</span>
          <input
            type="text"
            class="cal-slot-input extra-task-input"
            data-day="${dayKey}"
            data-extra-task-id="${escapeHtml(t.id)}"
            value="${escapeHtml(t.task || '')}"
            placeholder="額外待辦..."
          />
          ${t.completed ? '<span class="cal-slot-done-dot" title="已完成">✓</span>' : ''}
        </div>
      `;
    }).join('');

    const statusBadgeHtml = dayObj && dayObj.dayTag
      ? `<span class="cal-status-badge" data-tone="${escapeHtml(getDayStatusTone(dayObj.dayTag))}" title="行程狀態：${escapeHtml(dayObj.dayTag)}">${escapeHtml(dayObj.dayTag)}</span>`
      : '';
    const memoBannerHtml = dayObj && dayObj.calendar
      ? `<div class="cal-memo-banner" data-open-day-editor="${dayKey}" title="${escapeHtml(dayObj.calendar)}">${escapeHtml(dayObj.calendar)}</div>`
      : '';

    const isSelected = String(dayKey) === String(calendarEditorDayKey);

    cellsHtml.push(`
      <div
        class="notion-cal-cell ${isOutsideMonth ? 'outside-month' : ''} ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected-day' : ''}"
        style="${!matchesFilter ? 'opacity: 0.22;' : ''}"
        data-cal-cell-day="${dayKey}"
      >
        <div class="cal-cell-date-row" data-open-day-editor="${dayKey}" title="點擊開啟 ${cM}月${cD}日 快捷編輯頁面">
          <div class="cal-date-left-meta">
            ${isNumericCountdown ? `<span class="cal-countdown-mini mono-tabular">D-${dayObj.dayCountdown}</span>` : ''}
            ${statusBadgeHtml}
            ${activeExtras.length > 0 ? `<span class="cal-countdown-mini mono-tabular">+${activeExtras.length}待辦</span>` : ''}
            ${classicMode && totalMins > 0 ? `<span class="cal-countdown-mini mono-tabular">${formatMinutesToHM(totalMins)}</span>` : ''}
          </div>
          <span class="cal-date-num ${isToday ? 'today-circle' : ''}">${dateLabel}</span>
        </div>

        ${memoBannerHtml}
        ${slotRowsHtml}
        ${extraRowsHtml}
      </div>
    `);
  }

  gridEl.innerHTML = cellsHtml.join('');
}

/**
 * 渲染專屬行事曆「週視圖 (Week View)」：展開單週 7 天每日排程細節、狀態標籤與快速複製
 */
function renderCalendarWeekView() {
  renderCalendarSubjectFilterBar();
  renderCalendarWeeklyRatioBar();
  renderOverdueRolloverBanner();
  const weekGridEl = document.getElementById('calendarWeekGrid');
  const rangeLabelEl = document.getElementById('calWeekRangeLabel');
  if (!weekGridEl || !appState) return;

  if (!currentCalendarWeekStartIso) {
    currentCalendarWeekStartIso = getMondayIsoForDate(getEffectiveStudyDate());
  }
  const weekDays = getWeekDaysFromMondayIso(currentCalendarWeekStartIso);
  const firstDay = weekDays[0] && weekDays[0].dayObj;
  const lastDay = weekDays[6] && weekDays[6].dayObj;
  if (rangeLabelEl && firstDay && lastDay) {
    rangeLabelEl.textContent = `${firstDay.dateDisplay} ~ ${lastDay.dateDisplay}`;
  }

  const todayIso = getTodayIsoString();
  const classicMode = isClassicTimerLayout();
  const q = (currentSearchQuery || '').trim().toLowerCase();

  weekGridEl.innerHTML = weekDays.map(({ isoDate, dayObj }) => {
    if (!dayObj) return '';
    const dayKey = dayObj.dayCountdown;
    const isToday = isoDate === todayIso;
    const isPastDay = isoDate < todayIso;
    const isNumeric = typeof dayObj.dayCountdown === 'number';
    const totalMins = getDayTotalEffectiveMinutes(dayObj);
    const activeExtras = Array.isArray(dayObj.extraTasks) ? dayObj.extraTasks.filter(t => t && !t.deleted) : [];

    const slotRows = SLOT_KEYS.map(({ key, label }) => {
      const s = dayObj[key];
      if (currentCalendarSubjectFilter && !doesSubjectMatchFilter(s.subject, currentCalendarSubjectFilter)) {
        return '';
      }
      if (q) {
        const hay = `${dayObj.dateDisplay} ${dayObj.dayTag || ''} ${dayObj.calendar || ''} ${s.subject || ''} ${s.task || ''}`.toLowerCase();
        if (!hay.includes(q)) return '';
      }
      const swatch = getSubjectSwatchKey(s.subject);
      const canRollover = isPastDay && !s.completed && !s.rolledOverTo && Boolean((s.task && s.task.trim()) || (s.subject && s.subject !== '上課'));
      const effMins = getSlotEffectiveMinutes(s);

      return `
        <div class="week-slot-row ${s.completed ? 'is-completed' : ''}" data-swatch="${escapeHtml(swatch)}">
          <input
            type="checkbox"
            class="done-checkbox week-slot-checkbox"
            data-day="${dayKey}"
            data-slot="${key}"
            ${s.completed ? 'checked' : ''}
          />
          <span
            class="cal-slot-tag ${s.subject ? 'has-subj' : ''}"
            data-swatch="${escapeHtml(swatch)}"
            data-cycle-subj-day="${dayKey}"
            data-cycle-subj-slot="${key}"
            title="點擊切換科目"
          >${escapeHtml(s.subject || label)}</span>
          <input
            type="text"
            class="week-slot-task-inp cal-slot-input"
            data-day="${dayKey}"
            data-slot="${key}"
            value="${escapeHtml(s.task || '')}"
            placeholder="輸入${label}排程任務..."
          />
          ${classicMode && effMins > 0 ? `<span class="stat-sub-val mono-tabular">${formatMinutesToHM(effMins)}</span>` : ''}
          ${canRollover ? `<button type="button" class="rollover-action-btn" data-rollover-day="${dayKey}" data-rollover-slot="${key}">順延至今日</button>` : ''}
        </div>
      `;
    }).join('');

    const extraRows = activeExtras.map(t => {
      if (currentCalendarSubjectFilter && !doesSubjectMatchFilter(t.subject, currentCalendarSubjectFilter)) {
        return '';
      }
      const swatch = getSubjectSwatchKey(t.subject);
      const canRollover = isPastDay && !t.completed;
      return `
        <div class="week-slot-row ${t.completed ? 'is-completed' : ''}" data-swatch="${escapeHtml(swatch)}">
          <input
            type="checkbox"
            class="done-checkbox extra-task-checkbox"
            data-day="${dayKey}"
            data-extra-task-id="${escapeHtml(t.id)}"
            ${t.completed ? 'checked' : ''}
          />
          <span class="cal-slot-tag has-subj" data-swatch="${escapeHtml(swatch)}">${escapeHtml(t.subject || '待辦')}</span>
          <input
            type="text"
            class="week-slot-task-inp extra-task-input"
            data-day="${dayKey}"
            data-extra-task-id="${escapeHtml(t.id)}"
            value="${escapeHtml(t.task || '')}"
            placeholder="額外待辦..."
          />
          ${canRollover ? `<button type="button" class="rollover-action-btn" data-rollover-day="${dayKey}" data-rollover-extra-id="${escapeHtml(t.id)}">順延至今日</button>` : ''}
        </div>
      `;
    }).join('');

    const tagSelectOpts = DAY_STATUS_PRESETS.map(p => `
      <option value="${escapeHtml(p.key)}" ${(dayObj.dayTag || '') === p.key ? 'selected' : ''}>${escapeHtml(p.label)}</option>
    `).join('');

    return `
      <div class="week-day-card ${isToday ? 'is-today' : ''}" data-week-day="${dayKey}">
        <div class="week-day-head">
          <div class="week-day-title-group">
            <span>${dayObj.dateDisplay} ${dayObj.weekdayDisplay}</span>
            ${isNumeric ? `<span class="day-tag mono-tabular">D-${dayObj.dayCountdown}</span>` : ''}
            ${isToday ? `<span class="phase-tag">今日</span>` : ''}
            ${dayObj.dayTag ? `<span class="cal-status-badge" data-tone="${escapeHtml(getDayStatusTone(dayObj.dayTag))}">${escapeHtml(dayObj.dayTag)}</span>` : ''}
          </div>
          <div class="rail-day-meta">
            <select class="select-hairline week-day-tag-select" data-day-tag-select="${dayKey}" aria-label="設定${dayObj.dateDisplay}狀態標籤">
              ${tagSelectOpts}
            </select>
            ${classicMode && totalMins > 0 ? `<span class="stat-sub-val mono-tabular">${formatMinutesToHM(totalMins)}</span>` : ''}
            <button type="button" class="quiet-text-btn" data-dup-next-day="${dayKey}" title="複製此日排程至隔天">複製隔天</button>
            <button type="button" class="quiet-text-btn" data-open-day-editor="${dayKey}">詳細</button>
          </div>
        </div>
        <input
          type="text"
          class="input-hairline week-memo-input"
          data-week-memo-day="${dayKey}"
          value="${escapeHtml(dayObj.calendar || '')}"
          placeholder="當日備忘或模考提醒..."
        />
        <div class="week-day-slots">
          ${slotRows || '<div class="settings-note">無符合篩選條件的時段</div>'}
          ${extraRows}
        </div>
      </div>
    `;
  }).join('');
}

/* ==========================================================================
   第 3 頁：備忘錄與目標（35天雙階段目標 + Notion 快捷跳轉 + 精簡備忘錄牆）
   ========================================================================== */

function getLinkedDayShortLabel(dayKey) {
  if (!dayKey) return '';
  const day = findDayByKey(dayKey);
  if (!day) return String(dayKey);
  return typeof day.dayCountdown === 'number'
    ? `D${day.dayCountdown} · ${day.dateDisplay}`
    : day.dateDisplay;
}

function populateLinkedDaySelectOptions(selectEl, selectedVal = '') {
  if (!selectEl || !appState) return;
  const allDays = getAllDaysList();
  const optionsHtml = [`<option value="">不關聯特定日期</option>`];
  allDays.forEach(d => {
    const val = String(d.dayCountdown);
    const labelPrefix = typeof d.dayCountdown === 'number' ? `Day ${d.dayCountdown} · ` : '';
    const memoHint = d.calendar && d.calendar.trim() ? `（${d.calendar.trim().slice(0, 14)}）` : '';
    optionsHtml.push(
      `<option value="${escapeHtml(val)}" ${String(selectedVal) === val ? 'selected' : ''}>${escapeHtml(labelPrefix + d.dateDisplay + memoHint)}</option>`
    );
  });
  selectEl.innerHTML = optionsHtml.join('');
}

function renderMemoGoalsView() {
  if (typeof document === 'undefined' || !appState) return;
  renderEditableMetadataDom();
  renderNotionQuickLinksBar();
  renderMemoCalendarDeadlinesStrip();
  renderMilestonesSection();
  renderStudyNotesSection();
}

function renderNotionQuickLinksBar() {
  const barEl = document.getElementById('notionQuickLinksBar');
  const editBarEl = document.getElementById('notionLinkEditorBar');
  const labelEl = document.getElementById('notionLinkTargetLabel');
  const urlInpEl = document.getElementById('notionLinkUrlInput');
  if (!barEl || !appState) return;

  const hubSafeUrl = resolveSafeNotionUrl(appState.notionHubUrl || '');
  const hubHtml = hubSafeUrl
    ? `
      <span class="notion-pill-group">
        <a href="${escapeHtml(hubSafeUrl)}" target="_blank" rel="noopener noreferrer" class="notion-link-pill is-linked">
          <span>↗ Notion 讀書總部</span>
        </a>
        <button type="button" class="notion-link-edit-btn" data-edit-notion-target="hub" title="編輯讀書總部 Notion 網址" aria-label="編輯讀書總部 Notion 網址">✎</button>
      </span>
    `
    : `<button type="button" class="notion-link-pill is-unset" data-edit-notion-target="hub">+ 綁定總部 Notion</button>`;

  const entities = getSubjectEntities();
  const subjHtml = entities.map(entity => {
    const safeUrl = resolveSafeNotionUrl(entity.notionUrl || '');
    if (safeUrl) {
      return `
        <span class="notion-pill-group" data-swatch="${escapeHtml(entity.swatch)}">
          <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="notion-link-pill is-linked" data-swatch="${escapeHtml(entity.swatch)}">
            <span class="subj-filter-dot" data-swatch="${escapeHtml(entity.swatch)}"></span>
            <span>↗ ${escapeHtml(entity.name)}</span>
          </a>
          <button type="button" class="notion-link-edit-btn" data-edit-notion-target="${escapeHtml(entity.id)}" title="編輯${escapeHtml(entity.name)} Notion 連結" aria-label="編輯${escapeHtml(entity.name)} Notion 連結">✎</button>
        </span>
      `;
    }
    return `
      <button type="button" class="notion-link-pill is-unset" data-edit-notion-target="${escapeHtml(entity.id)}" data-swatch="${escapeHtml(entity.swatch)}">
        <span class="subj-filter-dot" data-swatch="${escapeHtml(entity.swatch)}"></span>
        <span>+ ${escapeHtml(entity.name)}</span>
      </button>
    `;
  }).join('');

  barEl.innerHTML = hubHtml + subjHtml;

  if (editBarEl) {
    if (!editingNotionLinkTarget) {
      editBarEl.classList.add('hidden');
    } else {
      editBarEl.classList.remove('hidden');
      if (editingNotionLinkTarget === 'hub') {
        if (labelEl) labelEl.textContent = 'Notion 讀書總部';
        if (urlInpEl && document.activeElement !== urlInpEl) urlInpEl.value = appState.notionHubUrl || '';
      } else {
        const targetSubj = entities.find(s => s.id === editingNotionLinkTarget);
        if (labelEl) labelEl.textContent = targetSubj ? `${targetSubj.name} 專屬 Notion` : 'Notion 連結';
        if (urlInpEl && document.activeElement !== urlInpEl) urlInpEl.value = (targetSubj && targetSubj.notionUrl) || '';
      }
    }
  }
}

function renderMemoCalendarDeadlinesStrip() {
  const stripEl = document.getElementById('memoCalendarDeadlinesStrip');
  if (!stripEl || !appState) return;

  const flaggedDays = getAllDaysList()
    .filter(d => (d.calendar && d.calendar.trim()) || (d.dayTag && d.dayTag.trim()))
    .sort((a, b) => String(a.isoDate).localeCompare(String(b.isoDate)));

  if (flaggedDays.length === 0) {
    stripEl.innerHTML = `<span class="settings-note">行事曆尚無死線備忘，可點選</span><button type="button" class="quiet-text-btn" data-jump-calendar-tab="true">前往行事曆標記 ↗</button>`;
    return;
  }

  const chipsHtml = flaggedDays.map(d => {
    const dayKey = String(d.dayCountdown);
    const tagPrefix = d.dayTag ? `[${d.dayTag}] ` : '';
    const memoText = d.calendar && d.calendar.trim() ? d.calendar.trim() : d.dayTag;
    const dayNumText = typeof d.dayCountdown === 'number' ? `D${d.dayCountdown} · ` : '';
    return `
      <button type="button" class="deadline-jump-chip" data-jump-cal-day="${escapeHtml(dayKey)}" title="點擊開啟 ${escapeHtml(d.dateDisplay)} Notion 詳細頁面">
        <span class="deadline-chip-date mono-tabular">${escapeHtml(dayNumText + d.dateDisplay)}</span>
        <span class="deadline-chip-text">${escapeHtml(tagPrefix + memoText)}</span>
      </button>
    `;
  }).join('');

  stripEl.innerHTML = chipsHtml + `<button type="button" class="quiet-text-btn" data-jump-calendar-tab="true">行事曆總覽 →</button>`;
}

function renderMilestonesSection() {
  const stageBarEl = document.getElementById('milestoneStageFilterBar');
  const filterBarEl = document.getElementById('milestoneSubjectFilterBar');
  const subjSelectEl = document.getElementById('milestoneSubjectSelect');
  const phaseSelectEl = document.getElementById('milestonePhaseSelect');
  const summaryEl = document.getElementById('milestoneOverallSummary');
  const gridEl = document.getElementById('milestonesGrid');
  if (!gridEl || !appState) return;

  if (stageBarEl) {
    stageBarEl.querySelectorAll('[data-ms-stage]').forEach(btn => {
      btn.classList.toggle('active', (btn.dataset.msStage || '') === currentMilestoneStageFilter);
    });
  }

  const entities = getSubjectEntities();
  if (subjSelectEl) {
    const prev = subjSelectEl.value;
    subjSelectEl.innerHTML = entities.map(s => `
      <option value="${escapeHtml(s.name)}" ${prev === s.name ? 'selected' : ''}>${escapeHtml(s.name)}</option>
    `).join('');
  }
  if (phaseSelectEl) {
    const prevP = normalizeMilestoneStageId(phaseSelectEl.value || 'pre35');
    phaseSelectEl.innerHTML = MILESTONE_STAGES.map(st => `
      <option value="${st.id}" ${prevP === st.id ? 'selected' : ''}>${escapeHtml(st.name)} (${escapeHtml(st.rangeLabel)} ${escapeHtml(st.subtitle)})</option>
    `).join('');
  }

  if (filterBarEl) {
    const allPill = `<button type="button" class="subj-filter-pill ${!currentMilestoneSubjectFilter ? 'active' : ''}" data-ms-subj="">全部考科</button>`;
    const subjPills = entities.map(e => `
      <button type="button" class="subj-filter-pill ${currentMilestoneSubjectFilter === e.name ? 'active' : ''}" data-ms-subj="${escapeHtml(e.name)}" data-swatch="${escapeHtml(e.swatch)}">
        <span class="subj-filter-dot" data-swatch="${escapeHtml(e.swatch)}"></span>
        <span>${escapeHtml(e.name)}</span>
      </button>
    `).join('');
    filterBarEl.innerHTML = allPill + subjPills;
  }

  const allActiveMs = (appState.milestones || []).filter(m => m && !m.deleted);
  let totalSubsAll = 0;
  let doneSubsAll = 0;
  allActiveMs.forEach(m => {
    const subs = Array.isArray(m.subItems) ? m.subItems : [];
    totalSubsAll += subs.length;
    doneSubsAll += subs.filter(s => s.done).length;
  });
  const overallPct = totalSubsAll > 0 ? Math.round((doneSubsAll / totalSubsAll) * 100) : 0;
  if (summaryEl) {
    summaryEl.textContent = `總進度 ${overallPct}% (${doneSubsAll}/${totalSubsAll})`;
  }

  const filteredMs = allActiveMs.filter(m => doesSubjectMatchFilter(m.subject, currentMilestoneSubjectFilter));
  const stagesToRender = currentMilestoneStageFilter
    ? MILESTONE_STAGES.filter(st => st.id === currentMilestoneStageFilter)
    : MILESTONE_STAGES;

  gridEl.classList.toggle('is-single-stage', Boolean(currentMilestoneStageFilter));

  const renderSingleMilestoneCard = (ms) => {
    const swatch = getSubjectSwatchKey(ms.subject);
    const subs = Array.isArray(ms.subItems) ? ms.subItems : [];
    const doneCnt = subs.filter(s => s.done).length;
    const pct = subs.length > 0 ? Math.round((doneCnt / subs.length) * 100) : 0;
    const resolvedNotion = resolveSafeNotionUrl(ms.notionUrl || '') || extractFirstNotionUrl(ms.title || '');
    const isSubAddOpen = openSubAddMilestoneId === ms.id;

    const subRowsHtml = subs.map(sub => `
      <div class="milestone-subitem-row ${sub.done ? 'is-done' : ''}">
        <label class="done-checkbox-label milestone-subcheck-label">
          <input
            type="checkbox"
            class="done-checkbox ms-subitem-checkbox"
            data-ms-id="${escapeHtml(ms.id)}"
            data-sub-id="${escapeHtml(sub.id)}"
            ${sub.done ? 'checked' : ''}
          />
          <span class="milestone-subitem-text">${escapeHtml(sub.text)}</span>
        </label>
        <button
          type="button"
          class="ms-sub-del-btn"
          data-del-sub-ms-id="${escapeHtml(ms.id)}"
          data-del-sub-id="${escapeHtml(sub.id)}"
          title="刪除此子項目"
          aria-label="刪除此子項目"
        >×</button>
      </div>
    `).join('');

    return `
      <div class="milestone-card" data-swatch="${escapeHtml(swatch)}">
        <div class="milestone-card-head">
          <div class="milestone-card-title-row">
            <span class="subj-pill" data-swatch="${escapeHtml(swatch)}">${escapeHtml(ms.subject)}</span>
            <input
              type="text"
              class="study-note-title-input ms-title-input"
              data-ms-title-id="${escapeHtml(ms.id)}"
              value="${escapeHtml(ms.title)}"
              aria-label="里程碑標題"
            />
          </div>
          <div class="milestone-card-actions">
            ${resolvedNotion ? `<a href="${escapeHtml(resolvedNotion)}" target="_blank" rel="noopener noreferrer" class="notion-jump-pill" title="開啟綁定之 Notion 頁面">↗ Notion</a>` : ''}
            <span class="milestone-pct-chip mono-tabular">${doneCnt}/${subs.length}</span>
            <button type="button" class="quiet-text-btn" data-toggle-subadd-ms="${escapeHtml(ms.id)}" title="新增子項目">+ 子項</button>
            <button type="button" class="quiet-text-btn" data-del-ms-id="${escapeHtml(ms.id)}" title="刪除此目標">刪除</button>
          </div>
        </div>

        <div class="hairline-progress" aria-hidden="true">
          <div class="hairline-progress-fill" style="--progress-scale: ${(pct / 100).toFixed(3)};"></div>
        </div>

        <div class="milestone-subitems-list">
          ${subRowsHtml}
        </div>

        <div class="milestone-subadd-row ${isSubAddOpen ? '' : 'hidden'}">
          <input
            type="text"
            class="input-hairline milestone-subadd-inp"
            data-subadd-input-ms="${escapeHtml(ms.id)}"
            placeholder="新增子目標項目 (按 Enter 新增)..."
          />
          <button type="button" class="quiet-outline-btn" data-add-sub-ms-id="${escapeHtml(ms.id)}">新增</button>
        </div>
      </div>
    `;
  };

  gridEl.innerHTML = stagesToRender.map(stage => {
    const stageCards = filteredMs.filter(m => normalizeMilestoneStageId(m.phaseId) === stage.id);
    let stageDone = 0;
    let stageTotal = 0;
    stageCards.forEach(m => {
      const subs = Array.isArray(m.subItems) ? m.subItems : [];
      stageTotal += subs.length;
      stageDone += subs.filter(s => s.done).length;
    });
    const stagePct = stageTotal > 0 ? Math.round((stageDone / stageTotal) * 100) : 0;

    return `
      <section class="milestone-stage-col" data-stage="${stage.id}" aria-label="${escapeHtml(stage.name)}">
        <header class="milestone-stage-head">
          <div class="milestone-stage-title-wrap">
            <h4 class="milestone-stage-title">${escapeHtml(stage.name)}</h4>
            <span class="milestone-stage-range mono-tabular">${escapeHtml(stage.rangeLabel)}</span>
            <span class="settings-note">${escapeHtml(stage.subtitle)}</span>
          </div>
          <span class="phase-tag mono-tabular">${stageDone}/${stageTotal} (${stagePct}%)</span>
        </header>
        <div class="milestone-stage-cards ${currentMilestoneStageFilter ? 'is-expanded-grid' : ''}">
          ${stageCards.length > 0
            ? stageCards.map(renderSingleMilestoneCard).join('')
            : `<div class="settings-note">此階段尚無符合考科之目標，可由上方欄位快速新增。</div>`}
        </div>
      </section>
    `;
  }).join('');
}

function renderStudyNotesSection() {
  const filterBarEl = document.getElementById('notesCategoryFilterBar');
  const catSelectEl = document.getElementById('noteCategorySelect');
  const daySelectEl = document.getElementById('noteLinkedDaySelect');
  const countLabelEl = document.getElementById('studyNotesCountLabel');
  const gridEl = document.getElementById('studyNotesGrid');
  if (!gridEl || !appState) return;

  const entities = getSubjectEntities();
  const categories = ['一般事項', ...entities.map(s => s.name)];

  if (catSelectEl) {
    const prev = catSelectEl.value;
    catSelectEl.innerHTML = categories.map(cat => `
      <option value="${escapeHtml(cat)}" ${prev === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>
    `).join('');
  }
  if (daySelectEl) {
    const prevDay = daySelectEl.value;
    populateLinkedDaySelectOptions(daySelectEl, prevDay);
  }

  if (filterBarEl) {
    const basePills = `
      <button type="button" class="subj-filter-pill ${!currentNoteCategoryFilter ? 'active' : ''}" data-note-cat="">全部筆記</button>
      <button type="button" class="subj-filter-pill ${currentNoteCategoryFilter === '__pinned__' ? 'active' : ''}" data-note-cat="__pinned__">已釘選</button>
      <button type="button" class="subj-filter-pill ${currentNoteCategoryFilter === '一般事項' ? 'active' : ''}" data-note-cat="一般事項">一般事項</button>
    `;
    const subjPills = entities.map(e => `
      <button type="button" class="subj-filter-pill ${currentNoteCategoryFilter === e.name ? 'active' : ''}" data-note-cat="${escapeHtml(e.name)}" data-swatch="${escapeHtml(e.swatch)}">
        <span class="subj-filter-dot" data-swatch="${escapeHtml(e.swatch)}"></span>
        <span>${escapeHtml(e.name)}</span>
      </button>
    `).join('');
    filterBarEl.innerHTML = basePills + subjPills;
  }

  const activeNotes = (appState.studyNotes || []).filter(n => n && !n.deleted);
  if (countLabelEl) {
    countLabelEl.textContent = `共 ${activeNotes.length} 則`;
  }

  const q = (currentNoteSearchQuery || '').trim().toLowerCase();
  const filteredNotes = activeNotes
    .filter(n => {
      if (currentNoteCategoryFilter === '__pinned__' && !n.pinned) return false;
      if (currentNoteCategoryFilter && currentNoteCategoryFilter !== '__pinned__') {
        if (!doesSubjectMatchFilter(n.subject, currentNoteCategoryFilter)) return false;
      }
      if (q) {
        const hay = `${n.subject || ''} ${n.title || ''} ${n.content || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) {
        return b.pinned ? 1 : -1;
      }
      return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
    });

  if (filteredNotes.length === 0) {
    gridEl.innerHTML = `<div class="settings-note">尚無符合條件的備忘錄筆記，可於上方列快速新增並綁定 Notion 或行事曆日期。</div>`;
    return;
  }

  gridEl.innerHTML = filteredNotes.map(note => {
    const swatch = getSubjectSwatchKey(note.subject);
    const dt = note.updatedAt ? new Date(note.updatedAt) : null;
    const timeStr = dt && !Number.isNaN(dt.getTime())
      ? `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
      : '剛剛';
    const resolvedNotion = resolveSafeNotionUrl(note.notionUrl || '') || extractFirstNotionUrl(`${note.title || ''} ${note.content || ''}`);
    const linkedDayLabel = note.linkedDay ? getLinkedDayShortLabel(note.linkedDay) : '';

    return `
      <article class="study-note-card ${note.pinned ? 'is-pinned' : ''}" data-swatch="${escapeHtml(swatch)}" data-note-card-id="${escapeHtml(note.id)}" data-open-note-modal="${escapeHtml(note.id)}" tabindex="0" role="button" aria-label="開啟筆記：${escapeHtml(note.title || '重點備忘')}">
        <div class="study-note-head">
          <div class="study-note-badges">
            <span class="subj-pill" data-swatch="${escapeHtml(swatch)}">${escapeHtml(note.subject || '一般事項')}</span>
            ${note.pinned ? `<span class="pin-badge">已釘選</span>` : ''}
          </div>
          <div class="study-note-quick-actions">
            ${resolvedNotion ? `<a href="${escapeHtml(resolvedNotion)}" target="_blank" rel="noopener noreferrer" class="notion-jump-pill" title="開啟此筆記綁定之 Notion 頁面">↗ Notion</a>` : ''}
            ${linkedDayLabel ? `<button type="button" class="notion-jump-pill" data-jump-cal-day="${escapeHtml(note.linkedDay)}" title="跳轉至行事曆當日詳情">${escapeHtml(linkedDayLabel)}</button>` : ''}
          </div>
        </div>
        <h4 class="study-note-card-title">${escapeHtml(note.title || '未命名筆記')}</h4>
        <p class="study-note-preview ${note.content && note.content.trim() ? '' : 'is-empty'}">${escapeHtml(note.content && note.content.trim() ? note.content.trim() : '點擊開啟筆記詳情頁進行編輯或綁定 Notion 連結...')}</p>
        <div class="study-note-foot">
          <span class="mono-tabular">${escapeHtml(timeStr)}</span>
          <div class="study-note-foot-actions">
            <button type="button" class="quiet-text-btn" data-open-note-modal="${escapeHtml(note.id)}">開啟頁面</button>
            <button type="button" class="quiet-text-btn" data-pin-note-id="${escapeHtml(note.id)}">${note.pinned ? '取消釘選' : '釘選'}</button>
            <button type="button" class="quiet-text-btn" data-del-note-id="${escapeHtml(note.id)}">刪除</button>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function syncNotionNoteModalButtons(note) {
  const pinBtn = document.getElementById('noteModalPinBtn');
  const openNotionBtn = document.getElementById('noteModalOpenNotionBtn');
  const jumpDayBtn = document.getElementById('noteModalJumpDayBtn');
  const updatedLabelEl = document.getElementById('noteModalUpdatedLabel');
  if (!note) return;

  if (pinBtn) pinBtn.textContent = note.pinned ? '取消釘選' : '釘選置頂';
  if (openNotionBtn) {
    const safeUrl = resolveSafeNotionUrl(note.notionUrl || '') || extractFirstNotionUrl(`${note.title || ''} ${note.content || ''}`);
    if (safeUrl) {
      openNotionBtn.href = safeUrl;
      openNotionBtn.classList.remove('hidden');
    } else {
      openNotionBtn.href = '#';
      openNotionBtn.classList.add('hidden');
    }
  }
  if (jumpDayBtn) {
    if (note.linkedDay) {
      jumpDayBtn.dataset.jumpCalDay = note.linkedDay;
      jumpDayBtn.textContent = `跳轉行事曆 (${getLinkedDayShortLabel(note.linkedDay)})`;
      jumpDayBtn.classList.remove('hidden');
    } else {
      jumpDayBtn.dataset.jumpCalDay = '';
      jumpDayBtn.classList.add('hidden');
    }
  }
  if (updatedLabelEl) {
    const dt = note.updatedAt ? new Date(note.updatedAt) : null;
    updatedLabelEl.textContent = dt && !Number.isNaN(dt.getTime())
      ? `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
      : '剛剛';
  }
}

function openNotionNoteModal(noteId) {
  const note = (appState && appState.studyNotes || []).find(n => n && n.id === noteId && !n.deleted);
  const modal = document.getElementById('notionNoteModal');
  if (!note || !modal) return;

  captureModalOpenerFocus();
  currentEditingNoteModalId = noteId;
  const badgeEl = document.getElementById('noteModalSubjectBadge');
  const headingEl = document.getElementById('noteModalHeading');
  const titleInp = document.getElementById('noteModalTitleInput');
  const urlInp = document.getElementById('noteModalNotionUrlInput');
  const daySel = document.getElementById('noteModalLinkedDaySelect');
  const bodyTa = document.getElementById('noteModalBodyTextarea');

  const swatch = getSubjectSwatchKey(note.subject);
  if (badgeEl) {
    badgeEl.dataset.swatch = swatch;
    badgeEl.textContent = note.subject || '一般事項';
  }
  if (headingEl) headingEl.textContent = note.title || '筆記詳情頁';
  if (titleInp) titleInp.value = note.title || '';
  if (urlInp) urlInp.value = note.notionUrl || '';
  if (daySel) populateLinkedDaySelectOptions(daySel, note.linkedDay || '');
  if (bodyTa) bodyTa.value = note.content || '';
  syncNotionNoteModalButtons(note);

  modal.classList.remove('hidden');
  syncModalBodyScrollLock();
  if (titleInp) setTimeout(() => titleInp.focus(), 60);
}

function closeNotionNoteModal() {
  flushPendingSaveState();
  const modal = document.getElementById('notionNoteModal');
  if (modal) modal.classList.add('hidden');
  syncModalBodyScrollLock();
  restoreModalOpenerFocus();
  currentEditingNoteModalId = null;
  renderStudyNotesSection();
}


/* ==========================================================================
   UI 渲染：每日專注總表（80天早中晚專注時間與各時段詳細紀錄）
   ========================================================================== */

function renderDailyFocusScheduleTable() {
  const tbody = document.getElementById('dailyFocusTableBody');
  if (!tbody) return;

  const filteredDays = appState.days.filter(day => {
    if (currentDailyPhaseFilter === 'phase-0' && getPhaseIndexForDay(day.dayCountdown) !== 0) return false;
    if (currentDailyPhaseFilter === 'phase-1' && getPhaseIndexForDay(day.dayCountdown) !== 1) return false;
    if (currentDailyPhaseFilter === 'phase-2' && getPhaseIndexForDay(day.dayCountdown) !== 2) return false;
    if (currentDailyPhaseFilter === 'has-record') {
      const hasRec = SLOT_KEYS.some(({ key }) => {
        const s = day[key];
        return s.completed || getSlotEffectiveMinutes(s) > 0 || s.timerStatus === 'running' || s.timerStatus === 'paused';
      });
      if (!hasRec) return false;
    }

    if (currentDailySubjectFilter) {
      const matchSubj = SLOT_KEYS.some(({ key }) => {
        const subj = day[key].subject;
        if (currentDailySubjectFilter === '經濟') {
          return subj === '經濟' || subj === '個經' || subj === '總經';
        }
        return subj === currentDailySubjectFilter;
      });
      if (!matchSubj) return false;
    }

    if (currentDailySearchQuery) {
      const q = currentDailySearchQuery.toLowerCase();
      const hay = [
        day.dateDisplay,
        day.weekdayDisplay,
        day.calendar || '',
        `day ${day.dayCountdown}`,
        day.morning.subject,
        day.morning.task,
        day.afternoon.subject,
        day.afternoon.task,
        day.evening.subject,
        day.evening.task
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  if (filteredDays.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-table-cell">
          找不到符合條件的專注紀錄列
        </td>
      </tr>
    `;
    return;
  }

  const todayIso = getTodayIsoString();
  tbody.innerHTML = filteredDays.map(day => buildDailyFocusRowHtml(day, day.isoDate === todayIso)).join('');
}

function buildDailyFocusRowHtml(day, isToday = (day.isoDate === getTodayIsoString())) {
  const hasActiveTimer = SLOT_KEYS.some(({ key }) => day[key].timerStatus === 'running' || day[key].timerStatus === 'paused');
  const doneCount = SLOT_KEYS.reduce((acc, { key }) => acc + (day[key].completed ? 1 : 0), 0);
  const totalDayMins = SLOT_KEYS.reduce((acc, { key }) => acc + getSlotEffectiveMinutes(day[key]), 0);

  const rowClasses = [
    isToday ? 'is-today-row' : '',
    hasActiveTimer ? 'row-active-timer' : '',
    doneCount === 3 ? 'row-complete-all' : ''
  ].filter(Boolean).join(' ');

  return `
    <tr id="row-day-${day.dayCountdown}" class="${rowClasses}" data-day="${day.dayCountdown}">
      <td class="col-day">
        <button type="button" class="day-cell-btn" data-open-day-editor="${day.dayCountdown}" title="點擊開啟當日備忘與時段明細">
          <span class="day-cell-primary">${day.dateDisplay}</span>
          <span class="day-cell-meta mono-tabular">D${day.dayCountdown} · ${day.weekdayDisplay}</span>
        </button>
      </td>
      ${SLOT_KEYS.map(({ key }) => buildSlotCellHtml(day.dayCountdown, key, day[key])).join('')}
      <td class="col-total">
        <span class="day-total-text mono-tabular ${totalDayMins > 0 ? 'has-time' : ''}" id="summary-time-${day.dayCountdown}">
          ${formatMinutesToHM(totalDayMins)}
        </span>
        <span class="stat-sub-val mono-tabular" id="summary-done-${day.dayCountdown}">${doneCount}/3</span>
      </td>
      <td class="col-memo">
        <div class="memo-preview-text" data-open-day-editor="${day.dayCountdown}" title="${escapeHtml(day.calendar || '點擊新增當日備忘')}">
          ${day.calendar ? escapeHtml(day.calendar) : '—'}
        </div>
      </td>
    </tr>
  `;
}

function renderMainScheduleTable() {
  if (!calendarEditorDayKey) {
    calendarEditorDayKey = getTodayDayCountdown();
  }
  if (currentCalendarViewMode === 'week') {
    renderCalendarWeekView();
  } else {
    renderPureCalendarTable();
  }
  const dayModal = document.getElementById('notionDayModal');
  if (dayModal && !dayModal.classList.contains('hidden')) {
    renderDailyPlanView(calendarEditorDayKey);
  }
  const dailyPane = document.getElementById('tabDailyPlan');
  if (dailyPane && dailyPane.classList.contains('active')) {
    renderDailyFocusScheduleTable();
  }
}

function buildSlotCellHtml(dayCountdown, slotKey, slot) {
  const effectiveMins = getSlotEffectiveMinutes(slot);
  const isRunning = slot.timerStatus === 'running';
  const isPaused = slot.timerStatus === 'paused';
  const isEmpty = !slot.subject && !slot.task && effectiveMins === 0 && !isRunning && !isPaused;
  const swatch = getSubjectSwatchKey(slot.subject);

  const subjDisplay = slot.subject ? slot.subject : (isEmpty ? '—' : '未選科目');
  const durText = isRunning
    ? '計時中'
    : (isPaused ? '暫停中' : (effectiveMins > 0 ? formatMinutesToHM(effectiveMins) : (isEmpty ? '' : '0分')));

  const timeRangeText = (slot.startTime || slot.endTime)
    ? `${slot.startTime || '--:--'} ~ ${slot.endTime || '--:--'}`
    : (slotKey === 'morning' ? '05:00 ~ 12:00' : (slotKey === 'afternoon' ? '12:00 ~ 19:00' : '19:00 ~ 05:00'));
  const taskText = slot.task ? slot.task : '尚無詳細任務備註';
  const labelAria = `Day ${dayCountdown} ${getSlotLabel(slotKey)}：${subjDisplay} ${durText}`;

  return `
    <td class="slot-cell">
      <div
        class="woven-label ${isEmpty ? 'is-empty' : ''} ${slot.completed ? 'is-completed' : ''} ${isRunning ? 'is-running' : ''}"
        id="slot-card-${dayCountdown}-${slotKey}"
        data-swatch="${escapeHtml(swatch)}"
        data-open-day-editor="${dayCountdown}"
        tabindex="0"
        role="button"
        aria-label="${escapeHtml(labelAria)}"
      >
        <div class="woven-main">
          ${isEmpty ? '' : '<span class="woven-check-dot" aria-hidden="true"></span>'}
          <span class="woven-subject">${escapeHtml(subjDisplay)}</span>
        </div>
        <span class="woven-duration mono-tabular">${escapeHtml(durText)}</span>
        <div class="woven-popover" role="tooltip">
          <div class="woven-popover-time mono-tabular">${escapeHtml(timeRangeText)}</div>
          <div class="woven-popover-task">${escapeHtml(taskText)}</div>
          <div class="woven-popover-hint">點擊開啟當日快捷編輯</div>
        </div>
      </div>
    </td>
  `;
}

/**
 * 局部更新單日彙總（同時更新每日專注大表、行事曆與左欄指標）
 */
function updateSingleDayRowSummaryDom(day) {
  if (!day) return;
  const doneCount = SLOT_KEYS.reduce((acc, { key }) => acc + (day[key].completed ? 1 : 0), 0);
  const ratePct = doneCount === 0 ? 0 : doneCount === 1 ? 33 : doneCount === 2 ? 67 : 100;
  const totalDayMins = SLOT_KEYS.reduce((acc, { key }) => acc + getSlotEffectiveMinutes(day[key]), 0);
  const hasActive = SLOT_KEYS.some(({ key }) => day[key].timerStatus === 'running' || day[key].timerStatus === 'paused');

  const doneEl = document.getElementById(`summary-done-${day.dayCountdown}`);
  const timeEl = document.getElementById(`summary-time-${day.dayCountdown}`);
  const rowEl = document.getElementById(`row-day-${day.dayCountdown}`);

  if (doneEl) doneEl.textContent = `${doneCount}/3`;
  if (timeEl) {
    timeEl.textContent = formatMinutesToHM(totalDayMins);
    timeEl.classList.toggle('has-time', totalDayMins > 0);
  }
  if (rowEl) {
    rowEl.classList.toggle('row-active-timer', hasActive);
    rowEl.classList.toggle('row-complete-all', doneCount === 3);
  }

  const editorDay = getCalendarEditorDay();
  if (editorDay && String(day.dayCountdown) === String(editorDay.dayCountdown)) {
    const dailyDoneCount = document.getElementById('dailyDoneCount');
    const dailyDoneRate = document.getElementById('dailyDoneRate');
    const dailyTotalTime = document.getElementById('dailyTotalTime');
    if (dailyDoneCount) dailyDoneCount.textContent = `${doneCount} / 3`;
    if (dailyDoneRate) dailyDoneRate.textContent = `${ratePct}%`;
    if (dailyTotalTime) dailyTotalTime.textContent = formatMinutesToHM(totalDayMins);
  }

  const timerDay = getTimerTargetDay();
  if (timerDay && String(day.dayCountdown) === String(timerDay.dayCountdown)) {
    const quickTodayTotalTime = document.getElementById('quickTodayTotalTime');
    if (quickTodayTotalTime) quickTodayTotalTime.textContent = formatMinutesToHM(totalDayMins);
  }
}

/* ==========================================================================
   YPT 模式計時器核心控制（Date.now() 時間戳記差值計算，背景不掉秒）
   ========================================================================== */

// 螢幕常亮鎖（Wake Lock API：支援手機/平板開著畫面時不自動暗屏，關屏則自動由時間戳記接手）
let wakeLockSentinel = null;
async function syncScreenWakeLock() {
  try {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    const active = findActiveTimerSlot();
    const isRunning = Boolean(active && active.slot.timerStatus === 'running');
    if (isRunning && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
        });
      }
    } else if (!isRunning && wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch (e) {
    // 忽略瀏覽器權限或背景狀態下的 WakeLock 例外
  }
}

function getAllDaysList() {
  const extras = appState && appState.extraDays ? Object.values(appState.extraDays) : [];
  return [...((appState && appState.days) ? appState.days : []), ...extras];
}

function findActiveTimerSlot() {
  let runningCandidate = null;
  let pausedCandidate = null;

  for (const day of getAllDaysList()) {
    for (const { key, label } of SLOT_KEYS) {
      const slot = day[key];
      if (!slot) continue;
      if (slot.timerStatus === 'running') {
        const ts = slot.updatedAt || slot.lastResumeTimestamp || 0;
        const bestTs = runningCandidate ? (runningCandidate.slot.updatedAt || runningCandidate.slot.lastResumeTimestamp || 0) : -1;
        if (!runningCandidate || ts >= bestTs) {
          runningCandidate = { day, slotKey: key, slotLabel: label, slot };
        }
      } else if (slot.timerStatus === 'paused') {
        const ts = slot.updatedAt || 0;
        const bestTs = pausedCandidate ? (pausedCandidate.slot.updatedAt || 0) : -1;
        if (!pausedCandidate || ts >= bestTs) {
          pausedCandidate = { day, slotKey: key, slotLabel: label, slot };
        }
      }
    }
  }

  return runningCandidate || pausedCandidate;
}

function handleYptTimerAction(action, dayCountdown, slotKey) {
  const day = findDayByKey(dayCountdown);
  if (!day) return;
  const slot = day[slotKey];
  if (!slot) return;

  const now = Date.now();

  if (action === 'ypt-start') {
    // 若有其他正在跑的時段，先自動將其暫停以確保單一專注計時準確
    pauseOtherActiveSlots(day.dayCountdown, slotKey, now - 1);

    if (!slot.startTime) {
      slot.startTime = getCurrentTimeHM();
    }
    // 若先前已有手動輸入的時長，從該時長基礎上繼續或從 0 開始
    if (slot.timerStatus === 'idle' || slot.timerStatus === 'ended') {
      slot.accumulatedMs = (slot.durationMinutes || 0) * 60000;
      slot.endTime = ''; // 重新開始計時時清除舊的結束時間，待按「結束」再重新記錄
    }
    // 結算先前暫停的休息時間
    if (slot.lastPauseTimestamp) {
      slot.restAccumulatedMs = (slot.restAccumulatedMs || 0) + Math.max(0, now - slot.lastPauseTimestamp);
      slot.restMinutes = Math.round(slot.restAccumulatedMs / 60000);
      slot.lastPauseTimestamp = null;
    }
    slot.timerStatus = 'running';
    slot.lastResumeTimestamp = now;
    slot.updatedAt = now;
    appState.updatedAt = now;

    showToast(`▶ 開始計時：${day.dateDisplay} ${getSlotLabel(slotKey)} ${slot.subject ? `(${slot.subject})` : ''}`);
    playChime('start');
  } else if (action === 'ypt-pause') {
    if (slot.timerStatus === 'running' && slot.lastResumeTimestamp) {
      slot.accumulatedMs = (slot.accumulatedMs || 0) + Math.max(0, now - slot.lastResumeTimestamp);
    }
    slot.lastResumeTimestamp = null;
    slot.timerStatus = 'paused';
    slot.durationMinutes = slot.accumulatedMs > 0 ? Math.max(1, Math.round(slot.accumulatedMs / 60000)) : 0;

    // 開啟 YPT 短期休息與累積休息時間記錄模式
    slot.lastPauseTimestamp = now;
    slot.updatedAt = now;
    appState.updatedAt = now;

    showToast(`☕ 已暫停專注，開始計算休息時間（目前累計專注 ${formatMinutesToHM(slot.durationMinutes)}）`);
    playChime('pause');
  } else if (action === 'ypt-resume') {
    pauseOtherActiveSlots(day.dayCountdown, slotKey, now - 1);

    // 結束本次休息
    if (slot.lastPauseTimestamp) {
      slot.restAccumulatedMs = (slot.restAccumulatedMs || 0) + Math.max(0, now - slot.lastPauseTimestamp);
      slot.restMinutes = Math.round(slot.restAccumulatedMs / 60000);
      slot.lastPauseTimestamp = null;
    }
    slot.timerStatus = 'running';
    slot.lastResumeTimestamp = now;
    slot.updatedAt = now;
    appState.updatedAt = now;

    showToast(`▶ 結束休息，繼續專注計時：${day.dateDisplay} ${getSlotLabel(slotKey)} ${slot.subject ? `(${slot.subject})` : ''}`);
    playChime('start');
  } else if (action === 'ypt-stop') {
    if (slot.timerStatus === 'running' && slot.lastResumeTimestamp) {
      slot.accumulatedMs = (slot.accumulatedMs || 0) + Math.max(0, now - slot.lastResumeTimestamp);
    }
    if (slot.lastPauseTimestamp) {
      slot.restAccumulatedMs = (slot.restAccumulatedMs || 0) + Math.max(0, now - slot.lastPauseTimestamp);
      slot.restMinutes = Math.round(slot.restAccumulatedMs / 60000);
      slot.lastPauseTimestamp = null;
    }
    slot.lastResumeTimestamp = null;
    slot.timerStatus = 'ended';
    slot.endTime = getCurrentTimeHM();

    // 計算鎖定淨時長（若累積大於 1 秒但未滿 1 分鐘，以 1 分鐘計；超過 1 分鐘則四捨五入至分鐘）
    const totalMs = slot.accumulatedMs || 0;
    const netMinutes = totalMs >= 1000 ? Math.max(1, Math.round(totalMs / 60000)) : 0;
    slot.durationMinutes = netMinutes;
    slot.accumulatedMs = netMinutes * 60000;
    slot.updatedAt = now;
    appState.updatedAt = now;

    showToast(`⏹ 結束計時！已記錄專注：${formatMinutesToHM(netMinutes)}`);
    playChime('complete');
  }

  // 立即寫入本機 localStorage，並立即雙通道廣播給所有跨裝置
  saveState(true, false);
  syncScreenWakeLock();
  refreshSlotDom(day, slotKey);
  updateSingleDayRowSummaryDom(day);
  updateActiveTimerBanner();
  renderAllStatistics();
  renderQuickTimerView();
  renderDailyPlanView();
  renderHomeView();
  renderPureCalendarTable();

  if (currentRoomId && !isReceivingRemoteUpdate) {
    broadcastRoomDelta({
      kind: 'timer',
      day: day.dayCountdown,
      slot: slotKey,
      subject: slot.subject,
      task: slot.task,
      timerStatus: slot.timerStatus,
      startTime: slot.startTime,
      endTime: slot.endTime,
      durationMinutes: slot.durationMinutes,
      accumulatedMs: slot.accumulatedMs,
      lastResumeTimestamp: slot.lastResumeTimestamp,
      restMinutes: slot.restMinutes || 0,
      restAccumulatedMs: slot.restAccumulatedMs || 0,
      lastPauseTimestamp: slot.lastPauseTimestamp || null,
      updatedAt: slot.updatedAt,
      label: `${day.dateDisplay} ${getSlotLabel(slotKey)}`
    });
    if (roomDebounceTimer) {
      clearTimeout(roomDebounceTimer);
      roomDebounceTimer = null;
    }
    broadcastFullStateToRoom();
  }
}

function pauseOtherActiveSlots(currentDayCountdown, currentSlotKey, tsOverride = Date.now()) {
  const now = Date.now();
  getAllDaysList().forEach(d => {
    SLOT_KEYS.forEach(({ key }) => {
      if (String(d.dayCountdown) === String(currentDayCountdown) && key === currentSlotKey) return;
      const s = d[key];
      if (s && s.timerStatus === 'running') {
        if (s.lastResumeTimestamp) {
          s.accumulatedMs = (s.accumulatedMs || 0) + Math.max(0, now - s.lastResumeTimestamp);
        }
        s.lastResumeTimestamp = null;
        s.timerStatus = 'paused';
        s.lastPauseTimestamp = now;
        s.durationMinutes = s.accumulatedMs > 0 ? Math.max(1, Math.round(s.accumulatedMs / 60000)) : 0;
        s.updatedAt = tsOverride;
        refreshSlotDom(d, key);
        updateSingleDayRowSummaryDom(d);
      }
    });
  });
}

function refreshSlotDom(day, slotKey) {
  const cardEl = document.getElementById(`slot-card-${day.dayCountdown}-${slotKey}`);
  if (!cardEl) return;
  const parentTd = cardEl.parentElement;
  if (!parentTd) return;

  // 重新渲染該時段儲存格內部 HTML
  const temp = document.createElement('tbody');
  temp.innerHTML = `<tr>${buildSlotCellHtml(day.dayCountdown, slotKey, day[slotKey])}</tr>`;
  const newTd = temp.querySelector('td');
  if (newTd) {
    parentTd.replaceWith(newTd);
  }
}

/**
 * 凌晨 05:00 跨日自動結算檢查：
 * 規則：
 * 1. 若凌晨五點前忘記按掉結束，只按下暫停則默認結束！
 * 2. 若跨過隔日凌晨五點且前一日時段仍處於 paused，自動以當前累計專注時長結束結算，標記為完成；
 * 3. 若連暫停都沒按一直處於 running，自動截斷至 05:00 並結算結束。
 */
function checkAndAutoFinalizeOvernightSlots() {
  const currentStudyIso = getTodayIsoString();
  let changed = false;
  const now = Date.now();

  for (const day of getAllDaysList()) {
    if (!day || !day.isoDate || day.isoDate >= currentStudyIso) continue;

    for (const { key } of SLOT_KEYS) {
      const slot = day[key];
      if (!slot) continue;

      if (slot.timerStatus === 'paused') {
        const totalMs = slot.accumulatedMs || 0;
        const netMinutes = totalMs >= 1000 ? Math.max(1, Math.round(totalMs / 60000)) : 0;
        slot.durationMinutes = netMinutes;
        slot.accumulatedMs = netMinutes * 60000;
        slot.timerStatus = 'ended';
        slot.completed = true;
        slot.lastPauseTimestamp = null;
        slot.lastResumeTimestamp = null;
        if (!slot.endTime) {
          slot.endTime = '05:00';
        }
        slot.updatedAt = now;
        changed = true;
      } else if (slot.timerStatus === 'running') {
        if (slot.lastResumeTimestamp) {
          const dayParts = day.isoDate.split('-').map(Number);
          const cutoffDate = new Date(dayParts[0], dayParts[1] - 1, dayParts[2] + 1, 5, 0, 0, 0);
          const capTs = Math.min(now, cutoffDate.getTime());
          if (capTs > slot.lastResumeTimestamp) {
            slot.accumulatedMs = (slot.accumulatedMs || 0) + (capTs - slot.lastResumeTimestamp);
          }
        }
        const totalMs = slot.accumulatedMs || 0;
        const netMinutes = totalMs >= 1000 ? Math.max(1, Math.round(totalMs / 60000)) : 0;
        slot.durationMinutes = netMinutes;
        slot.accumulatedMs = netMinutes * 60000;
        slot.timerStatus = 'ended';
        slot.completed = true;
        slot.lastResumeTimestamp = null;
        slot.lastPauseTimestamp = null;
        if (!slot.endTime) {
          slot.endTime = '05:00';
        }
        slot.updatedAt = now;
        changed = true;
      }
    }
  }

  if (changed) {
    appState.updatedAt = now;
    saveState(true, false);
    renderAllStatistics();
    updateActiveTimerBanner();
    renderQuickTimerView();
    renderDailyPlanView();
    renderHomeView();
    renderPureCalendarTable();
    if (currentRoomId && !isReceivingRemoteUpdate) {
      broadcastFullStateToRoom();
    }
  }
}

/**
 * 每秒定時更新正在運行或暫停中的時鐘與統計（背景分頁、關螢幕或滑掉重開時自動以 Date.now() 差值無縫接續）
 */
function startGlobalTimerTicker() {
  if (timerIntervalId) clearInterval(timerIntervalId);
  let lastMinuteBucket = -1;
  let lastOvernightCheckIso = '';
  let lastHomeClockStr = '';

  timerIntervalId = setInterval(() => {
    const active = findActiveTimerSlot();
    const todayIsoNow = getTodayIsoString();
    if (active || lastOvernightCheckIso !== todayIsoNow) {
      lastOvernightCheckIso = todayIsoNow;
      checkAndAutoFinalizeOvernightSlots();
    }
    if (isClassicTimerLayout()) {
      updateActiveTimerBanner(active);
      updateQuickTimerDom();
    }

    if (currentActiveTab === 'home') {
      const liveClockEl = document.getElementById('homeLiveClock');
      if (liveClockEl) {
        const now = new Date();
        const clockText = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        if (clockText !== lastHomeClockStr) {
          lastHomeClockStr = clockText;
          liveClockEl.textContent = clockText;
        }
      }
      if (active && active.slot.timerStatus === 'paused') {
        const homeShortRestEl = document.getElementById('homeStatShortRest');
        if (homeShortRestEl) {
          homeShortRestEl.textContent = formatMsToClock(getSlotShortRestLiveMs(active.slot));
        }
      }
    } else if (active && (currentActiveTab === 'calendar-schedule' || currentActiveTab === 'daily-plan')) {
      updateDailyPlanLiveClocks(active);
    }

    if (active && active.slot.timerStatus === 'running') {
      const liveMs = getSlotLiveMs(active.slot);

      // 番茄鐘倒數達成自動結算與打勾
      if (currentTimerMode === 'pomodoro-25' || currentTimerMode === 'pomodoro-50') {
        const targetM = currentTimerMode === 'pomodoro-25' ? 25 : 50;
        const targetMs = targetM * 60000;
        if (liveMs >= targetMs) {
          handleYptTimerAction('ypt-stop', active.day.dayCountdown, active.slotKey);
          active.slot.completed = true;
          saveState();
          playChime('pomodoro');
          showToast(`已完成 ${targetM} 分鐘專注並自動紀錄`);
          renderQuickTimerView();
          renderDailyPlanView();
          renderHomeView();
          return;
        }
      }

      const clockStr = formatMsToClock(liveMs);
      if (typeof document !== 'undefined' && document.title !== undefined) {
        const subj = active.slot.subject || '專注中';
        const titleTime = (currentTimerMode === 'pomodoro-25' || currentTimerMode === 'pomodoro-50')
          ? formatMsToClock(Math.max(0, (currentTimerMode === 'pomodoro-25' ? 25 : 50) * 60000 - liveMs))
          : clockStr;
        document.title = `${titleTime} ${subj} — ${appState.planTitle || DEFAULT_PLAN_TITLE}`;
      }

      const currentMinuteBucket = Math.floor(liveMs / 60000);
      if (currentMinuteBucket !== lastMinuteBucket) {
        lastMinuteBucket = currentMinuteBucket;
        updateSingleDayRowSummaryDom(active.day);
        renderAllStatistics();
        renderQuickSubjectsGrid(active.day);
        renderQuickSlotsOverview(active.day);
        const timerDay = getTimerTargetDay();
        if (timerDay && String(timerDay.dayCountdown) === String(active.day.dayCountdown)) {
          refreshSlotDom(active.day, active.slotKey);
        }
      }
    } else if (active && active.slot.timerStatus === 'paused') {
      const shortRestStr = formatMsToClock(getSlotShortRestLiveMs(active.slot));
      const focusStr = formatMsToClock(getSlotLiveMs(active.slot));
      if (typeof document !== 'undefined' && document.title !== undefined) {
        document.title = `休息 ${shortRestStr}（已專注 ${focusStr}）— ${appState.planTitle || DEFAULT_PLAN_TITLE}`;
      }
    } else if (typeof document !== 'undefined' && document.title) {
      const expectedIdleTitle = `${appState ? (appState.planTitle || DEFAULT_PLAN_TITLE) : DEFAULT_PLAN_TITLE}｜小櫻讀書計劃表`;
      if (/^\d{2}:\d{2}/.test(document.title) || document.title.startsWith('休息 ')) {
        document.title = expectedIdleTitle;
      }
    }
  }, 500);
}

/**
 * 更新頂部懸浮 YPT 計時狀態列
 */
function updateActiveTimerBanner(activeObj = findActiveTimerSlot()) {
  const banner = document.getElementById('activeTimerBanner');
  if (!banner) return;

  if (!activeObj) {
    banner.classList.add('hidden');
    return;
  }

  banner.classList.remove('hidden');
  const { day, slotKey, slotLabel, slot } = activeObj;
  const isPaused = slot.timerStatus === 'paused';
  banner.classList.toggle('paused', isPaused);

  const labelEl = document.getElementById('bannerSlotLabel');
  const pillEl = document.getElementById('bannerSubjectPill');
  const clockEl = document.getElementById('bannerClock');
  const toggleBtn = document.getElementById('bannerToggleBtn');

  if (labelEl) {
    const dayTag = typeof day.dayCountdown === 'number' ? ` D${day.dayCountdown}` : '';
    labelEl.textContent = `${day.dateDisplay}${dayTag} ${slotLabel}`;
  }
  if (pillEl) {
    const subjText = slot.subject || '未選科目';
    pillEl.textContent = subjText;
    pillEl.setAttribute('data-subj', slot.subject || '其他');
    pillEl.setAttribute('data-swatch', getSubjectSwatchKey(slot.subject));
  }
  if (clockEl) {
    if (isPaused) {
      const focusStr = formatMsToClock(getSlotLiveMs(slot));
      const restStr = formatMsToClock(getSlotShortRestLiveMs(slot));
      clockEl.textContent = `${focusStr} · 休 ${restStr}`;
    } else {
      clockEl.textContent = formatMsToClock(getSlotLiveMs(slot));
    }
  }
  if (toggleBtn) {
    toggleBtn.textContent = isPaused ? '繼續' : '暫停';
    toggleBtn.className = 'banner-btn';
  }

  if (!banner.dataset) banner.dataset = {};
  banner.dataset.day = day.dayCountdown;
  banner.dataset.slot = slotKey;
}

/* ==========================================================================
   事件綁定與互動處理
   ========================================================================== */

function setupEventListeners() {
  // 1. 三階段設定變更（名稱與 Day 起訖範圍）
  const phasesContainer = document.getElementById('phasesConfigContainer');
  if (phasesContainer) {
    phasesContainer.addEventListener('input', (e) => {
      const target = e.target;
      const idx = Number(target.dataset.phaseIdx);
      if (Number.isNaN(idx) || !appState.phases[idx]) return;

      if (target.classList.contains('phase-name-input')) {
        appState.phases[idx].name = target.value.trim() || `階段 ${idx + 1}`;
        saveState();
        const p = appState.phases[idx];
        const btn = document.getElementById(`filterTabPhase${idx}`);
        if (btn) btn.textContent = `${p.name} (Day ${p.startDay}-${p.endDay})`;
        const dailyBtn = document.getElementById(`dailyFilterTabPhase${idx}`);
        if (dailyBtn) dailyBtn.textContent = `${p.name} (Day ${p.startDay}-${p.endDay})`;
        updateAllRowPhaseTags();
        renderFullDashboard();
      } else if (target.classList.contains('phase-day-input')) {
        const bound = target.dataset.bound;
        let val = parseInt(target.value, 10);
        if (Number.isNaN(val)) return;
        val = Math.max(1, Math.min(80, val));
        appState.phases[idx][bound] = val;
        saveState();

        const p = appState.phases[idx];
        const btn = document.getElementById(`filterTabPhase${idx}`);
        if (btn) btn.textContent = `${p.name} (Day ${p.startDay}-${p.endDay})`;
        const dailyBtn = document.getElementById(`dailyFilterTabPhase${idx}`);
        if (dailyBtn) dailyBtn.textContent = `${p.name} (Day ${p.startDay}-${p.endDay})`;

        // 更新該階段卡片上的日期提示
        const card = target.closest('.phase-config-item');
        if (card) {
          const hintEl = card.querySelector('.phase-date-hint');
          const high = Math.max(p.startDay, p.endDay);
          const low = Math.min(p.startDay, p.endDay);
          if (hintEl) {
            hintEl.textContent = `${getDateLabelForCountdown(high)}~${getDateLabelForCountdown(low)} (${high - low + 1}天)`;
          }
        }

        updateAllRowPhaseTags();
        renderFullDashboard();
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'phases', phases: appState.phases });
        }
      }
    });

    // 失焦時把被夾限的數值寫回輸入框（例如輸入 99 → 80）
    phasesContainer.addEventListener('change', (e) => {
      const target = e.target;
      if (!target.classList.contains('phase-day-input')) return;
      const idx = Number(target.dataset.phaseIdx);
      const p = appState.phases[idx];
      if (p) target.value = p[target.dataset.bound];
    });
  }

  // 還原預設三階段按鈕
  const restorePhasesBtn = document.getElementById('restoreDefaultPhasesBtn');
  if (restorePhasesBtn) {
    restorePhasesBtn.addEventListener('click', () => {
      appState.phases = JSON.parse(JSON.stringify(DEFAULT_PHASES));
      saveState();
      renderPhasesConfig();
      updateAllRowPhaseTags();
      renderFullDashboard();
      showToast('🌸 已還原預設三階段區間（Day 80-56、55-28、27-1）');
    });
  }

  // 2. 小櫻目標表編輯事件
  const goalTable = document.getElementById('goalTable');
  if (goalTable) {
    goalTable.addEventListener('input', (e) => {
      const target = e.target;
      if (!target.classList.contains('goal-textarea')) return;
      const subj = target.dataset.goalSubj;
      const phaseKey = target.dataset.goalPhase;
      if (!subj || !phaseKey) return;
      if (!appState.goals[subj]) appState.goals[subj] = {};
      appState.goals[subj][phaseKey] = target.value;
      appState.updatedAt = Date.now();
      if (isImeComposingEvent(e)) return;
      saveStateDebounced();
      if (currentRoomId && !isReceivingRemoteUpdate) {
        broadcastRoomDeltaDebounced({ kind: 'goal', subj, phaseKey, val: target.value });
      }
    });
  }

  // 3A. Notion 日曆資料庫（月曆網格）委派
  const notionCalendarGrid = document.getElementById('notionCalendarGrid');
  if (notionCalendarGrid) {
    // 點擊第一格日期標題進入當日行事曆與時間編輯，或點擊科目小標籤快速輪替科目
    notionCalendarGrid.addEventListener('click', (e) => {
      const openEditorEl = e.target.closest('[data-open-day-editor]');
      if (openEditorEl) {
        openCalendarDayEditor(openEditorEl.dataset.openDayEditor);
        return;
      }

      const cycleSubjEl = e.target.closest('[data-cycle-subj-day]');
      if (cycleSubjEl) {
        const dayKey = cycleSubjEl.dataset.cycleSubjDay;
        const slotKey = cycleSubjEl.dataset.cycleSubjSlot;
        const day = findDayByKey(dayKey);
        if (day && day[slotKey]) {
          const subjectChoices = getSubjectOptionsList();
          const curSubj = day[slotKey].subject || '';
          const curIdx = subjectChoices.indexOf(curSubj);
          const nextIdx = (curIdx + 1) % subjectChoices.length;
          const nextSubj = subjectChoices[nextIdx];
          const nowTs = Date.now();
          day[slotKey].subject = nextSubj;
          day[slotKey].updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderPureCalendarTable();
          renderDailyFocusScheduleTable();
          renderHomeView();
          renderQuickTimerView();
          renderDailyPlanView();
          renderAllStatistics();
          showToast(`已切換科目：${nextSubj || '未指定'}`);
          if (currentRoomId && !isReceivingRemoteUpdate) {
            broadcastRoomDelta({ kind: 'subject', day: dayKey, slot: slotKey, val: nextSubj, updatedAt: nowTs });
          }
        }
        return;
      }
    });

    // 點擊日期下方三條橫線格子，直接輸入當日早、午、晚工作
    notionCalendarGrid.addEventListener('input', (e) => {
      const inp = e.target;
      if (!inp.classList.contains('cal-slot-input')) return;
      const dayKey = inp.dataset.day;
      const slotKey = inp.dataset.slot;
      const day = findDayByKey(dayKey);
      if (day && day[slotKey]) {
        const nowTs = Date.now();
        day[slotKey].task = inp.value;
        day[slotKey].updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (isImeComposingEvent(e)) return;
        saveStateDebounced();
        if (isClassicTimerLayout()) {
          scheduleDeferredSecondaryUiSync(`slotDom-${dayKey}-${slotKey}`, () => refreshSlotDom(day, slotKey), 240);
        }
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDeltaDebounced({ kind: 'task', day: dayKey, slot: slotKey, val: inp.value, updatedAt: nowTs });
        }
      }
    });
  }

  // 3B. 每日專注大表（Woven Label 點擊開啟 Notion 快捷頁 + 相容控鈕）
  const dailyFocusTableBody = document.getElementById('dailyFocusTableBody');
  if (dailyFocusTableBody) {
    dailyFocusTableBody.addEventListener('click', (e) => {
      const openEditorEl = e.target.closest('[data-open-day-editor]');
      if (openEditorEl && openEditorEl.dataset.openDayEditor) {
        openCalendarDayEditor(openEditorEl.dataset.openDayEditor);
        return;
      }

      const jumpBtn = e.target.closest('.jump-to-daily-btn');
      if (jumpBtn && jumpBtn.dataset.jumpDay) {
        openCalendarDayEditor(jumpBtn.dataset.jumpDay);
        return;
      }

      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const dayCountdown = Number(btn.dataset.day);
      const slotKey = btn.dataset.slot;
      handleYptTimerAction(action, dayCountdown, slotKey);
    });

    dailyFocusTableBody.addEventListener('keydown', (e) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === 'Enter' || e.key === ' ') {
        const openEditorEl = e.target.closest('[data-open-day-editor]');
        if (openEditorEl && openEditorEl.dataset.openDayEditor) {
          e.preventDefault();
          openCalendarDayEditor(openEditorEl.dataset.openDayEditor);
        }
      }
    });

    // 每日專注總表：科目下拉、完成勾選、開始/結束時間、真實時長手動微調
    dailyFocusTableBody.addEventListener('change', (e) => {
      const target = e.target;
      const dayCountdown = Number(target.dataset.day);
      const day = appState.days.find(d => d.dayCountdown === dayCountdown);
      if (!day) return;

      const field = target.dataset.field;
      const slotKey = target.dataset.slot;
      const slot = slotKey ? day[slotKey] : null;
      const nowTs = Date.now();

      if (field === 'subject' && slot) {
        slot.subject = target.value;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        target.setAttribute('data-subj', slot.subject);
        saveState();
        updateActiveTimerBanner();
        renderAllStatistics();
        const editorDay = getCalendarEditorDay();
        if (editorDay && String(editorDay.dayCountdown) === String(dayCountdown)) {
          renderDailySlotsDetailed(day);
        }
        const timerDay = getTimerTargetDay();
        if (timerDay && String(timerDay.dayCountdown) === String(dayCountdown)) {
          renderQuickTimerView();
        }
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'subject', day: dayCountdown, slot: slotKey, val: slot.subject, updatedAt: nowTs });
        }
      } else if (field === 'completed' && slot) {
        slot.completed = target.checked;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        const cardEl = document.getElementById(`slot-card-${dayCountdown}-${slotKey}`);
        if (cardEl) cardEl.classList.toggle('slot-completed', slot.completed);
        saveState();
        updateSingleDayRowSummaryDom(day);
        renderAllStatistics();
        const editorDay = getCalendarEditorDay();
        if (editorDay && String(editorDay.dayCountdown) === String(dayCountdown)) {
          renderDailySlotsDetailed(day);
        }
        const timerDay = getTimerTargetDay();
        if (timerDay && String(timerDay.dayCountdown) === String(dayCountdown)) {
          renderQuickTimerView();
        }
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({
            kind: 'completed',
            day: dayCountdown,
            slot: slotKey,
            val: slot.completed,
            updatedAt: nowTs,
            label: `${day.dateDisplay} ${getSlotLabel(slotKey)}`
          });
        }
      } else if ((field === 'startTime' || field === 'endTime') && slot) {
        const normalizedTime = normalizeTimeInput(target.value);
        if (normalizedTime === null) {
          target.value = slot[field] || '';
          showToast('⚠️ 時間格式不正確，請輸入如 08:30、830 或 8:30');
          return;
        }
        slot[field] = normalizedTime;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        target.value = normalizedTime;
        // 若使用者手動輸入了開始與結束時間，且目前真實讀書時長為 0，自動試算時長
        if (slot.startTime && slot.endTime && slot.durationMinutes === 0 && slot.timerStatus === 'idle') {
          const autoMins = computeMinutesBetweenHM(slot.startTime, slot.endTime);
          if (autoMins > 0) {
            slot.durationMinutes = autoMins;
            slot.accumulatedMs = autoMins * 60000;
            const hrEl = document.getElementById(`dur-hr-${dayCountdown}-${slotKey}`);
            const minEl = document.getElementById(`dur-min-${dayCountdown}-${slotKey}`);
            const clockEl = document.getElementById(`ypt-clock-${dayCountdown}-${slotKey}`);
            if (hrEl) hrEl.value = Math.floor(autoMins / 60);
            if (minEl) minEl.value = autoMins % 60;
            if (clockEl) clockEl.textContent = formatMsToClock(slot.accumulatedMs);
          }
        }
        saveState();
        updateSingleDayRowSummaryDom(day);
        renderAllStatistics();
        const editorDay = getCalendarEditorDay();
        if (editorDay && String(editorDay.dayCountdown) === String(dayCountdown)) {
          renderDailySlotsDetailed(day);
        }
        const timerDay = getTimerTargetDay();
        if (timerDay && String(timerDay.dayCountdown) === String(dayCountdown)) {
          renderQuickTimerView();
        }
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({
            kind: 'time',
            day: dayCountdown,
            slot: slotKey,
            startTime: slot.startTime,
            endTime: slot.endTime,
            durationMinutes: slot.durationMinutes,
            updatedAt: nowTs
          });
        }
      } else if ((field === 'durationHours' || field === 'durationMins') && slot) {
        const hrEl = document.getElementById(`dur-hr-${dayCountdown}-${slotKey}`);
        const minEl = document.getElementById(`dur-min-${dayCountdown}-${slotKey}`);
        const hrs = Math.max(0, Math.min(24, parseInt(hrEl ? hrEl.value : '0', 10) || 0));
        const mins = Math.max(0, Math.min(59, parseInt(minEl ? minEl.value : '0', 10) || 0));
        if (hrEl) hrEl.value = hrs;
        if (minEl) minEl.value = mins;

        const totalManualMins = hrs * 60 + mins;
        slot.durationMinutes = totalManualMins;
        slot.accumulatedMs = totalManualMins * 60000;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (slot.timerStatus === 'running') {
          slot.lastResumeTimestamp = nowTs;
        }

        const clockEl = document.getElementById(`ypt-clock-${dayCountdown}-${slotKey}`);
        if (clockEl) clockEl.textContent = formatMsToClock(slot.accumulatedMs);

        saveState();
        updateSingleDayRowSummaryDom(day);
        updateActiveTimerBanner();
        renderAllStatistics();
        const editorDay = getCalendarEditorDay();
        if (editorDay && String(editorDay.dayCountdown) === String(dayCountdown)) {
          renderDailySlotsDetailed(day);
        }
        const timerDay = getTimerTargetDay();
        if (timerDay && String(timerDay.dayCountdown) === String(dayCountdown)) {
          renderQuickTimerView();
        }
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({
            kind: 'time',
            day: dayCountdown,
            slot: slotKey,
            startTime: slot.startTime,
            endTime: slot.endTime,
            durationMinutes: slot.durationMinutes,
            updatedAt: nowTs
          });
        }
      }
    });

    // 每日專注總表：範圍任務文字與手動時長即時輸入儲存
    dailyFocusTableBody.addEventListener('input', (e) => {
      const target = e.target;
      const dayCountdown = Number(target.dataset.day);
      const day = appState.days.find(d => d.dayCountdown === dayCountdown);
      if (!day) return;

      const field = target.dataset.field;
      const slotKey = target.dataset.slot;
      const nowTs = Date.now();

      if (field === 'task' && slotKey && day[slotKey]) {
        day[slotKey].task = target.value;
        day[slotKey].updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (isImeComposingEvent(e)) return;
        saveStateDebounced();
        const editorDay = getCalendarEditorDay();
        if (editorDay && String(editorDay.dayCountdown) === String(dayCountdown)) {
          const dailyCard = document.getElementById(`daily-card-${dayCountdown}-${slotKey}`);
          if (dailyCard) {
            const inp = dailyCard.querySelector('.daily-task-input');
            if (inp && document.activeElement !== inp) inp.value = target.value;
          }
        }
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDeltaDebounced({ kind: 'task', day: dayCountdown, slot: slotKey, val: day[slotKey].task, updatedAt: nowTs });
        }
      } else if ((field === 'durationHours' || field === 'durationMins') && slotKey && day[slotKey]) {
        const slot = day[slotKey];
        const hrEl = document.getElementById(`dur-hr-${dayCountdown}-${slotKey}`);
        const minEl = document.getElementById(`dur-min-${dayCountdown}-${slotKey}`);
        const hrs = Math.max(0, Math.min(24, parseInt(hrEl ? hrEl.value : '0', 10) || 0));
        const mins = Math.max(0, Math.min(59, parseInt(minEl ? minEl.value : '0', 10) || 0));
        const totalManualMins = hrs * 60 + mins;
        slot.durationMinutes = totalManualMins;
        slot.accumulatedMs = totalManualMins * 60000;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (slot.timerStatus === 'running') {
          slot.lastResumeTimestamp = nowTs;
        }
        const clockEl = document.getElementById(`ypt-clock-${dayCountdown}-${slotKey}`);
        if (clockEl) clockEl.textContent = formatMsToClock(slot.accumulatedMs);

        saveState();
        updateSingleDayRowSummaryDom(day);
        renderAllStatistics();
      }
    });
  }

  // 4. 頂部懸浮計時列控制按鈕
  const bannerToggleBtn = document.getElementById('bannerToggleBtn');
  const bannerStopBtn = document.getElementById('bannerStopBtn');
  const bannerJumpBtn = document.getElementById('bannerJumpBtn');

  if (bannerToggleBtn) {
    bannerToggleBtn.addEventListener('click', () => {
      const active = findActiveTimerSlot();
      if (!active) return;
      const action = active.slot.timerStatus === 'running' ? 'ypt-pause' : 'ypt-resume';
      handleYptTimerAction(action, active.day.dayCountdown, active.slotKey);
    });
  }
  if (bannerStopBtn) {
    bannerStopBtn.addEventListener('click', () => {
      const active = findActiveTimerSlot();
      if (!active) return;
      handleYptTimerAction('ypt-stop', active.day.dayCountdown, active.slotKey);
    });
  }
  if (bannerJumpBtn) {
    bannerJumpBtn.addEventListener('click', () => {
      const active = findActiveTimerSlot();
      if (!active) return;
      currentActiveDayCountdown = active.day.dayCountdown;
      switchMainTab('quick-timer');
    });
  }

  // 5A. 純粹行事曆篩選 Tabs 與搜尋框
  const phaseFilterTabs = document.getElementById('phaseFilterTabs');
  if (phaseFilterTabs) {
    phaseFilterTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-tab');
      if (!btn) return;
      phaseFilterTabs.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentPhaseFilter = btn.dataset.filter || 'all';
      renderPureCalendarTable();
    });
  }

  const searchInput = document.getElementById('searchScheduleInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      if (isImeComposingEvent(e)) return;
      currentSearchQuery = e.target.value.trim();
      scheduleDeferredSecondaryUiSync('calSearch', () => {
        if (currentCalendarViewMode === 'week') renderCalendarWeekView();
        else renderPureCalendarTable();
      }, 150);
    });
  }

  const jumpBtn = document.getElementById('jumpToTodayOrTopBtn');
  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => {
      const targetCountdown = getTodayDayCountdown();
      scrollToDayRow(targetCountdown);
    });
  }

  // 5B. 每日專注總表篩選 Tabs、科目篩選與搜尋框
  const dailyPhaseFilterTabs = document.getElementById('dailyPhaseFilterTabs');
  if (dailyPhaseFilterTabs) {
    dailyPhaseFilterTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-tab');
      if (!btn) return;
      dailyPhaseFilterTabs.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentDailyPhaseFilter = btn.dataset.filter || 'all';
      renderDailyFocusScheduleTable();
    });
  }

  const dailySubjectFilterSelect = document.getElementById('dailySubjectFilterSelect');
  if (dailySubjectFilterSelect) {
    dailySubjectFilterSelect.addEventListener('change', (e) => {
      currentDailySubjectFilter = e.target.value;
      renderDailyFocusScheduleTable();
    });
  }

  const dailySearchInput = document.getElementById('dailySearchScheduleInput');
  if (dailySearchInput) {
    dailySearchInput.addEventListener('input', (e) => {
      if (isImeComposingEvent(e)) return;
      currentDailySearchQuery = e.target.value.trim();
      scheduleDeferredSecondaryUiSync('dailySearch', () => renderDailyFocusScheduleTable(), 150);
    });
  }

  const dailyJumpBtn = document.getElementById('dailyJumpToTodayBtn');
  if (dailyJumpBtn) {
    dailyJumpBtn.addEventListener('click', () => {
      const todayCountdown = getTodayDayCountdown();
      let row = document.getElementById(`row-day-${todayCountdown}`);
      if (!row) {
        currentDailyPhaseFilter = 'all';
        currentDailySubjectFilter = '';
        currentDailySearchQuery = '';
        if (dailyPhaseFilterTabs) {
          dailyPhaseFilterTabs.querySelectorAll('.filter-tab').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
        }
        if (dailySubjectFilterSelect) dailySubjectFilterSelect.value = '';
        if (dailySearchInput) dailySearchInput.value = '';
        renderDailyFocusScheduleTable();
        row = document.getElementById(`row-day-${todayCountdown}`);
      }
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('row-pulse-highlight');
        setTimeout(() => row.classList.remove('row-pulse-highlight'), 1800);
      }
    });
  }

  // 6. 展開/收合統計面板（若存在）
  const toggleDashboardBtn = document.getElementById('toggleDashboardBtn');
  if (toggleDashboardBtn) {
    toggleDashboardBtn.addEventListener('click', () => {
      isDashboardCollapsed = !isDashboardCollapsed;
      const dash = document.getElementById('dashboardSection');
      if (dash) {
        dash.style.display = isDashboardCollapsed ? 'none' : 'flex';
      }
      toggleDashboardBtn.textContent = isDashboardCollapsed ? '展開統計面板' : '收合統計面板';
    });
  }

  // 7. 帶入原表預排範圍（時間與打勾維持不動或歸零）
  const loadPdfPlanBtn = document.getElementById('loadPdfPlanBtn');
  if (loadPdfPlanBtn) {
    loadPdfPlanBtn.addEventListener('click', () => {
      const nowTs = Date.now();
      appState.days.forEach(day => {
        const mmdd = day.isoDate.slice(5);
        const pre = PDF_PREPLANNED_DATA[mmdd];
        if (!pre) return;
        if (!day.calendar && !day.calendarUpdatedAt && pre.calendar) {
          day.calendar = pre.calendar;
          day.calendarUpdatedAt = nowTs;
        }
        SLOT_KEYS.forEach(({ key }) => {
          if (!day[key].subject && pre[key][0]) {
            day[key].subject = pre[key][0];
            day[key].updatedAt = nowTs;
          }
          if (!day[key].task && pre[key][1]) {
            day[key].task = pre[key][1];
            day[key].updatedAt = nowTs;
          }
        });
      });
      appState.updatedAt = nowTs;
      saveState();
      renderMainScheduleTable();
      renderAllStatistics();
      showToast('🌸 已帶入原 Numbers 表 11/1~12/7 之預排科目與範圍（時間與打勾紀錄維持不變）');
    });
  }

  // 8. JSON 匯出與匯入備份功能
  const exportBtn = document.getElementById('exportJsonBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportJsonBackup);
  }

  const importInput = document.getElementById('importJsonInput');
  if (importInput) {
    importInput.addEventListener('change', importJsonBackup);
  }

  // 9. 全新重置按鈕
  const resetAllBtn = document.getElementById('resetAllBtn');
  if (resetAllBtn) {
    resetAllBtn.addEventListener('click', () => {
      const confirmed = window.confirm(
        '確定要將所有讀書時間、計時器與打勾紀錄「從零開始重新計算」嗎？\n\n（將重置 11/8~1/26 共 80 天的開始/結束時間、真實讀書時長與打勾；已填寫的科目、範圍、行事曆與小櫻目標會保留。建議先「匯出 JSON」備份）'
      );
      if (!confirmed) return;
      const nowTs = Date.now();
      appState.days.forEach(day => {
        SLOT_KEYS.forEach(({ key }) => {
          day[key] = createEmptySlot(day[key].subject, day[key].task);
          day[key].updatedAt = nowTs;
        });
      });
      appState.updatedAt = nowTs;
      saveState();
      renderPhasesConfig();
      renderMainScheduleTable();
      renderFullDashboard();
      renderQuickTimerView();
      renderDailyPlanView();
      updateActiveTimerBanner();
      showToast('✨ 已將 80 天所有時間、計時器與打勾紀錄全新重置為 0（科目、範圍、行事曆與目標保留）');
    });
  }

  // 10. 主要分頁導航切換（首頁、快捷計時、行事曆、每日專注、統計列表）
  const mainTabsNav = document.getElementById('mainTabsNav');
  if (mainTabsNav) {
    mainTabsNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab-nav-btn');
      if (btn && btn.dataset.tab) {
        switchMainTab(btn.dataset.tab);
      }
    });
  }

  // 10B. 頂欄 5 款服裝布料配色 Swatch 切換
  const themeSwatchSwitcher = document.getElementById('themeSwatchSwitcher');
  if (themeSwatchSwitcher) {
    themeSwatchSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-theme-choice]');
      if (!btn || !btn.dataset.themeChoice) return;
      switchThemeMode(btn.dataset.themeChoice);
    });
  }

  // 10B-2. 全域 Click-to-Edit 原地重新命名（計畫標題、各區副標題、所有科目名稱）
  function activateInlineRename(el) {
    if (!el || el.querySelector('.inline-edit-input')) return;
    const originalText = el.textContent.trim();
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'inline-edit-input';
    inp.value = originalText;
    inp.setAttribute('aria-label', el.getAttribute('aria-label') || '編輯名稱');

    el.textContent = '';
    el.appendChild(inp);
    inp.focus();
    inp.select();

    let finished = false;
    let isComposingInline = false;
    let lastCompositionEndTs = 0;
    const finish = (commit) => {
      if (finished) return;
      finished = true;
      const val = inp.value;
      el.textContent = commit ? (val.trim() || originalText) : originalText;
      if (commit) {
        commitInlineRenameTarget(el, val);
      }
    };

    inp.addEventListener('compositionstart', () => { isComposingInline = true; });
    inp.addEventListener('compositionend', () => {
      isComposingInline = false;
      lastCompositionEndTs = Date.now();
    });
    inp.addEventListener('click', (ev) => ev.stopPropagation());
    inp.addEventListener('keydown', (ev) => {
      if (isComposingInline || isImeComposingEvent(ev)) return;
      if (ev.key === 'Enter') {
        // 防護 macOS Safari 在中文注音確認選字後數毫秒內補發 Enter 的競態
        if (Date.now() - lastCompositionEndTs < 40) return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    });
    inp.addEventListener('blur', () => finish(true));
  }

  document.addEventListener('click', (e) => {
    const editableEl = e.target.closest('.inline-editable');
    if (editableEl) {
      e.stopPropagation();
      activateInlineRename(editableEl);
      return;
    }
    if (openSwatchPickerSubjectId && !e.target.closest('.subj-swatch-trigger, .subj-swatch-palette')) {
      openSwatchPickerSubjectId = null;
      renderQuickSubjectsGrid(getTimerTargetDay());
      renderHomeSubjectStatusGrid();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (isImeComposingEvent(e)) return;
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('inline-editable')) {
      e.preventDefault();
      activateInlineRename(e.target);
    }
  });

  // 全域輸入完成防護：組字結束立即排程防抖存檔；離開輸入框時立即寫入並套用任何延後中的遠端畫面更新
  document.addEventListener('compositionend', (e) => {
    const target = e.target;
    if (!target) return;
    if (target.id === 'searchScheduleInput') {
      currentSearchQuery = target.value.trim();
      scheduleDeferredSecondaryUiSync('calSearch', () => {
        if (currentCalendarViewMode === 'week') renderCalendarWeekView();
        else renderPureCalendarTable();
      }, 120);
    } else if (target.id === 'dailySearchScheduleInput') {
      currentDailySearchQuery = target.value.trim();
      scheduleDeferredSecondaryUiSync('dailySearch', () => renderDailyFocusScheduleTable(), 120);
    } else if (target.id === 'studyNotesSearchInput') {
      currentNoteSearchQuery = target.value;
      scheduleDeferredSecondaryUiSync('notesSearch', () => renderStudyNotesSection(), 120);
    } else if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      saveStateDebounced();
    }
  });

  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!isUserEditingText()) {
        flushPendingSaveState();
        applyPendingRemoteRenderIfIdle();
      }
    }, 0);
  });

  // 10C. 第 1 頁：首頁（#tabHome）互動處理
  const toggleCoverPickerBtn = document.getElementById('toggleCoverPickerBtn');
  const closeCoverPickerBtn = document.getElementById('closeCoverPickerBtn');
  const coverPickerPopover = document.getElementById('coverPickerPopover');

  if (toggleCoverPickerBtn && coverPickerPopover) {
    toggleCoverPickerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      coverPickerPopover.classList.toggle('hidden');
    });
  }
  if (closeCoverPickerBtn && coverPickerPopover) {
    closeCoverPickerBtn.addEventListener('click', () => {
      coverPickerPopover.classList.add('hidden');
    });
  }
  if (coverPickerPopover) {
    coverPickerPopover.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  }

  const coverPresetsGrid = document.getElementById('coverPresetsGrid');
  if (coverPresetsGrid) {
    coverPresetsGrid.addEventListener('click', (e) => {
      const item = e.target.closest('.cover-preset-item');
      if (item && item.dataset.coverId) {
        const nowTs = Date.now();
        appState.homeCover = item.dataset.coverId;
        appState.homeCoverUpdatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        applyHomeCover();
        showToast(`已更換背景看板：${item.title || ''}`);
        if (!isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'homeCover', val: appState.homeCover, updatedAt: nowTs });
          broadcastFullStateToRoom();
        }
      }
    });
  }

  const applyCustomCoverUrlBtn = document.getElementById('applyCustomCoverUrlBtn');
  const customCoverUrlInput = document.getElementById('customCoverUrlInput');
  if (applyCustomCoverUrlBtn && customCoverUrlInput) {
    applyCustomCoverUrlBtn.addEventListener('click', () => {
      const url = customCoverUrlInput.value.trim();
      if (!url) {
        showToast('⚠️ 請先輸入圖片網址');
        return;
      }
      if (!isValidImageUrl(url)) {
        showToast('⚠️ 請輸入有效的 https:// 或 http:// 圖片網址');
        return;
      }
      const nowTs = Date.now();
      appState.homeCover = 'url:' + url;
      appState.homeCoverUpdatedAt = nowTs;
      appState.updatedAt = nowTs;
      try { localStorage.setItem('sakura_custom_cover_v1', appState.homeCover); } catch (e) {}
      saveState();
      applyHomeCover();
      showToast('🎨 已成功套用自訂圖片背板！');
      if (currentRoomId && !isReceivingRemoteUpdate) {
        broadcastRoomDelta({ kind: 'homeCover', val: appState.homeCover, updatedAt: nowTs });
        broadcastFullStateToRoom();
      }
    });
  }

  /**
   * 壓縮上傳之首頁看板圖片為高畫質羽量 JPEG 格式（支援寬達 1440px 視網膜螢幕與行動裝置零差異）
   */
  function compressCoverImageFile(file, maxWidth = 1440, maxHeight = 720, quality = 0.76) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('未選擇圖片檔案'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('讀取圖片檔案失敗'));
      reader.onload = (evt) => {
        const img = new Image();
        img.onerror = () => reject(new Error('解析圖片檔案失敗'));
        img.onload = () => {
          let w = img.width || 1440;
          let h = img.height || 720;
          const scale = Math.min(maxWidth / w, maxHeight / h, 1);
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Canvas 繪圖元件無法初始化'));
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        };
        img.src = evt.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  const customCoverFileInput = document.getElementById('customCoverFileInput');
  if (customCoverFileInput) {
    customCoverFileInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 15 * 1024 * 1024) {
        showToast('⚠️ 圖片過大（請選擇 15MB 以內的圖片）');
        return;
      }
      showToast('⏳ 正在壓縮並同步背景看板至所有裝置...');
      try {
        const compressed = await compressCoverImageFile(file, 1440, 720, 0.76);
        const nowTs = Date.now();
        appState.homeCover = compressed;
        appState.homeCoverUpdatedAt = nowTs;
        appState.homeCoverFit = 'contain'; // 預設完整全圖，保證手機與電腦截圖顯示完全相同
        appState.homeCoverPosition = 'center';
        appState.updatedAt = nowTs;
        try { localStorage.setItem('sakura_custom_cover_v1', compressed); } catch (e) {}
        saveState();
        applyHomeCover();
        showToast('📁 已成功上傳並同步自訂封面至所有裝置！');
        if (!isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'homeCover', val: appState.homeCover, fit: 'contain', position: 'center', updatedAt: nowTs });
          broadcastFullStateToRoom();
        }
      } catch (err) {
        console.error('Cover upload compression error:', err);
        showToast('⚠️ 圖片處理失敗，請重試');
      }
    });
  }

  // 跨裝置背板顯示比例微調（完整全圖 vs 滿版裁切）
  const coverFitPills = document.getElementById('coverFitPills');
  if (coverFitPills) {
    coverFitPills.addEventListener('click', (e) => {
      const btn = e.target.closest('.cover-pill-btn');
      if (btn && btn.dataset.fitChoice) {
        appState.homeCoverFit = btn.dataset.fitChoice;
        appState.updatedAt = Date.now();
        saveState();
        applyHomeCover();
        showToast(appState.homeCoverFit === 'contain' ? '🖼️ 已切換為「完整全圖」模式（手機與電腦畫面統一不裁切）' : '✂️ 已切換為「滿版裁切」模式');
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'homeCoverSettings', fit: appState.homeCoverFit, position: appState.homeCoverPosition, updatedAt: Date.now() });
          broadcastFullStateToRoom();
        }
      }
    });
  }

  // 滿版裁切視角對齊焦點微調（偏上 / 置中 / 偏下）
  const coverPositionPills = document.getElementById('coverPositionPills');
  if (coverPositionPills) {
    coverPositionPills.addEventListener('click', (e) => {
      const btn = e.target.closest('.cover-pill-btn');
      if (btn && btn.dataset.posChoice) {
        appState.homeCoverPosition = btn.dataset.posChoice;
        appState.updatedAt = Date.now();
        saveState();
        applyHomeCover();
        showToast(`🎯 已調整視角焦點為：${btn.textContent.trim()}`);
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'homeCoverSettings', fit: appState.homeCoverFit, position: appState.homeCoverPosition, updatedAt: Date.now() });
          broadcastFullStateToRoom();
        }
      }
    });
  }

  const homePrevDayBtn = document.getElementById('homePrevDayBtn');
  if (homePrevDayBtn) {
    homePrevDayBtn.addEventListener('click', () => {
      const cur = getHomeActiveDay();
      if (typeof cur.dayCountdown === 'number') {
        homeActiveDayCountdown = Math.min(80, cur.dayCountdown + 1);
      } else {
        const d = new Date(cur.isoDate);
        d.setDate(d.getDate() - 1);
        homeActiveDayCountdown = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      renderHomeView();
    });
  }
  const homeNextDayBtn = document.getElementById('homeNextDayBtn');
  if (homeNextDayBtn) {
    homeNextDayBtn.addEventListener('click', () => {
      const cur = getHomeActiveDay();
      if (typeof cur.dayCountdown === 'number') {
        homeActiveDayCountdown = Math.max(1, cur.dayCountdown - 1);
      } else {
        const d = new Date(cur.isoDate);
        d.setDate(d.getDate() + 1);
        homeActiveDayCountdown = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      renderHomeView();
    });
  }
  const homeTodayBtn = document.getElementById('homeTodayBtn');
  if (homeTodayBtn) {
    homeTodayBtn.addEventListener('click', () => {
      homeActiveDayCountdown = getTodayDayCountdown();
      renderHomeView();
    });
  }

  const homeSlotsList = document.getElementById('homeSlotsList');
  if (homeSlotsList) {
    homeSlotsList.addEventListener('change', (e) => {
      const target = e.target;
      const dayKey = target.dataset.day;
      const slotKey = target.dataset.slot;
      const day = findDayByKey(dayKey);
      if (!day || !day[slotKey]) return;
      const slot = day[slotKey];
      const nowTs = Date.now();

      if (target.classList.contains('home-slot-checkbox')) {
        slot.completed = target.checked;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        refreshSlotDom(day, slotKey);
        updateSingleDayRowSummaryDom(day);
        renderHomeView();
        renderQuickTimerView();
        renderDailyPlanView();
        renderAllStatistics();
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'completed', day: dayKey, slot: slotKey, val: slot.completed, updatedAt: nowTs, label: `${day.dateDisplay} ${getSlotLabel(slotKey)}` });
        }
      } else if (target.classList.contains('home-slot-subj')) {
        slot.subject = target.value;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        refreshSlotDom(day, slotKey);
        renderHomeView();
        renderQuickTimerView();
        renderDailyPlanView();
        renderAllStatistics();
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'subject', day: dayKey, slot: slotKey, val: slot.subject, updatedAt: nowTs });
        }
      }
    });

    homeSlotsList.addEventListener('input', (e) => {
      const target = e.target;
      if (target.classList.contains('home-slot-task')) {
        const dayKey = target.dataset.day;
        const slotKey = target.dataset.slot;
        const day = findDayByKey(dayKey);
        if (!day || !day[slotKey]) return;
        const nowTs = Date.now();
        day[slotKey].task = target.value;
        day[slotKey].updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (isImeComposingEvent(e)) return;
        saveStateDebounced();
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDeltaDebounced({ kind: 'task', day: dayKey, slot: slotKey, val: target.value, updatedAt: nowTs });
        }
      }
    });
  }

  /** Sync calendar memo UI elements without stealing focus or rebuilding hidden calendar DOM on every keystroke. */
  function syncCalendarMemoUi(day, sourceInput) {
    if (!day) return;
    const dailyInp = document.getElementById('dailyCalendarInput');
    if (dailyInp && sourceInput !== dailyInp && document.activeElement !== dailyInp && String(calendarEditorDayKey) === String(day.dayCountdown)) {
      dailyInp.value = day.calendar || '';
    }
    const homeDay = getHomeActiveDay();
    const homeInp = document.getElementById('homeCalendarMemoInput');
    if (homeInp && sourceInput !== homeInp && document.activeElement !== homeInp && homeDay && String(homeDay.dayCountdown) === String(day.dayCountdown)) {
      homeInp.value = day.calendar || '';
    }
    scheduleDeferredSecondaryUiSync('calendarMemoUi', () => {
      if (currentActiveTab === 'home') {
        renderHomeUpcomingList();
      } else if (currentActiveTab === 'calendar-schedule' && currentCalendarViewMode === 'month') {
        const dayModal = document.getElementById('notionDayModal');
        const modalOpen = dayModal && !dayModal.classList.contains('hidden');
        if (!modalOpen && !isElementContainingActiveFocus('notionCalendarGrid')) {
          renderPureCalendarTable();
        }
      } else if (currentActiveTab === 'daily-plan' && !isElementContainingActiveFocus('dailyFocusTableBody')) {
        renderDailyFocusScheduleTable();
      }
    }, 260);
  }

  /** Persist, sync UI, and broadcast a local memo edit or deletion with a fresh timestamp. */
  function updateCalendarMemoForDay(day, rawVal, sourceInput = null, isComposing = false) {
    if (!day) return;
    const nowTs = Date.now();
    day.calendar = rawVal;
    day.calendarUpdatedAt = nowTs;
    appState.updatedAt = nowTs;
    if (isComposing) return;
    saveStateDebounced();
    syncCalendarMemoUi(day, sourceInput);
    if (currentRoomId && !isReceivingRemoteUpdate) {
      broadcastRoomDeltaDebounced({ kind: 'calendar', day: day.dayCountdown, val: day.calendar, updatedAt: nowTs });
    }
  }

  const homeCalendarMemoInput = document.getElementById('homeCalendarMemoInput');
  if (homeCalendarMemoInput) {
    homeCalendarMemoInput.addEventListener('input', (e) => {
      updateCalendarMemoForDay(getHomeActiveDay(), e.target.value, e.target, isImeComposingEvent(e));
    });
  }

  const homeUpcomingList = document.getElementById('homeUpcomingList');
  if (homeUpcomingList) {
    homeUpcomingList.addEventListener('click', (e) => {
      const item = e.target.closest('[data-home-jump-day]');
      if (item && item.dataset.homeJumpDay) {
        openCalendarDayEditor(item.dataset.homeJumpDay);
        switchMainTab('calendar-schedule');
      }
    });
  }

  // 10D. 第一頁：快速排程 (Quick Add)、額外待辦、順延與考科考期設定
  const quickAddDateInput = document.getElementById('quickAddDateInput');
  const quickAddSlotSelect = document.getElementById('quickAddSlotSelect');
  const quickAddSubjectSelect = document.getElementById('quickAddSubjectSelect');
  const quickAddTaskInput = document.getElementById('quickAddTaskInput');
  const quickAddSubmitBtn = document.getElementById('quickAddSubmitBtn');
  const quickAddSetTodayBtn = document.getElementById('quickAddSetTodayBtn');
  const quickAddSetTomorrowBtn = document.getElementById('quickAddSetTomorrowBtn');

  if (quickAddSetTodayBtn && quickAddDateInput) {
    quickAddSetTodayBtn.addEventListener('click', () => {
      quickAddDateInput.value = getTodayIsoString();
    });
  }
  if (quickAddSetTomorrowBtn && quickAddDateInput) {
    quickAddSetTomorrowBtn.addEventListener('click', () => {
      const eff = getEffectiveStudyDate();
      const tmr = new Date(eff.getFullYear(), eff.getMonth(), eff.getDate() + 1);
      quickAddDateInput.value = `${tmr.getFullYear()}-${String(tmr.getMonth() + 1).padStart(2, '0')}-${String(tmr.getDate()).padStart(2, '0')}`;
    });
  }
  const triggerQuickAddFromUi = () => {
    const targetIso = (quickAddDateInput && quickAddDateInput.value) ? quickAddDateInput.value : (getHomeActiveDay() ? getHomeActiveDay().isoDate : getTodayIsoString());
    const slotChoice = (quickAddSlotSelect && quickAddSlotSelect.value) ? quickAddSlotSelect.value : 'auto';
    const subj = (quickAddSubjectSelect && quickAddSubjectSelect.value) ? quickAddSubjectSelect.value : '';
    const taskVal = quickAddTaskInput ? quickAddTaskInput.value : '';
    const res = addQuickScheduleTask(targetIso, slotChoice, subj, taskVal);
    if (res && quickAddTaskInput) {
      quickAddTaskInput.value = '';
    }
  };
  if (quickAddSubmitBtn) {
    quickAddSubmitBtn.addEventListener('click', triggerQuickAddFromUi);
  }
  if (quickAddTaskInput) {
    quickAddTaskInput.addEventListener('keydown', (e) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerQuickAddFromUi();
      }
    });
  }

  const homeSubjectStatusGrid = document.getElementById('homeSubjectStatusGrid');
  if (homeSubjectStatusGrid) {
    homeSubjectStatusGrid.addEventListener('click', (e) => {
      const choiceDot = e.target.closest('[data-set-swatch-subject]');
      if (choiceDot) {
        e.stopPropagation();
        const subjId = choiceDot.dataset.setSwatchSubject;
        const swatchChoice = choiceDot.dataset.swatchChoice;
        openSwatchPickerSubjectId = null;
        setSubjectEntitySwatch(subjId, swatchChoice);
        return;
      }
      const swatchTrigger = e.target.closest('[data-toggle-swatch-picker]');
      if (swatchTrigger) {
        e.stopPropagation();
        const targetId = swatchTrigger.dataset.toggleSwatchPicker;
        openSwatchPickerSubjectId = (openSwatchPickerSubjectId === targetId) ? null : targetId;
        renderHomeSubjectStatusGrid();
      }
    });
    homeSubjectStatusGrid.addEventListener('change', (e) => {
      const inp = e.target.closest('input[data-subject-exam-id]');
      if (!inp) return;
      const subjId = inp.dataset.subjectExamId;
      const newDate = inp.value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;
      const entity = findSubjectEntity(subjId);
      if (entity) {
        const nowTs = Date.now();
        entity.examDate = newDate;
        entity.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        renderHomeSubjectStatusGrid();
        showToast(`已更新「${entity.name}」目標考期為 ${newDate}`);
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'subjectEntity', id: entity.id, name: entity.name, swatch: entity.swatch, examDate: entity.examDate, updatedAt: nowTs });
        }
      }
    });
  }

  // 第一頁與彈窗「每日行程狀態標籤」與「快速複製排程」監聽
  const duplicateToNextDayBtn = document.getElementById('duplicateToNextDayBtn');
  const duplicateToDateBtn = document.getElementById('duplicateToDateBtn');
  const duplicateTargetDateInput = document.getElementById('duplicateTargetDateInput');

  if (duplicateToNextDayBtn) {
    duplicateToNextDayBtn.addEventListener('click', () => {
      const srcDay = getCalendarEditorDay();
      if (srcDay) {
        duplicateDayScheduleToDate(srcDay.dayCountdown, getNextIsoDate(srcDay.isoDate));
      }
    });
  }
  if (duplicateToDateBtn) {
    duplicateToDateBtn.addEventListener('click', () => {
      const srcDay = getCalendarEditorDay();
      const targetIso = duplicateTargetDateInput ? duplicateTargetDateInput.value : '';
      if (srcDay && targetIso) {
        duplicateDayScheduleToDate(srcDay.dayCountdown, targetIso);
      } else {
        showToast('請先選擇要複製前往的目標日期');
      }
    });
  }

  const homeOverdueQuickHint = document.getElementById('homeOverdueQuickHint');
  if (homeOverdueQuickHint) {
    homeOverdueQuickHint.addEventListener('click', (e) => {
      if (e.target.closest('[data-jump-overdue-cal]')) {
        switchMainTab('calendar-schedule');
      }
    });
  }

  // 全域委派：順延至今日按鈕、設定行程狀態標籤 (data-set-day-tag)、複製隔天 (data-dup-next-day) 與額外待辦操作
  document.addEventListener('click', (e) => {
    const dayTagBtn = e.target.closest('[data-set-day-tag]');
    if (dayTagBtn) {
      e.preventDefault();
      updateDayStatusTag(dayTagBtn.dataset.day, dayTagBtn.dataset.setDayTag || '');
      return;
    }
    const dupNextBtn = e.target.closest('[data-dup-next-day]');
    if (dupNextBtn) {
      e.preventDefault();
      const srcDay = findDayByKey(dupNextBtn.dataset.dupNextDay);
      if (srcDay) {
        duplicateDayScheduleToDate(srcDay.dayCountdown, getNextIsoDate(srcDay.isoDate));
      }
      return;
    }
    const rollModeBtn = e.target.closest('[data-rollover-mode]');
    if (rollModeBtn) {
      e.preventDefault();
      currentRolloverTargetMode = rollModeBtn.dataset.rolloverMode || 'today';
      renderOverdueRolloverBanner();
      if (currentRolloverTargetMode === 'custom') {
        const customInp = document.getElementById('rolloverCustomDateInput');
        if (customInp) setTimeout(() => customInp.focus(), 20);
      }
      return;
    }
    const rollAllBtn = e.target.closest('[data-rollover-all]');
    if (rollAllBtn) {
      e.preventDefault();
      const targetIso = resolveRolloverTargetIso();
      const targetLabel = getRolloverTargetShortLabel();
      const count = getOverdueIncompleteItems(currentCalendarSubjectFilter).length;
      if (count > 1 && typeof window.confirm === 'function') {
        if (!window.confirm(`確定要將 ${count} 項過期未完成排程全部順延至${targetLabel}嗎？（也可以點下方單一排程旁的按鈕逐筆順延）`)) {
          return;
        }
      }
      rolloverAllOverdueToTargetDate(targetIso);
      return;
    }
    const rollBtn = e.target.closest('[data-rollover-day]');
    if (rollBtn) {
      e.preventDefault();
      const dayKey = rollBtn.dataset.rolloverDay;
      const slotKey = rollBtn.dataset.rolloverSlot || '';
      const extraId = rollBtn.dataset.rolloverExtraId || '';
      const targetIso = resolveRolloverTargetIso();
      rolloverTaskToTargetDate(dayKey, targetIso, slotKey, extraId, false);
      return;
    }
    const delExtraBtn = e.target.closest('[data-del-extra-id]');
    if (delExtraBtn) {
      e.preventDefault();
      const dayKey = delExtraBtn.dataset.delExtraDay;
      const extraId = delExtraBtn.dataset.delExtraId;
      const day = findDayByKey(dayKey);
      if (day && Array.isArray(day.extraTasks)) {
        const t = day.extraTasks.find(item => item && item.id === extraId);
        if (t) {
          const nowTs = Date.now();
          t.deleted = true;
          t.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderHomeView();
          renderMainScheduleTable();
          showToast('已刪除待辦事項', {
            actionLabel: '復原',
            onAction: () => {
              const undoTs = Date.now();
              t.deleted = false;
              t.updatedAt = undoTs;
              appState.updatedAt = undoTs;
              saveState();
              renderHomeView();
              renderMainScheduleTable();
              showToast('已復原待辦事項');
            }
          });
        }
      }
    }
  });

  document.addEventListener('change', (e) => {
    const target = e.target;
    if (target && target.id === 'rolloverCustomDateInput' && target.value) {
      currentRolloverCustomIso = target.value;
      currentRolloverTargetMode = 'custom';
      renderOverdueRolloverBanner();
    }
  });

  document.addEventListener('change', (e) => {
    const target = e.target;
    if (target.classList && target.classList.contains('week-day-tag-select')) {
      updateDayStatusTag(target.dataset.dayTagSelect, target.value);
      return;
    }
    if (target.classList && target.classList.contains('extra-task-checkbox')) {
      const dayKey = target.dataset.day;
      const extraId = target.dataset.extraTaskId;
      const day = findDayByKey(dayKey);
      if (day && Array.isArray(day.extraTasks)) {
        const t = day.extraTasks.find(item => item && item.id === extraId && !item.deleted);
        if (t) {
          const nowTs = Date.now();
          t.completed = Boolean(target.checked);
          t.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderHomeView();
          renderMainScheduleTable();
        }
      }
    } else if (target.classList && target.classList.contains('week-slot-checkbox')) {
      const dayKey = target.dataset.day;
      const slotKey = target.dataset.slot;
      const day = findDayByKey(dayKey);
      if (day && day[slotKey]) {
        const nowTs = Date.now();
        day[slotKey].completed = Boolean(target.checked);
        day[slotKey].updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        refreshSlotDom(day, slotKey);
        updateSingleDayRowSummaryDom(day);
        renderHomeView();
        renderMainScheduleTable();
        renderQuickTimerView();
        renderAllStatistics();
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({ kind: 'completed', day: dayKey, slot: slotKey, val: day[slotKey].completed, updatedAt: nowTs, label: `${day.dateDisplay} ${getSlotLabel(slotKey)}` });
        }
      }
    }
  });

  document.addEventListener('input', (e) => {
    const target = e.target;
    if (target.classList && target.classList.contains('extra-task-input')) {
      const dayKey = target.dataset.day;
      const extraId = target.dataset.extraTaskId;
      const day = findDayByKey(dayKey);
      if (day && Array.isArray(day.extraTasks)) {
        const t = day.extraTasks.find(item => item && item.id === extraId && !item.deleted);
        if (t) {
          const nowTs = Date.now();
          t.task = target.value;
          t.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          if (isImeComposingEvent(e)) return;
          saveStateDebounced();
        }
      }
    } else if (target.classList && target.classList.contains('week-memo-input')) {
      const dayKey = target.dataset.weekMemoDay;
      const day = findDayByKey(dayKey);
      if (day) {
        updateCalendarMemoForDay(day, target.value, target, isImeComposingEvent(e));
      }
    }
  });



  // 11. 左欄（即時專注計時與科目管理）互動處理
  const quickGrid = document.getElementById('quickSubjectsGrid');
  if (quickGrid) {
    quickGrid.addEventListener('click', (e) => {
      const choiceDot = e.target.closest('[data-set-swatch-subject]');
      if (choiceDot) {
        e.stopPropagation();
        const subjId = choiceDot.dataset.setSwatchSubject;
        const swatchChoice = choiceDot.dataset.swatchChoice;
        openSwatchPickerSubjectId = null;
        setSubjectEntitySwatch(subjId, swatchChoice);
        return;
      }

      const swatchTrigger = e.target.closest('[data-toggle-swatch-picker]');
      if (swatchTrigger) {
        e.stopPropagation();
        const targetId = swatchTrigger.dataset.toggleSwatchPicker;
        openSwatchPickerSubjectId = (openSwatchPickerSubjectId === targetId) ? null : targetId;
        renderQuickSubjectsGrid(getTimerTargetDay());
        return;
      }

      if (e.target.closest('.inline-editable, .inline-edit-input')) {
        return;
      }

      const btn = e.target.closest('.quick-subj-btn');
      if (btn && btn.dataset.quickSubject) {
        handleQuickSubjectClick(btn.dataset.quickSubject);
      }
    });
  }

  const quickPauseResumeBtn = document.getElementById('quickPauseResumeBtn');
  if (quickPauseResumeBtn) {
    quickPauseResumeBtn.addEventListener('click', () => {
      const active = findActiveTimerSlot();
      if (!active) return;
      const action = active.slot.timerStatus === 'running' ? 'ypt-pause' : 'ypt-resume';
      handleYptTimerAction(action, active.day.dayCountdown, active.slotKey);
    });
  }

  const quickStopBtn = document.getElementById('quickStopBtn');
  if (quickStopBtn) {
    quickStopBtn.addEventListener('click', () => {
      const active = findActiveTimerSlot();
      if (!active) return;
      handleYptTimerAction('ypt-stop', active.day.dayCountdown, active.slotKey);
    });
  }

  const quickSwitchDayBtn = document.getElementById('quickSwitchDayBtn');
  if (quickSwitchDayBtn) {
    quickSwitchDayBtn.addEventListener('click', () => {
      currentActiveDayCountdown = getTodayDayCountdown();
      renderQuickTimerView();
      showToast('已鎖定為今日真實時刻');
    });
  }

  const quickJumpToDailyBtn = document.getElementById('quickJumpToDailyBtn');
  if (quickJumpToDailyBtn) {
    quickJumpToDailyBtn.addEventListener('click', () => {
      const targetDay = getTimerTargetDay();
      switchMainTab('daily-plan');
      if (targetDay) scrollToDayRow(targetDay.dayCountdown);
    });
  }

  // 12. 分頁 3（Notion 行事曆）子視圖切換與月份導航
  const calMonthTabs = document.getElementById('calMonthTabs');
  if (calMonthTabs) {
    calMonthTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.month-tab');
      if (tab && tab.dataset.month) {
        currentCalendarMonth = tab.dataset.month;
        renderPureCalendarTable();
      }
    });
  }

  const calPrevMonthBtn = document.getElementById('calPrevMonthBtn');
  if (calPrevMonthBtn) {
    calPrevMonthBtn.addEventListener('click', () => {
      const [y, m] = currentCalendarMonth.split('-').map(Number);
      let newY = y;
      let newM = m - 1;
      if (newM < 1) { newM = 12; newY -= 1; }
      currentCalendarMonth = `${newY}-${String(newM).padStart(2, '0')}`;
      renderPureCalendarTable();
    });
  }

  const calNextMonthBtn = document.getElementById('calNextMonthBtn');
  if (calNextMonthBtn) {
    calNextMonthBtn.addEventListener('click', () => {
      const [y, m] = currentCalendarMonth.split('-').map(Number);
      let newY = y;
      let newM = m + 1;
      if (newM > 12) { newM = 1; newY += 1; }
      currentCalendarMonth = `${newY}-${String(newM).padStart(2, '0')}`;
      renderPureCalendarTable();
    });
  }

  const calTodayMonthBtn = document.getElementById('calTodayMonthBtn');
  if (calTodayMonthBtn) {
    calTodayMonthBtn.addEventListener('click', () => {
      const eff = getEffectiveStudyDate();
      const ym = `${eff.getFullYear()}-${String(eff.getMonth() + 1).padStart(2, '0')}`;
      currentCalendarMonth = ['2026-11', '2026-12', '2027-01'].includes(ym) ? ym : '2026-11';
      currentCalendarWeekStartIso = getMondayIsoForDate(eff);
      renderPureCalendarTable();
      renderCalendarWeekView();
    });
  }

  const calViewModeSwitcher = document.getElementById('calViewModeSwitcher');
  if (calViewModeSwitcher) {
    calViewModeSwitcher.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cal-view]');
      if (btn && btn.dataset.calView) {
        setCalendarViewMode(btn.dataset.calView);
      }
    });
  }

  const calSubjectFilterBar = document.getElementById('calSubjectFilterBar');
  if (calSubjectFilterBar) {
    calSubjectFilterBar.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-cal-subj]');
      if (!pill) return;
      const subj = pill.dataset.calSubj || '';
      currentCalendarSubjectFilter = (currentCalendarSubjectFilter === subj && subj !== '') ? '' : subj;
      renderMainScheduleTable();
    });
  }

  const calPrevWeekBtn = document.getElementById('calPrevWeekBtn');
  if (calPrevWeekBtn) {
    calPrevWeekBtn.addEventListener('click', () => {
      const base = currentCalendarWeekStartIso || getMondayIsoForDate(getEffectiveStudyDate());
      const [y, m, d] = base.split('-').map(Number);
      const dt = new Date(y, m - 1, d - 7);
      currentCalendarWeekStartIso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      renderCalendarWeekView();
    });
  }

  const calNextWeekBtn = document.getElementById('calNextWeekBtn');
  if (calNextWeekBtn) {
    calNextWeekBtn.addEventListener('click', () => {
      const base = currentCalendarWeekStartIso || getMondayIsoForDate(getEffectiveStudyDate());
      const [y, m, d] = base.split('-').map(Number);
      const dt = new Date(y, m - 1, d + 7);
      currentCalendarWeekStartIso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      renderCalendarWeekView();
    });
  }

  const calendarWeekGrid = document.getElementById('calendarWeekGrid');
  if (calendarWeekGrid) {
    calendarWeekGrid.addEventListener('click', (e) => {
      const openEditorEl = e.target.closest('[data-open-day-editor]');
      if (openEditorEl) {
        openCalendarDayEditor(openEditorEl.dataset.openDayEditor);
        return;
      }
      const cycleSubjEl = e.target.closest('[data-cycle-subj-day]');
      if (cycleSubjEl) {
        const dayKey = cycleSubjEl.dataset.cycleSubjDay;
        const slotKey = cycleSubjEl.dataset.cycleSubjSlot;
        const day = findDayByKey(dayKey);
        if (day && day[slotKey]) {
          const subjectChoices = getSubjectOptionsList();
          const curSubj = day[slotKey].subject || '';
          const nextSubj = subjectChoices[(subjectChoices.indexOf(curSubj) + 1) % subjectChoices.length];
          const nowTs = Date.now();
          day[slotKey].subject = nextSubj;
          day[slotKey].updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderMainScheduleTable();
          renderHomeView();
          renderQuickTimerView();
          renderAllStatistics();
          if (currentRoomId && !isReceivingRemoteUpdate) {
            broadcastRoomDelta({ kind: 'subject', day: dayKey, slot: slotKey, val: nextSubj, updatedAt: nowTs });
          }
        }
      }
    });
    calendarWeekGrid.addEventListener('input', (e) => {
      const inp = e.target;
      if (inp.classList && inp.classList.contains('cal-slot-input') && inp.dataset.slot) {
        const dayKey = inp.dataset.day;
        const slotKey = inp.dataset.slot;
        const day = findDayByKey(dayKey);
        if (day && day[slotKey]) {
          const nowTs = Date.now();
          day[slotKey].task = inp.value;
          day[slotKey].updatedAt = nowTs;
          appState.updatedAt = nowTs;
          if (isImeComposingEvent(e)) return;
          saveStateDebounced();
          if (isClassicTimerLayout()) {
            scheduleDeferredSecondaryUiSync(`slotDom-${dayKey}-${slotKey}`, () => refreshSlotDom(day, slotKey), 240);
          }
          if (currentRoomId && !isReceivingRemoteUpdate) {
            broadcastRoomDeltaDebounced({ kind: 'task', day: dayKey, slot: slotKey, val: inp.value, updatedAt: nowTs });
          }
        }
      }
    });
  }

  const backToCalendarGridBtn = document.getElementById('backToCalendarGridBtn');
  if (backToCalendarGridBtn) {
    backToCalendarGridBtn.addEventListener('click', () => {
      closeCalendarDayEditor();
    });
  }

  // 12B. 子視圖 B（單日詳細行事曆備忘與三時段讀書科目）
  const dailyPrevDayBtn = document.getElementById('dailyPrevDayBtn');
  const dailyNextDayBtn = document.getElementById('dailyNextDayBtn');
  const dailyTodayBtn = document.getElementById('dailyTodayBtn');
  const dailyDaySelect = document.getElementById('dailyDaySelect');
  const dailyCalendarInput = document.getElementById('dailyCalendarInput');
  const dailySlotsContainer = document.getElementById('dailySlotsContainer');

  if (dailyPrevDayBtn) {
    dailyPrevDayBtn.addEventListener('click', () => {
      flushPendingSaveState();
      const cur = getCalendarEditorDay();
      if (typeof cur.dayCountdown === 'number') {
        calendarEditorDayKey = Math.min(80, cur.dayCountdown + 1);
      } else {
        const d = new Date(cur.isoDate);
        d.setDate(d.getDate() - 1);
        calendarEditorDayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      highlightSelectedCalendarDayCell(calendarEditorDayKey);
      renderDailyPlanView(calendarEditorDayKey);
    });
  }
  if (dailyNextDayBtn) {
    dailyNextDayBtn.addEventListener('click', () => {
      flushPendingSaveState();
      const cur = getCalendarEditorDay();
      if (typeof cur.dayCountdown === 'number') {
        calendarEditorDayKey = Math.max(1, cur.dayCountdown - 1);
      } else {
        const d = new Date(cur.isoDate);
        d.setDate(d.getDate() + 1);
        calendarEditorDayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
      highlightSelectedCalendarDayCell(calendarEditorDayKey);
      renderDailyPlanView(calendarEditorDayKey);
    });
  }
  if (dailyTodayBtn) {
    dailyTodayBtn.addEventListener('click', () => {
      flushPendingSaveState();
      calendarEditorDayKey = getTodayDayCountdown();
      highlightSelectedCalendarDayCell(calendarEditorDayKey);
      renderDailyPlanView(calendarEditorDayKey);
    });
  }
  if (dailyDaySelect) {
    dailyDaySelect.addEventListener('change', (e) => {
      flushPendingSaveState();
      changeDailyPlanDay(e.target.value);
      highlightSelectedCalendarDayCell(calendarEditorDayKey);
    });
  }
  if (dailyCalendarInput) {
    dailyCalendarInput.addEventListener('input', (e) => {
      updateCalendarMemoForDay(getCalendarEditorDay(), e.target.value, e.target, isImeComposingEvent(e));
    });
  }

  if (dailySlotsContainer) {
    dailySlotsContainer.addEventListener('change', (e) => {
      const target = e.target;
      const dayKey = target.dataset.day;
      const slotKey = target.dataset.slot;
      const day = findDayByKey(dayKey);
      if (!day || !day[slotKey]) return;
      const slot = day[slotKey];
      const field = target.dataset.field;
      const nowTs = Date.now();

      if (target.classList.contains('daily-subject-select')) {
        slot.subject = target.value;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        refreshSlotDom(day, slotKey);
        renderPureCalendarTable();
        renderDailyPlanView();
        renderQuickTimerView();
        renderHomeView();
        renderAllStatistics();
        broadcastRoomDeltaDebounced({ kind: 'subject', day: dayKey, slot: slotKey, val: slot.subject, updatedAt: nowTs });
      } else if (target.classList.contains('daily-done-checkbox')) {
        slot.completed = target.checked;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        refreshSlotDom(day, slotKey);
        updateSingleDayRowSummaryDom(day);
        renderPureCalendarTable();
        renderDailyPlanView();
        renderQuickTimerView();
        renderHomeView();
        renderAllStatistics();
        broadcastRoomDelta({ kind: 'completed', day: dayKey, slot: slotKey, val: slot.completed, updatedAt: nowTs, label: `${day.dateDisplay} ${getSlotLabel(slotKey)}` });
      } else if (field === 'startTime' || field === 'endTime') {
        const normalizedTime = normalizeTimeInput(target.value);
        if (normalizedTime === null) {
          target.value = slot[field] || '';
          showToast('時間格式無效，請輸入如 08:30 或 830');
          return;
        }
        slot[field] = normalizedTime;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        target.value = normalizedTime;
        if (slot.startTime && slot.endTime && slot.durationMinutes === 0 && slot.timerStatus === 'idle') {
          const autoMins = computeMinutesBetweenHM(slot.startTime, slot.endTime);
          if (autoMins > 0) {
            slot.durationMinutes = autoMins;
            slot.accumulatedMs = autoMins * 60000;
          }
        }
        saveState();
        refreshSlotDom(day, slotKey);
        updateSingleDayRowSummaryDom(day);
        renderDailySlotsDetailed(day);
        renderPureCalendarTable();
        renderQuickTimerView();
        renderHomeView();
        renderAllStatistics();
        broadcastRoomDelta({ kind: 'time', day: dayKey, slot: slotKey, startTime: slot.startTime, endTime: slot.endTime, durationMinutes: slot.durationMinutes, updatedAt: nowTs });
      } else if (field === 'durationHours' || field === 'durationMins') {
        const hrEl = document.getElementById(`modal-dur-hr-${day.dayCountdown}-${slotKey}`);
        const minEl = document.getElementById(`modal-dur-min-${day.dayCountdown}-${slotKey}`);
        const hrs = Math.max(0, Math.min(24, parseInt(hrEl ? hrEl.value : '0', 10) || 0));
        const mins = Math.max(0, Math.min(59, parseInt(minEl ? minEl.value : '0', 10) || 0));
        const totalManualMins = hrs * 60 + mins;
        slot.durationMinutes = totalManualMins;
        slot.accumulatedMs = totalManualMins * 60000;
        slot.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (slot.timerStatus === 'running') {
          slot.lastResumeTimestamp = nowTs;
        }
        saveState();
        refreshSlotDom(day, slotKey);
        updateSingleDayRowSummaryDom(day);
        renderDailySlotsDetailed(day);
        renderPureCalendarTable();
        renderQuickTimerView();
        renderHomeView();
        updateActiveTimerBanner();
        renderAllStatistics();
        broadcastRoomDelta({ kind: 'time', day: dayKey, slot: slotKey, startTime: slot.startTime, endTime: slot.endTime, durationMinutes: slot.durationMinutes, updatedAt: nowTs });
      }
    });

    dailySlotsContainer.addEventListener('input', (e) => {
      const target = e.target;
      if (target.classList.contains('daily-task-input')) {
        const dayKey = target.dataset.day;
        const slotKey = target.dataset.slot;
        const day = findDayByKey(dayKey);
        if (!day || !day[slotKey]) return;
        const nowTs = Date.now();
        day[slotKey].task = target.value;
        day[slotKey].updatedAt = nowTs;
        appState.updatedAt = nowTs;
        if (isImeComposingEvent(e)) return;
        saveStateDebounced();
        // 就地同步已渲染的月曆／首頁對應輸入框，不整頁重繪打斷輸入節奏
        const calInput = document.querySelector(`.cal-slot-input[data-day="${CSS.escape(String(dayKey))}"][data-slot="${CSS.escape(String(slotKey))}"]`);
        if (calInput && document.activeElement !== calInput) calInput.value = target.value;
        const homeInput = document.querySelector(`.home-slot-task[data-day="${CSS.escape(String(dayKey))}"][data-slot="${CSS.escape(String(slotKey))}"]`);
        if (homeInput && document.activeElement !== homeInput) homeInput.value = target.value;
        if (isClassicTimerLayout()) {
          scheduleDeferredSecondaryUiSync(`slotDom-${dayKey}-${slotKey}`, () => refreshSlotDom(day, slotKey), 240);
        }
        broadcastRoomDeltaDebounced({ kind: 'task', day: dayKey, slot: slotKey, val: target.value, updatedAt: nowTs });
      }
    });
  }

  // 12C. Notion 當日快捷頁面彈窗（關閉按鈕、點擊遮罩關閉、Escape 鍵關閉）
  const closeNotionDayModalBtn = document.getElementById('closeNotionDayModalBtn');
  const notionDayModal = document.getElementById('notionDayModal');
  if (closeNotionDayModalBtn) {
    closeNotionDayModalBtn.addEventListener('click', closeCalendarDayEditor);
  }
  if (notionDayModal) {
    notionDayModal.addEventListener('click', (e) => {
      if (e.target === notionDayModal) {
        closeCalendarDayEditor();
      }
    });
  }

  // 全域快捷鍵：Escape 關閉彈窗；單日彈窗左右鍵切日；非輸入時 1/2/3 切頁、/ 聚焦搜尋
  window.addEventListener('keydown', (e) => {
    if (isImeComposingEvent(e)) return;
    if (e.key === 'Escape') {
      if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('inline-edit-input')) {
        return;
      }
      const dayModal = document.getElementById('notionDayModal');
      if (dayModal && !dayModal.classList.contains('hidden')) {
        closeCalendarDayEditor();
      }
      const noteModal = document.getElementById('notionNoteModal');
      if (noteModal && !noteModal.classList.contains('hidden')) {
        closeNotionNoteModal();
      }
      const setModal = document.getElementById('settingsModal');
      if (setModal && !setModal.classList.contains('hidden')) {
        setModal.classList.add('hidden');
        syncModalBodyScrollLock();
        restoreModalOpenerFocus();
      }
      const roomModal = document.getElementById('roomSyncModal');
      if (roomModal && !roomModal.classList.contains('hidden')) {
        roomModal.classList.add('hidden');
        syncModalBodyScrollLock();
        restoreModalOpenerFocus();
      }
      return;
    }

    if (e.metaKey || e.ctrlKey || e.altKey || isUserEditingText()) return;
    const activeTag = document.activeElement ? (document.activeElement.tagName || '').toUpperCase() : '';
    if (activeTag === 'SELECT') return;

    const dayModal = document.getElementById('notionDayModal');
    const isDayModalOpen = Boolean(dayModal && !dayModal.classList.contains('hidden'));
    if (isDayModalOpen) {
      if (e.key === 'ArrowLeft' && dailyPrevDayBtn) {
        e.preventDefault();
        dailyPrevDayBtn.click();
      } else if (e.key === 'ArrowRight' && dailyNextDayBtn) {
        e.preventDefault();
        dailyNextDayBtn.click();
      }
      return;
    }

    const anyModalOpen = ['notionNoteModal', 'settingsModal', 'roomSyncModal'].some(id => {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    });
    if (anyModalOpen) return;

    if (e.key === '1') {
      switchMainTab('home');
    } else if (e.key === '2') {
      switchMainTab('calendar-schedule');
    } else if (e.key === '3') {
      switchMainTab('memo-goals');
    } else if (e.key === '/') {
      e.preventDefault();
      const targetSearch = currentActiveTab === 'calendar-schedule'
        ? document.getElementById('searchScheduleInput')
        : (currentActiveTab === 'memo-goals'
            ? document.getElementById('studyNotesSearchInput')
            : document.getElementById('quickAddTaskInput'));
      if (targetSearch && typeof targetSearch.focus === 'function') {
        targetSearch.focus();
      }
    }
  });

  // 13. 設定彈窗（開啟 / 關閉）
  const openSettingsModalBtn = document.getElementById('openSettingsModalBtn');
  const closeSettingsModalBtn = document.getElementById('closeSettingsModalBtn');
  const settingsModal = document.getElementById('settingsModal');

  if (openSettingsModalBtn && settingsModal) {
    openSettingsModalBtn.addEventListener('click', () => {
      captureModalOpenerFocus();
      updateAtmosphereUi();
      settingsModal.classList.remove('hidden');
      syncModalBodyScrollLock();
    });
  }
  if (closeSettingsModalBtn && settingsModal) {
    closeSettingsModalBtn.addEventListener('click', () => {
      settingsModal.classList.add('hidden');
      syncModalBodyScrollLock();
      restoreModalOpenerFocus();
    });
  }
  if (settingsModal) {
    settingsModal.addEventListener('click', (e) => {
      if (e.target === settingsModal) {
        settingsModal.classList.add('hidden');
        syncModalBodyScrollLock();
        restoreModalOpenerFocus();
      }
    });
  }

  // 14. 視覺主題、音效與背景控制
  const settingThemeSelect = document.getElementById('settingThemeSelect');
  if (settingThemeSelect) {
    settingThemeSelect.addEventListener('change', (e) => {
      switchThemeMode(e.target.value);
    });
  }

  const settingSoundSelect = document.getElementById('settingSoundSelect');
  if (settingSoundSelect) {
    settingSoundSelect.addEventListener('change', (e) => {
      appSettings.sound = e.target.value;
      saveAppSettings();
    });
  }

  const settingPetalsSelect = document.getElementById('settingPetalsSelect');
  if (settingPetalsSelect) {
    settingPetalsSelect.addEventListener('change', (e) => {
      appSettings.petals = e.target.value;
      saveAppSettings();
    });
  }

  // 15. 番茄鐘 / 正計時模式切換
  const timerModeSelector = document.getElementById('timerModeSelector');
  if (timerModeSelector) {
    timerModeSelector.addEventListener('click', (e) => {
      const chip = e.target.closest('.mode-chip');
      if (!chip || !chip.dataset.mode) return;
      timerModeSelector.querySelectorAll('.mode-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentTimerMode = chip.dataset.mode;
      updateQuickTimerDom();
      if (currentTimerMode === 'pomodoro-25') {
        showToast('已切換為番茄 25 分鐘模式');
      } else if (currentTimerMode === 'pomodoro-50') {
        showToast('已切換為深度 50 分鐘模式');
      } else {
        showToast('已切換為自由正計時模式');
      }
    });
  }

  // 16. PWA 桌面應用程式安裝按鈕
  const pwaInstallBtn = document.getElementById('pwaInstallBtn');
  if (pwaInstallBtn) {
    pwaInstallBtn.addEventListener('click', async () => {
      if (deferredPwaPrompt) {
        deferredPwaPrompt.prompt();
        const { outcome } = await deferredPwaPrompt.userChoice;
        if (outcome === 'accepted') {
          showToast('已將讀書計劃表安裝至裝置');
        }
        deferredPwaPrompt = null;
        pwaInstallBtn.classList.add('hidden');
      } else {
        showToast('可在瀏覽器選單點選「加到主畫面」或「安裝應用程式」');
      }
    });
  }

  // 17. 第三頁：備忘錄與目標 (Milestones & Study Notes) 互動處理
  const milestoneStageFilterBar = document.getElementById('milestoneStageFilterBar');
  if (milestoneStageFilterBar) {
    milestoneStageFilterBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ms-stage]');
      if (!btn) return;
      currentMilestoneStageFilter = btn.dataset.msStage || '';
      renderMilestonesSection();
    });
  }

  const notionQuickLinksSection = document.getElementById('notionQuickLinksSection');
  const notionLinkUrlInput = document.getElementById('notionLinkUrlInput');
  const saveNotionLinkTarget = (rawUrl) => {
    if (!editingNotionLinkTarget || !appState) return;
    const trimmed = String(rawUrl || '').trim();
    const safeUrl = trimmed ? resolveSafeNotionUrl(trimmed) : '';
    if (trimmed && !safeUrl) {
      showToast('請輸入有效的 https:// 或 notion:// 網址');
      return;
    }
    const nowTs = Date.now();
    if (editingNotionLinkTarget === 'hub') {
      appState.notionHubUrl = safeUrl;
      appState.notionHubUrlUpdatedAt = nowTs;
      appState.updatedAt = nowTs;
      saveState();
      if (currentRoomId && !isReceivingRemoteUpdate) {
        broadcastRoomDelta({ kind: 'notionHubUrl', val: safeUrl, updatedAt: nowTs });
      }
      showToast(safeUrl ? '已綁定 Notion 讀書總部連結！' : '已清除 Notion 讀書總部連結');
    } else {
      const entity = (appState.subjects || []).find(s => s.id === editingNotionLinkTarget);
      if (entity) {
        entity.notionUrl = safeUrl;
        entity.updatedAt = nowTs;
        appState.updatedAt = nowTs;
        saveState();
        if (currentRoomId && !isReceivingRemoteUpdate) {
          broadcastRoomDelta({
            kind: 'subjectEntity',
            id: entity.id,
            name: entity.name,
            swatch: entity.swatch,
            examDate: entity.examDate,
            notionUrl: safeUrl,
            updatedAt: nowTs
          });
        }
        showToast(safeUrl ? `已更新「${entity.name}」Notion 連結！` : `已清除「${entity.name}」Notion 連結`);
      }
    }
    editingNotionLinkTarget = null;
    renderNotionQuickLinksBar();
  };

  if (notionQuickLinksSection) {
    notionQuickLinksSection.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit-notion-target]');
      if (editBtn) {
        const targetKey = editBtn.dataset.editNotionTarget;
        editingNotionLinkTarget = editingNotionLinkTarget === targetKey ? null : targetKey;
        renderNotionQuickLinksBar();
        if (editingNotionLinkTarget && notionLinkUrlInput) {
          setTimeout(() => {
            notionLinkUrlInput.focus();
            notionLinkUrlInput.select();
          }, 30);
        }
        return;
      }
      const jumpDayBtn = e.target.closest('[data-jump-cal-day]');
      if (jumpDayBtn && jumpDayBtn.dataset.jumpCalDay) {
        openCalendarDayEditor(jumpDayBtn.dataset.jumpCalDay);
        return;
      }
      const jumpCalTabBtn = e.target.closest('[data-jump-calendar-tab]');
      if (jumpCalTabBtn) {
        switchMainTab('calendar-schedule');
      }
    });
  }

  const saveNotionLinkBtn = document.getElementById('saveNotionLinkBtn');
  const clearNotionLinkBtn = document.getElementById('clearNotionLinkBtn');
  const cancelNotionLinkBtn = document.getElementById('cancelNotionLinkBtn');
  if (saveNotionLinkBtn) {
    saveNotionLinkBtn.addEventListener('click', () => {
      saveNotionLinkTarget(notionLinkUrlInput ? notionLinkUrlInput.value : '');
    });
  }
  if (clearNotionLinkBtn) {
    clearNotionLinkBtn.addEventListener('click', () => {
      saveNotionLinkTarget('');
    });
  }
  if (cancelNotionLinkBtn) {
    cancelNotionLinkBtn.addEventListener('click', () => {
      editingNotionLinkTarget = null;
      renderNotionQuickLinksBar();
    });
  }
  if (notionLinkUrlInput) {
    notionLinkUrlInput.addEventListener('keydown', (e) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        saveNotionLinkTarget(notionLinkUrlInput.value);
      } else if (e.key === 'Escape') {
        editingNotionLinkTarget = null;
        renderNotionQuickLinksBar();
      }
    });
  }

  const milestoneSubjectFilterBar = document.getElementById('milestoneSubjectFilterBar');
  if (milestoneSubjectFilterBar) {
    milestoneSubjectFilterBar.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-ms-subj]');
      if (!pill) return;
      const subj = pill.dataset.msSubj || '';
      currentMilestoneSubjectFilter = (currentMilestoneSubjectFilter === subj && subj !== '') ? '' : subj;
      renderMilestonesSection();
    });
  }

  const addMilestoneBtn = document.getElementById('addMilestoneBtn');
  const milestoneTitleInput = document.getElementById('milestoneTitleInput');
  const milestoneSubjectSelect = document.getElementById('milestoneSubjectSelect');
  const milestonePhaseSelect = document.getElementById('milestonePhaseSelect');
  const milestoneNotionUrlInput = document.getElementById('milestoneNotionUrlInput');

  const handleCreateMilestone = () => {
    const titleVal = milestoneTitleInput ? milestoneTitleInput.value.trim() : '';
    if (!titleVal) {
      showToast('請輸入階段性里程碑標題');
      return;
    }
    const subj = (milestoneSubjectSelect && milestoneSubjectSelect.value) ? milestoneSubjectSelect.value : (getSubjectEntities()[0] ? getSubjectEntities()[0].name : '其他');
    const phaseId = normalizeMilestoneStageId((milestonePhaseSelect && milestonePhaseSelect.value) ? milestonePhaseSelect.value : 'pre35');
    const rawNotion = milestoneNotionUrlInput ? milestoneNotionUrlInput.value.trim() : '';
    const safeNotion = rawNotion ? resolveSafeNotionUrl(rawNotion) : '';
    if (rawNotion && !safeNotion) {
      showToast('Notion 網址格式不支援，請以 https:// 或 notion:// 開頭');
      return;
    }
    const nowTs = Date.now();
    if (!Array.isArray(appState.milestones)) appState.milestones = [];
    appState.milestones.push({
      id: `ms_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
      subject: subj,
      phaseId,
      title: titleVal,
      subItems: [],
      notionUrl: safeNotion,
      linkedDay: '',
      updatedAt: nowTs,
      deleted: false
    });
    appState.updatedAt = nowTs;
    if (milestoneTitleInput) milestoneTitleInput.value = '';
    if (milestoneNotionUrlInput) milestoneNotionUrlInput.value = '';
    saveState();
    renderMilestonesSection();
    const stageName = phaseId === 'post35' ? '35天以後' : '35天以前';
    showToast(`已新增 ${stageName} 目標：${subj} — ${titleVal}`);
  };

  if (addMilestoneBtn) {
    addMilestoneBtn.addEventListener('click', handleCreateMilestone);
  }
  if (milestoneTitleInput) {
    milestoneTitleInput.addEventListener('keydown', (e) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        handleCreateMilestone();
      }
    });
  }

  const milestonesGrid = document.getElementById('milestonesGrid');
  if (milestonesGrid) {
    milestonesGrid.addEventListener('click', (e) => {
      const toggleSubBtn = e.target.closest('[data-toggle-subadd-ms]');
      if (toggleSubBtn) {
        const msId = toggleSubBtn.dataset.toggleSubaddMs;
        openSubAddMilestoneId = (openSubAddMilestoneId === msId) ? null : msId;
        renderMilestonesSection();
        if (openSubAddMilestoneId) {
          const inp = milestonesGrid.querySelector(`input[data-subadd-input-ms="${CSS.escape(msId)}"]`);
          if (inp) setTimeout(() => inp.focus(), 20);
        }
        return;
      }

      const delMsBtn = e.target.closest('[data-del-ms-id]');
      if (delMsBtn) {
        const msId = delMsBtn.dataset.delMsId;
        const ms = (appState.milestones || []).find(m => m && m.id === msId);
        if (ms) {
          const nowTs = Date.now();
          ms.deleted = true;
          ms.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderMilestonesSection();
          showToast(`已刪除目標「${ms.title}」`, {
            actionLabel: '復原',
            onAction: () => {
              const undoTs = Date.now();
              ms.deleted = false;
              ms.updatedAt = undoTs;
              appState.updatedAt = undoTs;
              saveState();
              renderMilestonesSection();
              showToast('已復原目標');
            }
          });
        }
        return;
      }

      const addSubBtn = e.target.closest('[data-add-sub-ms-id]');
      if (addSubBtn) {
        const msId = addSubBtn.dataset.addSubMsId;
        const inp = milestonesGrid.querySelector(`input[data-subadd-input-ms="${CSS.escape(msId)}"]`);
        const textVal = inp ? inp.value.trim() : '';
        if (!textVal) {
          showToast('請輸入子目標內容');
          return;
        }
        const ms = (appState.milestones || []).find(m => m && m.id === msId && !m.deleted);
        if (ms) {
          const nowTs = Date.now();
          if (!Array.isArray(ms.subItems)) ms.subItems = [];
          ms.subItems.push({
            id: `sub_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
            text: textVal,
            done: false
          });
          ms.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          if (inp) inp.value = '';
          saveState();
          renderMilestonesSection();
        }
        return;
      }

      const delSubBtn = e.target.closest('[data-del-sub-ms-id]');
      if (delSubBtn) {
        const msId = delSubBtn.dataset.delSubMsId;
        const subId = delSubBtn.dataset.delSubId;
        const ms = (appState.milestones || []).find(m => m && m.id === msId && !m.deleted);
        if (ms && Array.isArray(ms.subItems)) {
          const removedIdx = ms.subItems.findIndex(s => s && s.id === subId);
          const removedSub = removedIdx >= 0 ? { ...ms.subItems[removedIdx] } : null;
          const nowTs = Date.now();
          ms.subItems = ms.subItems.filter(s => s && s.id !== subId);
          ms.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderMilestonesSection();
          if (removedSub) {
            showToast(`已刪除子項目「${removedSub.text}」`, {
              actionLabel: '復原',
              onAction: () => {
                const undoTs = Date.now();
                const insertAt = Math.min(removedIdx, ms.subItems.length);
                ms.subItems.splice(insertAt, 0, removedSub);
                ms.updatedAt = undoTs;
                appState.updatedAt = undoTs;
                saveState();
                renderMilestonesSection();
                showToast('已復原子項目');
              }
            });
          }
        }
      }
    });

    milestonesGrid.addEventListener('change', (e) => {
      const chk = e.target.closest('.ms-subitem-checkbox');
      if (chk) {
        const msId = chk.dataset.msId;
        const subId = chk.dataset.subId;
        const ms = (appState.milestones || []).find(m => m && m.id === msId && !m.deleted);
        if (ms && Array.isArray(ms.subItems)) {
          const sub = ms.subItems.find(s => s && s.id === subId);
          if (sub) {
            const nowTs = Date.now();
            sub.done = Boolean(chk.checked);
            ms.updatedAt = nowTs;
            appState.updatedAt = nowTs;
            saveState();
            renderMilestonesSection();
          }
        }
      }
    });

    milestonesGrid.addEventListener('input', (e) => {
      const titleInp = e.target.closest('.ms-title-input');
      if (titleInp) {
        const msId = titleInp.dataset.msTitleId;
        const ms = (appState.milestones || []).find(m => m && m.id === msId && !m.deleted);
        if (ms) {
          const nowTs = Date.now();
          ms.title = titleInp.value;
          ms.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          if (isImeComposingEvent(e)) return;
          saveStateDebounced();
        }
      }
    });

    milestonesGrid.addEventListener('keydown', (e) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('milestone-subadd-inp')) {
        e.preventDefault();
        const msId = e.target.dataset.subaddInputMs;
        const textVal = e.target.value.trim();
        if (!textVal) return;
        const ms = (appState.milestones || []).find(m => m && m.id === msId && !m.deleted);
        if (ms) {
          const nowTs = Date.now();
          if (!Array.isArray(ms.subItems)) ms.subItems = [];
          ms.subItems.push({
            id: `sub_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
            text: textVal,
            done: false
          });
          ms.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          e.target.value = '';
          saveState();
          renderMilestonesSection();
        }
      }
    });
  }

  const notesCategoryFilterBar = document.getElementById('notesCategoryFilterBar');
  if (notesCategoryFilterBar) {
    notesCategoryFilterBar.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-note-cat]');
      if (!pill) return;
      const cat = pill.dataset.noteCat || '';
      currentNoteCategoryFilter = (currentNoteCategoryFilter === cat && cat !== '') ? '' : cat;
      renderStudyNotesSection();
    });
  }

  const studyNotesSearchInput = document.getElementById('studyNotesSearchInput');
  if (studyNotesSearchInput) {
    studyNotesSearchInput.addEventListener('input', (e) => {
      if (isImeComposingEvent(e)) return;
      currentNoteSearchQuery = e.target.value;
      scheduleDeferredSecondaryUiSync('notesSearch', () => renderStudyNotesSection(), 150);
    });
  }

  const addStudyNoteBtn = document.getElementById('addStudyNoteBtn');
  const noteCategorySelect = document.getElementById('noteCategorySelect');
  const noteTitleInput = document.getElementById('noteTitleInput');
  const noteNotionUrlInput = document.getElementById('noteNotionUrlInput');
  const noteLinkedDaySelect = document.getElementById('noteLinkedDaySelect');
  const noteContentInput = document.getElementById('noteContentInput');
  const notePinCheckbox = document.getElementById('notePinCheckbox');

  if (addStudyNoteBtn) {
    addStudyNoteBtn.addEventListener('click', () => {
      const titleVal = noteTitleInput ? noteTitleInput.value.trim() : '';
      const contentVal = noteContentInput ? noteContentInput.value.trim() : '';
      const rawNotion = noteNotionUrlInput ? noteNotionUrlInput.value.trim() : '';
      const safeNotion = rawNotion ? resolveSafeNotionUrl(rawNotion) : '';
      if (rawNotion && !safeNotion) {
        showToast('Notion 網址格式不支援，請以 https:// 或 notion:// 開頭');
        return;
      }
      if (!titleVal && !contentVal && !safeNotion) {
        showToast('請輸入備忘錄標題、內容或 Notion 連結');
        return;
      }
      const cat = (noteCategorySelect && noteCategorySelect.value) ? noteCategorySelect.value : '一般事項';
      const linkedDay = (noteLinkedDaySelect && noteLinkedDaySelect.value) ? noteLinkedDaySelect.value : '';
      const pinned = Boolean(notePinCheckbox && notePinCheckbox.checked);
      const nowTs = Date.now();
      if (!Array.isArray(appState.studyNotes)) appState.studyNotes = [];
      appState.studyNotes.unshift({
        id: `sn_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
        subject: cat,
        title: titleVal || (safeNotion ? 'Notion 連結筆記' : '重點備忘'),
        content: contentVal,
        notionUrl: safeNotion,
        linkedDay,
        pinned,
        createdAt: nowTs,
        updatedAt: nowTs,
        deleted: false
      });
      appState.updatedAt = nowTs;
      if (noteTitleInput) noteTitleInput.value = '';
      if (noteNotionUrlInput) noteNotionUrlInput.value = '';
      if (noteLinkedDaySelect) noteLinkedDaySelect.value = '';
      if (noteContentInput) noteContentInput.value = '';
      if (notePinCheckbox) notePinCheckbox.checked = false;
      saveState();
      renderStudyNotesSection();
      showToast(`已新增「${cat}」備忘錄！`);
    });
  }

  const studyNotesGrid = document.getElementById('studyNotesGrid');
  if (studyNotesGrid) {
    studyNotesGrid.addEventListener('click', (e) => {
      if (e.target.closest('a.notion-jump-pill')) {
        return; // 讓瀏覽器直接開啟外部 Notion 分頁，不觸發卡片彈窗
      }

      const jumpDayBtn = e.target.closest('[data-jump-cal-day]');
      if (jumpDayBtn && jumpDayBtn.dataset.jumpCalDay) {
        openCalendarDayEditor(jumpDayBtn.dataset.jumpCalDay);
        return;
      }

      const pinBtn = e.target.closest('[data-pin-note-id]');
      if (pinBtn) {
        const noteId = pinBtn.dataset.pinNoteId;
        const note = (appState.studyNotes || []).find(n => n && n.id === noteId && !n.deleted);
        if (note) {
          const nowTs = Date.now();
          note.pinned = !note.pinned;
          note.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderStudyNotesSection();
          showToast(note.pinned ? '已釘選置頂此則備忘錄' : '已取消釘選');
        }
        return;
      }

      const delBtn = e.target.closest('[data-del-note-id]');
      if (delBtn) {
        const noteId = delBtn.dataset.delNoteId;
        const note = (appState.studyNotes || []).find(n => n && n.id === noteId && !n.deleted);
        if (note) {
          const nowTs = Date.now();
          note.deleted = true;
          note.updatedAt = nowTs;
          appState.updatedAt = nowTs;
          saveState();
          renderStudyNotesSection();
          showToast(`已刪除備忘錄「${note.title || '筆記'}」`, {
            actionLabel: '復原',
            onAction: () => {
              const undoTs = Date.now();
              note.deleted = false;
              note.updatedAt = undoTs;
              appState.updatedAt = undoTs;
              saveState();
              renderStudyNotesSection();
              showToast('已復原備忘錄');
            }
          });
        }
        return;
      }

      const openTrigger = e.target.closest('[data-open-note-modal]');
      if (openTrigger && openTrigger.dataset.openNoteModal) {
        openNotionNoteModal(openTrigger.dataset.openNoteModal);
      }
    });

    studyNotesGrid.addEventListener('keydown', (e) => {
      if (isImeComposingEvent(e)) return;
      if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.openNoteModal) {
        e.preventDefault();
        openNotionNoteModal(e.target.dataset.openNoteModal);
      }
    });
  }

  // Notion 風格筆記詳情彈窗事件
  const notionNoteModal = document.getElementById('notionNoteModal');
  const closeNotionNoteModalBtn = document.getElementById('closeNotionNoteModalBtn');
  const noteModalDoneBtn = document.getElementById('noteModalDoneBtn');
  const noteModalPinBtn = document.getElementById('noteModalPinBtn');
  const noteModalJumpDayBtn = document.getElementById('noteModalJumpDayBtn');
  const noteModalDeleteBtn = document.getElementById('noteModalDeleteBtn');
  const noteModalTitleInput = document.getElementById('noteModalTitleInput');
  const noteModalNotionUrlInput = document.getElementById('noteModalNotionUrlInput');
  const noteModalLinkedDaySelect = document.getElementById('noteModalLinkedDaySelect');
  const noteModalBodyTextarea = document.getElementById('noteModalBodyTextarea');

  if (closeNotionNoteModalBtn) {
    closeNotionNoteModalBtn.addEventListener('click', closeNotionNoteModal);
  }
  if (noteModalDoneBtn) {
    noteModalDoneBtn.addEventListener('click', closeNotionNoteModal);
  }
  if (notionNoteModal) {
    notionNoteModal.addEventListener('click', (e) => {
      if (e.target === notionNoteModal) closeNotionNoteModal();
    });
  }
  if (noteModalPinBtn) {
    noteModalPinBtn.addEventListener('click', () => {
      const note = (appState.studyNotes || []).find(n => n && n.id === currentEditingNoteModalId && !n.deleted);
      if (!note) return;
      const nowTs = Date.now();
      note.pinned = !note.pinned;
      note.updatedAt = nowTs;
      appState.updatedAt = nowTs;
      syncNotionNoteModalButtons(note);
      saveState();
      renderStudyNotesSection();
    });
  }
  if (noteModalJumpDayBtn) {
    noteModalJumpDayBtn.addEventListener('click', () => {
      const dayKey = noteModalJumpDayBtn.dataset.jumpCalDay;
      if (!dayKey) return;
      closeNotionNoteModal();
      openCalendarDayEditor(dayKey);
    });
  }
  if (noteModalDeleteBtn) {
    noteModalDeleteBtn.addEventListener('click', () => {
      const note = (appState.studyNotes || []).find(n => n && n.id === currentEditingNoteModalId && !n.deleted);
      if (!note) return;
      const nowTs = Date.now();
      note.deleted = true;
      note.updatedAt = nowTs;
      appState.updatedAt = nowTs;
      saveState();
      closeNotionNoteModal();
      showToast(`已刪除備忘錄「${note.title || '筆記'}」`, {
        actionLabel: '復原',
        onAction: () => {
          const undoTs = Date.now();
          note.deleted = false;
          note.updatedAt = undoTs;
          appState.updatedAt = undoTs;
          saveState();
          renderStudyNotesSection();
          showToast('已復原備忘錄');
        }
      });
    });
  }
  const updateModalNoteField = (updater, immediate = false) => {
    const note = (appState.studyNotes || []).find(n => n && n.id === currentEditingNoteModalId && !n.deleted);
    if (!note) return;
    const nowTs = Date.now();
    updater(note);
    note.updatedAt = nowTs;
    appState.updatedAt = nowTs;
    syncNotionNoteModalButtons(note);
    if (immediate) saveState();
    else saveStateDebounced();
  };
  if (noteModalTitleInput) {
    noteModalTitleInput.addEventListener('input', (e) => {
      updateModalNoteField(n => { n.title = e.target.value; }, false);
      const headingEl = document.getElementById('noteModalHeading');
      if (headingEl) headingEl.textContent = e.target.value || '筆記詳情頁';
    });
  }
  if (noteModalNotionUrlInput) {
    noteModalNotionUrlInput.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      const safe = raw ? resolveSafeNotionUrl(raw) : '';
      updateModalNoteField(n => { n.notionUrl = safe || raw; }, false);
    });
  }
  if (noteModalLinkedDaySelect) {
    noteModalLinkedDaySelect.addEventListener('change', (e) => {
      updateModalNoteField(n => { n.linkedDay = e.target.value; }, true);
    });
  }
  if (noteModalBodyTextarea) {
    noteModalBodyTextarea.addEventListener('input', (e) => {
      updateModalNoteField(n => { n.content = e.target.value; }, false);
    });
  }
}

/* ==========================================================================
   輔助工具函式
   ========================================================================== */

function updateAllRowPhaseTags() {
  appState.days.forEach(day => {
    const tagEl = document.getElementById(`row-phase-tag-${day.dayCountdown}`);
    if (tagEl) {
      const idx = getPhaseIndexForDay(day.dayCountdown);
      tagEl.textContent = idx >= 0 ? appState.phases[idx].name : '未分類';
    }
  });
}

function scrollToDayRow(dayCountdown) {
  if (currentActiveTab === 'daily-plan') {
    let row = document.getElementById(`row-day-${dayCountdown}`);
    if (!row) {
      currentDailyPhaseFilter = 'all';
      currentDailySubjectFilter = '';
      currentDailySearchQuery = '';
      const tabs = document.querySelectorAll('#dailyPhaseFilterTabs .filter-tab');
      tabs.forEach(t => t.classList.toggle('active', t.dataset.filter === 'all'));
      const subjSel = document.getElementById('dailySubjectFilterSelect');
      if (subjSel) subjSel.value = '';
      const searchInp = document.getElementById('dailySearchScheduleInput');
      if (searchInp) searchInp.value = '';
      renderDailyFocusScheduleTable();
      row = document.getElementById(`row-day-${dayCountdown}`);
    }
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      row.classList.add('row-pulse-highlight');
      setTimeout(() => {
        row.classList.remove('row-pulse-highlight');
      }, 1800);
    }
  } else {
    switchMainTab('calendar-schedule');
    setTimeout(() => {
      const cell = document.querySelector(`[data-cal-cell-day="${dayCountdown}"]`);
      if (cell) {
        cell.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
  }
}

function computeMinutesBetweenHM(startStr, endStr) {
  const m1 = /^(\d{1,2}):(\d{2})$/.exec(startStr);
  const m2 = /^(\d{1,2}):(\d{2})$/.exec(endStr);
  if (!m1 || !m2) return 0;
  const startMins = parseInt(m1[1], 10) * 60 + parseInt(m1[2], 10);
  let endMins = parseInt(m2[1], 10) * 60 + parseInt(m2[2], 10);
  if (endMins < startMins) {
    // 跨午夜（例如 22:00 ~ 01:00）
    endMins += 24 * 60;
  }
  return Math.max(0, endMins - startMins);
}

function getSlotLabel(slotKey) {
  const found = SLOT_KEYS.find(s => s.key === slotKey);
  return found ? found.label : slotKey;
}

function exportJsonBackup() {
  try {
    const dataStr = JSON.stringify(appState, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date();
    const dateTag = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    a.href = url;
    a.download = `小櫻讀書計劃表備份_${dateTag}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('📦 已成功匯出 JSON 備份檔案！');
  } catch (err) {
    console.error('Export failed:', err);
    showToast('⚠️ 匯出失敗');
  }
}

function importJsonBackup(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      const imported = normalizeState(JSON.parse(evt.target.result));
      if (!imported) {
        showToast('⚠️ 匯入格式不符：請選擇有效的 80 天小櫻讀書計劃表 JSON 備份檔');
        return;
      }
      if (!window.confirm('匯入將覆蓋目前瀏覽器中的所有資料，確定要繼續嗎？')) return;
      appState = imported;
      saveState();
      renderPhasesConfig();
      renderMainScheduleTable();
      renderFullDashboard();
      renderQuickTimerView();
      renderDailyPlanView();
      updateActiveTimerBanner();
      showToast('🌸 已成功匯入並還原讀書計劃表資料！');
    } catch (err) {
      console.error('Import JSON error:', err);
      showToast('⚠️ JSON 檔案解析失敗，請確認檔案格式');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ==========================================================================
   🌸 免註冊・多人即時同步讀書房核心模組（免 Google 帳號、免兩階段驗證、多人可編輯）
   ========================================================================== */

/**
 * 壓縮狀態以節省頻寬與即時傳輸量（僅保留有內容的日期與時段，並完整保留計時器時間戳與更新時間）
 */
function compactState(st) {
  const compactDays = {};
  st.days.forEach(d => {
    const dayEntry = {};
    if (d.calendar && d.calendar.trim()) {
      dayEntry.c = d.calendar.trim();
    } else if (d.calendarUpdatedAt) {
      dayEntry.c = '';
    }
    if (d.calendarUpdatedAt) dayEntry.cu = d.calendarUpdatedAt;
    if (d.dayTag && d.dayTag.trim()) {
      dayEntry.tg = d.dayTag.trim();
    } else if (d.dayTagUpdatedAt) {
      dayEntry.tg = '';
    }
    if (d.dayTagUpdatedAt) dayEntry.tgu = d.dayTagUpdatedAt;
    if (Array.isArray(d.extraTasks) && d.extraTasks.length > 0) {
      dayEntry.et = d.extraTasks;
    }
    SLOT_KEYS.forEach(({ key }) => {
      const s = d[key];
      const hasTimerState = s.timerStatus && s.timerStatus !== 'idle';
      if (
        s.subject ||
        s.task ||
        s.durationMinutes ||
        s.completed ||
        s.rolledOverTo ||
        s.startTime ||
        s.endTime ||
        hasTimerState ||
        (s.accumulatedMs && s.accumulatedMs > 0) ||
        (s.lastResumeTimestamp && s.lastResumeTimestamp > 0) ||
        (s.updatedAt && s.updatedAt > 0) ||
        (s.restMinutes && s.restMinutes > 0) ||
        (s.restAccumulatedMs && s.restAccumulatedMs > 0) ||
        (s.lastPauseTimestamp && s.lastPauseTimestamp > 0)
      ) {
        const arr = [
          s.subject || '',
          s.task || '',
          s.durationMinutes || 0,
          s.completed ? 1 : 0,
          s.startTime || '',
          s.endTime || '',
          s.timerStatus || 'idle',
          s.accumulatedMs || 0,
          s.lastResumeTimestamp || 0,
          s.updatedAt || 0,
          s.restMinutes || 0,
          s.restAccumulatedMs || 0,
          s.lastPauseTimestamp || 0,
          s.rolledOverTo || ''
        ];
        // 移除尾部預設值以極度精簡傳輸體積
        while (arr.length > 2 && (
          (arr.length === 14 && arr[13] === '') ||
          (arr.length === 13 && arr[12] === 0) ||
          (arr.length === 12 && arr[11] === 0) ||
          (arr.length === 11 && arr[10] === 0) ||
          (arr.length === 10 && arr[9] === 0) ||
          (arr.length === 9 && arr[8] === 0) ||
          (arr.length === 8 && arr[7] === 0) ||
          (arr.length === 7 && arr[6] === 'idle') ||
          (arr.length === 6 && arr[5] === '') ||
          (arr.length === 5 && arr[4] === '') ||
          (arr.length === 4 && arr[3] === 0) ||
          (arr.length === 3 && arr[2] === 0)
        )) {
          arr.pop();
        }
        dayEntry[key[0]] = arr;
      }
    });
    if (Object.keys(dayEntry).length > 0) {
      compactDays[d.dayCountdown] = dayEntry;
    }
  });

  const compactExtra = {};
  if (st.extraDays && typeof st.extraDays === 'object') {
    Object.keys(st.extraDays).forEach(iso => {
      const ed = st.extraDays[iso];
      const entry = {};
      if (ed.calendar && ed.calendar.trim()) {
        entry.c = ed.calendar.trim();
      } else if (ed.calendarUpdatedAt) {
        entry.c = '';
      }
      if (ed.calendarUpdatedAt) entry.cu = ed.calendarUpdatedAt;
      if (ed.dayTag && ed.dayTag.trim()) {
        entry.tg = ed.dayTag.trim();
      } else if (ed.dayTagUpdatedAt) {
        entry.tg = '';
      }
      if (ed.dayTagUpdatedAt) entry.tgu = ed.dayTagUpdatedAt;
      if (Array.isArray(ed.extraTasks) && ed.extraTasks.length > 0) {
        entry.et = ed.extraTasks;
      }
      SLOT_KEYS.forEach(({ key }) => {
        const s = ed[key];
        if (s && (s.subject || s.task || s.durationMinutes || s.completed || s.rolledOverTo || s.updatedAt)) {
          entry[key[0]] = [
            s.subject || '',
            s.task || '',
            s.durationMinutes || 0,
            s.completed ? 1 : 0,
            s.startTime || '',
            s.endTime || '',
            s.timerStatus || 'idle',
            s.accumulatedMs || 0,
            s.lastResumeTimestamp || 0,
            s.updatedAt || 0,
            s.restMinutes || 0,
            s.restAccumulatedMs || 0,
            s.lastPauseTimestamp || 0,
            s.rolledOverTo || ''
          ];
        }
      });
      if (Object.keys(entry).length > 0) {
        compactExtra[iso] = entry;
      }
    });
  }

  return {
    p: st.phases,
    g: st.goals,
    d: compactDays,
    ex: compactExtra,
    hc: st.homeCover || '',
    hcu: st.homeCoverUpdatedAt || (st.homeCover && (st.homeCover.startsWith('data:') || st.homeCover.startsWith('url:')) ? Date.now() : 0),
    hcf: st.homeCoverFit || 'contain',
    hcp: st.homeCoverPosition || 'center',
    pt: st.planTitle || '',
    ptu: st.planTitleUpdatedAt || 0,
    sub: st.sectionSubtitles || null,
    subu: st.subtitlesUpdatedAt || 0,
    sbj: Array.isArray(st.subjects) ? st.subjects : null,
    nhu: st.notionHubUrl || '',
    nhuu: st.notionHubUrlUpdatedAt || 0,
    ms: Array.isArray(st.milestones) ? st.milestones : [],
    sn: Array.isArray(st.studyNotes) ? st.studyNotes : [],
    u: st.updatedAt || Date.now()
  };
}

/**
 * 解壓縮還原完整 80 天狀態（保留 lastResumeTimestamp、restMinutes、lastPauseTimestamp 與 updatedAt）
 */
function unpackCompactState(compact) {
  const base = generate80DaysSchedule(false);
  const phases = (compact.p && Array.isArray(compact.p) && compact.p.length === 3) ? compact.p : DEFAULT_PHASES;
  const goals = compact.g || DEFAULT_GOALS;
  const compactDays = compact.d || {};

  const days = base.map(day => {
    const saved = compactDays[day.dayCountdown];
    if (saved) {
      if (typeof saved.c === 'string') {
        day.calendar = saved.c;
      } else if (saved.cu) {
        day.calendar = '';
      }
      if (saved.cu) day.calendarUpdatedAt = Number(saved.cu) || 0;
      if (typeof saved.tg === 'string') {
        day.dayTag = saved.tg.trim();
      } else if (saved.tgu) {
        day.dayTag = '';
      }
      if (saved.tgu) day.dayTagUpdatedAt = Number(saved.tgu) || 0;
      if (Array.isArray(saved.et)) {
        day.extraTasks = normalizeExtraTasksList(saved.et);
      }
      SLOT_KEYS.forEach(({ key }) => {
        const slotData = saved[key[0]];
        if (Array.isArray(slotData)) {
          const timerStatus = slotData[6] || 'idle';
          const resumeTs = Number(slotData[8]) || 0;
          const updatedAt = Number(slotData[9]) || 0;
          const restMinutes = Number(slotData[10]) || 0;
          const restAccumulatedMs = Number(slotData[11]) || 0;
          const pauseTs = Number(slotData[12]) || 0;
          const rolledOverTo = typeof slotData[13] === 'string' ? slotData[13] : '';
          day[key] = {
            subject: slotData[0] || '',
            task: slotData[1] || '',
            durationMinutes: Number(slotData[2]) || 0,
            completed: Boolean(slotData[3]),
            startTime: slotData[4] || '',
            endTime: slotData[5] || '',
            timerStatus,
            accumulatedMs: Number(slotData[7]) || 0,
            lastResumeTimestamp: timerStatus === 'running' ? (resumeTs || updatedAt || Number(compact.u) || Date.now()) : null,
            restMinutes,
            restAccumulatedMs,
            lastPauseTimestamp: timerStatus === 'paused' ? (pauseTs || updatedAt || null) : null,
            rolledOverTo,
            updatedAt
          };
        }
      });
    }
    return day;
  });

  const res = normalizeState({
    version: 2,
    updatedAt: Number(compact.u) || 0,
    homeCover: compact.hc || '',
    homeCoverUpdatedAt: Number(compact.hcu) || (compact.hc && (compact.hc.startsWith('data:') || compact.hc.startsWith('url:')) ? (Number(compact.u) || 1) : 0),
    homeCoverFit: compact.hcf || 'contain',
    homeCoverPosition: compact.hcp || 'center',
    planTitle: compact.pt || undefined,
    planTitleUpdatedAt: Number(compact.ptu) || 0,
    sectionSubtitles: compact.sub || undefined,
    subtitlesUpdatedAt: Number(compact.subu) || 0,
    notionHubUrl: typeof compact.nhu === 'string' ? compact.nhu.trim() : '',
    notionHubUrlUpdatedAt: Number(compact.nhuu) || 0,
    subjects: Array.isArray(compact.sbj) ? compact.sbj : undefined,
    milestones: Array.isArray(compact.ms) ? compact.ms : undefined,
    studyNotes: Array.isArray(compact.sn) ? compact.sn : undefined,
    phases,
    goals,
    days
  });
  if (res) {
    res._hasRemoteMs = Array.isArray(compact.ms);
    res._hasRemoteSn = Array.isArray(compact.sn);
  }
  if (compact.ex && res && res.extraDays) {
    Object.keys(compact.ex).forEach(iso => {
      const saved = compact.ex[iso];
      const ed = res.extraDays[iso] || createExtraDayObject(iso, true);
      if (typeof saved.c === 'string') {
        ed.calendar = saved.c;
      } else if (saved.cu) {
        ed.calendar = '';
      }
      if (saved.cu) ed.calendarUpdatedAt = Number(saved.cu) || 0;
      if (typeof saved.tg === 'string') {
        ed.dayTag = saved.tg.trim();
      } else if (saved.tgu) {
        ed.dayTag = '';
      }
      if (saved.tgu) ed.dayTagUpdatedAt = Number(saved.tgu) || 0;
      if (Array.isArray(saved.et)) {
        ed.extraTasks = normalizeExtraTasksList(saved.et);
      }
      SLOT_KEYS.forEach(({ key }) => {
        const slotData = saved[key[0]];
        if (Array.isArray(slotData)) {
          ed[key] = {
            subject: slotData[0] || '',
            task: slotData[1] || '',
            durationMinutes: Number(slotData[2]) || 0,
            completed: Boolean(slotData[3]),
            startTime: slotData[4] || '',
            endTime: slotData[5] || '',
            timerStatus: slotData[6] || 'idle',
            accumulatedMs: Number(slotData[7]) || 0,
            lastResumeTimestamp: slotData[6] === 'running' ? (Number(slotData[8]) || Date.now()) : null,
            updatedAt: Number(slotData[9]) || 0,
            restMinutes: Number(slotData[10]) || 0,
            restAccumulatedMs: Number(slotData[11]) || 0,
            lastPauseTimestamp: slotData[6] === 'paused' ? (Number(slotData[12]) || null) : null,
            rolledOverTo: typeof slotData[13] === 'string' ? slotData[13] : ''
          };
        }
      });
      res.extraDays[iso] = ed;
    });
  }
  if (res) healMisplacedTimeSlots(res);
  return res;
}

/**
 * 智慧合併遠端完整狀態與本機狀態（依每個時段的 updatedAt 判斷誰比較新，防止舊裝置覆蓋新計時器）
 */
function mergeRemoteState(remote) {
  if (!remote || !Array.isArray(remote.days) || remote.days.length !== 80 || !remote.days[0] || remote.days[0].isoDate !== '2026-11-08') return false;

  /**
   * 合併具備 { id, updatedAt, deleted } 結構的陣列（extraTasks、milestones、studyNotes）
   * 當遠端為無新欄位的舊快照時，100% 保留本地已新增的資料。
   */
  const mergeTimestampedIdArray = (localArr, remoteArr) => {
    const safeLocal = Array.isArray(localArr) ? localArr : [];
    const safeRemote = Array.isArray(remoteArr) ? remoteArr : [];
    if (safeRemote.length === 0) return safeLocal;
    const map = new Map();
    safeLocal.forEach(item => {
      if (item && item.id) map.set(item.id, JSON.parse(JSON.stringify(item)));
    });
    safeRemote.forEach(rItem => {
      if (!rItem || !rItem.id) return;
      const lItem = map.get(rItem.id);
      if (!lItem) {
        map.set(rItem.id, JSON.parse(JSON.stringify(rItem)));
      } else {
        const rTs = Number(rItem.updatedAt) || 0;
        const lTs = Number(lItem.updatedAt) || 0;
        if (rTs > lTs) {
          map.set(rItem.id, JSON.parse(JSON.stringify(rItem)));
        }
      }
    });
    return Array.from(map.values());
  };

  if (remote.updatedAt >= (appState.updatedAt || 0)) {
    if (Array.isArray(remote.phases) && remote.phases.length === 3) {
      appState.phases = remote.phases;
    }
    if (remote.goals) {
      appState.goals = remote.goals;
    }
  }

  if (remote.planTitle && (Number(remote.planTitleUpdatedAt) || 0) >= (Number(appState.planTitleUpdatedAt) || 0)) {
    appState.planTitle = remote.planTitle;
    appState.planTitleUpdatedAt = Number(remote.planTitleUpdatedAt) || remote.updatedAt || 0;
  }
  if (remote.sectionSubtitles && (Number(remote.subtitlesUpdatedAt) || 0) >= (Number(appState.subtitlesUpdatedAt) || 0)) {
    appState.sectionSubtitles = { ...DEFAULT_SECTION_SUBTITLES, ...remote.sectionSubtitles };
    appState.subtitlesUpdatedAt = Number(remote.subtitlesUpdatedAt) || remote.updatedAt || 0;
  }
  if (Array.isArray(remote.subjects) && remote.subjects.length > 0) {
    if (!Array.isArray(appState.subjects)) {
      appState.subjects = JSON.parse(JSON.stringify(DEFAULT_SUBJECTS));
    }
    remote.subjects.forEach(rSubj => {
      if (!rSubj || !rSubj.id) return;
      const localSubj = appState.subjects.find(s => s.id === rSubj.id);
      if (!localSubj) {
        appState.subjects.push({ ...rSubj });
      } else {
        const rSubjTs = Number(rSubj.updatedAt) || 0;
        const lSubjTs = Number(localSubj.updatedAt) || 0;
        if (rSubjTs > lSubjTs || (rSubjTs === lSubjTs && lSubjTs === 0)) {
          localSubj.name = rSubj.name || localSubj.name;
          localSubj.swatch = rSubj.swatch || localSubj.swatch;
          if (rSubj.examDate && (rSubjTs > lSubjTs || !localSubj.examDate)) {
            localSubj.examDate = rSubj.examDate;
          }
          if (typeof rSubj.notionUrl === 'string' && (rSubjTs > lSubjTs || !localSubj.notionUrl)) {
            localSubj.notionUrl = rSubj.notionUrl.trim();
          }
          localSubj.updatedAt = rSubjTs || lSubjTs;
        }
      }
    });
  }

  const rNhuTs = Number(remote.notionHubUrlUpdatedAt) || 0;
  const lNhuTs = Number(appState.notionHubUrlUpdatedAt) || 0;
  if (rNhuTs > lNhuTs || (rNhuTs === lNhuTs && lNhuTs === 0 && !appState.notionHubUrl && Boolean(remote.notionHubUrl))) {
    appState.notionHubUrl = typeof remote.notionHubUrl === 'string' ? remote.notionHubUrl.trim() : '';
    appState.notionHubUrlUpdatedAt = rNhuTs;
  }

  // 合併階段性里程碑 (milestones) 與分科備忘錄 (studyNotes)（先經正規化確保舊三階段無損對應雙階段）
  if (Array.isArray(remote.milestones)) {
    const normalizedRemoteMs = normalizeMilestonesList(remote.milestones, appState.goals, appState.phases);
    appState.milestones = normalizeMilestonesList(
      mergeTimestampedIdArray(appState.milestones, normalizedRemoteMs),
      appState.goals,
      appState.phases
    );
  }
  if (Array.isArray(remote.studyNotes)) {
    appState.studyNotes = mergeTimestampedIdArray(appState.studyNotes, remote.studyNotes);
  }

  // 🌸 關鍵封面同步防覆蓋保護：若遠端為自訂圖片，優先更新並永久快取；若本地已是自訂圖，絕不被預設主題刷掉
  let remoteCover = typeof remote.homeCover === 'string' ? remote.homeCover.trim() : '';
  const remoteIsCustom = remoteCover && (remoteCover.startsWith('data:') || remoteCover.startsWith('url:'));
  if (remoteIsCustom) {
    const rawCoverUrl = remoteCover.startsWith('url:') ? remoteCover.slice(4).trim() : remoteCover.trim();
    if (!isValidImageUrl(rawCoverUrl)) {
      remoteCover = '';
    }
  }
  const localIsCustom = appState.homeCover && (appState.homeCover.startsWith('data:') || appState.homeCover.startsWith('url:'));

  if (remoteCover && (remoteCover.startsWith('data:') || remoteCover.startsWith('url:'))) {
    if (!localIsCustom || (remote.homeCoverUpdatedAt || 0) >= (appState.homeCoverUpdatedAt || 0)) {
      appState.homeCover = remoteCover;
      appState.homeCoverUpdatedAt = remote.homeCoverUpdatedAt || Date.now();
      try { localStorage.setItem('sakura_custom_cover_v1', remoteCover); } catch (e) {}
      applyHomeCover();
    }
  } else if (remoteCover) {
    if (!localIsCustom && (remote.homeCoverUpdatedAt || 0) >= (appState.homeCoverUpdatedAt || 0)) {
      appState.homeCover = remoteCover;
      appState.homeCoverUpdatedAt = remote.homeCoverUpdatedAt || Date.now();
      applyHomeCover();
    }
  }

  if (remote.homeCoverFit) {
    appState.homeCoverFit = remote.homeCoverFit;
  }
  if (remote.homeCoverPosition) {
    appState.homeCoverPosition = remote.homeCoverPosition;
  }

  /** Return true when remote calendar memo supersedes local (respects timestamped deletions). */
  const shouldAdoptRemoteCalendar = (localEntry, remoteEntry) => {
    const rCalTs = Number(remoteEntry.calendarUpdatedAt) || 0;
    const lCalTs = Number(localEntry.calendarUpdatedAt) || 0;
    return rCalTs > lCalTs || (rCalTs === lCalTs && lCalTs === 0 && !localEntry.calendar && Boolean(remoteEntry.calendar));
  };

  /** Return true when remote day status tag supersedes local without letting old snapshots clear tags. */
  const shouldAdoptRemoteDayTag = (localEntry, remoteEntry) => {
    const rTgTs = Number(remoteEntry.dayTagUpdatedAt) || 0;
    const lTgTs = Number(localEntry.dayTagUpdatedAt) || 0;
    return rTgTs > lTgTs || (rTgTs === lTgTs && lTgTs === 0 && !localEntry.dayTag && Boolean(remoteEntry.dayTag));
  };

  if (remote.extraDays && typeof remote.extraDays === 'object') {
    if (!appState.extraDays) appState.extraDays = generateInitialExtraDays(true);
    Object.keys(remote.extraDays).forEach(iso => {
      const rExtra = remote.extraDays[iso];
      const lExtra = appState.extraDays[iso] || createExtraDayObject(iso, true);
      if (shouldAdoptRemoteCalendar(lExtra, rExtra)) {
        lExtra.calendar = rExtra.calendar || '';
        lExtra.calendarUpdatedAt = Number(rExtra.calendarUpdatedAt) || 0;
      }
      if (shouldAdoptRemoteDayTag(lExtra, rExtra)) {
        lExtra.dayTag = typeof rExtra.dayTag === 'string' ? rExtra.dayTag.trim() : '';
        lExtra.dayTagUpdatedAt = Number(rExtra.dayTagUpdatedAt) || 0;
      }
      lExtra.extraTasks = mergeTimestampedIdArray(lExtra.extraTasks, rExtra.extraTasks);
      SLOT_KEYS.forEach(({ key }) => {
        const rSlot = rExtra[key];
        const lSlot = lExtra[key];
        const rTs = Number(rSlot && rSlot.updatedAt) || 0;
        const lTs = Number(lSlot && lSlot.updatedAt) || 0;
        if (rSlot && (rTs > lTs || (rTs === lTs && lTs === 0 && !lSlot.subject && !lSlot.rolledOverTo))) {
          lExtra[key] = { ...rSlot };
        }
      });
      appState.extraDays[iso] = lExtra;
    });
  }

  let latestRunning = null;
  let latestRunningTs = -1;
  let latestPaused = null;
  let latestPausedTs = -1;

  appState.days.forEach((localDay, idx) => {
    const remoteDay = remote.days[idx] || remote.days.find(d => d.dayCountdown === localDay.dayCountdown);
    if (!remoteDay) return;

    if (shouldAdoptRemoteCalendar(localDay, remoteDay)) {
      localDay.calendar = remoteDay.calendar || '';
      localDay.calendarUpdatedAt = Number(remoteDay.calendarUpdatedAt) || 0;
    }
    if (shouldAdoptRemoteDayTag(localDay, remoteDay)) {
      localDay.dayTag = typeof remoteDay.dayTag === 'string' ? remoteDay.dayTag.trim() : '';
      localDay.dayTagUpdatedAt = Number(remoteDay.dayTagUpdatedAt) || 0;
    }

    localDay.extraTasks = mergeTimestampedIdArray(localDay.extraTasks, remoteDay.extraTasks);

    SLOT_KEYS.forEach(({ key }) => {
      const lSlot = localDay[key];
      const rSlot = remoteDay[key];
      if (!rSlot) return;

      const lTs = Number(lSlot.updatedAt) || Number(lSlot.lastResumeTimestamp) || 0;
      const rTs = Number(rSlot.updatedAt) || Number(rSlot.lastResumeTimestamp) || 0;

      const lEmpty = !lSlot.subject && !lSlot.task && lSlot.durationMinutes === 0 && !lSlot.completed && lSlot.timerStatus === 'idle' && (lSlot.accumulatedMs || 0) === 0 && !lSlot.rolledOverTo;
      const rHasData = Boolean(rSlot.subject || rSlot.task || rSlot.durationMinutes > 0 || rSlot.completed || rSlot.timerStatus !== 'idle' || (rSlot.accumulatedMs || 0) > 0 || rSlot.rolledOverTo);

      // 重要保護：絕不允許空遠端覆蓋有實質讀書紀錄的本機資料！
      if (!rHasData && (lSlot.durationMinutes > 0 || (lSlot.accumulatedMs || 0) > 0)) return;

      if (rTs > lTs || (rTs === lTs && rHasData && lEmpty) || (lTs === 0 && rHasData && !lSlot.rolledOverTo)) {
        localDay[key] = {
          ...rSlot,
          rolledOverTo: rSlot.rolledOverTo || '',
          restMinutes: rSlot.restMinutes || 0,
          restAccumulatedMs: rSlot.restAccumulatedMs || 0,
          lastPauseTimestamp: rSlot.lastPauseTimestamp || null
        };
      }

      const finalSlot = localDay[key];
      if (finalSlot.timerStatus === 'running') {
        const startScore = Number(finalSlot.updatedAt) || Number(finalSlot.lastResumeTimestamp) || 0;
        if (startScore >= latestRunningTs) {
          latestRunningTs = startScore;
          latestRunning = { dayCountdown: localDay.dayCountdown, slotKey: key };
        }
      } else if (finalSlot.timerStatus === 'paused') {
        const pauseScore = Number(finalSlot.updatedAt) || Number(finalSlot.lastPauseTimestamp) || 0;
        if (pauseScore >= latestPausedTs) {
          latestPausedTs = pauseScore;
          latestPaused = { dayCountdown: localDay.dayCountdown, slotKey: key };
        }
      }
    });
  });

  // 確保全表最多只有一個 active 時段（若遠端為 running，其他時段暫停；若為 paused，其他時段亦不應 running）
  if (latestRunning) {
    pauseOtherActiveSlots(latestRunning.dayCountdown, latestRunning.slotKey, latestRunningTs);
    currentActiveDayCountdown = latestRunning.dayCountdown;
  } else if (latestPaused) {
    pauseOtherActiveSlots(latestPaused.dayCountdown, latestPaused.slotKey, latestPausedTs);
    currentActiveDayCountdown = latestPaused.dayCountdown;
  }

  appState.updatedAt = Math.max(appState.updatedAt || 0, remote.updatedAt || 0);
  return true;
}

/**
 * 向共同房間廣播即時訊息（透過 HTTPS POST，啟用 keepalive 確保手機按開始後立刻鎖屏也能送達）
 */
async function broadcastToRoom(messageObj) {
  const roomId = (currentRoomId || 'sakura-study-2026').trim();
  if (!roomId) return;
  const topic = `sakura_room_${encodeURIComponent(roomId)}`;
  const bodyStr = JSON.stringify(messageObj);
  try {
    await fetch(`https://ntfy.sh/${topic}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyStr,
      keepalive: bodyStr.length < 60000
    });
  } catch (err) {
    console.warn('Room broadcast failed:', err);
  }
}

/**
 * 廣播個別細項異動（打勾、修改時間、寫筆記等毫秒級同步）
 */
function broadcastRoomDelta(payload) {
  if (isReceivingRemoteUpdate) return;
  const roomId = (currentRoomId || 'sakura-study-2026').trim();
  if (!roomId) return;
  const nowTs = Date.now();
  broadcastToRoom({
    type: 'DELTA',
    roomId: roomId,
    senderId: myClientId,
    senderName: myNickname,
    ts: nowTs,
    payload: { updatedAt: nowTs, ...payload }
  });
}

let roomInputDebounce = null;
function broadcastRoomDeltaDebounced(payload) {
  if (roomInputDebounce) clearTimeout(roomInputDebounce);
  roomInputDebounce = setTimeout(() => {
    broadcastRoomDelta(payload);
  }, 450);
}

/**
 * 廣播完整狀態（開房、加入或手動強制推送時）
 */
let lastFullBroadcastTs = 0;
function broadcastFullStateToRoom() {
  if (isReceivingRemoteUpdate) return;
  const roomId = (currentRoomId || 'sakura-study-2026').trim();
  if (!roomId) return;
  lastFullBroadcastTs = Date.now();
  broadcastToRoom({
    type: 'FULL',
    roomId: roomId,
    senderId: myClientId,
    senderName: myNickname,
    ts: Date.now(),
    compact: compactState(appState)
  });
}

/**
 * 解析共同房間訊息（支援直接 JSON 訊息，以及 ntfy 大於 4KB 轉為檔案附件時的自動讀取）
 */
async function extractRoomMessagePayload(msgEvent) {
  if (!msgEvent) return null;

  // 1. 若為 ntfy 超過 4KB 轉成的檔案附件
  if (msgEvent.attachment && msgEvent.attachment.url) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(msgEvent.attachment.url, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {
      // 附件逾期或網路阻斷時忽略
    }
  }

  // 2. 一般文字訊息
  if (msgEvent.message) {
    try {
      return JSON.parse(msgEvent.message);
    } catch (e) {
      return null;
    }
  }

  return null;
}

/**
 * 連線至共同房間（WebSocket 全球即時頻道，免帳號、免2FA）
 */
function connectToSharedRoom(roomId, nickname = '我', isInitial = false) {
  const cleanRoomId = (roomId || 'sakura-study-2026').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '_');
  if (!cleanRoomId) return;

  // 避免重複連線造成 WebSocket 閃爍與無窮重連風暴
  if (roomWs && (roomWs.readyState === WebSocket.OPEN || roomWs.readyState === WebSocket.CONNECTING) && currentRoomId === cleanRoomId) {
    myNickname = (nickname || '我').trim() || '我';
    setRoomNavbarStatus('connected');
    return;
  }

  if (roomReconnectTimeout) {
    clearTimeout(roomReconnectTimeout);
    roomReconnectTimeout = null;
  }

  if (roomWs) {
    try { roomWs.close(); } catch (e) {}
    roomWs = null;
  }

  currentRoomId = cleanRoomId;
  myNickname = (nickname || '我').trim() || '我';
  setRoomNavbarStatus('connected');

  const topic = `sakura_room_${encodeURIComponent(currentRoomId)}`;
  const wsUrl = `wss://ntfy.sh/${topic}/ws`;

  try {
    roomWs = new WebSocket(wsUrl);

    roomWs.onopen = async () => {
      isRoomConnected = true;
      try {
        localStorage.setItem(ROOM_STORAGE_KEY, JSON.stringify({
          enabled: true,
          roomId: currentRoomId,
          nickname: myNickname
        }));
      } catch (e) {}

      setRoomNavbarStatus('connected');
      renderRoomModalState();

      // 先向伺服器快取拉取最新進度（包含其他裝置或自己稍早廣播的計時狀態），再發送 JOIN
      await pollLatestRoomSnapshot(topic);

      // 發送加入通知，請求房間內其他在線成員同步最新進度
      broadcastToRoom({
        type: 'JOIN',
        roomId: currentRoomId,
        senderId: myClientId,
        senderName: myNickname,
        ts: Date.now()
      });

      if (!isInitial) {
        showToast(`🌸 已成功加入房間【${currentRoomId}】！跨裝置即時同步中`);
      }
    };

    roomWs.onmessage = async (event) => {
      try {
        const msgEvent = JSON.parse(event.data);
        if (msgEvent.event === 'message') {
          const data = await extractRoomMessagePayload(msgEvent);
          if (data) {
            handleRoomIncomingMessage(data, false);
          }
        }
      } catch (err) {
        // 忽略非預期訊息
      }
    };

    roomWs.onclose = () => {
      isRoomConnected = false;
      renderRoomModalState();

      // 若使用者仍處於連線設定中，則 4 秒後自動重連
      const stored = localStorage.getItem(ROOM_STORAGE_KEY);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.enabled) {
            roomReconnectTimeout = setTimeout(() => {
              connectToSharedRoom(currentRoomId, myNickname, true);
            }, 4000);
          }
        } catch (e) {}
      }
    };

    roomWs.onerror = (err) => {
      console.warn('Room WebSocket error:', err);
    };
  } catch (err) {
    console.error('Failed to open room WebSocket:', err);
  }
}

let lastJoinResponseTs = 0;
let lastJoinToastTs = 0;
let lastKnownJoinSender = '';
let lastAppliedRemoteFullTs = 0;
let lastBackgroundPollTs = 0;

/**
 * 處理房間內收到的即時更新訊息
 * @param {object} msg 訊息物件
 * @param {boolean} isHistoryReplay 是否為重連/喚醒時的歷史快取回放
 */
function handleRoomIncomingMessage(msg, isHistoryReplay = false) {
  if (!msg) return;
  // 若為即時推播且是自己剛發出的則略過；若是歷史回放則允許用雲端快取補齊本機可能遺漏的狀態
  if (!isHistoryReplay && msg.senderId === myClientId) return;

  if (msg.type === 'JOIN') {
    if (isHistoryReplay) return;
    const now = Date.now();
    // 夥伴加入通知防洗版（同一個人在 15 秒內只彈一次提示）
    if (now - lastJoinToastTs > 15000 || lastKnownJoinSender !== msg.senderId) {
      lastJoinToastTs = now;
      lastKnownJoinSender = msg.senderId;
      showToast(`👋 夥伴【${escapeHtml(msg.senderName || '新成員')}】已連線！`);
    }

    // 關鍵防循環保護：6 秒內只回應一次 FULL，避免手機與電腦互相 JOIN 形成無窮發送風暴
    if (now - lastJoinResponseTs > 6000) {
      lastJoinResponseTs = now;
      broadcastFullStateToRoom();
    }
    return;
  }

  if (msg.type === 'REQ_FULL') {
    if (isHistoryReplay) return;
    const now = Date.now();
    if (now - lastJoinResponseTs > 3000) {
      lastJoinResponseTs = now;
      broadcastFullStateToRoom();
    }
    return;
  }

  if (msg.type === 'FULL' && msg.compact) {
    const msgTs = Number(msg.ts) || 0;
    // 防重複重繪：若此歷史快照為自己剛剛送出的版本，或時間戳不新於已套用的快照，直接略過
    if (isHistoryReplay) {
      if (msg.senderId === myClientId && lastFullBroadcastTs > 0 && msgTs <= lastFullBroadcastTs) {
        return;
      }
      if (msgTs > 0 && msgTs <= lastAppliedRemoteFullTs) {
        return;
      }
    }

    const remote = unpackCompactState(msg.compact);
    if (!remote) return;
    if (msgTs > lastAppliedRemoteFullTs) {
      lastAppliedRemoteFullTs = msgTs;
    }

    isReceivingRemoteUpdate = true;
    mergeRemoteState(remote);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch (e) {}

    // 關鍵保護：使用者正在輸入文字時絕不以 innerHTML 整頁重繪搶焦點，改於離開輸入框後自動補繪
    if (isUserEditingText()) {
      pendingRemoteRender = true;
    } else {
      renderActiveVisibleViewOnly();
      if (isClassicTimerLayout()) {
        renderPhasesConfig();
        renderFullDashboard();
      }
      applyHomeCover();
      syncScreenWakeLock();
    }

    isReceivingRemoteUpdate = false;
    updateSaveStatusDisplay();
    if (!isHistoryReplay) {
      showToast(`已同步「${escapeHtml(msg.senderName || '跨裝置')}」的最新進度`);
    }
    return;
  }

  if (msg.type === 'DELTA' && msg.payload) {
    const p = msg.payload;
    const eventTs = Number(p.updatedAt) || Number(msg.ts) || Date.now();
    isReceivingRemoteUpdate = true;

    if (p.kind === 'completed') {
      const day = findDayByKey(p.day);
      if (day && day[p.slot]) {
        if (eventTs >= (day[p.slot].updatedAt || 0)) {
          day[p.slot].completed = Boolean(p.val);
          day[p.slot].updatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
          const cardEl = document.getElementById(`slot-card-${p.day}-${p.slot}`);
          if (cardEl) cardEl.classList.toggle('slot-completed', day[p.slot].completed);
          const chk = cardEl ? cardEl.querySelector('.done-checkbox') : null;
          if (chk) chk.checked = day[p.slot].completed;

          // 同步更新 Notion 日曆上的完成小勾
          const calCell = document.querySelector(`[data-cal-cell-day="${p.day}"]`);
          if (calCell) {
            const slotIndex = p.slot === 'morning' ? 0 : (p.slot === 'afternoon' ? 1 : 2);
            const slotRows = calCell.querySelectorAll('.cal-cell-slot-row');
            if (slotRows && slotRows[slotIndex]) {
              let dot = slotRows[slotIndex].querySelector('.cal-slot-done-dot');
              if (day[p.slot].completed) {
                if (!dot) {
                  dot = document.createElement('span');
                  dot.className = 'cal-slot-done-dot';
                  dot.title = '已完成';
                  dot.textContent = '✓';
                  slotRows[slotIndex].appendChild(dot);
                }
              } else if (dot) {
                dot.remove();
              }
            }
          }

          updateSingleDayRowSummaryDom(day);
          renderAllStatistics();
          saveState(false, false);
          if (!isHistoryReplay) {
            showToast(`🌸 ${escapeHtml(msg.senderName || '夥伴')} ${p.val ? '打勾完成了' : '取消了'} ${p.label || '時段'}！`);
          }
        }
      }
    } else if (p.kind === 'subject') {
      const day = findDayByKey(p.day);
      if (day && day[p.slot]) {
        if (eventTs >= (day[p.slot].updatedAt || 0)) {
          day[p.slot].subject = p.val;
          day[p.slot].updatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
          refreshSlotDom(day, p.slot);

          const calTag = document.querySelector(`.cal-slot-tag[data-cycle-subj-day="${p.day}"][data-cycle-subj-slot="${p.slot}"]`);
          if (calTag) {
            const shortLabel = p.slot === 'morning' ? '早' : (p.slot === 'afternoon' ? '午' : '晚');
            calTag.textContent = day[p.slot].subject || shortLabel;
            calTag.classList.toggle('has-subj', Boolean(day[p.slot].subject));
            calTag.setAttribute('data-swatch', getSubjectSwatchKey(day[p.slot].subject));
          }

          renderAllStatistics();
          saveState(false, false);
        }
      }
    } else if (p.kind === 'time') {
      const day = findDayByKey(p.day);
      if (day && day[p.slot]) {
        if (eventTs >= (day[p.slot].updatedAt || 0)) {
          if (p.startTime !== undefined) day[p.slot].startTime = p.startTime;
          if (p.endTime !== undefined) day[p.slot].endTime = p.endTime;
          if (p.durationMinutes !== undefined) {
            day[p.slot].durationMinutes = p.durationMinutes;
            day[p.slot].accumulatedMs = p.durationMinutes * 60000;
          }
          day[p.slot].updatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
          refreshSlotDom(day, p.slot);
          updateSingleDayRowSummaryDom(day);
          renderAllStatistics();
          saveState(false, false);
        }
      }
    } else if (p.kind === 'timer') {
      const day = findDayByKey(p.day);
      if (day && day[p.slot]) {
        const localSlot = day[p.slot];
        if (eventTs >= (localSlot.updatedAt || 0)) {
          if (p.timerStatus === 'running' || p.timerStatus === 'paused') {
            if (p.timerStatus === 'running') {
              pauseOtherActiveSlots(day.dayCountdown, p.slot, eventTs);
            }
            currentActiveDayCountdown = day.dayCountdown;
          }
          if (p.subject !== undefined && p.subject !== '') {
            localSlot.subject = p.subject;
          }
          if (p.task !== undefined && p.task !== '') {
            localSlot.task = p.task;
          }
          localSlot.timerStatus = p.timerStatus || 'idle';
          localSlot.startTime = p.startTime !== undefined ? p.startTime : localSlot.startTime;
          localSlot.endTime = p.endTime !== undefined ? p.endTime : localSlot.endTime;
          localSlot.durationMinutes = p.durationMinutes !== undefined ? p.durationMinutes : localSlot.durationMinutes;
          localSlot.accumulatedMs = p.accumulatedMs !== undefined ? p.accumulatedMs : localSlot.accumulatedMs;
          if (p.restMinutes !== undefined) localSlot.restMinutes = p.restMinutes;
          if (p.restAccumulatedMs !== undefined) localSlot.restAccumulatedMs = p.restAccumulatedMs;
          if (p.timerStatus === 'paused') {
            localSlot.lastPauseTimestamp = (p.lastPauseTimestamp !== undefined && p.lastPauseTimestamp !== null)
              ? Number(p.lastPauseTimestamp)
              : (Number(msg.ts) || Date.now());
          } else if (p.timerStatus === 'running' || p.timerStatus === 'idle' || p.timerStatus === 'ended') {
            localSlot.lastPauseTimestamp = null;
          }
          // 關鍵：保留原裝置按下開始/繼續時的真實毫秒時間戳，絕不用收到訊息的當下時間覆蓋！
          localSlot.lastResumeTimestamp = (p.timerStatus === 'running')
            ? (Number(p.lastResumeTimestamp) || Number(msg.ts) || Date.now())
            : null;
          localSlot.updatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);

          refreshSlotDom(day, p.slot);
          updateSingleDayRowSummaryDom(day);
          updateActiveTimerBanner();
          renderAllStatistics();
          renderQuickTimerView();
          renderDailyPlanView();
          renderHomeView();
          renderPureCalendarTable();
          syncScreenWakeLock();
          saveState(false, false);

          if (!isHistoryReplay) {
            if (p.timerStatus === 'running') {
              showToast(`⏱️ ${escapeHtml(msg.senderName || '跨裝置')} 開始了 ${p.label || ''} 專注計時！`);
            } else if (p.timerStatus === 'paused') {
              showToast(`⏸️ ${escapeHtml(msg.senderName || '跨裝置')} 暫停了 ${p.label || ''} 計時`);
            } else if (p.timerStatus === 'ended') {
              showToast(`⏹️ ${escapeHtml(msg.senderName || '跨裝置')} 結束了計時（鎖定 ${formatMinutesToHM(localSlot.durationMinutes)}）`);
            }
          }
        }
      }
    } else if (p.kind === 'task') {
      const day = findDayByKey(p.day);
      if (day && day[p.slot]) {
        if (eventTs >= (day[p.slot].updatedAt || 0)) {
          day[p.slot].task = p.val || '';
          day[p.slot].updatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
          const cardEl = document.getElementById(`slot-card-${p.day}-${p.slot}`);
          const inputEl = cardEl ? cardEl.querySelector('.task-input') : null;
          if (inputEl && document.activeElement !== inputEl) {
            inputEl.value = day[p.slot].task;
          }
          // 同步更新 Notion 日曆中的工作輸入框
          const calInput = document.querySelector(`.cal-slot-input[data-day="${p.day}"][data-slot="${p.slot}"]`);
          if (calInput && document.activeElement !== calInput) {
            calInput.value = day[p.slot].task;
          }
          saveState(false, false);
        }
      }
    } else if (p.kind === 'calendar') {
      const day = findDayByKey(p.day);
      if (day) {
        if (eventTs >= (day.calendarUpdatedAt || 0)) {
          day.calendar = p.val || '';
          day.calendarUpdatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
          const pureRow = document.getElementById(`pure-row-day-${p.day}`);
          const inputEl = pureRow ? pureRow.querySelector('.pure-calendar-input') : null;
          if (inputEl && document.activeElement !== inputEl) {
            inputEl.value = day.calendar;
          }
          if (String(currentActiveDayCountdown) === String(day.dayCountdown)) {
            const dailyInp = document.getElementById('dailyCalendarInput');
            if (dailyInp && document.activeElement !== dailyInp) dailyInp.value = day.calendar;
            const homeInp = document.getElementById('homeCalendarMemoInput');
            if (homeInp && document.activeElement !== homeInp) homeInp.value = day.calendar;
          }
          // 同步更新 Notion 日曆格子與週視圖上的備忘展示
          renderPureCalendarTable();
          renderCalendarWeekView();
          renderHomeUpcomingList();
          renderDailyFocusScheduleTable();
          saveState(false, false);
        }
      }
    } else if (p.kind === 'dayTag') {
      const day = findDayByKey(p.day);
      if (day) {
        if (eventTs >= (day.dayTagUpdatedAt || 0)) {
          day.dayTag = typeof p.val === 'string' ? p.val.trim() : '';
          day.dayTagUpdatedAt = eventTs;
          appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
          renderHomeView();
          renderPureCalendarTable();
          renderCalendarWeekView();
          if (String(currentActiveDayCountdown) === String(day.dayCountdown)) {
            const dailyTagPillsEl = document.getElementById('dailyDayTagPills');
            if (dailyTagPillsEl) {
              dailyTagPillsEl.innerHTML = buildDayTagPillsHtml(day.dayTag || '', day.dayCountdown);
            }
          }
          saveState(false, false);
        }
      }
    } else if (p.kind === 'homeCover') {
      if (p.val && typeof p.val === 'string') {
        const val = p.val.trim();
        const nowTs = Number(p.updatedAt) || Date.now();
        const remoteIsCustom = val.startsWith('data:') || val.startsWith('url:');
        if (remoteIsCustom) {
          const rawUrl = val.startsWith('url:') ? val.slice(4).trim() : val.trim();
          if (!isValidImageUrl(rawUrl)) {
            console.warn('[Security] Ignored unsafe remote cover payload:', rawUrl);
            return;
          }
        }
        const localIsCustom = appState.homeCover && (appState.homeCover.startsWith('data:') || appState.homeCover.startsWith('url:'));
        if (remoteIsCustom || !localIsCustom || nowTs >= (appState.homeCoverUpdatedAt || 0)) {
          appState.homeCover = val;
          appState.homeCoverUpdatedAt = nowTs;
          if (p.fit) appState.homeCoverFit = p.fit;
          if (p.position) appState.homeCoverPosition = p.position;
          if (remoteIsCustom) {
            try { localStorage.setItem('sakura_custom_cover_v1', val); } catch (e) {}
          }
          applyHomeCover();
          saveState(false, false);
          if (!isHistoryReplay) {
            showToast(`🎨 ${escapeHtml(msg.senderName || '跨裝置')} 更新了首頁看板背景！`);
          }
        }
      }
    } else if (p.kind === 'homeCoverSettings') {
      if (p.fit) appState.homeCoverFit = p.fit;
      if (p.position) appState.homeCoverPosition = p.position;
      saveState(false, false);
      applyHomeCover();
    } else if (p.kind === 'goal') {
      if (!appState.goals[p.subj]) appState.goals[p.subj] = {};
      appState.goals[p.subj][p.phaseKey] = p.val || '';
      appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
      saveState(false, false);
      const textarea = document.querySelector(`.goal-textarea[data-goal-subj="${p.subj}"][data-goal-phase="${p.phaseKey}"]`);
      if (textarea && document.activeElement !== textarea) {
        textarea.value = p.val || '';
      }
    } else if (p.kind === 'phases') {
      if (Array.isArray(p.phases) && p.phases.length === 3) {
        appState.phases = p.phases;
        appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
        saveState(false, false);
        renderPhasesConfig();
        updateAllRowPhaseTags();
        renderFullDashboard();
      }
    } else if (p.kind === 'planTitle') {
      if (eventTs >= (appState.planTitleUpdatedAt || 0)) {
        appState.planTitle = (p.val && String(p.val).trim()) || DEFAULT_PLAN_TITLE;
        appState.planTitleUpdatedAt = eventTs;
        appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
        renderEditableMetadataDom();
        saveState(false, false);
      }
    } else if (p.kind === 'subtitle') {
      if (p.key && eventTs >= (appState.subtitlesUpdatedAt || 0)) {
        if (!appState.sectionSubtitles) appState.sectionSubtitles = { ...DEFAULT_SECTION_SUBTITLES };
        appState.sectionSubtitles[p.key] = (p.val && String(p.val).trim()) || DEFAULT_SECTION_SUBTITLES[p.key] || '';
        appState.subtitlesUpdatedAt = eventTs;
        appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
        renderEditableMetadataDom();
        saveState(false, false);
      }
    } else if (p.kind === 'subjectEntity') {
      if (!Array.isArray(appState.subjects)) {
        appState.subjects = JSON.parse(JSON.stringify(DEFAULT_SUBJECTS));
      }
      const entity = appState.subjects.find(s => s.id === p.id);
      if (entity && eventTs >= (entity.updatedAt || 0)) {
        const prevName = p.oldName || entity.name;
        const nextName = (p.name && String(p.name).trim()) || entity.name;
        if (nextName !== prevName) {
          getAllDaysList().forEach(day => {
            SLOT_KEYS.forEach(({ key }) => {
              if (day[key] && day[key].subject === prevName) {
                day[key].subject = nextName;
              }
            });
            if (Array.isArray(day.extraTasks)) {
              day.extraTasks.forEach(t => {
                if (t && t.subject === prevName) t.subject = nextName;
              });
            }
          });
          if (Array.isArray(appState.milestones)) {
            appState.milestones.forEach(ms => {
              if (ms && ms.subject === prevName) ms.subject = nextName;
            });
          }
          if (Array.isArray(appState.studyNotes)) {
            appState.studyNotes.forEach(n => {
              if (n && n.subject === prevName) n.subject = nextName;
            });
          }
          if (currentDailySubjectFilter === prevName) currentDailySubjectFilter = nextName;
          if (currentCalendarSubjectFilter === prevName) currentCalendarSubjectFilter = nextName;
        }
        entity.name = nextName;
        if (p.swatch && SUBJECT_FASHION_SWATCHES.some(sw => sw.key === p.swatch)) {
          entity.swatch = p.swatch;
        }
        if (typeof p.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.examDate.trim())) {
          entity.examDate = p.examDate.trim();
        }
        if (typeof p.notionUrl === 'string') {
          entity.notionUrl = p.notionUrl.trim();
        }
        entity.updatedAt = eventTs;
        appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
        renderEditableMetadataDom();
        renderDailyFocusScheduleTable();
        renderCalendarWeekView();
        renderMemoGoalsView();
        renderFullDashboard();
        updateActiveTimerBanner();
        saveState(false, false);
      }
    } else if (p.kind === 'notionHubUrl') {
      if (eventTs >= (appState.notionHubUrlUpdatedAt || 0)) {
        appState.notionHubUrl = typeof p.val === 'string' ? p.val.trim() : '';
        appState.notionHubUrlUpdatedAt = eventTs;
        appState.updatedAt = Math.max(appState.updatedAt || 0, eventTs);
        renderMemoGoalsView();
        saveState(false, false);
      }
    }

    renderHomeView();
    renderQuickTimerView();
    renderPureCalendarTable();
    renderDailyPlanView();
    isReceivingRemoteUpdate = false;
  }
}

/**
 * 從 GitHub 靜態雲端備份還原最新進度（永久備份，解決 ntfy 附件 3 小時過期問題）
 */
async function fallbackToGitHubBackup() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const backupRes = await fetch(`./data/backup-latest.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (backupRes.ok) {
      const backupData = await backupRes.json();
      if (backupData && backupData.type === 'FULL' && backupData.compact) {
        handleRoomIncomingMessage(backupData, true);
        console.log('🌸 已自動自 GitHub 雲端備份還原最新進度與背景封面！');
      }
    }
  } catch (e) {
    console.warn('Fallback to GitHub backup error:', e);
  }
}

/**
 * 查詢房間最近快取進度並依序回放最新異動（支援跨裝置與手機重開瀏覽器無縫接續）
 */
let isPollingRoomSnapshot = false;
async function pollLatestRoomSnapshot(topic) {
  if (!topic || isPollingRoomSnapshot) return;
  isPollingRoomSnapshot = true;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://ntfy.sh/${topic}/json?poll=1`, {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      await fallbackToGitHubBackup();
      return;
    }
    const text = await res.text();
    if (!text || !text.trim()) {
      await fallbackToGitHubBackup();
      return;
    }
    const lines = text.trim().split('\n');
    let fullSnapshotData = null;
    let fullSnapshotLineIndex = -1;

    // 🌸 關鍵倒序掃描（Reverse Scan）：從最新的一筆往回搜尋最新 FULL 快照
    // 避免前面數十筆過期的 404 附件阻塞連線達數十秒，0.2 秒極速抓取最新快照與自訂背景封面！
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const item = JSON.parse(lines[i]);
        if (item.event === 'message') {
          if ((item.message && item.message.includes('"FULL"')) || (item.attachment && item.attachment.url)) {
            const data = await extractRoomMessagePayload(item);
            if (data && data.type === 'FULL' && data.compact) {
              fullSnapshotData = data;
              fullSnapshotLineIndex = i;
              break;
            }
          }
        }
      } catch (e) {}
    }

    if (fullSnapshotData) {
      handleRoomIncomingMessage(fullSnapshotData, true);
    } else {
      // 若 ntfy 上的所有 FULL 附件皆已過期，立即從 GitHub 雲端備份還原
      await fallbackToGitHubBackup();
    }

    // 依序回放最新快照之後發生的所有 DELTA 異動
    const deltaStartLine = fullSnapshotLineIndex >= 0 ? fullSnapshotLineIndex + 1 : 0;
    for (let i = deltaStartLine; i < lines.length; i++) {
      try {
        const item = JSON.parse(lines[i]);
        if (item.event === 'message') {
          const data = await extractRoomMessagePayload(item);
          if (data && data.type === 'DELTA') {
            handleRoomIncomingMessage(data, true);
          }
        }
      } catch (e) {}
    }
  } catch (err) {
    console.warn('Poll room snapshot warning:', err);
    await fallbackToGitHubBackup();
  } finally {
    isPollingRoomSnapshot = false;
  }
}

/**
 * 離開房間（切回個人單機模式）
 */
function leaveSharedRoom() {
  if (roomReconnectTimeout) {
    clearTimeout(roomReconnectTimeout);
    roomReconnectTimeout = null;
  }
  if (roomWs) {
    try { roomWs.close(); } catch (e) {}
    roomWs = null;
  }
  isRoomConnected = false;
  currentRoomId = '';
  try {
    localStorage.setItem(ROOM_STORAGE_KEY, JSON.stringify({
      enabled: false,
      roomId: '',
      nickname: myNickname
    }));
  } catch (e) {}
  setRoomNavbarStatus('disconnected');
  renderRoomModalState();
  updateSaveStatusDisplay();
  showToast('🚪 已離開房間，切回個人單機模式');
}

/**
 * 更新導覽列房間同步按鈕狀態
 */
function setRoomNavbarStatus(status) {
  const btn = document.getElementById('roomSyncBtn');
  const dotEl = document.getElementById('roomDot');
  const statusDotModal = document.getElementById('roomStatusDot');
  const textEl = document.getElementById('roomStatusText');
  const roomText = document.getElementById('currentRoomPillText');
  if (!btn || !textEl) return;

  btn.classList.remove('connected', 'syncing');
  if (dotEl) dotEl.classList.remove('is-offline', 'is-syncing');
  if (statusDotModal) statusDotModal.classList.remove('is-offline', 'is-syncing');

  if (status === 'connected') {
    btn.classList.add('connected');
    textEl.textContent = '已連線';
  } else if (status === 'syncing') {
    btn.classList.add('syncing');
    if (dotEl) dotEl.classList.add('is-syncing');
    if (statusDotModal) statusDotModal.classList.add('is-syncing');
    textEl.textContent = '同步中';
  } else {
    if (dotEl) dotEl.classList.add('is-offline');
    if (statusDotModal) statusDotModal.classList.add('is-offline');
    textEl.textContent = '離線';
  }

  if (roomText) {
    roomText.textContent = currentRoomId || 'local';
  }
  const roomQuery = currentRoomId ? `?room=${encodeURIComponent(currentRoomId)}` : '';
  const classicLink = document.getElementById('openClassicVersionLink');
  if (classicLink) classicLink.href = `classic.html${roomQuery}`;
  const modernLink = document.getElementById('switchToModernBtn');
  if (modernLink) modernLink.href = `index.html${roomQuery}`;
}

/**
 * 渲染房間彈窗內容（包含專屬連結與 QR Code）
 */
function renderRoomModalState() {
  const strip = document.getElementById('roomStatusStrip');
  const titleEl = document.getElementById('roomStatusTitle');
  const descEl = document.getElementById('roomStatusDesc');
  const roomPill = document.getElementById('currentRoomPill');
  const roomText = document.getElementById('currentRoomPillText');
  const shareSection = document.getElementById('roomShareSection');
  const manualSection = document.getElementById('roomManualSyncSection');
  const leaveBtn = document.getElementById('leaveRoomBtn');
  const shareInput = document.getElementById('roomShareUrlInput');
  const qrContainer = document.getElementById('roomQrCodeContainer');
  const roomIdInput = document.getElementById('roomInputId');
  const nicknameInput = document.getElementById('roomInputNickname');
  const statusDot = document.getElementById('roomStatusDot');

  if (!strip) return;

  if (roomPill) roomPill.classList.remove('hidden');

  if (isRoomConnected && currentRoomId) {
    strip.classList.add('connected');
    if (statusDot) statusDot.classList.remove('is-offline');
    if (titleEl) titleEl.textContent = `連線中 · 房號 ${currentRoomId}`;
    if (descEl) descEl.textContent = `跨裝置即時協作已就緒，時間戳記與筆記將雙向同步。`;
    if (roomText) roomText.textContent = currentRoomId;
    if (leaveBtn) leaveBtn.classList.remove('hidden');
    if (manualSection) manualSection.classList.remove('hidden');
    if (shareSection) shareSection.classList.remove('hidden');
    if (roomIdInput) roomIdInput.value = currentRoomId;
    if (nicknameInput) nicknameInput.value = myNickname;

    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(currentRoomId)}`;
    if (shareInput) shareInput.value = shareUrl;

    if (qrContainer && typeof window.QRCode !== 'undefined') {
      qrContainer.innerHTML = '';
      new window.QRCode(qrContainer, {
        text: shareUrl,
        width: 110,
        height: 110,
        colorDark: '#242122',
        colorLight: '#FAF8F7',
        correctLevel: window.QRCode.CorrectLevel.M
      });
    }
  } else {
    strip.classList.remove('connected');
    if (statusDot) statusDot.classList.add('is-offline');
    if (titleEl) titleEl.textContent = '個人單機模式';
    if (descEl) descEl.textContent = '輸入同一組房號即可在手機與電腦雙向同步進度與設定。';
    if (roomText) roomText.textContent = 'local';
    if (leaveBtn) leaveBtn.classList.add('hidden');
    if (manualSection) manualSection.classList.remove('hidden');
    if (shareSection) shareSection.classList.add('hidden');
    if (roomIdInput && !roomIdInput.value) roomIdInput.value = 'sakura-study-2026';
  }
}

/**
 * 從網址查詢參數解析房號（支援相容各版本瀏覽器）
 */
function getRoomParamFromUrl() {
  if (typeof URLSearchParams !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.has('room')) return params.get('room');
  }
  const match = /[?&]room=([^&#]+)/.exec(window.location.search || window.location.hash || '');
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * 初始化房間同步（預設自動連線至 sakura-study-2026，確保手機、平板、電腦打開即自動聯通）
 */
function initRoomSyncFromStorageOrUrl() {
  setupRoomSyncEventListeners();

  // 1. 優先檢查網址參數 ?room=...（點開分享連結或掃 QR Code 一鍵自動進房）
  const roomParam = getRoomParamFromUrl();
  if (roomParam && roomParam.trim()) {
    const cleanId = roomParam.trim();
    connectToSharedRoom(cleanId, '我', true);
    return;
  }

  // 2. 檢查本機先前是否有設定連線房間
  const stored = localStorage.getItem(ROOM_STORAGE_KEY);
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      if (parsed && parsed.enabled === false) {
        // 使用者明確點選過「離開房間」
        setRoomNavbarStatus('disconnected');
        renderRoomModalState();
        return;
      }
      if (parsed && parsed.enabled && parsed.roomId) {
        connectToSharedRoom(parsed.roomId, parsed.nickname || '我', true);
        return;
      }
    } catch (e) {}
  }

  // 3. 若未設定過，預設自動加入 sakura-study-2026，讓手機、平板、電腦免設定直接跨裝置聯通
  connectToSharedRoom('sakura-study-2026', '我', true);
}

/**
 * 綁定房間同步彈窗互動事件
 */
function setupRoomSyncEventListeners() {
  const modal = document.getElementById('roomSyncModal');
  const openBtn = document.getElementById('roomSyncBtn');
  const openPillBtn = document.getElementById('currentRoomPill');
  const closeBtn = document.getElementById('closeRoomModalBtn');
  const joinBtn = document.getElementById('joinRoomBtn');
  const leaveBtn = document.getElementById('leaveRoomBtn');
  const pushBtn = document.getElementById('roomForcePushBtn');
  const pullBtn = document.getElementById('roomForcePullBtn');
  const copyBtn = document.getElementById('copyRoomUrlBtn');
  const roomIdInput = document.getElementById('roomInputId');
  const nicknameInput = document.getElementById('roomInputNickname');

  if (openBtn && modal) {
    openBtn.addEventListener('click', () => {
      renderRoomModalState();
      modal.classList.remove('hidden');
    });
  }
  if (openPillBtn && modal) {
    openPillBtn.addEventListener('click', () => {
      renderRoomModalState();
      modal.classList.remove('hidden');
    });
  }

  if (closeBtn && modal) {
    closeBtn.addEventListener('click', () => {
      modal.classList.add('hidden');
    });
  }

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.add('hidden');
      }
    });
  }

  if (joinBtn) {
    joinBtn.addEventListener('click', () => {
      const rId = (roomIdInput ? roomIdInput.value : '').trim();
      const nick = (nicknameInput ? nicknameInput.value : '').trim() || '我';
      if (!rId) {
        showToast('⚠️ 請輸入房間代碼');
        return;
      }
      connectToSharedRoom(rId, nick, false);
    });
  }

  if (leaveBtn) {
    leaveBtn.addEventListener('click', () => {
      if (window.confirm('確定要離開目前房間切回個人單機模式嗎？（本機已有的進度不會遺失）')) {
        leaveSharedRoom();
      }
    });
  }

  if (pushBtn) {
    pushBtn.addEventListener('click', () => {
      if (window.confirm('確定要將目前畫面上的完整進度廣播給房間內所有人嗎？')) {
        broadcastFullStateToRoom();
        showToast('⬆️ 已將您目前的完整進度廣播至房間！');
      }
    });
  }

  if (pullBtn) {
    pullBtn.addEventListener('click', () => {
      if (currentRoomId) {
        broadcastToRoom({ type: 'REQ_FULL', roomId: currentRoomId, senderId: myClientId, ts: Date.now() });
        pollLatestRoomSnapshot(`sakura_room_${encodeURIComponent(currentRoomId)}`);
        showToast('⬇️ 已向房間索取並同步最新進度！');
      }
    });
  }

  if (copyBtn) {
    const shareInput = document.getElementById('roomShareUrlInput');
    copyBtn.addEventListener('click', async () => {
      if (!shareInput || !shareInput.value) return;
      try {
        await navigator.clipboard.writeText(shareInput.value);
        showToast('📋 已複製專屬房間網址！傳給讀書夥伴或用手機打開即直接同步');
      } catch (err) {
        shareInput.select();
        document.execCommand('copy');
        showToast('📋 已複製專屬房間網址！');
      }
    });
  }
}

function showToast(message, options = null) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  // 限制畫面上最多同時顯示 3 則提示，避免連續操作時堆疊遮擋介面
  while (container.children && container.children.length >= 3) {
    const oldest = container.children[0];
    if (oldest && typeof oldest.remove === 'function') oldest.remove();
    else break;
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  const msgSpan = document.createElement('span');
  msgSpan.className = 'toast-msg';
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    setTimeout(() => {
      if (typeof toast.remove === 'function') toast.remove();
    }, 260);
  };

  const hasAction = Boolean(options && options.actionLabel && typeof options.onAction === 'function');
  if (hasAction) {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast-action-btn';
    actionBtn.textContent = options.actionLabel;
    actionBtn.addEventListener('click', () => {
      dismiss();
      try { options.onAction(); } catch (err) { console.error('Toast action error:', err); }
    });
    toast.appendChild(actionBtn);
  }

  container.appendChild(toast);
  const duration = (options && Number(options.duration)) || (hasAction ? 5000 : 2800);
  setTimeout(dismiss, duration);
}

/**
 * 當裝置從鎖屏、其他 App、或重新開啟瀏覽器回到畫面時，立即對齊真實時間並同步跨裝置狀態
 */
let lastWakeSyncTs = 0;
function handleAppWakeOrFocus(forceSync = false) {
  const now = Date.now();
  checkAndAutoFinalizeOvernightSlots();
  const active = findActiveTimerSlot();
  if (active) {
    currentActiveDayCountdown = active.day.dayCountdown;
    const liveMs = getSlotLiveMs(active.slot);
    const liveMins = Math.floor(liveMs / 60000);
    if (liveMins !== active.slot.durationMinutes) {
      active.slot.durationMinutes = liveMins;
    }
    const clockEl = document.getElementById(`ypt-clock-${active.day.dayCountdown}-${active.slotKey}`);
    if (clockEl) clockEl.textContent = formatMsToClock(liveMs);
    updateSingleDayRowSummaryDom(active.day);
  }

  // 防護：切回視窗或正在打字時絕不暴力重繪摧毀輸入焦點，且節流避免頻繁切換視窗造成卡頓
  if (isUserEditingText()) {
    pendingRemoteRender = true;
  } else if (forceSync || active || (now - lastWakeSyncTs > 4000)) {
    lastWakeSyncTs = now;
    renderActiveVisibleViewOnly();
    if (isClassicTimerLayout()) {
      renderAllStatistics();
    }
    syncScreenWakeLock();
  }

  if (currentRoomId) {
    const topic = `sakura_room_${encodeURIComponent(currentRoomId)}`;
    if (!roomWs || roomWs.readyState === WebSocket.CLOSED || roomWs.readyState === WebSocket.CLOSING) {
      connectToSharedRoom(currentRoomId, myNickname, true);
    } else if (forceSync || (!isUserEditingText() && now - lastBackgroundPollTs > 25000)) {
      lastBackgroundPollTs = now;
      pollLatestRoomSnapshot(topic);
    }
  }
}

/* ==========================================================================
   啟動應用程式
   ========================================================================== */

function bootstrapApp() {
  try {
    loadAppSettings();
    loadState();
    initCurrentActiveDay();
  } catch (err) {
    console.error('State load error:', err);
  }

  // 🌸 關鍵：優先綁定所有按鈕與互動監聽器，確保任何畫面皆 100% 可點擊！
  try {
    setupEventListeners();
  } catch (err) {
    console.error('Setup event listeners error:', err);
  }

  try {
    initSakuraPetalsCanvas();
  } catch (err) {
    console.warn('Canvas init error:', err);
  }

  // 檢查並自動結算隔夜遺漏結束之時段（凌晨五點分界）
  try {
    checkAndAutoFinalizeOvernightSlots();
  } catch (err) {
    console.warn('Overnight check warning:', err);
  }

  // 若重新打開瀏覽器時有正在計時或暫停的項目，維持該時段目標
  try {
    const initialActive = findActiveTimerSlot();
    if (initialActive && (initialActive.slot.timerStatus === 'running' || initialActive.slot.timerStatus === 'paused')) {
      currentActiveDayCountdown = initialActive.day.dayCountdown;
    }
  } catch (err) {
    console.warn('Active timer recovery warning:', err);
  }

  try {
    renderEditableMetadataDom();
    renderPhasesConfig();
    renderMainScheduleTable();
    renderFullDashboard();
    renderHomeView();
    renderMemoGoalsView();
    renderQuickTimerView();
    renderDailyPlanView();
    updateActiveTimerBanner();
  } catch (err) {
    console.error('Initial rendering error:', err);
  }

  try {
    startGlobalTimerTicker();
    initRoomSyncFromStorageOrUrl();
    switchMainTab('home');
    syncScreenWakeLock();
    fallbackToGitHubBackup();
  } catch (err) {
    console.error('App bootstrap error:', err);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapApp);
  } else {
    bootstrapApp();
  }
}

  // 註冊 PWA Service Worker (支援離線秒開與快取)
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js?v=20261117_v22').then((reg) => {
        console.log('PWA ServiceWorker registered:', reg.scope);
      }).catch((err) => {
        console.warn('PWA registration warning:', err);
      });
    });
  }

  // 攔截 PWA 安裝提示事件
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    const pwaBtn = document.getElementById('pwaInstallBtn');
    if (pwaBtn) pwaBtn.classList.remove('hidden');
  });

  // 1. 螢幕關閉、切換其他 App、或滑掉瀏覽器瞬間：強制把待寫入資料與最新狀態刷進本機快取
  document.addEventListener('visibilitychange', () => {
    if (typeof syncSakuraPetalsLoop === 'function') syncSakuraPetalsLoop();
    if (document.visibilityState === 'hidden') {
      flushPendingSaveState();
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch (e) {}
    } else if (document.visibilityState === 'visible') {
      handleAppWakeOrFocus(true);
    }
  });

  window.addEventListener('pagehide', () => {
    flushPendingSaveState();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch (e) {}
  });

  window.addEventListener('pageshow', () => {
    handleAppWakeOrFocus(false);
  });

  window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible') {
      handleAppWakeOrFocus(false);
    }
  });

  window.addEventListener('online', () => {
    handleAppWakeOrFocus(true);
  });

  // 2. 定期背景保活（WebSocket 斷線立即重連；連線健康時僅於非打字狀態每 30 秒輕量備援巡檢）
  setInterval(() => {
    if (document.visibilityState === 'visible' && currentRoomId) {
      if (!roomWs || roomWs.readyState === WebSocket.CLOSED || roomWs.readyState === WebSocket.CLOSING) {
        connectToSharedRoom(currentRoomId, myNickname, true);
      } else if (!isUserEditingText() && Date.now() - lastBackgroundPollTs >= 30000) {
        lastBackgroundPollTs = Date.now();
        pollLatestRoomSnapshot(`sakura_room_${encodeURIComponent(currentRoomId)}`);
      }
    }
  }, 8000);

  // 3. 多分頁同步：同瀏覽器其他分頁修改資料時立即同步（打字中則延後至離開輸入框再刷新畫面）
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      const synced = normalizeState(JSON.parse(e.newValue));
      if (!synced) return;
      mergeRemoteState(synced);
      if (isUserEditingText()) {
        pendingRemoteRender = true;
      } else {
        renderActiveVisibleViewOnly();
        if (isClassicTimerLayout()) {
          renderPhasesConfig();
          renderFullDashboard();
        }
      }
    } catch (err) {
      console.error('Cross-tab sync failed:', err);
    }
  });
