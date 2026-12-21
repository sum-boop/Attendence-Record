import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  onSnapshot,
  query,
  where,
  orderBy,
  startAfter,
  limit,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import {
  STORAGE_KEY,
  OWNER_UID_KEY,
  LOCAL_TS_KEY,
  THEME_KEY,
  RECOVERY_KEY,
  UI_VIEW_KEY,
  UI_MISSED_DISMISS_KEY,
  UI_FUN_KEY,
  UI_MILESTONES_KEY,
  UI_INSIGHTS_DISMISS_KEY,
  UI_REMINDER_TIME_KEY,
  UI_GOALS_KEY,
  UI_LANG_KEY,
  UI_PENDING_DELETES_KEY,
  LANG_META,
  ADMIN_EMAILS,
  ADMIN_PAGE_SIZE,
  YEARS,
  MONTHS,
  DAYS,
  SCOPES,
  OperationType,
  ADDA_EMPTY_THRESHOLD,
  ADDA_REACTIONS,
  UI_ADDA_JOINED_PREFIX,
  UI_ADDA_OPTIN_PREFIX,
  UI_ADDA_NAME_PREFIX,
  UI_ADDA_CACHE_PREFIX,
  SHIFT_START_TIMES,
  SWAP_SHIFTS,
  SWAP_DEADLINE_HOURS,
  SWAP_URGENT_HOURS,
  SWAP_WINDOW_DAYS,
  SWAP_RETENTION_DAYS,
  SWAP_QUERY_LIMIT,
  UI_SWAP_LAST_SEEN_PREFIX,
  UI_SWAP_CACHE_PREFIX
} from './constants.js';
import { I18N } from './i18n.js';

(function () {
  let cachedLang = null;
  let deferredInstallPrompt = null;

  function getLang() {
    if (cachedLang && I18N[cachedLang]) return cachedLang;
    const stored = uiStoreGet(UI_LANG_KEY, 'en');
    cachedLang = I18N[stored] ? stored : 'en';
    return cachedLang;
  }

  function t(key, vars) {
    const lang = cachedLang || getLang();
    const dict = I18N[lang] || I18N.en;
    let val = dict[key];
    if (val === undefined) val = I18N.en[key];
    if (Array.isArray(val)) return val;
    if (val === undefined) return key;
    let str = String(val);
    if (vars && typeof vars === 'object') {
      Object.keys(vars).forEach(k => {
        str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(vars[k]));
      });
    }
    return str;
  }

  function getDayNameLoc(dayNameEn) {
    const idx = DAYS.indexOf(dayNameEn);
    if (idx < 0) return dayNameEn;
    const arr = t('daysFull');
    return Array.isArray(arr) && arr[idx] ? arr[idx] : dayNameEn;
  }

  function applyLanguageUI() {
    const lang = getLang();
    const meta = LANG_META[lang] || LANG_META.en;
    document.documentElement.lang = meta.htmlLang;
    document.title = `${t('appName')} — ${t('appTagline')}`;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const k = el.getAttribute('data-i18n');
      if (!k) return;
      const txt = t(k);
      if (typeof txt === 'string') el.textContent = txt;
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(el => {
      const k = el.getAttribute('data-i18n-aria');
      if (!k) return;
      const txt = t(k);
      if (typeof txt === 'string') el.setAttribute('aria-label', txt);
    });
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
      const k = el.getAttribute('data-i18n-title');
      if (!k) return;
      const txt = t(k);
      if (typeof txt === 'string') el.setAttribute('title', txt);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      const k = el.getAttribute('data-i18n-placeholder');
      if (!k) return;
      const txt = t(k);
      if (typeof txt === 'string') el.setAttribute('placeholder', txt);
    });
    for (let pi = 0; pi < 4; pi++) {
      const optEl = document.getElementById(`pollOpt${pi}`);
      if (optEl) optEl.placeholder = t('addaPollOptionPlaceholder', { n: pi + 1 });
    }
    const dsNote = document.getElementById('dsNoteInput');
    if (dsNote) dsNote.placeholder = t('notePlaceholder');
    const mName = document.getElementById('modalName');
    if (mName) mName.placeholder = t('namePlaceholder');
    const gDuty = document.getElementById('goalDutyInput');
    if (gDuty) gDuty.placeholder = t('goalDutyPlaceholder');
    const gSal = document.getElementById('goalSalaryInput');
    if (gSal) gSal.placeholder = t('goalSalaryPlaceholder');
    const pName = document.getElementById('profileNameInput');
    if (pName) pName.placeholder = t('profileNamePlaceholder');
    const subEl = document.getElementById('profileLangSub');
    if (subEl) subEl.textContent = meta.sub;
    document.querySelectorAll('#profileLangGrid [data-lang-choice]').forEach(btn => {
      const active = btn.dataset.langChoice === lang;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    if (typeof syncInstallAppUI === 'function') syncInstallAppUI();
  }

  function setLang(code) {
    if (!I18N[code]) return;
    cachedLang = code;
    uiStoreSet(UI_LANG_KEY, code);
    applyLanguageUI();
    syncAuthUI();
    render();
    haptic(8);
    showToast(`${LANG_META[code].label} — ${t('languageTitle')}`);
  }

  function buildCycles() {
    const list = [];
    for (let i = 0; i < 12; i++) {
      const prev = (i + 11) % 12;
      list.push({ index: i, label: `${MONTHS[prev]}-${MONTHS[i]}` });
    }
    return list;
  }
  const CYCLES = buildCycles();

  function defaultState() {
    const nowY = new Date().getFullYear();
    return {
      staff: [],
      activeStaffId: null,
      activeYear: YEARS.includes(nowY) ? nowY : 2027,
      activeCycle: 0,
      viewMode: 'sheet' // 'sheet' | 'overview'
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!YEARS.includes(parsed.activeYear)) parsed.activeYear = defaultState().activeYear;
      if (!Array.isArray(parsed.staff)) parsed.staff = [];
      if (!parsed.activeStaffId && parsed.staff.length) parsed.activeStaffId = parsed.staff[0].id;
      return Object.assign(defaultState(), parsed);
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  let modalMode = 'add'; // 'add' | 'rename'

  /* Firebase Runtime State & Helpers */
  let fbApp = null;
  let fbAuth = null;
  let fbDb = null;
  let fbGoogleProvider = null;
  let fbSheetsProvider = null;
  let sheetsRequireConsent = false;
  let authUser = null;
  let authReady = false;
  let cloudSyncReady = false;
  let cachedAccessToken = null;
  let inspectedRemoteStaff = null;
  let adminRemoteSheets = [];
  let adminOverviewUnsub = null;
  let adminProfilesUnsub = null;
  let adminStaffPhotosUnsub = null;
  let adminOverviewListening = false;
  let adminOverviewEpoch = 0;
  let authEpoch = 0;
  let cloudSyncInFlight = false;
  let cloudSyncDirtyDuringFlight = false;
  let photoLoadSeq = 0;
  let addaEpoch = 0;
  let addaMutationInFlight = false;
  let swapEpoch = 0;
  let swapMutationInFlight = false;
  let syncTimer = null;
  const knownCloudDocs = new Set();
  const lastSyncedHash = new Map();


  function handleFirestoreError(error, operationType, path) {
    const errInfo = {
      error: error instanceof Error ? error.message : String(error),
      authInfo: {
        userId: fbAuth?.currentUser?.uid,
        email: fbAuth?.currentUser?.email,
        emailVerified: fbAuth?.currentUser?.emailVerified,
        isAnonymous: fbAuth?.currentUser?.isAnonymous,
        tenantId: fbAuth?.currentUser?.tenantId,
        providerInfo: fbAuth?.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
      },
      operationType,
      path
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }

  function isAuthenticatedUser() {
    return !!(authUser && authUser.emailVerified === true);
  }

  let isDbAdmin = false;
  let hasPendingCloudChanges = false;
  let adminOverviewLastDoc = null;
  let adminOverviewHasMore = false;
  let adminOverviewLoadingMore = false;
  let adminSearchQuery = '';
  let adminSortMode = 'salary'; // 'salary' | 'duty' | 'ot' | 'name'
  const adminProfileCache = new Map();
  const adminStaffPhotoCache = new Map();
  const adminPhotoRetryAfter = new Map();
  let adminPhotoPermWarned = false;
  const knownPhotoDocs = new Set();
  let lastSyncedProfileHash = '';
  const lastSyncedPhotoHash = new Map();
  const addaState = {
    checked: false,
    joined: false,
    optIn: true,
    name: '',
    dateKey: '',
    members: {},
    reactions: {},
    poll: null,
    pollVotes: {},
    filterShift: 'A',
    filterTouched: false,
    searchQuery: '',
    syncTimer: null,
    lastPublishedHash: '',
    loadedOnce: false,
    offlineError: false,
    unsubs: []
  };
  const swapState = {
    items: [],
    localHistory: [],
    unsub: null,
    windowKey: '',
    loadedOnce: false,
    offlineError: false,
    badgeHasDot: false,
    badgeCheckDone: false,
    reqDate: '',
    reqMyShift: 'A',
    reqWantShift: 'B',
    reqNote: '',
    permSwapId: null
  };

  function isCurrentUserAdmin() {
    if (!isAuthenticatedUser()) return false;
    const email = String(authUser.email || '').toLowerCase();
    return ADMIN_EMAILS.includes(email) || isDbAdmin;
  }

  async function checkOwnAdminRecord(user) {
    isDbAdmin = false;
    if (!fbDb || !user || !user.emailVerified) return;
    try {
      const snap = await getDoc(doc(fbDb, 'admins', user.uid));
      isDbAdmin = snap.exists();
    } catch {
      isDbAdmin = false;
    }
  }

  // Enforce non-admin local-only view on boot
  if (!isCurrentUserAdmin() && state.viewMode === 'overview') {
    state.viewMode = 'sheet';
  }

  function sanitizeStaffId(rawId) {
    const clean = String(rawId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    return clean || ('s_' + Date.now());
  }

  function getCloudDocId(uid, staffId) {
    return `${String(uid)}_${sanitizeStaffId(staffId)}`.slice(0, 128);
  }

  function sanitizeRecordsForCloud(records) {
    const out = {};
    if (!records || typeof records !== 'object') return out;
    const keys = Object.keys(records).sort();
    for (let i = 0; i < keys.length && Object.keys(out).length < 6000; i++) {
      const k = String(keys[i]).slice(0, 24);
      const v = records[keys[i]];
      if (!v || typeof v !== 'object') continue;
      const a = !!v.a;
      const b = !!v.b;
      const c = !!v.c;
      const note = typeof v.note === 'string' ? v.note.slice(0, 200) : '';
      if (a || b || c || note) {
        out[k] = { a, b, c, note };
      }
    }
    return out;
  }

  function buildCloudPayloadCore(staff) {
    const name = String(staff.name || 'Staff').trim().slice(0, 100) || 'Staff';
    const dutyRate = Math.min(1000000, Math.max(0, Number(staff.dutyRate) || 0));
    const otRate = Math.min(1000000, Math.max(0, Number(staff.otRate) || 0));
    const records = sanitizeRecordsForCloud(staff.records);
    return { name, dutyRate, otRate, records };
  }

  function getSavedGSheetId() {
    if (!authUser) return null;
    return localStorage.getItem(`hajri_gsheet_id_${authUser.uid}`) || null;
  }

  function setSavedGSheetId(id) {
    if (!authUser) return;
    const key = `hajri_gsheet_id_${authUser.uid}`;
    if (id) {
      localStorage.setItem(key, id);
    } else {
      localStorage.removeItem(key);
    }
    syncGSheetLinkUI();
  }

  function syncGSheetLinkUI() {
    const sheetId = getSavedGSheetId();
    const url = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : '';
    const toolsRow = document.getElementById('toolsGSheetLinkRow');
    const toolsLink = document.getElementById('toolsOpenGSheetLink');
    if (toolsRow && toolsLink) {
      toolsRow.classList.toggle('visible', !!sheetId);
      if (sheetId) toolsLink.href = url;
    }
    const footerRow = document.getElementById('footerGSheetLinkRow');
    const footerLink = document.getElementById('footerOpenGSheetLink');
    if (footerRow && footerLink) {
      footerRow.classList.toggle('visible', !!sheetId);
      if (sheetId) footerLink.href = url;
    }
  }

  let uiSyncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'idle';
  let uiLastSyncAt = 0;

  function formatShortTime(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
    } catch {
      return '';
    }
  }

  /* Safe local-only UI storage (hajri_ui_*) */
  function uiStoreGet(key, fallback = null) {
    try {
      const val = localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch {
      return fallback;
    }
  }
  function uiStoreSet(key, val) {
    try {
      localStorage.setItem(key, String(val));
      return true;
    } catch (err) {
      if (err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014)) {
        showToast(t('toastStorageFullSetting'));
      }
      return false;
    }
  }
  function uiStoreRemove(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  function getAccountNameKey() {
    return `hajri_ui_name_acct_${authUser?.uid || 'guest'}`;
  }
  function isValidRequiredName(raw) {
    const s = String(raw || '').trim();
    return s.length >= 2 && s.length <= 100;
  }
  function getEffectiveDisplayName(userOverride) {
    const user = userOverride || authUser;
    const custom = String(uiStoreGet(getAccountNameKey(), '') || '').trim();
    if (isValidRequiredName(custom)) return custom;
    const active = getActiveStaff();
    if (active && isValidRequiredName(active.name)) return active.name.trim();
    if (user && isValidRequiredName(user.displayName)) return user.displayName.trim();
    return '';
  }
  function getAccountPhotoKey() {
    return `hajri_ui_photo_acct_${authUser?.uid || 'guest'}`;
  }
  function getAccountPhotoTsKey() {
    return `hajri_ui_photo_acct_ts_${authUser?.uid || 'guest'}`;
  }
  function getStaffPhotoKey(staffId) {
    const uid = authUser?.uid || 'guest';
    return `hajri_ui_photo_staff_${uid}_${sanitizeStaffId(staffId)}`;
  }
  function getStaffPhotoTsKey(staffId) {
    const uid = authUser?.uid || 'guest';
    return `hajri_ui_photo_staff_ts_${uid}_${sanitizeStaffId(staffId)}`;
  }
  function getLegacyStaffPhotoKey(staffId) {
    return `hajri_ui_photo_staff_${sanitizeStaffId(staffId)}`;
  }
  function setLocalPhotoTs(key, ts) {
    try { localStorage.setItem(key, String(Number(ts) || Date.now())); } catch {}
  }
  function getLocalPhotoTs(key) {
    try { return Number(localStorage.getItem(key) || 0) || 0; } catch { return 0; }
  }
  function getAccountPhotoSrc() {
    const stored = uiStoreGet(getAccountPhotoKey(), '');
    if (stored === '__removed__') return null;
    if (stored && (stored.startsWith('data:image/') || /^https:\/\/[^\s]{1,500}$/.test(stored))) return stored;
    return authUser?.photoURL || null;
  }
  function getStaffPhotoSrc(staff) {
    if (!staff || !staff.id) return null;
    const stored = uiStoreGet(getStaffPhotoKey(staff.id), '');
    if (stored === '__removed__') return null;
    if (stored && stored.startsWith('data:image/')) return stored;
    const legacy = uiStoreGet(getLegacyStaffPhotoKey(staff.id), '');
    if (legacy && legacy.startsWith('data:image/') && localStorage.getItem(OWNER_UID_KEY) === (authUser?.uid || '')) {
      return legacy;
    }
    return null;
  }
  function getRemoteStaffPhotoSrc(rs) {
    if (!rs) return null;
    const staffPhoto = adminStaffPhotoCache.get(rs.docId);
    if (staffPhoto) return staffPhoto;
    const prof = adminProfileCache.get(rs.ownerUid);
    if (prof && prof.photoUrl) return prof.photoUrl;
    return null;
  }
  function safePhotoForCloud(src) {
    if (!src || typeof src !== 'string') return '';
    if (src.length > 65000) return '';
    if (/^https:\/\/[^\s]{1,500}$/.test(src)) return src;
    if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
    return '';
  }
  async function syncUserProfileToCloud(userOverride) {
    const user = userOverride || authUser;
    if (!fbDb || !user || !user.emailVerified) return false;
    const photoUrl = safePhotoForCloud(getAccountPhotoSrc());
    const displayName = getEffectiveDisplayName(user).slice(0, 100);
    const hash = JSON.stringify({ displayName, photoUrl });
    if (lastSyncedProfileHash === hash) return true;
    const ref = doc(fbDb, 'user_profiles', user.uid);
    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          displayName,
          photoUrl,
          updatedAt: serverTimestamp()
        });
      } else {
        await setDoc(ref, {
          uid: user.uid,
          email: user.email,
          displayName,
          photoUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
      lastSyncedProfileHash = hash;
      setLocalPhotoTs(getAccountPhotoTsKey(), Date.now());
      return true;
    } catch (err) {
      console.warn('Profile photo sync skipped:', err && err.message ? err.message : err);
      if (err && err.code === 'permission-denied') {
        showToast(t('toastPhotoSyncRetry'));
      }
      return false;
    }
  }
  async function syncStaffPhotoToCloud(staffId, photoSrc) {
    if (!fbDb || !authUser || !authUser.emailVerified) return false;
    const cleanId = sanitizeStaffId(staffId);
    const docId = getCloudDocId(authUser.uid, cleanId);
    const photoUrl = safePhotoForCloud(photoSrc);
    if (lastSyncedPhotoHash.get(docId) === photoUrl) return true;
    const ref = doc(fbDb, 'staff_photos', docId);
    try {
      if (knownPhotoDocs.has(docId)) {
        await updateDoc(ref, { photoUrl, updatedAt: serverTimestamp() });
      } else {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          knownPhotoDocs.add(docId);
          await updateDoc(ref, { photoUrl, updatedAt: serverTimestamp() });
        } else if (photoUrl) {
          await setDoc(ref, {
            ownerUid: authUser.uid,
            staffId: cleanId,
            photoUrl,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          knownPhotoDocs.add(docId);
        }
      }
      lastSyncedPhotoHash.set(docId, photoUrl);
      setLocalPhotoTs(getStaffPhotoTsKey(cleanId), Date.now());
      return true;
    } catch (err) {
      console.warn('Staff photo sync skipped:', err && err.message ? err.message : err);
      if (err && err.code === 'permission-denied') {
        showToast(t('toastPhotoSyncRetry'));
      }
      return false;
    }
  }
  async function loadOwnCloudPhotos(user) {
    if (!fbDb || !user || !user.emailVerified) return;
    try {
      const profSnap = await getDoc(doc(fbDb, 'user_profiles', user.uid));
      if (profSnap.exists()) {
        const p = profSnap.data();
        const cloudMs = p.updatedAt && typeof p.updatedAt.toMillis === 'function' ? p.updatedAt.toMillis() : 0;
        const localPhotoTs = getLocalPhotoTs(getAccountPhotoTsKey());
        const curLocal = uiStoreGet(getAccountPhotoKey(), '');
        const cloudPhoto = typeof p.photoUrl === 'string' ? p.photoUrl : '';
        const cloudWins = !curLocal || (cloudMs > 0 && (localPhotoTs === 0 || cloudMs > localPhotoTs + 1000));

        if (isValidRequiredName(p.displayName) && (!uiStoreGet(getAccountNameKey(), '') || (cloudMs > 0 && cloudMs > localPhotoTs + 1000))) {
          uiStoreSet(getAccountNameKey(), p.displayName.trim());
        }
        if (cloudWins) {
          if (cloudPhoto === '') {
            if (user.photoURL) {
              uiStoreSet(getAccountPhotoKey(), '__removed__');
            } else {
              uiStoreRemove(getAccountPhotoKey());
            }
          } else if (cloudPhoto.startsWith('data:image/')) {
            uiStoreSet(getAccountPhotoKey(), cloudPhoto);
          } else if (/^https:\/\/[^\s]{1,500}$/.test(cloudPhoto)) {
            if (user.photoURL && cloudPhoto === user.photoURL) {
              uiStoreRemove(getAccountPhotoKey());
            } else {
              uiStoreSet(getAccountPhotoKey(), cloudPhoto);
            }
          }
          if (cloudMs > 0) setLocalPhotoTs(getAccountPhotoTsKey(), cloudMs);
          const syncedDisp = getEffectiveDisplayName(user).slice(0, 100);
          lastSyncedProfileHash = JSON.stringify({
            displayName: syncedDisp,
            photoUrl: safePhotoForCloud(getAccountPhotoSrc())
          });
        }
      }
    } catch (err) {
      console.warn('Own profile load skipped:', err && err.message ? err.message : err);
    }
    try {
      const q = query(collection(fbDb, 'staff_photos'), where('ownerUid', '==', user.uid), limit(50));
      const snap = await getDocs(q);
      snap.forEach(docSnap => {
        const d = docSnap.data();
        knownPhotoDocs.add(docSnap.id);
        const cloudPhoto = typeof d.photoUrl === 'string' ? d.photoUrl : '';
        const cloudMs = d.updatedAt && typeof d.updatedAt.toMillis === 'function' ? d.updatedAt.toMillis() : 0;
        if (d.staffId) {
          const cur = uiStoreGet(getStaffPhotoKey(d.staffId), '');
          const localTs = getLocalPhotoTs(getStaffPhotoTsKey(d.staffId));
          const cloudWins = !cur || (cloudMs > 0 && (localTs === 0 || cloudMs > localTs + 1000));
          if (cloudWins) {
            if (cloudPhoto === '') {
              uiStoreSet(getStaffPhotoKey(d.staffId), '__removed__');
            } else if (cloudPhoto.startsWith('data:image/') || /^https:\/\/[^\s]{1,500}$/.test(cloudPhoto)) {
              uiStoreSet(getStaffPhotoKey(d.staffId), cloudPhoto);
            }
            if (cloudMs > 0) setLocalPhotoTs(getStaffPhotoTsKey(d.staffId), cloudMs);
            lastSyncedPhotoHash.set(docSnap.id, safePhotoForCloud(cloudPhoto));
          }
        } else {
          lastSyncedPhotoHash.set(docSnap.id, safePhotoForCloud(cloudPhoto));
        }
      });
    } catch (err) {
      console.warn('Own staff photos load skipped:', err && err.message ? err.message : err);
    }
  }
  async function hydrateAdminRemotePhotos(sheets, forceRetry) {
    if (!fbDb || !isCurrentUserAdmin() || !Array.isArray(sheets) || !sheets.length) return;
    const now = Date.now();
    let updated = false;
    let permError = false;
    const canFetch = key => forceRetry || ((adminPhotoRetryAfter.get(key) || 0) <= now);
    const missingUids = Array.from(new Set(
      sheets.map(s => s.ownerUid).filter(uid => uid && !adminProfileCache.has(uid) && canFetch(`u:${uid}`))
    ));
    const missingDocs = Array.from(new Set(
      sheets.filter(s => s.docId && !adminStaffPhotoCache.has(s.docId) && canFetch(`p:${s.docId}`)).map(s => s.docId)
    ));
    if (!missingUids.length && !missingDocs.length) return;
    await Promise.all([
      ...missingUids.slice(0, 30).map(async uid => {
        const key = `u:${uid}`;
        try {
          adminPhotoRetryAfter.set(key, now + 15000);
          const snap = await getDoc(doc(fbDb, 'user_profiles', uid));
          if (snap.exists()) {
            const d = snap.data();
            const entry = { photoUrl: d.photoUrl || '', displayName: d.displayName || '' };
            adminProfileCache.set(uid, entry);
            adminPhotoRetryAfter.delete(key);
            if (entry.photoUrl || entry.displayName) updated = true;
          } else {
            adminProfileCache.set(uid, { photoUrl: '', displayName: '' });
            adminPhotoRetryAfter.delete(key);
          }
        } catch (err) {
          if (err && err.code === 'permission-denied') permError = true;
          console.warn('Remote profile photo fetch failed:', uid, err && err.message ? err.message : err);
        }
      }),
      ...missingDocs.slice(0, 30).map(async docId => {
        const key = `p:${docId}`;
        try {
          adminPhotoRetryAfter.set(key, now + 15000);
          const snap = await getDoc(doc(fbDb, 'staff_photos', docId));
          if (snap.exists()) {
            const d = snap.data();
            adminStaffPhotoCache.set(docId, d.photoUrl || '');
            adminPhotoRetryAfter.delete(key);
            if (d.photoUrl) updated = true;
          } else {
            adminStaffPhotoCache.set(docId, '');
            adminPhotoRetryAfter.delete(key);
          }
        } catch (err) {
          if (err && err.code === 'permission-denied') permError = true;
          console.warn('Remote staff photo fetch failed:', docId, err && err.message ? err.message : err);
        }
      })
    ]);
    if (permError && !adminPhotoPermWarned) {
      adminPhotoPermWarned = true;
      console.warn('Firestore rules prevented loading remote staff photos.');
      showToast(t('toastPhotosLoadRetry'));
    }
    if (updated && state.viewMode === 'overview') {
      render();
    }
  }
  function openPhotoViewer(src, title, sub) {
    const titleEl = document.getElementById('photoViewerTitle');
    const bodyEl = document.getElementById('photoViewerBody');
    const subEl = document.getElementById('photoViewerSub');
    if (!bodyEl) return;
    if (titleEl) titleEl.textContent = title || t('photoTitle');
    if (subEl) subEl.textContent = sub || '';
    if (src) {
      bodyEl.innerHTML = `<img src="${escapeHTML(src)}" alt="" class="photo-viewer-img" referrerpolicy="no-referrer" />`;
    } else {
      bodyEl.innerHTML = `<div class="photo-viewer-initials">${escapeHTML(getInitials(title || '?'))}</div>`;
    }
    haptic(6);
    openSheet('photoViewerBackdrop');
  }
  function renderAvatarMarkup(src, initials) {
    const safeInit = escapeHTML(initials || '?');
    if (src) {
      return `<img src="${escapeHTML(src)}" alt="" referrerpolicy="no-referrer" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline';" /><span style="display:none;">${safeInit}</span>`;
    }
    return `<span>${safeInit}</span>`;
  }

  function syncAuthUI() {
    const headerBtn = document.getElementById('authHeaderBtn');
    const headerLabel = document.getElementById('authHeaderLabel');
    const headerAvatar = document.getElementById('authHeaderAvatar');
    const toolsEmail = document.getElementById('toolsAccountEmail');
    const toolsSignIn = document.getElementById('toolsSignInBtn');
    const toolsSyncNow = document.getElementById('toolsSyncNowBtn');
    const toolsSignOut = document.getElementById('toolsSignOutBtn');
    const activeStaff = getActiveStaff();
    const displayName = getEffectiveDisplayName() || authUser?.email || 'Guest';
    const initials = getInitials(displayName);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

    if (headerBtn && headerLabel) {
      headerBtn.classList.remove('is-signed-in', 'is-admin', 'is-syncing', 'is-failed', 'is-offline');
      if (headerAvatar) {
        headerAvatar.innerHTML = renderAvatarMarkup(getAccountPhotoSrc(), initials);
      }
      if (offline) {
        headerBtn.classList.add('is-offline');
        headerLabel.textContent = t('syncOffline');
      } else if (uiSyncState === 'syncing') {
        headerBtn.classList.add('is-syncing');
        headerLabel.textContent = t('syncing');
      } else if (uiSyncState === 'failed') {
        headerBtn.classList.add('is-failed');
        headerLabel.textContent = t('syncFailed');
      } else if (authUser && authUser.emailVerified) {
        if (isCurrentUserAdmin()) {
          headerBtn.classList.add('is-admin');
          headerLabel.textContent = t('ownerBadge');
        } else {
          headerBtn.classList.add('is-signed-in');
          headerLabel.textContent = t('synced');
        }
      } else {
        headerBtn.classList.add('is-offline');
        headerLabel.textContent = t('signInBtn');
      }
    }

    if (toolsEmail && toolsSignIn && toolsSyncNow && toolsSignOut) {
      if (authUser && authUser.emailVerified) {
        toolsEmail.textContent = isCurrentUserAdmin()
          ? t('toolsOwnerAccess', { email: authUser.email })
          : t('toolsPersonalSync', { email: authUser.email });
        toolsSignIn.style.display = 'none';
        toolsSyncNow.style.display = '';
        toolsSignOut.style.display = '';
      } else {
        toolsEmail.textContent = `${t('notSignedInLocal')} · ${t('localOnlySignIn')}`;
        toolsSignIn.style.display = '';
        toolsSyncNow.style.display = 'none';
        toolsSignOut.style.display = 'none';
      }
    }
    syncGSheetLinkUI();
    if (typeof syncProfileSheetUI === 'function') syncProfileSheetUI();
  }

  let lastKnownDateKey = '';

  function triggerOnlineResync() {
    if (!isAuthenticatedUser()) {
      uiSyncState = 'idle';
      syncAuthUI();
      return;
    }
    if (!cloudSyncReady) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      uiSyncState = 'offline';
      syncAuthUI();
      return;
    }
    uiSyncState = 'syncing';
    syncAuthUI();
    syncAllLocalStaffToCloud(false, { pullPhotos: true }).catch(() => {
      uiSyncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'failed';
      syncAuthUI();
    });
    if (isAddaActive()) {
      scheduleAddaTodaySync();
    }
    if (state.viewMode === 'adda' && isAddaActive()) {
      subscribeAddaToday();
      render();
    } else if (isAddaActive()) {
      checkSwapBadgeOnce(true);
    }
  }

  function checkDayRollover() {
    if (typeof getTodayKeyAndCycle !== 'function') return;
    const currentKey = getTodayKeyAndCycle().key;
    if (!lastKnownDateKey) {
      lastKnownDateKey = currentKey;
      return;
    }
    if (currentKey === lastKnownDateKey) return;
    const activeEl = document.activeElement;
    const activeTag = activeEl && activeEl.tagName ? activeEl.tagName.toUpperCase() : '';
    const isInputFocused = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT' || !!(activeEl && activeEl.isContentEditable);
    if (openSheetStack.length > 0 || selectMode || isInputFocused) return;
    lastKnownDateKey = currentKey;
    if (state.viewMode === 'adda' && isAddaActive()) {
      subscribeAddaToday();
    }
    render();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      triggerOnlineResync();
    });
    window.addEventListener('offline', () => {
      clearTimeout(syncTimer);
      syncTimer = null;
      clearTimeout(addaState.syncTimer);
      addaState.syncTimer = null;
      uiSyncState = 'offline';
      syncAuthUI();
      if (state.viewMode === 'adda') render();
    });
    window.addEventListener('focus', () => {
      checkDayRollover();
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          triggerOnlineResync();
          checkDayRollover();
        }
      });
    }
    window.addEventListener('beforeunload', e => {
      if (hasPendingCloudChanges && isAuthenticatedUser() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  async function testConnection() {
    if (!fbDb) return;
    try {
      await getDocFromServer(doc(fbDb, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    }
  }

  async function signInWithGoogle() {
    if (!fbAuth || !fbGoogleProvider) {
      showToast(t('toastCloudInit'));
      return null;
    }
    try {
      const result = await signInWithPopup(fbAuth, fbGoogleProvider);
      fbGoogleProvider.setCustomParameters({});
      haptic(12);
      return result;
    } catch (err) {
      const code = err && err.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        showToast(t('toastPopupBlocked'));
      } else if (code === 'auth/unauthorized-domain') {
        console.warn('Sign-in domain not authorized in Firebase Authentication:', location.hostname);
        showToast(t('toastDomainBlocked'));
      } else if (code === 'auth/network-request-failed' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        showToast(t('toastNoInternetRetry'));
      } else {
        showToast(t('toastSignInFailed'));
      }
      return null;
    }
  }

  async function requestSheetsAccessToken() {
    if (!fbAuth || !fbSheetsProvider) {
      showToast(t('toastSheetsInit'));
      return null;
    }
    try {
      const params = {};
      if (sheetsRequireConsent) params.prompt = 'consent';
      if (authUser && authUser.email) params.login_hint = authUser.email;
      fbSheetsProvider.setCustomParameters(params);
      const result = await signInWithPopup(fbAuth, fbSheetsProvider);
      sheetsRequireConsent = false;
      fbSheetsProvider.setCustomParameters({});
      const credential = GoogleAuthProvider.credentialFromResult(result);
      cachedAccessToken = credential?.accessToken || null;
      haptic(12);
      return cachedAccessToken;
    } catch (err) {
      const code = err && err.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        showToast(t('toastPopupBlocked'));
      } else if (code === 'auth/unauthorized-domain') {
        console.warn('Sheets auth domain not authorized in Firebase Authentication:', location.hostname);
        showToast(t('toastDomainBlocked'));
      } else if (code === 'auth/network-request-failed' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        showToast(t('toastNoInternetRetry'));
      } else {
        console.warn('Google Sheets OAuth denied:', code || err);
        showToast(t('toastSheetsAccessDenied'));
      }
      return null;
    }
  }

  async function logOutGoogle() {
    if (!fbAuth) return;
    try {
      authEpoch += 1;
      photoLoadSeq += 1;
      cloudSyncReady = false;
      hasPendingCloudChanges = false;
      cloudSyncInFlight = false;
      cloudSyncDirtyDuringFlight = false;
      ['confirmSheetBackdrop', 'daySheetBackdrop', 'profileModal', 'toolsSheetBackdrop', 'profileSheetBackdrop', 'photoActionBackdrop', 'photoCropBackdrop', 'goalSheetBackdrop', 'photoViewerBackdrop', 'pollModalBackdrop', 'swapRequestBackdrop', 'swapPermissionBackdrop'].forEach(closeSheet);
      clearTimeout(syncTimer);
      syncTimer = null;
      cachedAccessToken = null;
      inspectedRemoteStaff = null;
      isDbAdmin = false;
      uiSyncState = 'idle';
      uiLastSyncAt = 0;
      unsubscribeAdminOverview();
      resetAddaState();
      await signOut(fbAuth);
      showToast(t('toastSignedOut'));
    } catch {
      showToast(t('toastSignOutFailed'));
    }
  }

  async function syncSingleStaffToCloud(staff) {
    if (!fbDb || !authUser || !authUser.emailVerified) return;
    const staffId = sanitizeStaffId(staff.id);
    if (staff.id !== staffId) {
      staff.id = staffId;
      if (state.activeStaffId && !state.staff.some(s => s.id === state.activeStaffId)) {
        state.activeStaffId = staffId;
      }
      safePersistState();
    }
    const docId = getCloudDocId(authUser.uid, staffId);
    const core = buildCloudPayloadCore(staff);
    const hash = JSON.stringify(core);
    if (lastSyncedHash.get(docId) === hash) return;

    const docPath = `staff_sheets/${docId}`;
    const docRef = doc(fbDb, 'staff_sheets', docId);
    if (knownCloudDocs.has(docId)) {
      try {
        await updateDoc(docRef, {
          name: core.name,
          dutyRate: core.dutyRate,
          otRate: core.otRate,
          records: core.records,
          updatedAt: serverTimestamp()
        });
        lastSyncedHash.set(docId, hash);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, docPath);
      }
    } else {
      try {
        await setDoc(docRef, {
          ownerUid: authUser.uid,
          ownerEmail: authUser.email,
          staffId,
          name: core.name,
          dutyRate: core.dutyRate,
          otRate: core.otRate,
          records: core.records,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        knownCloudDocs.add(docId);
        lastSyncedHash.set(docId, hash);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, docPath);
      }
    }
  }

  async function syncAllLocalStaffToCloud(showNotice, opts) {
    if (!fbDb || !authUser || !authUser.emailVerified) return;
    if (isClientOffline()) {
      uiSyncState = 'offline';
      syncAuthUI();
      return;
    }
    if (cloudSyncInFlight) {
      cloudSyncDirtyDuringFlight = true;
      return;
    }
    const epoch = authEpoch;
    const targetUser = authUser;
    const pullPhotos = !!(opts && opts.pullPhotos);
    cloudSyncInFlight = true;
    cloudSyncDirtyDuringFlight = false;
    uiSyncState = 'syncing';
    syncAuthUI();
    try {
      if (pullPhotos) await loadOwnCloudPhotos(targetUser);
      if (epoch !== authEpoch) return;
      await syncUserProfileToCloud(targetUser);
      if (epoch !== authEpoch) return;
      for (const staff of state.staff.slice()) {
        if (epoch !== authEpoch) return;
        await syncSingleStaffToCloud(staff);
        const p = getStaffPhotoSrc(staff);
        if (p && epoch === authEpoch) await syncStaffPhotoToCloud(staff.id, p);
      }
      if (epoch !== authEpoch) return;
      if (cloudSyncDirtyDuringFlight) {
        hasPendingCloudChanges = true;
        scheduleCloudSync();
      } else {
        uiSyncState = 'synced';
        hasPendingCloudChanges = false;
        uiLastSyncAt = Date.now();
        syncAuthUI();
        render();
        if (showNotice) showToast(t('toastCloudSyncComplete'));
      }
    } catch (err) {
      if (epoch !== authEpoch) return;
      uiSyncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'failed';
      syncAuthUI();
      throw err;
    } finally {
      if (epoch === authEpoch) {
        cloudSyncInFlight = false;
      }
    }
  }

  function scheduleCloudSync() {
    if (!fbDb || !authUser || !authUser.emailVerified || !cloudSyncReady) return;
    clearTimeout(syncTimer);
    syncTimer = null;
    if (isClientOffline()) {
      uiSyncState = 'offline';
      syncAuthUI();
      return;
    }
    syncTimer = setTimeout(() => {
      syncTimer = null;
      syncAllLocalStaffToCloud(false).catch(() => {});
    }, 1500);
  }

  function getPendingDeletes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(UI_PENDING_DELETES_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.map(sanitizeStaffId).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  function setPendingDeletes(ids) {
    try {
      const unique = Array.from(new Set((Array.isArray(ids) ? ids : []).map(sanitizeStaffId).filter(Boolean)));
      if (unique.length) localStorage.setItem(UI_PENDING_DELETES_KEY, JSON.stringify(unique));
      else localStorage.removeItem(UI_PENDING_DELETES_KEY);
    } catch {}
  }
  function addPendingDeletes(ids) {
    const cur = getPendingDeletes();
    setPendingDeletes(cur.concat(ids || []));
  }
  function removePendingDeletes(ids) {
    const drop = new Set((ids || []).map(sanitizeStaffId));
    setPendingDeletes(getPendingDeletes().filter(id => !drop.has(id)));
  }

  async function deleteCloudSheet(staffId) {
    if (!fbDb || !authUser || !authUser.emailVerified) return;
    const docId = getCloudDocId(authUser.uid, staffId);
    const docPath = `staff_sheets/${docId}`;
    if (knownCloudDocs.has(docId)) {
      try {
        await deleteDoc(doc(fbDb, 'staff_sheets', docId));
        knownCloudDocs.delete(docId);
        lastSyncedHash.delete(docId);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, docPath);
      }
    }
    if (knownPhotoDocs.has(docId)) {
      try {
        await deleteDoc(doc(fbDb, 'staff_photos', docId));
        knownPhotoDocs.delete(docId);
        lastSyncedPhotoHash.delete(docId);
      } catch {}
    }
  }

  function mergeRecordsSafe(localRecs, cloudRecs, preferCloud) {
    const out = {};
    const l = localRecs && typeof localRecs === 'object' ? localRecs : {};
    const c = cloudRecs && typeof cloudRecs === 'object' ? cloudRecs : {};
    const keys = new Set([...Object.keys(l), ...Object.keys(c)]);
    keys.forEach(k => {
      const lv = l[k];
      const cv = c[k];
      if (lv && !cv) out[k] = lv;
      else if (!lv && cv) out[k] = cv;
      else if (lv && cv) out[k] = preferCloud ? cv : lv;
    });
    return sanitizeRecordsForCloud(out);
  }

  async function loadOwnCloudSheets(user) {
    if (!fbDb || !user || !user.emailVerified) return;
    const epoch = authEpoch;
    const path = 'staff_sheets';
    try {
      const q = query(
        collection(fbDb, path),
        where('ownerUid', '==', user.uid),
        limit(50)
      );
      const snap = await getDocs(q);
      if (epoch !== authEpoch || !authUser || authUser.uid !== user.uid) return;
      const localTs = Number(localStorage.getItem(LOCAL_TS_KEY) || 0);
      let changed = false;
      snap.forEach(docSnap => {
        const d = docSnap.data();
        knownCloudDocs.add(docSnap.id);
        const core = buildCloudPayloadCore(d);
        lastSyncedHash.set(docSnap.id, JSON.stringify(core));

        const cloudUpdatedMs = d.updatedAt && typeof d.updatedAt.toMillis === 'function' ? d.updatedAt.toMillis() : 0;
        const localMatch = state.staff.find(s => sanitizeStaffId(s.id) === d.staffId);
        if (!localMatch) {
          state.staff.push({
            id: d.staffId,
            name: d.name || 'Staff',
            dutyRate: Number(d.dutyRate) || 0,
            otRate: Number(d.otRate) || 0,
            records: d.records && typeof d.records === 'object' ? d.records : {}
          });
          if (!state.activeStaffId) state.activeStaffId = d.staffId;
          changed = true;
        } else {
          const preferCloud = localTs > 0 && cloudUpdatedMs > localTs + 2000;
          const merged = mergeRecordsSafe(localMatch.records, d.records, preferCloud);
          const prevJson = JSON.stringify(sanitizeRecordsForCloud(localMatch.records));
          const nextJson = JSON.stringify(merged);
          if (prevJson !== nextJson) {
            localMatch.records = merged;
            changed = true;
          }
          if (preferCloud) {
            localMatch.name = d.name || localMatch.name;
            localMatch.dutyRate = Number(d.dutyRate) || 0;
            localMatch.otRate = Number(d.otRate) || 0;
            changed = true;
          }
        }
      });
      if (changed) {
        safePersistState();
      }
      await loadOwnCloudPhotos(user);
      if (epoch !== authEpoch || !authUser || authUser.uid !== user.uid) return;
      await syncAllLocalStaffToCloud(false);
    } catch (error) {
      if (epoch !== authEpoch) return;
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  function unsubscribeAdminOverview() {
    adminOverviewEpoch += 1;
    if (adminOverviewUnsub) {
      adminOverviewUnsub();
      adminOverviewUnsub = null;
    }
    if (adminProfilesUnsub) {
      adminProfilesUnsub();
      adminProfilesUnsub = null;
    }
    if (adminStaffPhotosUnsub) {
      adminStaffPhotosUnsub();
      adminStaffPhotosUnsub = null;
    }
    adminOverviewListening = false;
    adminOverviewLoadingMore = false;
    adminOverviewLastDoc = null;
    adminOverviewHasMore = false;
    adminRemoteSheets = [];
    adminProfileCache.clear();
    adminStaffPhotoCache.clear();
    adminPhotoRetryAfter.clear();
    adminPhotoPermWarned = false;
    adminSearchQuery = '';
  }

  function mapAdminSheetDoc(docSnap) {
    const d = docSnap.data();
    return {
      docId: docSnap.id,
      ownerUid: d.ownerUid,
      ownerEmail: d.ownerEmail || '',
      staffId: d.staffId,
      id: docSnap.id,
      name: d.name || 'Staff',
      dutyRate: Number(d.dutyRate) || 0,
      otRate: Number(d.otRate) || 0,
      records: d.records && typeof d.records === 'object' ? d.records : {},
      updatedAtMs: d.updatedAt && typeof d.updatedAt.toMillis === 'function' ? d.updatedAt.toMillis() : 0
    };
  }

  function ensureAdminOverviewListener() {
    if (!fbDb || !authReady || !isCurrentUserAdmin()) return;
    if (adminOverviewListening) return;
    const epoch = adminOverviewEpoch;
    adminOverviewListening = true;
    const path = 'staff_sheets';
    const q = query(collection(fbDb, path), orderBy('updatedAt', 'desc'), limit(ADMIN_PAGE_SIZE));
    adminOverviewUnsub = onSnapshot(
      q,
      snap => {
        if (epoch !== adminOverviewEpoch || !isCurrentUserAdmin()) return;
        const firstPage = [];
        snap.forEach(docSnap => firstPage.push(mapAdminSheetDoc(docSnap)));
        const firstIds = new Set(firstPage.map(x => x.docId));
        const olderKept = adminRemoteSheets.filter(x => !firstIds.has(x.docId) && adminOverviewLastDoc);
        adminRemoteSheets = [...firstPage, ...olderKept];
        if (snap.docs.length > 0 && !adminOverviewLastDoc) {
          adminOverviewLastDoc = snap.docs[snap.docs.length - 1];
          adminOverviewHasMore = snap.docs.length === ADMIN_PAGE_SIZE;
        } else if (!adminOverviewLastDoc) {
          adminOverviewHasMore = false;
        }
        hydrateAdminRemotePhotos(firstPage);
        if (state.viewMode === 'overview') {
          render();
        }
      },
      error => {
        if (epoch !== adminOverviewEpoch) return;
        unsubscribeAdminOverview();
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    if (!adminProfilesUnsub) {
      adminProfilesUnsub = onSnapshot(
        query(collection(fbDb, 'user_profiles'), limit(100)),
        snap => {
          if (epoch !== adminOverviewEpoch || !isCurrentUserAdmin()) return;
          let changed = false;
          snap.docChanges().forEach(ch => {
            const d = ch.doc.data() || {};
            const uid = ch.doc.id;
            if (ch.type === 'removed') {
              if (adminProfileCache.delete(uid)) changed = true;
            } else {
              const prev = adminProfileCache.get(uid);
              const next = { photoUrl: d.photoUrl || '', displayName: d.displayName || '' };
              if (!prev || prev.photoUrl !== next.photoUrl || prev.displayName !== next.displayName) {
                adminProfileCache.set(uid, next);
                adminPhotoRetryAfter.delete(`u:${uid}`);
                changed = true;
              }
            }
          });
          if (changed && (state.viewMode === 'overview' || inspectedRemoteStaff)) {
            render();
          }
        },
        err => {
          if (epoch !== adminOverviewEpoch) return;
          console.warn('Admin user_profiles live listener skipped:', err && err.message ? err.message : err);
          adminProfilesUnsub = null;
        }
      );
    }
    if (!adminStaffPhotosUnsub) {
      adminStaffPhotosUnsub = onSnapshot(
        query(collection(fbDb, 'staff_photos'), limit(100)),
        snap => {
          if (epoch !== adminOverviewEpoch || !isCurrentUserAdmin()) return;
          let changed = false;
          snap.docChanges().forEach(ch => {
            const d = ch.doc.data() || {};
            const docId = ch.doc.id;
            if (ch.type === 'removed') {
              if (adminStaffPhotoCache.delete(docId)) changed = true;
            } else {
              const nextUrl = d.photoUrl || '';
              if (adminStaffPhotoCache.get(docId) !== nextUrl) {
                adminStaffPhotoCache.set(docId, nextUrl);
                adminPhotoRetryAfter.delete(`p:${docId}`);
                changed = true;
              }
            }
          });
          if (changed && (state.viewMode === 'overview' || inspectedRemoteStaff)) {
            render();
          }
        },
        err => {
          if (epoch !== adminOverviewEpoch) return;
          console.warn('Admin staff_photos live listener skipped:', err && err.message ? err.message : err);
          adminStaffPhotosUnsub = null;
        }
      );
    }
  }

  async function loadMoreAdminOverview() {
    if (!fbDb || !isCurrentUserAdmin() || !adminOverviewLastDoc || adminOverviewLoadingMore) return;
    const epoch = adminOverviewEpoch;
    const cursor = adminOverviewLastDoc;
    adminOverviewLoadingMore = true;
    render();
    const path = 'staff_sheets';
    try {
      const q = query(
        collection(fbDb, path),
        orderBy('updatedAt', 'desc'),
        startAfter(cursor),
        limit(ADMIN_PAGE_SIZE)
      );
      const snap = await getDocs(q);
      if (epoch !== adminOverviewEpoch || !isCurrentUserAdmin()) return;
      const extra = [];
      snap.forEach(docSnap => extra.push(mapAdminSheetDoc(docSnap)));
      const existingIds = new Set(adminRemoteSheets.map(x => x.docId));
      extra.forEach(item => {
        if (!existingIds.has(item.docId)) adminRemoteSheets.push(item);
      });
      adminOverviewLastDoc = snap.docs.length ? snap.docs[snap.docs.length - 1] : adminOverviewLastDoc;
      adminOverviewHasMore = snap.docs.length === ADMIN_PAGE_SIZE;
      hydrateAdminRemotePhotos(extra);
    } catch (err) {
      if (epoch !== adminOverviewEpoch) return;
      showToast(t('toastLoadMoreFailed'));
    } finally {
      if (epoch === adminOverviewEpoch) {
        adminOverviewLoadingMore = false;
        if (state.viewMode === 'overview') render();
      }
    }
  }

  async function initFirebase() {
    try {
      const cfg = await fetch('/firebase-applet-config.json', { cache: 'no-store' }).then(r => r.json());
      fbApp = initializeApp(cfg);
      fbAuth = getAuth(fbApp);
      fbDb = cfg.firestoreDatabaseId
        ? getFirestore(fbApp, cfg.firestoreDatabaseId)
        : getFirestore(fbApp);
      fbGoogleProvider = new GoogleAuthProvider();
      fbSheetsProvider = new GoogleAuthProvider();
      SCOPES.forEach(scope => fbSheetsProvider.addScope(scope));
      testConnection();

      onAuthStateChanged(fbAuth, async user => {
        const epoch = ++authEpoch;
        authUser = user;
        authReady = true;
        cloudSyncReady = false;
        hasPendingCloudChanges = false;
        cloudSyncInFlight = false;
        cloudSyncDirtyDuringFlight = false;
        clearTimeout(syncTimer);
        syncTimer = null;
        if (!user) {
          cachedAccessToken = null;
          isDbAdmin = false;
          inspectedRemoteStaff = null;
          lastSyncedProfileHash = '';
          photoLoadSeq += 1;
          unsubscribeAdminOverview();
          resetAddaState();
        }
        knownCloudDocs.clear();
        lastSyncedHash.clear();
        knownPhotoDocs.clear();
        lastSyncedPhotoHash.clear();

        if (user && user.emailVerified) {
          const prevUid = localStorage.getItem(OWNER_UID_KEY);
          if (prevUid && prevUid !== user.uid) {
            saveRecoverySnapshot('account_switch');
            state = defaultState();
            try {
              localStorage.removeItem(STORAGE_KEY);
              localStorage.removeItem(LOCAL_TS_KEY);
              for (let i = localStorage.length - 1; i >= 0; i--) {
                const k = localStorage.key(i);
                if (k && k.startsWith('hajri_ui_photo_staff_')) {
                  localStorage.removeItem(k);
                }
              }
              localStorage.removeItem(UI_GOALS_KEY);
              localStorage.removeItem(UI_MILESTONES_KEY);
              localStorage.removeItem(UI_MISSED_DISMISS_KEY);
              localStorage.removeItem(UI_INSIGHTS_DISMISS_KEY);
              localStorage.removeItem(UI_PENDING_DELETES_KEY);
            } catch {}
            photoLoadSeq += 1;
            unsubscribeAdminOverview();
            resetAddaState();
            inspectedRemoteStaff = null;
          }
          try { localStorage.setItem(OWNER_UID_KEY, user.uid); } catch {}
          await checkOwnAdminRecord(user);
          if (epoch !== authEpoch) return;
          await loadOwnCommunityRecord(user);
          if (epoch !== authEpoch) return;
        }

        if (!isCurrentUserAdmin()) {
          inspectedRemoteStaff = null;
          unsubscribeAdminOverview();
          if (state.viewMode === 'overview') {
            state.viewMode = 'sheet';
            safePersistState();
          }
        }

        syncAuthUI();
        render();

        if (user && user.emailVerified) {
          uiSyncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'syncing';
          syncAuthUI();
          try {
            const pendingIds = getPendingDeletes();
            if (pendingIds.length && fbDb) {
              const remaining = [];
              let droppedLocal = false;
              for (const rawId of pendingIds) {
                if (epoch !== authEpoch) return;
                const sid = sanitizeStaffId(rawId);
                const docId = getCloudDocId(user.uid, sid);
                let ok = true;
                try {
                  const sheetRef = doc(fbDb, 'staff_sheets', docId);
                  const sheetSnap = await getDoc(sheetRef);
                  if (epoch !== authEpoch) return;
                  if (sheetSnap.exists()) await deleteDoc(sheetRef);
                  knownCloudDocs.delete(docId);
                  lastSyncedHash.delete(docId);
                } catch {
                  ok = false;
                }
                try {
                  const photoRef = doc(fbDb, 'staff_photos', docId);
                  const photoSnap = await getDoc(photoRef);
                  if (epoch !== authEpoch) return;
                  if (photoSnap.exists()) await deleteDoc(photoRef);
                  knownPhotoDocs.delete(docId);
                  lastSyncedPhotoHash.delete(docId);
                } catch {
                  ok = false;
                }
                if (ok) {
                  const prevLen = state.staff.length;
                  state.staff = state.staff.filter(s => sanitizeStaffId(s.id) !== sid);
                  if (state.staff.length !== prevLen) droppedLocal = true;
                } else {
                  remaining.push(sid);
                }
              }
              if (epoch !== authEpoch) return;
              setPendingDeletes(remaining);
              if (droppedLocal) {
                if (!state.staff.some(s => s.id === state.activeStaffId)) {
                  state.activeStaffId = state.staff.length ? state.staff[0].id : null;
                }
                safePersistState();
              }
            }
            await loadOwnCloudSheets(user);
            if (epoch !== authEpoch) return;
            uiSyncState = isClientOffline() ? 'offline' : 'synced';
            hasPendingCloudChanges = false;
            uiLastSyncAt = Date.now();
          } catch {
            if (epoch !== authEpoch) return;
            uiSyncState = (typeof navigator !== 'undefined' && navigator.onLine === false) ? 'offline' : 'failed';
          } finally {
            if (epoch === authEpoch) {
              cloudSyncReady = true;
            }
          }
          if (epoch !== authEpoch) return;
          if (isCurrentUserAdmin()) {
            if (state.staff.length === 0 && state.viewMode !== 'adda') {
              state.viewMode = 'overview';
            }
            if (state.viewMode === 'overview') {
              ensureAdminOverviewListener();
            }
          }
          if (state.viewMode === 'adda' && isAddaActive()) {
            subscribeAddaToday();
          } else if (isAddaActive()) {
            checkSwapBadgeOnce(true);
          }
          syncAuthUI();
          render();
        }
      });
    } catch (err) {
      console.error('Firebase initialization skipped:', err);
      authReady = true;
      render();
    }
  }

  function safePersistState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      localStorage.setItem(LOCAL_TS_KEY, String(Date.now()));
      return true;
    } catch (err) {
      if (err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014)) {
        showToast(t('toastStorageFullBackup'));
      }
      return false;
    }
  }

  function saveRecoverySnapshot(reason) {
    try {
      const payload = {
        savedAt: Date.now(),
        reason: reason || 'auto',
        state
      };
      localStorage.setItem(RECOVERY_KEY, JSON.stringify(payload));
    } catch {}
  }

  function saveState() {
    if (!isCurrentUserAdmin() && state.viewMode === 'overview') {
      state.viewMode = 'sheet';
    }
    safePersistState();
    hasPendingCloudChanges = isAuthenticatedUser();
    if (cloudSyncInFlight && hasPendingCloudChanges) {
      cloudSyncDirtyDuringFlight = true;
    }
    scheduleCloudSync();
  }

  /* UI Helpers (non-data) */
  function haptic(ms) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(ms || 10); } catch {}
    }
  }

  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  let currentUndoFn = null;
  let activeUndoCancelled = false;
  function showToast(msg, undoFn, positiveDeltaText) {
    const el = document.getElementById('toast');
    const msgEl = document.getElementById('toastMsg');
    const undoBtn = document.getElementById('toastUndoBtn');
    msgEl.textContent = '';
    msgEl.appendChild(document.createTextNode(msg));
    if (positiveDeltaText) {
      const span = document.createElement('span');
      span.className = 'toast-pos';
      span.textContent = ` · ${positiveDeltaText}`;
      msgEl.appendChild(span);
    }
    activeUndoCancelled = false;
    currentUndoFn = typeof undoFn === 'function' ? undoFn : null;
    undoBtn.style.display = currentUndoFn ? 'inline-flex' : 'none';
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.classList.remove('show');
      currentUndoFn = null;
    }, currentUndoFn ? 4000 : 2400);
  }

  document.getElementById('toastUndoBtn').addEventListener('click', () => {
    if (typeof currentUndoFn === 'function') {
      clearTimeout(showToast._t);
      const fn = currentUndoFn;
      currentUndoFn = null;
      activeUndoCancelled = true;
      document.getElementById('toast').classList.remove('show');
      haptic(12);
      fn();
    }
  });

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    const meta = document.getElementById('themeColorMeta');
    if (meta) meta.setAttribute('content', isDark ? '#121214' : '#F4F4F6');
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    const toggle = document.getElementById('themeToggle');
    if (toggle) toggle.setAttribute('aria-checked', isDark ? 'true' : 'false');
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
    if (typeof syncProfileSheetUI === 'function') syncProfileSheetUI();
  }
  let _initialTheme = 'dark';
  try { _initialTheme = localStorage.getItem(THEME_KEY) || 'dark'; } catch {}
  applyTheme(_initialTheme);

  document.getElementById('themeToggle').addEventListener('click', () => {
    const isDark = document.documentElement.classList.contains('dark');
    haptic(8);
    applyTheme(isDark ? 'light' : 'dark');
  });

  document.addEventListener('focusin', e => {
    if (e.target && e.target.matches('input[type="number"]')) {
      e.target.select();
    }
  });

  function getCycleDates(year, cycleIndex) {
    // Cycle 0 is Dec (year-1) 26 to Jan (year) 25
    const startYear = cycleIndex === 0 ? year - 1 : year;
    const startMonth = cycleIndex === 0 ? 11 : cycleIndex - 1;
    const endYear = year;
    const endMonth = cycleIndex;

    const dates = [];
    const cur = new Date(startYear, startMonth, 26);
    const end = new Date(endYear, endMonth, 25);
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    while (cur <= end) {
      const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
      dates.push({
        key,
        dayNum: cur.getDate(),
        monthShort: MONTHS[cur.getMonth()],
        dayName: DAYS[cur.getDay()],
        isToday: key === todayKey
      });
      cur.setDate(cur.getDate() + 1);
    }
    return dates;
  }

  function getEntry(staff, dateKey) {
    if (!staff.records) staff.records = {};
    return staff.records[dateKey] || { a: false, b: false, c: false, note: '' };
  }

  function setEntry(staff, dateKey, patch, skipSave) {
    if (!staff.records) staff.records = {};
    const prev = getEntry(staff, dateKey);
    const next = Object.assign({}, prev, patch);
    next.note = typeof next.note === 'string' ? next.note.trim().slice(0, 200) : '';
    if (!next.a && !next.b && !next.c && !next.note) {
      delete staff.records[dateKey];
    } else {
      staff.records[dateKey] = next;
    }
    if (!skipSave) {
      saveState();
      if (typeof getTodayKeyAndCycle === 'function' && dateKey === getTodayKeyAndCycle().key) {
        scheduleAddaTodaySync();
      }
    }
  }

  function calcRow(entry) {
    const count = (entry.a ? 1 : 0) + (entry.b ? 1 : 0) + (entry.c ? 1 : 0);
    const duty = count > 0 ? 1 : 0;
    const ot = count > 1 ? count - 1 : 0;
    return { duty, ot, totalShifts: count };
  }

  function calcCycleTotals(staff, year, cycleIndex) {
    const dates = getCycleDates(year, cycleIndex);
    let totalDuty = 0;
    let totalOt = 0;
    let activeDays = 0;
    dates.forEach(d => {
      const { duty, ot } = calcRow(getEntry(staff, d.key));
      totalDuty += duty;
      totalOt += ot;
      if (duty > 0) activeDays += 1;
    });
    const salary = totalDuty * (Number(staff.dutyRate) || 0) + totalOt * (Number(staff.otRate) || 0);
    return { totalDuty, totalOt, activeDays, salary, dates };
  }

  function formatINR(val) {
    return '₹' + Number(val || 0).toLocaleString('en-IN');
  }

  function getActiveStaff() {
    return state.staff.find(s => s.id === state.activeStaffId) || state.staff[0] || null;
  }

  /* Visual-only count-up animation for summary numbers */
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const heroPrevCache = new Map();

  function setFormattedCountValue(el, text) {
    if ((el.id === 'kpiSalary' || el.id === 'ovSalary') && typeof text === 'string' && text.startsWith('₹')) {
      el.innerHTML = `<span class="hero-currency">₹</span>${escapeHTML(text.slice(1))}`;
    } else {
      el.textContent = text;
    }
  }
  function animateCountUp(el, targetVal, formatter, prevOverride) {
    if (!el) return;
    const target = Number(targetVal) || 0;
    const prev = typeof prevOverride === 'number'
      ? prevOverride
      : (typeof el.dataset.animVal !== 'undefined' ? Number(el.dataset.animVal) : target);
    el.dataset.animVal = String(target);
    if (prefersReducedMotion || prev === target) {
      setFormattedCountValue(el, formatter ? formatter(target) : String(target));
      return;
    }
    if (el._raf) cancelAnimationFrame(el._raf);
    const start = performance.now();
    const duration = 220;
    function step(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = Math.round(prev + (target - prev) * eased);
      setFormattedCountValue(el, formatter ? formatter(cur) : String(cur));
      if (t < 1) {
        el._raf = requestAnimationFrame(step);
      } else {
        setFormattedCountValue(el, formatter ? formatter(target) : String(target));
        el._raf = null;
      }
    }
    el._raf = requestAnimationFrame(step);
  }

  /* UI-only State (Calendar/List switch, Select Mode, History Back Stack, Engagement) */
  let uiView = uiStoreGet(UI_VIEW_KEY, 'calendar') === 'list' ? 'list' : 'calendar';
  let selectMode = false;
  const selectedKeys = new Set();
  let activeCycleDates = [];
  let heroObserver = null;
  let pickerYear = state.activeYear;
  const sheetOrder = ['photoViewerBackdrop', 'photoCropBackdrop', 'photoActionBackdrop', 'goalSheetBackdrop', 'confirmSheetBackdrop', 'customShiftsBackdrop', 'daySheetBackdrop', 'cycleActionsBackdrop', 'cyclePickerBackdrop', 'profileModal', 'toolsSheetBackdrop', 'profileSheetBackdrop', 'pollModalBackdrop', 'swapRequestBackdrop', 'swapPermissionBackdrop'];
  let openSheetStack = [];
  let popstateSuppressCount = 0;
  let popstateSuppressTimer = null;

  function isFunEnabled() {
    return uiStoreGet(UI_FUN_KEY, '1') !== '0';
  }
  function getEarnedMilestones() {
    try {
      const raw = uiStoreGet(UI_MILESTONES_KEY, '{}');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  function saveEarnedMilestones(obj) {
    try {
      uiStoreSet(UI_MILESTONES_KEY, JSON.stringify(obj));
    } catch {}
  }

  function getTodayKeyAndCycle() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    let cy = y;
    let cm = m;
    if (d >= 26) {
      cm = (cm + 1) % 12;
      if (cm === 0) cy += 1;
    }
    if (!YEARS.includes(cy)) cy = state.activeYear;
    return { key, year: cy, cycle: cm };
  }

  function getCycleRangeLabel(year, cycleIndex) {
    const dates = getCycleDates(year, cycleIndex);
    if (!dates.length) return `${CYCLES[cycleIndex].label} ${year}`;
    const first = dates[0];
    const last = dates[dates.length - 1];
    return `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort} ${year}`;
  }

  const uiHistoryTokens = [];
  let pendingBackSteps = 0;
  let pendingBackQueued = false;

  function getHistoryToken(marker) {
    if (!marker) return null;
    if (marker.hajriSheet) return `sheet:${marker.hajriSheet}`;
    if (marker.hajriSelect) return 'select';
    return null;
  }

  function pushUiHistory(marker) {
    const token = getHistoryToken(marker);
    try {
      if (window.history && typeof window.history.pushState === 'function') {
        if (token) uiHistoryTokens.push(token);
        const payload = Object.assign({ hajriNav: true }, marker);
        if (pendingBackSteps > 0) {
          pendingBackSteps -= 1;
          window.history.replaceState(payload, '');
        } else {
          window.history.pushState(payload, '');
        }
      }
    } catch {}
  }

  function popUiHistoryIfMatched(predicate) {
    try {
      const st = window.history && window.history.state;
      let matched = false;
      if (uiHistoryTokens.length) {
        const top = uiHistoryTokens[uiHistoryTokens.length - 1];
        const synthetic = top.startsWith('sheet:')
          ? { hajriSheet: top.slice(6) }
          : (top === 'select' ? { hajriSelect: true } : {});
        if (predicate(synthetic)) {
          uiHistoryTokens.pop();
          matched = true;
        }
      } else if (st && st.hajriNav && predicate(st)) {
        matched = true;
      }
      if (matched) {
        pendingBackSteps += 1;
        if (!pendingBackQueued) {
          pendingBackQueued = true;
          Promise.resolve().then(() => {
            pendingBackQueued = false;
            if (pendingBackSteps > 0) {
              const steps = pendingBackSteps;
              pendingBackSteps = 0;
              popstateSuppressCount += 1;
              clearTimeout(popstateSuppressTimer);
              popstateSuppressTimer = setTimeout(() => {
                popstateSuppressCount = 0;
                popstateSuppressTimer = null;
              }, 400);
              window.history.go(-steps);
            }
          });
        }
      }
    } catch {}
  }

  /* Update Sticky Header & Bottom Nav Active State */
  function syncChrome() {
    const bottomNav = document.getElementById('bottomNav');
    const bottomNavInner = bottomNav ? bottomNav.querySelector('.bottom-nav-inner') : null;
    const overviewTab = document.getElementById('navOverviewTab');
    const actionBar = document.getElementById('stickyActionBar');
    const normalRow = document.getElementById('normalActionRow');
    const batchRow = document.getElementById('batchActionRow');
    const signedIn = isAuthenticatedUser();
    const adminMode = isCurrentUserAdmin();

    if (overviewTab) overviewTab.style.display = adminMode ? '' : 'none';
    if (bottomNavInner) bottomNavInner.classList.toggle('is-admin-nav', adminMode);

    if (!signedIn) {
      if (bottomNav) bottomNav.style.display = 'none';
      if (actionBar) actionBar.style.display = 'none';
      document.body.classList.remove('has-action-bar');
      exitSelectMode(true);
      return;
    }

    const staff = inspectedRemoteStaff || getActiveStaff();
    if (!staff && !(adminMode && state.viewMode === 'overview') && state.viewMode !== 'adda') {
      if (bottomNav) bottomNav.style.display = adminMode ? '' : 'none';
      if (actionBar) actionBar.style.display = 'none';
      document.body.classList.remove('has-action-bar');
      exitSelectMode(true);
      return;
    }

    if (bottomNav) bottomNav.style.display = '';

    const showSheetActions = !!(staff && !inspectedRemoteStaff && state.viewMode === 'sheet');
    if (actionBar) {
      actionBar.style.display = showSheetActions ? 'flex' : 'none';
    }
    document.body.classList.toggle('has-action-bar', showSheetActions);

    if (showSheetActions) {
      document.body.classList.toggle('is-select-mode', selectMode);
      if (normalRow) normalRow.style.display = selectMode ? 'none' : 'flex';
      if (batchRow) batchRow.style.display = selectMode ? 'flex' : 'none';
      const selTitle = document.getElementById('selectModeTitle');
      if (selTitle) {
        selTitle.textContent = selectedKeys.size > 0
          ? t('daysSelected', { n: selectedKeys.size, s: getLang() === 'en' && selectedKeys.size !== 1 ? 's' : '' })
          : t('selectDaysHint');
      }
      const todayInfo = getTodayKeyAndCycle();
      const todayMarked = calcRow(getEntry(staff, todayInfo.key)).duty > 0;
      const isCurrentCycleShown = state.activeYear === todayInfo.year && state.activeCycle === todayInfo.cycle;
      const markBtn = document.getElementById('markTodayBtn');
      const markLabel = document.getElementById('markTodayLabel');
      const markSub = document.getElementById('markTodaySub');
      if (markBtn && markLabel && markSub) {
        markBtn.classList.toggle('is-done-today', todayMarked && isCurrentCycleShown);
        if (todayMarked && isCurrentCycleShown) {
          markLabel.textContent = t('markedToday');
          markSub.textContent = t('markedTodaySub');
        } else {
          markLabel.textContent = t('markToday');
          markSub.textContent = t('markTodaySub');
        }
      }
    } else {
      document.body.classList.remove('is-select-mode');
      document.getElementById('stickySummaryBar')?.classList.remove('is-visible');
    }

    document.querySelectorAll('.nav-tab[data-nav]').forEach(tab => {
      const nav = tab.dataset.nav;
      tab.classList.toggle('is-active', nav === state.viewMode);
    });
    syncAddaBadgeDot();
  }

  /* Bottom Sheet Controls: Tap Outside, Swipe Down, Android Back History, Keyboard Viewport, Focus Management */
  const sheetOpenerMap = new Map();
  const sheetCleanupMap = new Map();

  function findFirstFocusableInSheet(backdrop) {
    const sheet = backdrop.querySelector('.sheet') || backdrop;
    const isUsable = el => {
      if (!el || el.disabled || el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      if (el.closest('[hidden]') || el.closest('[style*="display:none"]') || el.closest('[style*="display: none"]')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      return el.getClientRects().length > 0;
    };
    const fields = Array.from(sheet.querySelectorAll('input:not([type="hidden"]), select, textarea'));
    const firstField = fields.find(isUsable);
    if (firstField) return firstField;
    const controls = Array.from(sheet.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])'));
    const firstPrimary = controls.find(el => el.classList.contains('btn-primary') && isUsable(el));
    if (firstPrimary) return firstPrimary;
    const firstControl = controls.find(isUsable);
    return firstControl || null;
  }

  function closeSheet(backdropId, fromHistoryPop) {
    const backdrop = document.getElementById(backdropId);
    if (!backdrop || !backdrop.classList.contains('open')) {
      openSheetStack = openSheetStack.filter(id => id !== backdropId);
      return;
    }
    const cleanup = sheetCleanupMap.get(backdropId);
    if (typeof cleanup === 'function') {
      try { cleanup(); } catch {}
    }
    const sheet = backdrop.querySelector('.sheet');
    if (sheet) sheet.style.transform = '';
    backdrop.classList.remove('open');
    backdrop.inert = true;
    openSheetStack = openSheetStack.filter(id => id !== backdropId);
    if (!fromHistoryPop) {
      popUiHistoryIfMatched(st => st.hajriSheet === backdropId);
    }
    const opener = sheetOpenerMap.get(backdropId);
    sheetOpenerMap.delete(backdropId);
    if (opener && opener.isConnected && typeof opener.focus === 'function' && !opener.closest('[inert]')) {
      try { opener.focus({ preventScroll: true }); } catch { try { opener.focus(); } catch {} }
    }
  }

  function openSheet(backdropId) {
    const backdrop = document.getElementById(backdropId);
    if (!backdrop) return;
    const wasOpen = backdrop.classList.contains('open');
    if (!wasOpen) {
      const active = document.activeElement;
      sheetOpenerMap.set(backdropId, (active && active !== document.body && !backdrop.contains(active)) ? active : null);
    }
    const sheet = backdrop.querySelector('.sheet');
    if (sheet) sheet.style.transform = '';
    const scroller = backdrop.querySelector('.profile-sheet-scroll');
    if (scroller) scroller.scrollTop = 0;
    backdrop.inert = false;
    backdrop.classList.add('open');
    if (backdropId === 'toolsSheetBackdrop' && typeof syncInstallAppUI === 'function') {
      syncInstallAppUI();
    }
    if (!wasOpen) {
      openSheetStack = openSheetStack.filter(id => id !== backdropId);
      openSheetStack.push(backdropId);
      pushUiHistory({ hajriSheet: backdropId });
      requestAnimationFrame(() => {
        if (!backdrop.classList.contains('open') || backdrop.contains(document.activeElement)) return;
        const target = findFirstFocusableInSheet(backdrop);
        if (target && typeof target.focus === 'function') {
          try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch {} }
        }
      });
    }
  }

  function setupSheetBehavior(backdropId, onBeforeClose) {
    const backdrop = document.getElementById(backdropId);
    if (!backdrop) return;
    if (typeof onBeforeClose === 'function') {
      sheetCleanupMap.set(backdropId, onBeforeClose);
    }
    const sheet = backdrop.querySelector('.sheet');
    const dragZone = backdrop.querySelector('.sheet-drag-zone');

    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) {
        closeSheet(backdropId);
      }
    });

    if (dragZone && sheet) {
      let startY = 0;
      let currentDy = 0;
      let dragging = false;

      dragZone.addEventListener('pointerdown', e => {
        startY = e.clientY;
        currentDy = 0;
        dragging = true;
        sheet.style.transition = 'none';
        dragZone.setPointerCapture(e.pointerId);
      });

      dragZone.addEventListener('pointermove', e => {
        if (!dragging) return;
        const dy = Math.max(0, e.clientY - startY);
        currentDy = dy;
        sheet.style.transform = `translateY(${dy}px)`;
      });

      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        sheet.style.transition = '';
        if (currentDy > 80) {
          closeSheet(backdropId);
        } else {
          sheet.style.transform = '';
        }
      };
      dragZone.addEventListener('pointerup', endDrag);
      dragZone.addEventListener('pointercancel', endDrag);
    }
  }

  setupSheetBehavior('profileModal');
  setupSheetBehavior('daySheetBackdrop', () => {
    if (typeof flushDaySheetNote === 'function') flushDaySheetNote();
  });
  setupSheetBehavior('toolsSheetBackdrop');
  setupSheetBehavior('cyclePickerBackdrop');
  setupSheetBehavior('cycleActionsBackdrop');
  setupSheetBehavior('customShiftsBackdrop');
  setupSheetBehavior('confirmSheetBackdrop', () => {
    confirmHandler = null;
    activeConfirmRequireText = '';
  });
  setupSheetBehavior('profileSheetBackdrop');
  setupSheetBehavior('photoActionBackdrop');
  setupSheetBehavior('photoCropBackdrop', () => {
    photoLoadSeq += 1;
    if (typeof cleanupCropSource === 'function') cleanupCropSource();
  });
  setupSheetBehavior('goalSheetBackdrop');
  setupSheetBehavior('photoViewerBackdrop');
  setupSheetBehavior('pollModalBackdrop');
  setupSheetBehavior('swapRequestBackdrop');
  setupSheetBehavior('swapPermissionBackdrop', () => {
    swapState.permSwapId = null;
  });

  function getTopmostOpenSheet() {
    for (let i = openSheetStack.length - 1; i >= 0; i--) {
      const id = openSheetStack[i];
      if (document.getElementById(id)?.classList.contains('open')) return id;
    }
    return sheetOrder.find(id => document.getElementById(id)?.classList.contains('open')) || null;
  }

  window.addEventListener('popstate', () => {
    if (popstateSuppressCount > 0) {
      popstateSuppressCount -= 1;
      if (popstateSuppressCount === 0) {
        clearTimeout(popstateSuppressTimer);
        popstateSuppressTimer = null;
      }
      return;
    }
    const topSheet = getTopmostOpenSheet();
    if (topSheet) {
      const idx = uiHistoryTokens.lastIndexOf(`sheet:${topSheet}`);
      if (idx !== -1) uiHistoryTokens.splice(idx, 1);
      closeSheet(topSheet, true);
      return;
    }
    if (selectMode) {
      const idx = uiHistoryTokens.lastIndexOf('select');
      if (idx !== -1) uiHistoryTokens.splice(idx, 1);
      exitSelectMode(false, true);
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const topSheet = getTopmostOpenSheet();
      if (topSheet) {
        closeSheet(topSheet);
        return;
      }
      if (selectMode) {
        exitSelectMode(false);
      }
    }
  });

  /* Keep Sticky Save/Cancel visible above mobile virtual keyboard */
  if (window.visualViewport) {
    const adjustForKeyboard = () => {
      const vv = window.visualViewport;
      const kbHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.querySelectorAll('.sheet').forEach(sh => {
        sh.style.maxHeight = `${Math.floor(vv.height * 0.92)}px`;
      });
      const profileBackdrop = document.getElementById('profileModal');
      const dayBackdrop = document.getElementById('daySheetBackdrop');
      if (profileBackdrop) profileBackdrop.style.paddingBottom = `${kbHeight}px`;
      if (dayBackdrop) dayBackdrop.style.paddingBottom = `${kbHeight}px`;
    };
    window.visualViewport.addEventListener('resize', adjustForKeyboard);
    window.visualViewport.addEventListener('scroll', adjustForKeyboard);
  }

  /* Destructive / Mutation Confirmation Bottom Sheet */
  let confirmHandler = null;
  let activeConfirmRequireText = '';
  function openConfirmSheet({ title, message, confirmLabel, isDanger = true, requireText = '', onConfirm }) {
    document.getElementById('confirmTitle').textContent = title || t('confirmTitle');
    document.getElementById('confirmMessage').textContent = message || '';
    const proceedBtn = document.getElementById('confirmProceedBtn');
    proceedBtn.textContent = confirmLabel || t('confirm');
    proceedBtn.className = isDanger ? 'btn-danger' : 'btn-primary';
    activeConfirmRequireText = typeof requireText === 'string' ? requireText : '';
    const typeWrap = document.getElementById('confirmTypeWrap');
    const typeLabel = document.getElementById('confirmTypeLabel');
    const typeInput = document.getElementById('confirmTypeInput');
    if (typeWrap && typeLabel && typeInput) {
      typeInput.value = '';
      if (activeConfirmRequireText) {
        typeWrap.style.display = '';
        typeLabel.textContent = t('typeToConfirm', { word: activeConfirmRequireText });
        typeInput.placeholder = activeConfirmRequireText;
        proceedBtn.disabled = true;
      } else {
        typeWrap.style.display = 'none';
        typeLabel.textContent = '';
        typeInput.placeholder = '';
        proceedBtn.disabled = false;
      }
    } else {
      proceedBtn.disabled = false;
    }
    confirmHandler = onConfirm;
    openSheet('confirmSheetBackdrop');
  }

  document.getElementById('confirmTypeInput')?.addEventListener('input', e => {
    if (!activeConfirmRequireText) return;
    const proceedBtn = document.getElementById('confirmProceedBtn');
    if (proceedBtn) {
      proceedBtn.disabled = e.target.value.trim() !== activeConfirmRequireText;
    }
  });
  document.getElementById('confirmCancelBtn').addEventListener('click', () => closeSheet('confirmSheetBackdrop'));
  document.getElementById('confirmCloseX').addEventListener('click', () => closeSheet('confirmSheetBackdrop'));
  document.getElementById('confirmProceedBtn').addEventListener('click', () => {
    if (activeConfirmRequireText) {
      const typeInput = document.getElementById('confirmTypeInput');
      if (!typeInput || typeInput.value.trim() !== activeConfirmRequireText) return;
    }
    const fn = confirmHandler;
    confirmHandler = null;
    activeConfirmRequireText = '';
    closeSheet('confirmSheetBackdrop');
    if (typeof fn === 'function') fn();
  });

  /* Status badge formatter (Icon + Letter, never color alone) */
  function getStatusChipMarkup(duty, ot) {
    if (duty === 0) {
      return `<span class="day-status-chip">&mdash; ${escapeHTML(t('statusOff'))}</span>`;
    }
    if (ot > 0) {
      return `<span class="day-status-chip is-ot">&#10003; ${escapeHTML(t('statusDutyOt', { ot }))}</span>`;
    }
    return `<span class="day-status-chip is-duty">&#10003; ${escapeHTML(t('statusOneDuty'))}</span>`;
  }

  /* Mandatory Google Sign-In Gate */
  function renderAuthGate(root) {
    document.body.dataset.view = 'auth';
    setupHeroObserver();
    syncChrome();
    if (!authReady) {
      root.innerHTML = `
        <section class="onboarding view-stage" aria-label="${escapeHTML(t('ariaAuthLoading'))}">
          <div class="onboarding-illustration" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <h2>${escapeHTML(t('authChecking'))}</h2>
          <p>${escapeHTML(t('authCheckingSub'))}</p>
          <div class="form-stack" aria-hidden="true">
            <div class="skeleton-line" style="height:44px;width:100%;"></div>
            <div class="skeleton-line" style="width:70%;"></div>
          </div>
        </section>
      `;
      return;
    }

    if (authUser && !authUser.emailVerified) {
      root.innerHTML = `
        <section class="onboarding view-stage" aria-label="${escapeHTML(t('ariaAuthVerify'))}">
          <div class="onboarding-illustration" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <h2>${escapeHTML(t('authVerifyTitle'))}</h2>
          <p>${escapeHTML(t('authVerifySub'))}</p>
          <button type="button" id="authGateSignOutBtn" class="btn-danger" style="width:100%;">${escapeHTML(t('signOut'))}</button>
        </section>
      `;
      document.getElementById('authGateSignOutBtn')?.addEventListener('click', () => logOutGoogle());
      return;
    }

    root.innerHTML = `
      <section class="onboarding view-stage" aria-label="${escapeHTML(t('ariaAuthRequired'))}">
        <div class="onboarding-illustration" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
        </div>
        <h2>${escapeHTML(t('authTitle'))}</h2>
        <p>${escapeHTML(t('authSub'))}</p>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:var(--sp-3);">
          <button type="button" id="authGateSignInBtn" class="btn-primary" style="width:100%;min-height:48px;font-size:0.95rem;">
            <span class="gsi-btn-icon" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="14" height="14" style="display:block;">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
              </svg>
            </span>
            <span>${escapeHTML(t('signInGoogle'))}</span>
          </button>
          <p style="margin:0;font-size:0.8125rem;color:var(--muted);text-align:center;">
            ${escapeHTML(t('authPrivacy'))}
          </p>
        </div>
      </section>
    `;
    document.getElementById('authGateSignInBtn')?.addEventListener('click', () => {
      haptic(10);
      signInWithGoogle();
    });
  }

  /* Onboarding Empty State */
  function renderOnboarding(root) {
    document.body.dataset.view = 'onboarding';
    setupHeroObserver();
    syncChrome();
    const prefillName = getEffectiveDisplayName();
    const avatarSrc = getAccountPhotoSrc();
    const avatarInit = getInitials(prefillName || authUser?.email || '?');
    root.innerHTML = `
      <section class="onboarding view-stage">
        <div style="display:flex;flex-direction:column;align-items:center;gap:6px;margin-bottom:8px;">
          <button type="button" id="obAvatarBtn" class="profile-avatar-btn is-sm" aria-label="${escapeHTML(t('addPhotoHint'))}">
            <span class="profile-avatar-circle" id="obAvatarCircle">${renderAvatarMarkup(avatarSrc, avatarInit)}</span>
            <span class="camera-badge" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                <circle cx="12" cy="13" r="4"></circle>
              </svg>
            </span>
          </button>
          <span class="device-photo-note">${escapeHTML(t('addPhotoHint'))}</span>
        </div>
        <h2>${escapeHTML(t('onboardTitle'))}</h2>
        <p>${escapeHTML(t('onboardSub'))}</p>
        <form id="onboardForm" class="form-stack" novalidate>
          <div class="field">
            <label for="obName">${escapeHTML(t('yourName'))} <span aria-hidden="true" style="color:var(--danger);">*</span></label>
            <input id="obName" type="text" required minlength="2" maxlength="100" value="${escapeHTML(prefillName)}" placeholder="${escapeHTML(t('namePlaceholder'))}" autocomplete="name" />
            <div id="obNameError" class="field-error" role="alert"></div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="obDutyRate">${escapeHTML(t('dutyRateLabel'))}</label>
              <input id="obDutyRate" type="number" inputmode="numeric" min="0" step="1" value="690" required />
              <div id="obDutyError" class="field-error" role="alert"></div>
            </div>
            <div class="field">
              <label for="obOtRate">${escapeHTML(t('otRateLabel'))}</label>
              <input id="obOtRate" type="number" inputmode="numeric" min="0" step="1" value="690" required />
              <div id="obOtError" class="field-error" role="alert"></div>
            </div>
          </div>
          <div style="margin-top: var(--sp-2); display: flex; flex-direction: column; gap: 8px;">
            <button type="submit" class="btn-primary" style="width:100%;">${escapeHTML(t('createMySheet'))}</button>
            ${isCurrentUserAdmin()
              ? `<button type="button" id="obAdminOverviewBtn" style="width:100%;">${escapeHTML(t('openAllStaff'))}</button>`
              : ''
            }
          </div>
        </form>
      </section>
    `;
    document.getElementById('obAvatarBtn')?.addEventListener('click', () => {
      openPhotoActionSheet({ kind: 'account' });
    });
    document.getElementById('obAdminOverviewBtn')?.addEventListener('click', () => {
      if (!isCurrentUserAdmin()) return;
      state.viewMode = 'overview';
      ensureAdminOverviewListener();
      render();
    });
    document.getElementById('onboardForm').addEventListener('submit', e => {
      e.preventDefault();
      const nameInput = document.getElementById('obName');
      const dutyInput = document.getElementById('obDutyRate');
      const otInput = document.getElementById('obOtRate');
      const nameErr = document.getElementById('obNameError');
      const dutyErr = document.getElementById('obDutyError');
      const otErr = document.getElementById('obOtError');

      const name = nameInput.value.trim();
      const dutyRaw = dutyInput.value.trim();
      const otRaw = otInput.value.trim();
      const dutyRate = Number(dutyRaw) || 0;
      const otRate = Number(otRaw) || 0;

      let valid = true;
      if (!isValidRequiredName(name)) {
        nameInput.classList.add('is-invalid');
        nameErr.textContent = name.length > 100
          ? t('errNameTooLong')
          : t('nameRequiredErr');
        nameErr.classList.add('visible');
        valid = false;
      } else {
        nameInput.classList.remove('is-invalid');
        nameErr.classList.remove('visible');
      }
      const dutyNum = Number(dutyRaw);
      const otNum = Number(otRaw);
      if (dutyRaw === '' || !Number.isFinite(dutyNum) || dutyNum < 0 || dutyNum > 1000000) {
        dutyInput.classList.add('is-invalid');
        dutyErr.textContent = t('errRateRange');
        dutyErr.classList.add('visible');
        valid = false;
      } else {
        dutyInput.classList.remove('is-invalid');
        dutyErr.classList.remove('visible');
      }
      if (otRaw === '' || !Number.isFinite(otNum) || otNum < 0 || otNum > 1000000) {
        otInput.classList.add('is-invalid');
        otErr.textContent = t('errRateRange');
        otErr.classList.add('visible');
        valid = false;
      } else {
        otInput.classList.remove('is-invalid');
        otErr.classList.remove('visible');
      }
      if (!valid) return;

      const id = 's_' + Date.now();
      state.staff.push({ id, name, dutyRate, otRate, records: {} });
      state.activeStaffId = id;
      uiStoreSet(getAccountNameKey(), name);
      saveState();
      syncUserProfileToCloud();
      haptic(15);
      syncAuthUI();
      render();
      showToast(t('toastProfileCreated'));
    });
  }

  /* Add / Rename Staff Bottom Sheet */
  function clearModalValidation() {
    ['modalName', 'modalDutyRate', 'modalOtRate'].forEach(id => {
      document.getElementById(id).classList.remove('is-invalid');
    });
    ['modalNameError', 'modalDutyError', 'modalOtError'].forEach(id => {
      const el = document.getElementById(id);
      el.textContent = '';
      el.classList.remove('visible');
    });
  }

  let pendingStaffPhoto = undefined;
  function syncModalAvatarUI(name, overrideSrc) {
    const circle = document.getElementById('modalAvatarCircle');
    if (!circle) return;
    const staff = getActiveStaff();
    let src = overrideSrc;
    if (src === undefined) {
      if (pendingStaffPhoto === null) src = null;
      else if (typeof pendingStaffPhoto === 'string') src = pendingStaffPhoto;
      else src = modalMode === 'rename' && staff ? getStaffPhotoSrc(staff) : null;
    }
    circle.innerHTML = renderAvatarMarkup(src, getInitials(name || (modalMode === 'rename' && staff ? staff.name : '') || '?'));
  }

  function openModal(mode) {
    modalMode = mode;
    pendingStaffPhoto = undefined;
    clearModalValidation();
    const staff = getActiveStaff();
    document.getElementById('modalTitle').textContent = mode === 'rename' ? t('modalEditTitle') : t('modalAddTitle');
    const initName = mode === 'rename' && staff ? staff.name : '';
    document.getElementById('modalName').value = initName;
    document.getElementById('modalDutyRate').value = mode === 'rename' && staff ? staff.dutyRate : 690;
    document.getElementById('modalOtRate').value = mode === 'rename' && staff ? staff.otRate : 690;
    document.getElementById('modalDeleteZone').style.display = mode === 'rename' && staff ? 'block' : 'none';
    syncModalAvatarUI(initName, mode === 'rename' && staff ? getStaffPhotoSrc(staff) : null);
    openSheet('profileModal');
    setTimeout(() => document.getElementById('modalName').focus(), 160);
  }

  document.getElementById('modalName').addEventListener('input', e => {
    syncModalAvatarUI(e.target.value);
  });
  document.getElementById('modalAvatarBtn').addEventListener('click', () => {
    const staff = getActiveStaff();
    openPhotoActionSheet({
      kind: 'staff',
      staffId: modalMode === 'rename' && staff ? staff.id : null
    });
  });
  document.getElementById('modalCancel').addEventListener('click', () => closeSheet('profileModal'));
  document.getElementById('modalCloseX').addEventListener('click', () => closeSheet('profileModal'));

  document.getElementById('modalDeleteBtn').addEventListener('click', () => {
    const staff = getActiveStaff();
    if (!staff) return;
    closeSheet('profileModal');
    openConfirmSheet({
      title: t('confirmDeleteTitle'),
      message: t('confirmDeleteMsg', { name: staff.name }),
      confirmLabel: t('confirmDeleteBtn'),
      onConfirm: () => {
        saveRecoverySnapshot('delete_staff');
        const idx = state.staff.findIndex(s => s.id === staff.id);
        if (idx === -1) return;
        const removedStaff = JSON.parse(JSON.stringify(staff));
        const prevActiveId = state.activeStaffId;
        state.staff.splice(idx, 1);
        state.activeStaffId = state.staff.length ? state.staff[0].id : null;
        addPendingDeletes([removedStaff.id]);
        saveState();
        const pendingDeleteTimer = setTimeout(() => {
          uiStoreRemove(getStaffPhotoKey(removedStaff.id));
          uiStoreRemove(getLegacyStaffPhotoKey(removedStaff.id));
          uiStoreRemove(getStaffPhotoTsKey(removedStaff.id));
          saveStaffGoal(removedStaff.id, 0, 0);
          deleteCloudSheet(removedStaff.id)
            .then(() => removePendingDeletes([removedStaff.id]))
            .catch(() => {});
        }, 4200);
        haptic(20);
        render();
        showToast(t('toastDeletedStaff', { name: removedStaff.name }), () => {
          clearTimeout(pendingDeleteTimer);
          removePendingDeletes([removedStaff.id]);
          state.staff.splice(idx, 0, removedStaff);
          state.activeStaffId = prevActiveId || removedStaff.id;
          saveState();
          render();
        });
      }
    });
  });

  document.getElementById('modalForm').addEventListener('submit', e => {
    e.preventDefault();
    const nameEl = document.getElementById('modalName');
    const dutyEl = document.getElementById('modalDutyRate');
    const otEl = document.getElementById('modalOtRate');
    const nameErr = document.getElementById('modalNameError');
    const dutyErr = document.getElementById('modalDutyError');
    const otErr = document.getElementById('modalOtError');

    const name = nameEl.value.trim();
    const dutyRaw = dutyEl.value.trim();
    const otRaw = otEl.value.trim();
    const dutyRate = Number(dutyRaw) || 0;
    const otRate = Number(otRaw) || 0;

    let valid = true;
    if (!isValidRequiredName(name)) {
      nameEl.classList.add('is-invalid');
      nameErr.textContent = name.length > 100 ? t('errNameTooLong') : t('nameRequiredErr');
      nameErr.classList.add('visible');
      valid = false;
    } else {
      nameEl.classList.remove('is-invalid');
      nameErr.classList.remove('visible');
    }
    if (dutyRaw === '' || Number(dutyRaw) < 0 || Number(dutyRaw) > 1000000 || Number.isNaN(Number(dutyRaw))) {
      dutyEl.classList.add('is-invalid');
      dutyErr.textContent = t('errRateRange');
      dutyErr.classList.add('visible');
      valid = false;
    } else {
      dutyEl.classList.remove('is-invalid');
      dutyErr.classList.remove('visible');
    }
    if (otRaw === '' || Number(otRaw) < 0 || Number(otRaw) > 1000000 || Number.isNaN(Number(otRaw))) {
      otEl.classList.add('is-invalid');
      otErr.textContent = t('errRateRange');
      otErr.classList.add('visible');
      valid = false;
    } else {
      otEl.classList.remove('is-invalid');
      otErr.classList.remove('visible');
    }
    if (!valid) return;

    if (modalMode === 'add') {
      const id = 's_' + Date.now();
      const prevActiveId = state.activeStaffId;
      state.staff.push({ id, name, dutyRate, otRate, records: {} });
      state.activeStaffId = id;
      state.viewMode = 'sheet';
      if (typeof pendingStaffPhoto === 'string') {
        uiStoreSet(getStaffPhotoKey(id), pendingStaffPhoto);
        setLocalPhotoTs(getStaffPhotoTsKey(id), Date.now());
        syncStaffPhotoToCloud(id, pendingStaffPhoto);
      }
      pendingStaffPhoto = undefined;
      closeSheet('profileModal');
      saveState();
      haptic(12);
      render();
      showToast(t('toastAddedStaff', { name }), () => {
        uiStoreRemove(getStaffPhotoKey(id));
        state.staff = state.staff.filter(s => s.id !== id);
        state.activeStaffId = prevActiveId;
        saveState();
        render();
      });
    } else {
      const staff = getActiveStaff();
      if (staff) {
        const prev = { name: staff.name, dutyRate: staff.dutyRate, otRate: staff.otRate };
        staff.name = name;
        staff.dutyRate = dutyRate;
        staff.otRate = otRate;
        if (pendingStaffPhoto === null) {
          uiStoreSet(getStaffPhotoKey(staff.id), '__removed__');
          setLocalPhotoTs(getStaffPhotoTsKey(staff.id), Date.now());
          syncStaffPhotoToCloud(staff.id, '');
        } else if (typeof pendingStaffPhoto === 'string') {
          uiStoreSet(getStaffPhotoKey(staff.id), pendingStaffPhoto);
          setLocalPhotoTs(getStaffPhotoTsKey(staff.id), Date.now());
          syncStaffPhotoToCloud(staff.id, pendingStaffPhoto);
        }
        pendingStaffPhoto = undefined;
        closeSheet('profileModal');
        if (!uiStoreGet(getAccountNameKey(), '')) uiStoreSet(getAccountNameKey(), name);
        saveState();
        syncUserProfileToCloud();
        haptic(12);
        render();
        showToast(t('toastUpdatedProfile'), () => {
          staff.name = prev.name;
          staff.dutyRate = prev.dutyRate;
          staff.otRate = prev.otRate;
          saveState();
          render();
        });
      }
    }
  });

  /* Day Entry Bottom Sheet Logic (wraps setEntry & calcRow without modifying them) */
  let activeDayContext = null;

  function syncDaySheetNavButtons() {
    const prevBtn = document.getElementById('dsPrevDayBtn');
    const nextBtn = document.getElementById('dsNextDayBtn');
    if (!prevBtn || !nextBtn || !activeDayContext || !activeCycleDates.length) return;
    const idx = activeCycleDates.findIndex(d => d.key === activeDayContext.key);
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx === -1 || idx >= activeCycleDates.length - 1;
  }

  function syncDaySheetUI() {
    if (!activeDayContext) return;
    const staff = getActiveStaff();
    if (!staff) return;
    const en = getEntry(staff, activeDayContext.key);
    const { duty, ot, totalShifts } = calcRow(en);

    document.getElementById('dsShiftA').classList.toggle('is-active', !!en.a);
    document.getElementById('dsShiftB').classList.toggle('is-active', !!en.b);
    document.getElementById('dsShiftC').classList.toggle('is-active', !!en.c);
    document.getElementById('dsDutyVal').textContent = String(duty);
    document.getElementById('dsOtVal').textContent = String(ot);
    document.getElementById('dsNoteInput').value = en.note || '';

    document.querySelectorAll('[data-ds-preset]').forEach(btn => {
      btn.classList.toggle('is-active', Number(btn.dataset.dsPreset) === totalShifts);
    });
    syncDaySheetNavButtons();
  }

  function openDaySheet(dateObj) {
    const staff = getActiveStaff();
    if (!staff) return;
    activeDayContext = dateObj;
    document.getElementById('daySheetTitle').textContent = `${dateObj.dayNum} ${dateObj.monthShort}${dateObj.isToday ? ` · ${t('todayWord')}` : ''}`;
    document.getElementById('daySheetSub').textContent = getDayNameLoc(dateObj.dayName);
    syncDaySheetUI();
    openSheet('daySheetBackdrop');
  }

  function stepDaySheet(delta) {
    if (!activeDayContext || !activeCycleDates.length) return;
    const idx = activeCycleDates.findIndex(d => d.key === activeDayContext.key);
    const target = activeCycleDates[idx + delta];
    if (!target) return;
    flushDaySheetNote();
    haptic(8);
    openDaySheet(target);
  }

  document.getElementById('dsPrevDayBtn').addEventListener('click', () => stepDaySheet(-1));
  document.getElementById('dsNextDayBtn').addEventListener('click', () => stepDaySheet(1));

  (function setupDaySheetSwipe() {
    const sheetEl = document.getElementById('daySheet');
    if (!sheetEl) return;
    let sx = 0;
    let sy = 0;
    let tracking = false;
    sheetEl.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      if (e.target && e.target.closest('input, textarea, .sheet-drag-zone')) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });
    sheetEl.addEventListener('touchend', e => {
      if (!tracking || !e.changedTouches.length) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepDaySheet(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
  })();

  function applyDayPatchWithUndo(staff, key, patch, label) {
    const prev = Object.assign({}, getEntry(staff, key));
    const prevTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    setEntry(staff, key, patch);
    haptic(10);
    syncDaySheetUI();
    syncRowAndTotals(staff, key);
    const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    handlePostMutationFeedback(staff, prevTotals, nextTotals, label || t('toastUpdatedDay'), () => {
      setEntry(staff, key, prev);
      syncDaySheetUI();
      syncRowAndTotals(staff, key);
    });
  }

  document.querySelectorAll('[data-ds-shift]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!activeDayContext) return;
      const staff = getActiveStaff();
      if (!staff) return;
      const shift = btn.dataset.dsShift;
      const cur = getEntry(staff, activeDayContext.key);
      applyDayPatchWithUndo(staff, activeDayContext.key, { [shift]: !cur[shift] }, t('toastShiftUpdated', { shift: shift.toUpperCase() }));
    });
  });

  document.querySelectorAll('[data-ds-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!activeDayContext) return;
      const staff = getActiveStaff();
      if (!staff) return;
      const preset = Number(btn.dataset.dsPreset);
      const patch = preset === 0
        ? { a: false, b: false, c: false }
        : preset === 1
          ? { a: true, b: false, c: false }
          : preset === 2
            ? { a: true, b: true, c: false }
            : { a: true, b: true, c: true };
      applyDayPatchWithUndo(staff, activeDayContext.key, patch, t('toastShiftsUpdated'));
    });
  });

  function flushDaySheetNote() {
    if (!activeDayContext) return;
    const staff = getActiveStaff();
    const noteEl = document.getElementById('dsNoteInput');
    if (!staff || !noteEl) return;
    const nextNote = noteEl.value.trim();
    const cur = getEntry(staff, activeDayContext.key);
    if (nextNote !== (cur.note || '')) {
      applyDayPatchWithUndo(staff, activeDayContext.key, { note: nextNote }, t('toastNoteSaved'));
    }
  }

  document.getElementById('dsNoteInput').addEventListener('change', () => {
    flushDaySheetNote();
  });
  document.getElementById('dsNoteInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      flushDaySheetNote();
      closeSheet('daySheetBackdrop');
    }
  });

  document.getElementById('dsClearBtn').addEventListener('click', () => {
    if (!activeDayContext) return;
    const staff = getActiveStaff();
    if (!staff) return;
    applyDayPatchWithUndo(staff, activeDayContext.key, { a: false, b: false, c: false, note: '' }, t('toastDayCleared'));
  });

  document.getElementById('dsDoneBtn').addEventListener('click', () => {
    flushDaySheetNote();
    closeSheet('daySheetBackdrop');
  });
  document.getElementById('daySheetCloseX').addEventListener('click', () => {
    flushDaySheetNote();
    closeSheet('daySheetBackdrop');
  });

  function getCalendarBadgesMarkup(duty, ot) {
    if (duty === 0) return '';
    if (ot > 0) {
      return `<span class="cal-badge-ok" aria-hidden="true">✓</span><span class="cal-badge-ot" aria-hidden="true">+${ot}</span>`;
    }
    return `<span class="cal-badge-ok" aria-hidden="true">✓</span>`;
  }

  function syncRowAndTotals(staff, key) {
    const en = getEntry(staff, key);
    const { duty, ot } = calcRow(en);

    const cell = document.querySelector(`.cal-cell[data-key="${key}"]`);
    if (cell) {
      cell.classList.toggle('is-marked', duty > 0);
      const badges = cell.querySelector('.cal-badges');
      if (badges) badges.innerHTML = getCalendarBadgesMarkup(duty, ot);
      let dot = cell.querySelector('.cal-note-dot');
      if (en.note && !dot) {
        dot = document.createElement('span');
        dot.className = 'cal-note-dot';
        dot.setAttribute('aria-hidden', 'true');
        cell.appendChild(dot);
      } else if (!en.note && dot) {
        dot.remove();
      }
      const dObj = activeCycleDates.find(d => d.key === key);
      if (dObj) {
        const statusText = duty === 0 ? 'Off' : (ot > 0 ? `Duty + ${ot} OT` : '1 Duty');
        cell.setAttribute('aria-label', `${dObj.dayNum} ${dObj.monthShort}, ${dObj.dayName}, ${statusText}`);
      }
      cell.classList.remove('is-pop');
      void cell.offsetWidth;
      cell.classList.add('is-pop');
    }

    const card = document.querySelector(`.day-card[data-key="${key}"]`);
    if (card) {
      card.classList.toggle('is-marked', duty > 0);
      card.querySelectorAll('.shift-toggle-btn').forEach(btn => {
        const s = btn.dataset.shift;
        const on = !!en[s];
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.querySelector('.shift-mark-icon').textContent = on ? '✓' : '';
      });
      const chipWrap = card.querySelector('.day-status-wrap');
      if (chipWrap) chipWrap.innerHTML = getStatusChipMarkup(duty, ot);
      const noteBtn = card.querySelector('.day-note-trigger');
      if (noteBtn) {
        noteBtn.classList.toggle('has-note', !!en.note);
        noteBtn.querySelector('.day-note-text').textContent = en.note ? en.note : 'Add note...';
      }
    }

    const tr = document.querySelector(`tr[data-key="${key}"]`);
    if (tr) {
      tr.classList.toggle('is-marked', duty > 0);
      tr.querySelector('.duty-cell').textContent = duty;
      tr.querySelector('.ot-cell').textContent = ot;
      tr.querySelectorAll('input.shift-cb').forEach(cb => {
        cb.checked = !!en[cb.dataset.shift];
      });
      const noteInp = tr.querySelector('input.note-input');
      if (noteInp && noteInp !== document.activeElement) noteInp.value = en.note || '';
    }

    updateLiveTotals(staff);
    syncChrome();
  }

  /* Exports: CSV & Google Sheets Backup */
  function buildExportDataset() {
    const cycleLabel = `${CYCLES[state.activeCycle].label} ${state.activeYear}`;
    if (isCurrentUserAdmin() && state.viewMode === 'overview' && !inspectedRemoteStaff) {
      const combined = buildAdminOverviewList();
      const rows = [['Staff Name', 'Account', 'Duty Rate', 'OT Rate', 'Active Days', 'Total Duty', 'Total OT', 'Estimated Salary']];
      let grandDuty = 0;
      let grandOt = 0;
      let grandSalary = 0;
      combined.forEach(item => {
        const t = calcCycleTotals(item.staff, state.activeYear, state.activeCycle);
        grandDuty += t.totalDuty;
        grandOt += t.totalOt;
        grandSalary += t.salary;
        rows.push([
          item.staff.name,
          item.ownerLabel,
          String(Number(item.staff.dutyRate) || 0),
          String(Number(item.staff.otRate) || 0),
          String(t.activeDays),
          String(t.totalDuty),
          String(t.totalOt),
          String(t.salary)
        ]);
      });
      rows.push(['Grand Total', '', '', '', '', String(grandDuty), String(grandOt), String(grandSalary)]);
      return {
        tabTitle: sanitizeSheetTabTitle(`Overview - ${cycleLabel}`),
        fileBase: `All_Staff_Overview_${CYCLES[state.activeCycle].label}_${state.activeYear}`,
        rows
      };
    }

    const staff = inspectedRemoteStaff || getActiveStaff();
    if (!staff) return null;
    const { dates, totalDuty, totalOt, salary } = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const rows = [['Date', 'Day', 'A', 'B', 'C', 'Duty', 'OT', 'Note']];
    dates.forEach(d => {
      const en = getEntry(staff, d.key);
      const { duty, ot } = calcRow(en);
      rows.push([
        `${d.dayNum} ${d.monthShort}`,
        d.dayName,
        en.a ? '1' : '0',
        en.b ? '1' : '0',
        en.c ? '1' : '0',
        String(duty),
        String(ot),
        en.note || ''
      ]);
    });
    rows.push(['Total', '', '', '', '', String(totalDuty), String(totalOt), String(salary)]);
    return {
      tabTitle: sanitizeSheetTabTitle(`${staff.name} - ${cycleLabel}`),
      fileBase: `${staff.name.replace(/\s+/g, '_')}_${CYCLES[state.activeCycle].label}_${state.activeYear}`,
      rows
    };
  }

  function sanitizeSheetTabTitle(title) {
    return String(title || 'Attendance')
      .replace(/[\[\]\:\*\?\/\\]/g, '-')
      .trim()
      .slice(0, 90) || 'Attendance';
  }

  function csvEscape(cell) {
    const s = String(cell ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function exportCSV() {
    const data = buildExportDataset();
    if (!data) {
      showToast(t('toastNoSheetExport'));
      return;
    }
    const csv = '\uFEFF' + data.rows.map(r => r.map(v => csvEscape(sheetTextCell(v))).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.fileBase}.csv`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t('toastExportedCsv'));
  }

  function sheetTextCell(val) {
    const s = String(val ?? '');
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
      return "'" + s;
    }
    return s;
  }

  async function ensureSheetsAccessToken() {
    if (cachedAccessToken) return cachedAccessToken;
    const token = await requestSheetsAccessToken();
    if (!token) {
      throw new Error('PERMISSION_CANCELLED');
    }
    return token;
  }

  function throwIfAuthError(res) {
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new Error('AUTH_EXPIRED');
    }
    if (res.status === 403) {
      cachedAccessToken = null;
      throw new Error('PERMISSION_DENIED');
    }
  }

  async function writeDatasetToGoogleSheet(dataset) {
    const accessToken = await ensureSheetsAccessToken();
    let spreadsheetId = getSavedGSheetId();

    if (spreadsheetId) {
      const metaRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (metaRes.status === 401) {
        throwIfAuthError(metaRes);
      }
      if (metaRes.status === 403 || metaRes.status === 404) {
        spreadsheetId = null;
      } else if (!metaRes.ok) {
        throw new Error('Failed to read Google Sheet metadata');
      } else {
        const meta = await metaRes.json();
        const existingSheets = Array.isArray(meta.sheets) ? meta.sheets : [];
        const hasTab = existingSheets.some(s => s.properties && s.properties.title === dataset.tabTitle);
        if (!hasTab) {
          const addRes = await fetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                requests: [{ addSheet: { properties: { title: dataset.tabTitle } } }]
              })
            }
          );
          throwIfAuthError(addRes);
          if (!addRes.ok) throw new Error('Failed to add sheet tab');
        }
      }
    }

    if (!spreadsheetId) {
      const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          properties: { title: '26th-25th Attendance Backup' },
          sheets: [{ properties: { title: dataset.tabTitle } }]
        })
      });
      throwIfAuthError(createRes);
      if (!createRes.ok) throw new Error('Failed to create Google Sheet');
      const created = await createRes.json();
      spreadsheetId = created.spreadsheetId;
      setSavedGSheetId(spreadsheetId);
    }

    const clearRange = encodeURIComponent(`'${dataset.tabTitle.replace(/'/g, "''")}'!A1:Z500`);
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${clearRange}:clear`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );
    throwIfAuthError(clearRes);

    const safeRows = dataset.rows.map(row => row.map(sheetTextCell));
    const writeRange = encodeURIComponent(`'${dataset.tabTitle.replace(/'/g, "''")}'!A1`);
    const putRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${writeRange}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ values: safeRows })
      }
    );
    throwIfAuthError(putRes);
    if (!putRes.ok) throw new Error('Failed to write Google Sheet values');
    return spreadsheetId;
  }

  function backupToGoogleSheets() {
    const dataset = buildExportDataset();
    if (!dataset) {
      showToast(t('toastNoSheetBackup'));
      return;
    }
    const existingId = getSavedGSheetId();
    openConfirmSheet({
      title: t('confirmGSheetTitle'),
      message: existingId
        ? t('confirmGSheetUpdateMsg', { tab: dataset.tabTitle, rows: dataset.rows.length })
        : t('confirmGSheetNewMsg', { tab: dataset.tabTitle, rows: dataset.rows.length }),
      confirmLabel: t('confirmGSheetBtn'),
      isDanger: false,
      onConfirm: async () => {
        showToast(t('toastSheetsSaving'));
        try {
          await writeDatasetToGoogleSheet(dataset);
          haptic(15);
          syncGSheetLinkUI();
          showToast(t('toastSheetsSaved'));
        } catch (err) {
          const code = err && err.message;
          if (code === 'AUTH_EXPIRED') {
            showToast(t('toastSheetsSessionExpired'));
          } else if (code === 'PERMISSION_DENIED') {
            sheetsRequireConsent = true;
            if (fbSheetsProvider) {
              fbSheetsProvider.setCustomParameters({ prompt: 'consent' });
            }
            showToast(t('toastSheetsAllowPerm'));
          } else if (code === 'PERMISSION_CANCELLED') {
            showToast(t('toastSheetsCancelled'));
          } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
            showToast(t('toastSheetsNoInternet'));
          } else {
            showToast(t('toastSheetsFailed'));
          }
        }
      }
    });
  }

  /* Jump to Current Cycle action */
  function jumpToCurrentCycle(silent) {
    const now = new Date();
    const d = now.getDate();
    let y = now.getFullYear();
    let m = now.getMonth();
    if (d >= 26) {
      m = (m + 1) % 12;
      if (m === 0) y += 1;
    }
    if (YEARS.includes(y)) state.activeYear = y;
    state.activeCycle = m;
    if (!inspectedRemoteStaff) state.viewMode = 'sheet';
    saveState();
    haptic(10);
    render();
    if (!silent) showToast(t('toastJumpedCurrent'));
  }

  /* Step Cycle prev/next across year boundary */
  function stepCycle(delta, isReadOnlyRemote) {
    let nextCycle = state.activeCycle + delta;
    let nextYear = state.activeYear;
    if (nextCycle < 0) {
      if (!YEARS.includes(nextYear - 1)) return;
      nextYear -= 1;
      nextCycle = 11;
    } else if (nextCycle > 11) {
      if (!YEARS.includes(nextYear + 1)) return;
      nextYear += 1;
      nextCycle = 0;
    }
    state.activeYear = nextYear;
    state.activeCycle = nextCycle;
    exitSelectMode(true);
    if (!isReadOnlyRemote) saveState();
    haptic(8);
    render();
  }

  /* Pick Cycle Bottom Sheet */
  function renderCyclePickerGrid() {
    const grid = document.getElementById('cyclePickerGrid');
    const yearLbl = document.getElementById('cpYearLabel');
    const prevBtn = document.getElementById('cpPrevYearBtn');
    const nextBtn = document.getElementById('cpNextYearBtn');
    if (!grid || !yearLbl) return;

    yearLbl.textContent = String(pickerYear);
    if (prevBtn) prevBtn.disabled = !YEARS.includes(pickerYear - 1);
    if (nextBtn) nextBtn.disabled = !YEARS.includes(pickerYear + 1);

    const todayInfo = getTodayKeyAndCycle();
    const isOv = isCurrentUserAdmin() && state.viewMode === 'overview' && !inspectedRemoteStaff;
    const staff = inspectedRemoteStaff || getActiveStaff();
    const ovList = isOv ? buildAdminOverviewList() : null;

    grid.innerHTML = CYCLES.map(c => {
      let salary = 0;
      if (isOv && ovList) {
        salary = ovList.reduce((sum, item) => sum + calcCycleTotals(item.staff, pickerYear, c.index).salary, 0);
      } else if (staff) {
        salary = calcCycleTotals(staff, pickerYear, c.index).salary;
      }
      const isCur = pickerYear === todayInfo.year && c.index === todayInfo.cycle;
      const isSel = pickerYear === state.activeYear && c.index === state.activeCycle;
      const cls = ['cycle-picker-cell', isCur ? 'is-current' : '', isSel ? 'is-selected' : ''].filter(Boolean).join(' ');
      return `
        <button type="button" class="${cls}" data-pick-cycle="${c.index}">
          <span class="cp-label">${c.label}</span>
          <span class="cp-salary">${formatINR(salary)}</span>
        </button>
      `;
    }).join('');

    grid.querySelectorAll('[data-pick-cycle]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeYear = pickerYear;
        state.activeCycle = Number(btn.dataset.pickCycle);
        exitSelectMode(true);
        closeSheet('cyclePickerBackdrop');
        if (!inspectedRemoteStaff) saveState();
        haptic(10);
        render();
      });
    });
  }

  function openCyclePickerSheet() {
    pickerYear = state.activeYear;
    renderCyclePickerGrid();
    openSheet('cyclePickerBackdrop');
  }

  document.getElementById('cyclePickerCloseX').addEventListener('click', () => closeSheet('cyclePickerBackdrop'));
  document.getElementById('cpPrevYearBtn').addEventListener('click', () => {
    if (YEARS.includes(pickerYear - 1)) {
      pickerYear -= 1;
      haptic(6);
      renderCyclePickerGrid();
    }
  });
  document.getElementById('cpNextYearBtn').addEventListener('click', () => {
    if (YEARS.includes(pickerYear + 1)) {
      pickerYear += 1;
      haptic(6);
      renderCyclePickerGrid();
    }
  });
  document.getElementById('cpTodayBtn').addEventListener('click', () => {
    closeSheet('cyclePickerBackdrop');
    if (state.viewMode === 'overview') {
      const t = getTodayKeyAndCycle();
      state.activeYear = t.year;
      state.activeCycle = t.cycle;
      saveState();
      haptic(10);
      render();
      showToast(t('toastJumpedCurrent'));
    } else {
      jumpToCurrentCycle();
    }
  });

  /* Select Mode & Batch Actions */
  function enterSelectMode(initialKeys) {
    if (selectMode) return;
    selectMode = true;
    selectedKeys.clear();
    if (Array.isArray(initialKeys)) {
      initialKeys.forEach(k => selectedKeys.add(k));
    }
    pushUiHistory({ hajriSelect: true });
    haptic(12);
    render();
  }

  function exitSelectMode(skipRender, fromHistoryPop) {
    if (!selectMode) return;
    selectMode = false;
    selectedKeys.clear();
    if (!fromHistoryPop) {
      popUiHistoryIfMatched(st => !!st.hajriSelect);
    }
    if (!skipRender) {
      render();
    } else {
      syncChrome();
    }
  }

  function toggleDaySelection(key, forceVal) {
    if (!selectMode || !key) return;
    const next = typeof forceVal === 'boolean' ? forceVal : !selectedKeys.has(key);
    if (next) {
      selectedKeys.add(key);
    } else {
      selectedKeys.delete(key);
    }
    syncSelectionUI();
  }

  function syncSelectionUI() {
    document.querySelectorAll('.cal-cell[data-key]').forEach(cell => {
      const on = selectedKeys.has(cell.dataset.key);
      cell.classList.toggle('is-selected', on);
      let check = cell.querySelector('.cal-sel-check');
      if (on && !check) {
        check = document.createElement('span');
        check.className = 'cal-sel-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';
        cell.appendChild(check);
      } else if (!on && check) {
        check.remove();
      }
    });
    document.querySelectorAll('.day-card[data-key]').forEach(card => {
      card.classList.toggle('is-selected', selectedKeys.has(card.dataset.key));
    });
    syncChrome();
  }

  function applyBatchPatch(patch) {
    const staff = getActiveStaff();
    if (!staff || selectedKeys.size === 0) {
      showToast(t('toastSelectOneDay'));
      return;
    }
    const keys = Array.from(selectedKeys);
    const prevTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const prevMap = {};
    keys.forEach(k => { prevMap[k] = Object.assign({}, getEntry(staff, k)); });
    const todayKey = getTodayKeyAndCycle().key;
    const touchesToday = keys.includes(todayKey);
    keys.forEach(k => setEntry(staff, k, patch, true));
    saveState();
    if (touchesToday) scheduleAddaTodaySync();
    const count = keys.length;
    haptic(15);
    exitSelectMode(true);
    render();
    const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const label = nextTotals.salary > prevTotals.salary
      ? t('toastDaysMarked', { n: count, s: getLang() === 'en' && count !== 1 ? 's' : '' })
      : t('toastDaysUpdated', { n: count, s: getLang() === 'en' && count !== 1 ? 's' : '' });
    handlePostMutationFeedback(staff, prevTotals, nextTotals, label, () => {
      keys.forEach(k => setEntry(staff, k, prevMap[k], true));
      saveState();
      if (touchesToday) scheduleAddaTodaySync();
      render();
    });
  }

  document.getElementById('exitSelectModeBtn').addEventListener('click', () => {
    haptic(8);
    exitSelectMode(false);
  });
  document.getElementById('enterSelectModeBtn').addEventListener('click', () => {
    enterSelectMode([]);
  });
  document.querySelectorAll('[data-batch-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const preset = Number(btn.dataset.batchPreset);
      const patch = preset === 0
        ? { a: false, b: false, c: false }
        : preset === 1
          ? { a: true, b: false, c: false }
          : preset === 2
            ? { a: true, b: true, c: false }
            : { a: true, b: true, c: true };
      applyBatchPatch(patch);
    });
  });

  const customBatchState = { a: true, b: false, c: false };
  function syncCustomShiftsModal() {
    document.getElementById('csShiftA').classList.toggle('is-active', !!customBatchState.a);
    document.getElementById('csShiftB').classList.toggle('is-active', !!customBatchState.b);
    document.getElementById('csShiftC').classList.toggle('is-active', !!customBatchState.c);
    const n = selectedKeys.size;
    document.getElementById('csApplyBtn').textContent = t('applyToDays', { n, s: getLang() === 'en' && n !== 1 ? 's' : '' });
  }
  document.getElementById('batchCustomBtn').addEventListener('click', () => {
    if (selectedKeys.size === 0) {
      showToast(t('toastSelectOneDay'));
      return;
    }
    customBatchState.a = true;
    customBatchState.b = false;
    customBatchState.c = false;
    syncCustomShiftsModal();
    openSheet('customShiftsBackdrop');
  });
  document.querySelectorAll('[data-cs-shift]').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.csShift;
      customBatchState[s] = !customBatchState[s];
      haptic(6);
      syncCustomShiftsModal();
    });
  });
  document.getElementById('customShiftsCloseX').addEventListener('click', () => closeSheet('customShiftsBackdrop'));
  document.getElementById('csCancelBtn').addEventListener('click', () => closeSheet('customShiftsBackdrop'));
  document.getElementById('csApplyBtn').addEventListener('click', () => {
    closeSheet('customShiftsBackdrop');
    applyBatchPatch({ a: customBatchState.a, b: customBatchState.b, c: customBatchState.c });
  });

  document.getElementById('markTodayBtn').addEventListener('click', () => {
    const staff = getActiveStaff();
    if (!staff) return;
    const todayInfo = getTodayKeyAndCycle();
    const inCurrent = state.activeYear === todayInfo.year && state.activeCycle === todayInfo.cycle;
    const prev = Object.assign({}, getEntry(staff, todayInfo.key));
    const alreadyMarked = calcRow(prev).duty > 0;

    if (!inCurrent) {
      state.activeYear = todayInfo.year;
      state.activeCycle = todayInfo.cycle;
      state.viewMode = 'sheet';
      saveState();
    }

    if (alreadyMarked) {
      if (!inCurrent) render();
      const dObj = activeCycleDates.find(d => d.key === todayInfo.key) || getCycleDates(todayInfo.year, todayInfo.cycle).find(d => d.key === todayInfo.key);
      if (dObj) {
        haptic(8);
        openDaySheet(dObj);
      }
      return;
    }

    const prevTotals = calcCycleTotals(staff, todayInfo.year, todayInfo.cycle);
    setEntry(staff, todayInfo.key, { a: true, b: false, c: false });
    haptic(14);
    if (!inCurrent) {
      render();
    } else {
      syncRowAndTotals(staff, todayInfo.key);
    }
    const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    handlePostMutationFeedback(staff, prevTotals, nextTotals, t('toastMarkedTodayOneDuty'), () => {
      setEntry(staff, todayInfo.key, prev);
      if (document.querySelector(`.cal-cell[data-key="${todayInfo.key}"]`)) {
        syncRowAndTotals(staff, todayInfo.key);
      } else {
        render();
      }
    });
  });

  /* Cycle Actions Sheet Wiring */
  document.getElementById('cycleActionsCloseX').addEventListener('click', () => closeSheet('cycleActionsBackdrop'));
  document.getElementById('markShiftABtn').addEventListener('click', () => {
    const staff = getActiveStaff();
    if (!staff) return;
    closeSheet('cycleActionsBackdrop');
    const prevTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const dates = getCycleDates(state.activeYear, state.activeCycle);
    const prevMap = {};
    dates.forEach(d => { prevMap[d.key] = Object.assign({}, getEntry(staff, d.key)); });
    const todayKeyA = getTodayKeyAndCycle().key;
    const touchesTodayA = dates.some(d => d.key === todayKeyA);
    dates.forEach(d => setEntry(staff, d.key, { a: true }, true));
    saveState();
    if (touchesTodayA) scheduleAddaTodaySync();
    haptic(15);
    render();
    const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    handlePostMutationFeedback(staff, prevTotals, nextTotals, t('toastMarkedStdCycle'), () => {
      dates.forEach(d => setEntry(staff, d.key, prevMap[d.key], true));
      saveState();
      if (touchesTodayA) scheduleAddaTodaySync();
      render();
    });
  });
  document.getElementById('copyPrevBtn').addEventListener('click', () => {
    const staff = getActiveStaff();
    if (!staff) return;
    closeSheet('cycleActionsBackdrop');
    const prevTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const dates = getCycleDates(state.activeYear, state.activeCycle);
    const todayKeyP = getTodayKeyAndCycle().key;
    const touchesTodayP = dates.some(d => d.key === todayKeyP);
    const prevCycle = state.activeCycle === 0 ? 11 : state.activeCycle - 1;
    const prevYear = state.activeCycle === 0 ? state.activeYear - 1 : state.activeYear;
    const prevDates = getCycleDates(prevYear, prevCycle);
    const prevMap = {};
    dates.forEach(d => { prevMap[d.key] = Object.assign({}, getEntry(staff, d.key)); });
    dates.forEach((d, idx) => {
      if (prevDates[idx]) {
        const pe = getEntry(staff, prevDates[idx].key);
        setEntry(staff, d.key, { a: pe.a, b: pe.b, c: pe.c }, true);
      }
    });
    saveState();
    if (touchesTodayP) scheduleAddaTodaySync();
    haptic(15);
    render();
    const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    handlePostMutationFeedback(staff, prevTotals, nextTotals, t('toastCopiedPrevCycle'), () => {
      dates.forEach(d => setEntry(staff, d.key, prevMap[d.key], true));
      saveState();
      if (touchesTodayP) scheduleAddaTodaySync();
      render();
    });
  });
  document.getElementById('shareCycleSummaryBtn').addEventListener('click', () => {
    shareCycleSummary();
  });
  document.getElementById('clearCycleBtn').addEventListener('click', () => {
    const staff = getActiveStaff();
    if (!staff) return;
    closeSheet('cycleActionsBackdrop');
    const dates = getCycleDates(state.activeYear, state.activeCycle);
    const todayKeyC = getTodayKeyAndCycle().key;
    const touchesTodayC = dates.some(d => d.key === todayKeyC);
    openConfirmSheet({
      title: t('confirmClearCycleTitle'),
      message: t('confirmClearCycleMsg', { name: staff.name, cycle: CYCLES[state.activeCycle].label, year: state.activeYear }),
      confirmLabel: t('confirmClearCycleBtn'),
      onConfirm: () => {
        saveRecoverySnapshot('clear_cycle');
        const prevMap = {};
        dates.forEach(d => { prevMap[d.key] = Object.assign({}, getEntry(staff, d.key)); });
        dates.forEach(d => setEntry(staff, d.key, { a: false, b: false, c: false }, true));
        saveState();
        if (touchesTodayC) scheduleAddaTodaySync();
        haptic(15);
        render();
        showToast(t('toastClearedCycle'), () => {
          dates.forEach(d => setEntry(staff, d.key, prevMap[d.key], true));
          saveState();
          if (touchesTodayC) scheduleAddaTodaySync();
          render();
        });
      }
    });
  });

  /* Reset with Confirmation Sheet + Recovery Snapshot + Undo */
  function confirmResetAll() {
    openConfirmSheet({
      title: t('confirmResetTitle'),
      message: t('confirmResetMsg'),
      confirmLabel: t('confirmResetBtn'),
      requireText: 'RESET',
      onConfirm: () => {
        saveRecoverySnapshot('reset_all');
        const prevSnapshot = JSON.stringify(state);
        const oldStaffIds = state.staff.map(s => s.id);
        state = defaultState();
        addPendingDeletes(oldStaffIds);
        safePersistState();
        const pendingDeleteTimer = setTimeout(() => {
          oldStaffIds.forEach(sid => {
            uiStoreRemove(getStaffPhotoKey(sid));
            uiStoreRemove(getLegacyStaffPhotoKey(sid));
            uiStoreRemove(getStaffPhotoTsKey(sid));
            saveStaffGoal(sid, 0, 0);
            deleteCloudSheet(sid)
              .then(() => removePendingDeletes([sid]))
              .catch(() => {});
          });
        }, 4200);
        haptic(20);
        render();
        showToast(t('toastAllReset'), () => {
          clearTimeout(pendingDeleteTimer);
          removePendingDeletes(oldStaffIds);
          state = JSON.parse(prevSnapshot);
          saveState();
          render();
        });
      }
    });
  }

  /* Profile Sheet, Reminder .ics & Local Photo Cropper */
  function syncProfileSheetUI() {
    const avatarEl = document.getElementById('profileAvatarCircle');
    const nameEl = document.getElementById('profileSheetName');
    const ownerBadge = document.getElementById('profileOwnerBadge');
    const emailEl = document.getElementById('profileSheetEmail');
    const signInWrap = document.getElementById('profileSignInWrap');
    const signOutBtn = document.getElementById('profileSignOutBtn');
    const syncSub = document.getElementById('profileSyncSub');
    const retryBtn = document.getElementById('profileSyncRetryBtn');
    const reminderInp = document.getElementById('profileReminderTime');
    const funToggle = document.getElementById('profileFunToggle');
    const themeSub = document.getElementById('profileThemeSub');

    const activeStaff = getActiveStaff();
    const signedIn = !!(authUser && authUser.emailVerified);
    const displayName = getEffectiveDisplayName() || 'Guest';
    const initials = getInitials(displayName);
    if (avatarEl) avatarEl.innerHTML = renderAvatarMarkup(getAccountPhotoSrc(), initials);
    if (nameEl) nameEl.textContent = displayName === 'Guest' ? t('guestName') : displayName;
    const editNameBtn = document.getElementById('profileEditNameBtn');
    if (editNameBtn) editNameBtn.style.display = signedIn ? 'inline-flex' : 'none';
    if (ownerBadge) {
      ownerBadge.style.display = isCurrentUserAdmin() ? 'inline-flex' : 'none';
      ownerBadge.textContent = t('ownerBadge');
    }
    if (emailEl) {
      emailEl.textContent = signedIn ? (authUser.email || '') : t('notSignedInLocal');
    }
    if (signInWrap) signInWrap.style.display = signedIn ? 'none' : 'block';
    if (signOutBtn) signOutBtn.style.display = signedIn ? '' : 'none';

    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (syncSub && retryBtn) {
      retryBtn.style.display = 'none';
      if (offline || uiSyncState === 'offline') {
        syncSub.textContent = t('syncOffline');
      } else if (uiSyncState === 'syncing') {
        syncSub.textContent = t('syncing');
      } else if (uiSyncState === 'failed') {
        syncSub.textContent = t('syncFailed');
        retryBtn.style.display = '';
      } else if (signedIn) {
        const tm = formatShortTime(uiLastSyncAt);
        syncSub.textContent = tm ? `${t('synced')} · ${tm}` : t('synced');
      } else {
        syncSub.textContent = t('localOnlySignIn');
      }
    }
    if (reminderInp) {
      reminderInp.value = uiStoreGet(UI_REMINDER_TIME_KEY, '20:00') || '20:00';
    }
    if (funToggle) {
      const on = isFunEnabled();
      funToggle.classList.toggle('is-on', on);
      funToggle.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    const addaOptRow = document.getElementById('profileAddaOptInRow');
    const addaOptToggle = document.getElementById('profileAddaOptInToggle');
    if (addaOptRow) {
      addaOptRow.style.display = signedIn ? 'flex' : 'none';
    }
    if (addaOptToggle) {
      const on = isAddaActive();
      addaOptToggle.classList.toggle('is-on', on);
      addaOptToggle.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    if (themeSub) {
      themeSub.textContent = document.documentElement.classList.contains('dark') ? t('themeDark') : t('themeLight');
    }
    applyLanguageUI();
  }

  function downloadDailyReminderIcs(timeStr) {
    const match = /^(\d{2}):(\d{2})$/.exec(String(timeStr || '20:00'));
    const hh = match ? Number(match[1]) : 20;
    const mm = match ? Number(match[2]) : 0;
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
    if (start <= now) start.setDate(start.getDate() + 1);
    const pad = n => String(n).padStart(2, '0');
    const dtStart = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}T${pad(hh)}${pad(mm)}00`;
    const dtStamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    const uid = `hajri-daily-reminder-${Date.now()}@hajriregister.local`;
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hajri Register//Daily Attendance Reminder//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      'DURATION:PT5M',
      'RRULE:FREQ=DAILY',
      `SUMMARY:${t('icsSummary')}`,
      `DESCRIPTION:${t('icsDesc')}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${t('icsSummary')}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hajri-daily-reminder.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    haptic(12);
    showToast(t('toastReminderSaved'));
  }

  document.getElementById('profileSheetCloseX').addEventListener('click', () => closeSheet('profileSheetBackdrop'));
  document.getElementById('profileSignInBtn').addEventListener('click', () => {
    closeSheet('profileSheetBackdrop');
    signInWithGoogle();
  });
  document.getElementById('profileSyncRetryBtn').addEventListener('click', () => {
    haptic(8);
    syncAllLocalStaffToCloud(true, { pullPhotos: true }).catch(() => showToast(t('toastSyncFailed')));
  });
  document.getElementById('profileReminderTime').addEventListener('change', e => {
    const val = /^\d{2}:\d{2}$/.test(e.target.value) ? e.target.value : '20:00';
    uiStoreSet(UI_REMINDER_TIME_KEY, val);
  });
  document.getElementById('profileReminderIcsBtn').addEventListener('click', () => {
    const inp = document.getElementById('profileReminderTime');
    const val = inp && /^\d{2}:\d{2}$/.test(inp.value) ? inp.value : '20:00';
    uiStoreSet(UI_REMINDER_TIME_KEY, val);
    downloadDailyReminderIcs(val);
  });
  document.getElementById('profileFunToggle').addEventListener('click', () => {
    const next = isFunEnabled() ? '0' : '1';
    uiStoreSet(UI_FUN_KEY, next);
    if (next === '1') {
      uiStoreRemove(UI_INSIGHTS_DISMISS_KEY);
    }
    haptic(8);
    syncProfileSheetUI();
    render();
    showToast(next === '1' ? t('toastFunOn') : t('toastFunOff'));
  });
  document.getElementById('profileAddaOptInToggle')?.addEventListener('click', () => {
    haptic(8);
    if (isAddaActive()) {
      updateCommunityOptIn(false);
    } else {
      joinCommunityOneTap();
    }
  });
  document.querySelectorAll('#profileLangGrid [data-lang-choice]').forEach(btn => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.langChoice;
      if (code && code !== getLang()) setLang(code);
    });
  });
  document.getElementById('profileThemeBtn').addEventListener('click', () => {
    const isDark = document.documentElement.classList.contains('dark');
    haptic(8);
    applyTheme(isDark ? 'light' : 'dark');
  });
  document.getElementById('profileBackupBtn').addEventListener('click', () => {
    haptic(8);
    closeSheet('profileSheetBackdrop');
    syncAuthUI();
    openSheet('toolsSheetBackdrop');
  });
  document.getElementById('profileSignOutBtn').addEventListener('click', () => {
    closeSheet('profileSheetBackdrop');
    logOutGoogle();
  });
  document.getElementById('profileAvatarBtn').addEventListener('click', () => {
    openPhotoActionSheet({ kind: 'account' });
  });
  document.getElementById('profileEditNameBtn')?.addEventListener('click', () => {
    const editor = document.getElementById('profileNameEditor');
    const inp = document.getElementById('profileNameInput');
    const errEl = document.getElementById('profileNameError');
    if (!editor || !inp) return;
    const opening = !editor.classList.contains('is-open');
    editor.classList.toggle('is-open', opening);
    if (errEl) { errEl.textContent = ''; errEl.classList.remove('visible'); }
    inp.classList.remove('is-invalid');
    if (opening) {
      inp.value = getEffectiveDisplayName();
      inp.focus();
    }
  });
  document.getElementById('profileNameSaveBtn')?.addEventListener('click', () => {
    const editor = document.getElementById('profileNameEditor');
    const inp = document.getElementById('profileNameInput');
    const errEl = document.getElementById('profileNameError');
    if (!inp) return;
    const val = inp.value.trim();
    if (!isValidRequiredName(val)) {
      inp.classList.add('is-invalid');
      if (errEl) {
        errEl.textContent = val.length > 100 ? t('errNameTooLong') : t('nameRequiredErr');
        errEl.classList.add('visible');
      }
      return;
    }
    inp.classList.remove('is-invalid');
    if (errEl) { errEl.textContent = ''; errEl.classList.remove('visible'); }
    uiStoreSet(getAccountNameKey(), val);
    if (editor) editor.classList.remove('is-open');
    syncUserProfileToCloud();
    syncCommunityIdentity();
    haptic(10);
    syncAuthUI();
    render();
    showToast(t('nameSavedToast'));
  });

  /* Device-only Photo Action Sheet & Circular Cropper */
  let photoTarget = { kind: 'account' };
  const cropState = {
    img: null,
    w: 0,
    h: 0,
    baseScale: 1,
    zoom: 1,
    offX: 0,
    offY: 0,
    cleanup: null
  };

  function openPhotoActionSheet(target) {
    photoTarget = target || { kind: 'account' };
    const useGoogleBtn = document.getElementById('photoUseGoogleBtn');
    const removeBtn = document.getElementById('photoRemoveBtn');
    let hasCurrentPhoto = false;
    let showGoogleBtn = false;

    if (photoTarget.kind === 'account') {
      hasCurrentPhoto = !!getAccountPhotoSrc();
      const stored = uiStoreGet(getAccountPhotoKey(), '');
      showGoogleBtn = !!(authUser && authUser.photoURL && (stored === '__removed__' || (stored && stored.startsWith('data:image/'))));
    } else {
      if (pendingStaffPhoto === null) {
        hasCurrentPhoto = false;
      } else if (typeof pendingStaffPhoto === 'string') {
        hasCurrentPhoto = true;
      } else if (photoTarget.staffId) {
        hasCurrentPhoto = !!getStaffPhotoSrc({ id: photoTarget.staffId });
      }
    }
    if (useGoogleBtn) useGoogleBtn.style.display = showGoogleBtn ? '' : 'none';
    if (removeBtn) removeBtn.style.display = hasCurrentPhoto ? '' : 'none';
    haptic(6);
    openSheet('photoActionBackdrop');
  }

  function clampCropOffsets() {
    const size = 240;
    const s = cropState.baseScale * cropState.zoom;
    const maxX = Math.max(0, (cropState.w * s - size) / 2);
    const maxY = Math.max(0, (cropState.h * s - size) / 2);
    cropState.offX = Math.max(-maxX, Math.min(maxX, cropState.offX));
    cropState.offY = Math.max(-maxY, Math.min(maxY, cropState.offY));
  }

  function drawCropPreview() {
    const canvas = document.getElementById('cropPreviewCanvas');
    if (!canvas || !cropState.img) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    clampCropOffsets();
    ctx.clearRect(0, 0, size, size);
    const s = cropState.baseScale * cropState.zoom;
    const dw = cropState.w * s;
    const dh = cropState.h * s;
    const dx = (size - dw) / 2 + cropState.offX;
    const dy = (size - dh) / 2 + cropState.offY;
    ctx.drawImage(cropState.img, dx, dy, dw, dh);
  }

  function cleanupCropSource() {
    if (typeof cropState.cleanup === 'function') {
      try { cropState.cleanup(); } catch {}
    }
    cropState.cleanup = null;
    cropState.img = null;
  }

  function openPhotoCropper(img, w, h, cleanup) {
    cleanupCropSource();
    cropState.img = img;
    cropState.w = w;
    cropState.h = h;
    cropState.baseScale = Math.max(240 / Math.max(1, w), 240 / Math.max(1, h));
    cropState.zoom = 1;
    cropState.offX = 0;
    cropState.offY = 0;
    cropState.cleanup = cleanup || null;
    const slider = document.getElementById('cropZoomSlider');
    if (slider) slider.value = '1';
    drawCropPreview();
    openSheet('photoCropBackdrop');
  }

  async function handlePhotoFileChosen(file) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast(t('toastImageTooLarge'));
      return;
    }
    if (file.type && !file.type.startsWith('image/')) {
      showToast(t('toastChooseImage'));
      return;
    }
    const seq = ++photoLoadSeq;
    closeSheet('photoActionBackdrop');
    try {
      if (typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        if (seq !== photoLoadSeq) {
          if (typeof bmp.close === 'function') bmp.close();
          return;
        }
        openPhotoCropper(bmp, bmp.width, bmp.height, () => {
          if (typeof bmp.close === 'function') bmp.close();
        });
        return;
      }
    } catch {}
    if (seq !== photoLoadSeq) return;

    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (seq !== photoLoadSeq) {
        URL.revokeObjectURL(objUrl);
        return;
      }
      openPhotoCropper(img, img.naturalWidth || img.width, img.naturalHeight || img.height, () => {
        URL.revokeObjectURL(objUrl);
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      if (seq !== photoLoadSeq) return;
      showToast(t('toastImageReadFailed'));
    };
    img.src = objUrl;
  }

  document.getElementById('photoActionCloseX').addEventListener('click', () => closeSheet('photoActionBackdrop'));
  document.getElementById('photoTakeBtn').addEventListener('click', () => {
    const inp = document.getElementById('photoCameraInput');
    if (inp) { inp.value = ''; inp.click(); }
  });
  document.getElementById('photoGalleryBtn').addEventListener('click', () => {
    const inp = document.getElementById('photoGalleryInput');
    if (inp) { inp.value = ''; inp.click(); }
  });
  ['photoCameraInput', 'photoGalleryInput'].forEach(id => {
    document.getElementById(id).addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) handlePhotoFileChosen(f);
    });
  });
  document.getElementById('photoUseGoogleBtn').addEventListener('click', async () => {
    uiStoreRemove(getAccountPhotoKey());
    setLocalPhotoTs(getAccountPhotoTsKey(), Date.now());
    closeSheet('photoActionBackdrop');
    syncAuthUI();
    render();
    const synced = await syncUserProfileToCloud();
    syncCommunityIdentity();
    showToast(synced ? t('toastGooglePhotoSynced') : t('toastGooglePhotoLocal'));
  });
  document.getElementById('photoRemoveBtn').addEventListener('click', async () => {
    if (photoTarget.kind === 'account') {
      if (authUser && authUser.photoURL) {
        uiStoreSet(getAccountPhotoKey(), '__removed__');
      } else {
        uiStoreRemove(getAccountPhotoKey());
      }
      setLocalPhotoTs(getAccountPhotoTsKey(), Date.now());
      closeSheet('photoActionBackdrop');
      syncAuthUI();
      render();
      const synced = await syncUserProfileToCloud();
      syncCommunityIdentity();
      showToast(synced ? t('toastPhotoRemovedSynced') : t('toastPhotoRemovedLocal'));
    } else {
      pendingStaffPhoto = null;
      syncModalAvatarUI(document.getElementById('modalName').value, null);
      closeSheet('photoActionBackdrop');
      showToast(t('toastPhotoRemovedSave'));
    }
  });

  document.getElementById('cropZoomSlider').addEventListener('input', e => {
    cropState.zoom = Math.max(1, Math.min(3.5, Number(e.target.value) || 1));
    drawCropPreview();
  });

  (function setupCropGestures() {
    const frame = document.getElementById('cropFrame');
    if (!frame) return;
    const pointers = new Map();
    let lastCenter = null;
    let lastPinchDist = 0;

    frame.addEventListener('pointerdown', e => {
      if (!cropState.img) return;
      frame.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        lastCenter = { x: e.clientX, y: e.clientY };
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        lastCenter = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      }
    });
    frame.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId) || !cropState.img) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1 && lastCenter) {
        cropState.offX += e.clientX - lastCenter.x;
        cropState.offY += e.clientY - lastCenter.y;
        lastCenter = { x: e.clientX, y: e.clientY };
        drawCropPreview();
      } else if (pointers.size >= 2) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const center = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (lastPinchDist > 0) {
          cropState.zoom = Math.max(1, Math.min(3.5, cropState.zoom * (dist / lastPinchDist)));
          const slider = document.getElementById('cropZoomSlider');
          if (slider) slider.value = String(cropState.zoom.toFixed(2));
        }
        if (lastCenter) {
          cropState.offX += center.x - lastCenter.x;
          cropState.offY += center.y - lastCenter.y;
        }
        lastPinchDist = dist;
        lastCenter = center;
        drawCropPreview();
      }
    });
    const releasePointer = e => {
      pointers.delete(e.pointerId);
      if (pointers.size === 1) {
        const pt = Array.from(pointers.values())[0];
        lastCenter = { x: pt.x, y: pt.y };
        lastPinchDist = 0;
      } else if (pointers.size === 0) {
        lastCenter = null;
        lastPinchDist = 0;
      }
    };
    frame.addEventListener('pointerup', releasePointer);
    frame.addEventListener('pointercancel', releasePointer);
  })();

  function cancelPhotoCrop() {
    photoLoadSeq += 1;
    closeSheet('photoCropBackdrop');
    cleanupCropSource();
  }
  document.getElementById('photoCropCloseX').addEventListener('click', cancelPhotoCrop);
  document.getElementById('photoCropCancelBtn').addEventListener('click', cancelPhotoCrop);
  document.getElementById('photoCropSaveBtn').addEventListener('click', async () => {
    if (!cropState.img) return;
    const size = 160;
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const ctx = out.getContext('2d');
    const ratio = size / 240;
    const s = cropState.baseScale * cropState.zoom * ratio;
    const dw = cropState.w * s;
    const dh = cropState.h * s;
    const dx = (size - dw) / 2 + cropState.offX * ratio;
    const dy = (size - dh) / 2 + cropState.offY * ratio;
    ctx.drawImage(cropState.img, dx, dy, dw, dh);
    let dataUrl = out.toDataURL('image/jpeg', 0.78);
    if (dataUrl.length > 62000) {
      const small = document.createElement('canvas');
      small.width = 140;
      small.height = 140;
      small.getContext('2d').drawImage(out, 0, 0, 140, 140);
      dataUrl = small.toDataURL('image/jpeg', 0.55);
    }
    if (dataUrl.length > 62000) {
      const tiny = document.createElement('canvas');
      tiny.width = 120;
      tiny.height = 120;
      tiny.getContext('2d').drawImage(out, 0, 0, 120, 120);
      dataUrl = tiny.toDataURL('image/jpeg', 0.45);
    }
    cancelPhotoCrop();

    if (photoTarget.kind === 'account') {
      if (uiStoreSet(getAccountPhotoKey(), dataUrl)) {
        setLocalPhotoTs(getAccountPhotoTsKey(), Date.now());
        haptic(12);
        syncAuthUI();
        render();
        if (authUser && authUser.emailVerified) {
          const synced = await syncUserProfileToCloud();
          syncCommunityIdentity();
          showToast(synced ? t('toastPhotoUpdatedSynced') : t('toastPhotoSavedRetry'));
        } else {
          showToast(t('toastPhotoSavedDevice'));
        }
      }
    } else {
      pendingStaffPhoto = dataUrl;
      syncModalAvatarUI(document.getElementById('modalName').value, dataUrl);
      haptic(12);
      showToast(t('toastPhotoReadySave'));
    }
  });
  document.getElementById('photoViewerCloseX')?.addEventListener('click', () => closeSheet('photoViewerBackdrop'));

  /* Auth Topbar & Tools Sheet Wiring */
  document.getElementById('authHeaderBtn').addEventListener('click', () => {
    haptic(8);
    syncProfileSheetUI();
    openSheet('profileSheetBackdrop');
  });
  document.getElementById('toolsSignInBtn').addEventListener('click', () => {
    closeSheet('toolsSheetBackdrop');
    signInWithGoogle();
  });
  document.getElementById('toolsSyncNowBtn').addEventListener('click', () => {
    syncAllLocalStaffToCloud(true, { pullPhotos: true }).catch(() => showToast(t('toastSyncFailed')));
  });
  document.getElementById('toolsSignOutBtn').addEventListener('click', () => {
    closeSheet('toolsSheetBackdrop');
    logOutGoogle();
  });

  /* Bottom Nav & Tools Sheet Wiring */
  document.querySelectorAll('.nav-tab[data-nav]').forEach(tab => {
    tab.addEventListener('click', () => {
      const nav = tab.dataset.nav;
      haptic(8);
      if (nav === 'sheet') {
        unsubscribeAddaToday();
        inspectedRemoteStaff = null;
        state.viewMode = 'sheet';
        saveState();
        render();
      } else if (nav === 'adda') {
        exitSelectMode(true);
        inspectedRemoteStaff = null;
        state.viewMode = 'adda';
        if (isAddaActive()) {
          markSwapSeen();
          subscribeAddaToday();
        }
        saveState();
        render();
      } else if (nav === 'overview') {
        if (!isCurrentUserAdmin()) return;
        unsubscribeAddaToday();
        exitSelectMode(true);
        inspectedRemoteStaff = null;
        state.viewMode = 'overview';
        ensureAdminOverviewListener();
        saveState();
        render();
      } else if (nav === 'tools') {
        syncAuthUI();
        openSheet('toolsSheetBackdrop');
      }
    });
  });

  document.getElementById('toolsSheetCloseX').addEventListener('click', () => closeSheet('toolsSheetBackdrop'));
  document.getElementById('toolsSheetCloseBtn').addEventListener('click', () => closeSheet('toolsSheetBackdrop'));

  /* Install App (Android/Chrome beforeinstallprompt + iOS hint) */
  function isStandaloneMode() {
    return (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || (typeof window !== 'undefined' && window.navigator && window.navigator.standalone === true);
  }
  function isIosDevice() {
    if (typeof navigator === 'undefined') return false;
    return /iphone|ipad|ipod/i.test(navigator.userAgent || '')
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  const PWA_DISMISSED_KEY = 'hajri_pwa_install_dismissed';

  function isInstallBannerDismissed() {
    try {
      const s = sessionStorage.getItem(PWA_DISMISSED_KEY);
      if (s === '1') return true;
      const ts = Number(localStorage.getItem(PWA_DISMISSED_KEY) || 0);
      return (Date.now() - ts) < 86400000;
    } catch {
      return false;
    }
  }

  function setInstallBannerDismissed() {
    try {
      sessionStorage.setItem(PWA_DISMISSED_KEY, '1');
      localStorage.setItem(PWA_DISMISSED_KEY, String(Date.now()));
    } catch {}
  }

  function syncInstallAppUI() {
    const row = document.getElementById('toolsInstallRow');
    const sub = document.getElementById('toolsInstallSub');
    const btn = document.getElementById('toolsInstallBtn');
    const banner = document.getElementById('pwaInstallBanner');
    const bannerTitle = document.getElementById('pwaInstallTitle');
    const bannerSub = document.getElementById('pwaInstallSub');
    const bannerBtn = document.getElementById('pwaInstallActionBtn');

    if (isStandaloneMode()) {
      if (row) row.style.display = 'none';
      if (banner) banner.style.display = 'none';
      return;
    }

    if (row && sub && btn) {
      if (deferredInstallPrompt) {
        row.style.display = 'flex';
        sub.textContent = t('installAppSub');
        btn.style.display = '';
      } else if (isIosDevice()) {
        row.style.display = 'flex';
        sub.textContent = t('installIosHint');
        btn.style.display = 'none';
      } else {
        row.style.display = 'none';
      }
    }

    if (banner) {
      if (isInstallBannerDismissed()) {
        banner.style.display = 'none';
      } else if (deferredInstallPrompt) {
        banner.style.display = 'flex';
        if (bannerTitle) bannerTitle.textContent = t('installAppTitle');
        if (bannerSub) bannerSub.textContent = t('installAppSub');
        if (bannerBtn) {
          bannerBtn.style.display = '';
          bannerBtn.textContent = t('installBtn');
        }
      } else if (isIosDevice()) {
        banner.style.display = 'flex';
        if (bannerTitle) bannerTitle.textContent = t('installAppTitle');
        if (bannerSub) bannerSub.textContent = t('installIosHint');
        if (bannerBtn) bannerBtn.style.display = 'none';
      } else if (typeof navigator !== 'undefined' && /android|mobile/i.test(navigator.userAgent || '')) {
        banner.style.display = 'flex';
        if (bannerTitle) bannerTitle.textContent = t('installAppTitle');
        if (bannerSub) bannerSub.textContent = t('installAppSub');
        if (bannerBtn) {
          bannerBtn.style.display = '';
          bannerBtn.textContent = t('installBtn');
        }
      } else {
        banner.style.display = 'none';
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredInstallPrompt = e;
      syncInstallAppUI();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      setInstallBannerDismissed();
      syncInstallAppUI();
    });
  }

  async function triggerInstallFlow() {
    if (deferredInstallPrompt) {
      const promptEv = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        await promptEv.prompt();
        const res = await promptEv.userChoice;
        if (res && res.outcome === 'accepted') {
          setInstallBannerDismissed();
        }
      } catch {}
      syncInstallAppUI();
      return;
    }
    if (isIosDevice()) {
      showToast(t('installIosHint'));
      return;
    }
    showToast(t('toastOpenChromeMenuToInstall'));
  }

  document.getElementById('pwaInstallDismissBtn')?.addEventListener('click', () => {
    setInstallBannerDismissed();
    const banner = document.getElementById('pwaInstallBanner');
    if (banner) banner.style.display = 'none';
  });

  document.getElementById('pwaInstallActionBtn')?.addEventListener('click', triggerInstallFlow);
  document.getElementById('toolsInstallBtn')?.addEventListener('click', triggerInstallFlow);
  /* Full JSON Backup & Safe Restore */
  function exportFullJsonBackup() {
    const payload = {
      app: 'hajri-register',
      version: 2,
      exportedAt: new Date().toISOString(),
      ownerEmail: authUser?.email || '',
      state,
      goals: getGoalsMap()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const day = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `hajri-backup-${day}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    haptic(12);
    showToast(t('toastBackupSaved'));
  }

  function handleRestoreJsonFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const incomingState = parsed && parsed.state && Array.isArray(parsed.state.staff) ? parsed.state : (parsed && Array.isArray(parsed.staff) ? parsed : null);
        if (!incomingState) {
          showToast(t('toastBackupInvalid'));
          return;
        }
        const cleanStaff = incomingState.staff
          .filter(s => s && typeof s === 'object' && String(s.name || '').trim())
          .map(s => ({
            id: sanitizeStaffId(s.id || ('s_' + Date.now())),
            name: String(s.name).trim().slice(0, 100),
            dutyRate: Math.min(1000000, Math.max(0, Number(s.dutyRate) || 0)),
            otRate: Math.min(1000000, Math.max(0, Number(s.otRate) || 0)),
            records: sanitizeRecordsForCloud(s.records)
          }));
        if (!cleanStaff.length) {
          showToast(t('toastBackupEmpty'));
          return;
        }
        const totalDays = cleanStaff.reduce((sum, s) => sum + Object.keys(s.records).length, 0);
        openConfirmSheet({
          title: t('confirmRestoreTitle'),
          message: t('confirmRestoreMsg', { count: cleanStaff.length, days: totalDays, file: file.name }),
          confirmLabel: t('confirmRestoreBtn'),
          isDanger: false,
          onConfirm: () => {
            saveRecoverySnapshot('before_restore');
            const prevSnapshot = JSON.stringify(state);
            const prevGoalsRaw = uiStoreGet(UI_GOALS_KEY, '{}');
            const idMap = {};
            cleanStaff.forEach(imp => {
              const match = state.staff.find(s => sanitizeStaffId(s.id) === imp.id || s.name.toLowerCase() === imp.name.toLowerCase());
              if (match) {
                idMap[imp.id] = sanitizeStaffId(match.id);
                match.records = mergeRecordsSafe(match.records, imp.records, false);
                if (!match.dutyRate && imp.dutyRate) match.dutyRate = imp.dutyRate;
                if (!match.otRate && imp.otRate) match.otRate = imp.otRate;
              } else {
                idMap[imp.id] = sanitizeStaffId(imp.id);
                state.staff.push(imp);
              }
            });
            if (parsed.goals && typeof parsed.goals === 'object' && !Array.isArray(parsed.goals)) {
              const goalsMap = getGoalsMap();
              let goalsChanged = false;
              Object.keys(parsed.goals).forEach(rawKey => {
                const srcKey = sanitizeStaffId(rawKey);
                const targetId = idMap[srcKey];
                if (!targetId) return;
                const existing = goalsMap[targetId];
                if (existing && typeof existing === 'object' && (Number(existing.duty) > 0 || Number(existing.salary) > 0)) return;
                const g = parsed.goals[rawKey];
                if (!g || typeof g !== 'object') return;
                const duty = Math.max(0, Math.min(31, Number(g.duty) || 0));
                const salary = Math.max(0, Math.min(1000000, Number(g.salary) || 0));
                if (duty > 0 || salary > 0) {
                  goalsMap[targetId] = { duty, salary };
                  goalsChanged = true;
                }
              });
              if (goalsChanged) {
                uiStoreSet(UI_GOALS_KEY, JSON.stringify(goalsMap));
              }
            }
            if (!state.activeStaffId && state.staff.length) state.activeStaffId = state.staff[0].id;
            saveState();
            haptic(16);
            render();
            showToast(t('toastRestoredProfiles', { n: cleanStaff.length, s: getLang() === 'en' && cleanStaff.length !== 1 ? 's' : '' }), () => {
              state = JSON.parse(prevSnapshot);
              uiStoreSet(UI_GOALS_KEY, prevGoalsRaw || '{}');
              saveState();
              render();
            });
          }
        });
      } catch {
        showToast(t('toastBackupReadFailed'));
      }
    };
    reader.onerror = () => showToast(t('toastFileReadFailed'));
    reader.readAsText(file);
  }

  /* Personal Monthly Goal Helpers */
  function getGoalsMap() {
    try {
      const parsed = JSON.parse(uiStoreGet(UI_GOALS_KEY, '{}') || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  function getStaffGoal(staffId) {
    const m = getGoalsMap();
    const g = m[sanitizeStaffId(staffId)];
    return g && typeof g === 'object' ? { duty: Number(g.duty) || 0, salary: Number(g.salary) || 0 } : { duty: 0, salary: 0 };
  }
  function saveStaffGoal(staffId, duty, salary) {
    const m = getGoalsMap();
    const id = sanitizeStaffId(staffId);
    if (!duty && !salary) delete m[id];
    else m[id] = { duty: Math.max(0, Math.min(31, Number(duty) || 0)), salary: Math.max(0, Math.min(1000000, Number(salary) || 0)) };
    uiStoreSet(UI_GOALS_KEY, JSON.stringify(m));
  }
  function openGoalSheet(staff) {
    if (!staff) return;
    const g = getStaffGoal(staff.id);
    const dutyEl = document.getElementById('goalDutyInput');
    const salEl = document.getElementById('goalSalaryInput');
    if (dutyEl) dutyEl.value = g.duty ? String(g.duty) : '';
    if (salEl) salEl.value = g.salary ? String(g.salary) : '';
    haptic(6);
    openSheet('goalSheetBackdrop');
  }
  document.getElementById('goalSheetCloseX')?.addEventListener('click', () => closeSheet('goalSheetBackdrop'));
  document.getElementById('goalClearBtn')?.addEventListener('click', () => {
    const staff = getActiveStaff();
    if (!staff) return;
    saveStaffGoal(staff.id, 0, 0);
    closeSheet('goalSheetBackdrop');
    render();
    showToast(t('toastGoalCleared'));
  });
  document.getElementById('goalForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const staff = getActiveStaff();
    if (!staff) return;
    const duty = Number(document.getElementById('goalDutyInput')?.value) || 0;
    const salary = Number(document.getElementById('goalSalaryInput')?.value) || 0;
    saveStaffGoal(staff.id, duty, salary);
    closeSheet('goalSheetBackdrop');
    haptic(10);
    render();
    showToast(duty || salary ? t('toastGoalSaved') : t('toastGoalCleared'));
  });

  document.getElementById('sheetExportCsvBtn').addEventListener('click', () => { closeSheet('toolsSheetBackdrop'); exportCSV(); });
  document.getElementById('sheetExportJsonBtn')?.addEventListener('click', () => { closeSheet('toolsSheetBackdrop'); exportFullJsonBackup(); });
  document.getElementById('sheetRestoreJsonBtn')?.addEventListener('click', () => {
    const inp = document.getElementById('restoreJsonInput');
    if (inp) { inp.value = ''; inp.click(); }
  });
  document.getElementById('restoreJsonInput')?.addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) {
      closeSheet('toolsSheetBackdrop');
      handleRestoreJsonFile(f);
    }
  });
  document.getElementById('sheetExportGSheetBtn').addEventListener('click', () => { closeSheet('toolsSheetBackdrop'); backupToGoogleSheets(); });
  document.getElementById('sheetResetBtn').addEventListener('click', () => { closeSheet('toolsSheetBackdrop'); confirmResetAll(); });
  document.getElementById('stickySummaryBar').addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  });

  /* Shared Single-Row Staff Chip Bar */
  function renderStaffAndNavBar(staff) {
    return `
      <div class="staff-bar" aria-label="${escapeHTML(t('ariaStaffProfiles'))}">
        <div class="staff-scroller">
          ${state.staff.map(s => `
            <button type="button" class="staff-chip ${staff && s.id === staff.id ? 'is-active' : ''}" data-staff-chip="${s.id}" aria-pressed="${staff && s.id === staff.id ? 'true' : 'false'}">
              <span class="staff-avatar" aria-hidden="true">${renderAvatarMarkup(getStaffPhotoSrc(s), getInitials(s.name))}</span>
              <span>${escapeHTML(s.name)}</span>
            </button>
          `).join('')}
          <button type="button" id="addStaffBtn" class="staff-add-chip">${escapeHTML(t('addName'))}</button>
        </div>
        ${staff && !inspectedRemoteStaff ? `<button type="button" id="renameStaffBtn" class="staff-edit-btn" aria-label="${escapeHTML(t('ariaEditStaffRates'))}">${escapeHTML(t('edit'))}</button>` : ''}
      </div>
    `;
  }

  function renderCycleNavigator(isReadOnlyRemote, hideMoreBtn) {
    const todayInfo = getTodayKeyAndCycle();
    const isCurrent = state.activeYear === todayInfo.year && state.activeCycle === todayInfo.cycle;
    const dates = getCycleDates(state.activeYear, state.activeCycle);
    const rangeMain = dates.length
      ? `${dates[0].dayNum} ${dates[0].monthShort} – ${dates[dates.length - 1].dayNum} ${dates[dates.length - 1].monthShort}`
      : CYCLES[state.activeCycle].label;
    return `
      <div class="cycle-nav-row" aria-label="${escapeHTML(t('ariaCycleNav'))}">
        <div class="cycle-nav-pill">
          <button type="button" id="cyclePrevBtn" class="cycle-step-btn" aria-label="${escapeHTML(t('ariaPrevCycle'))}">&lsaquo;</button>
          <button type="button" id="cyclePickerBtn" class="cycle-label-btn" aria-label="${escapeHTML(t('ariaPickCycle'))}">
            <span class="cycle-range-main">${escapeHTML(rangeMain)}</span>
            <span class="cycle-range-year">${state.activeYear}</span>
          </button>
          <button type="button" id="cycleNextBtn" class="cycle-step-btn" aria-label="${escapeHTML(t('ariaNextCycle'))}">&rsaquo;</button>
        </div>
        ${isCurrent ? '' : `<button type="button" id="cycleTodayChip" class="cycle-today-chip" aria-label="${escapeHTML(t('ariaJumpToday'))}">${escapeHTML(t('todayWord'))}</button>`}
        ${isReadOnlyRemote || hideMoreBtn ? '' : `<button type="button" id="cycleActionsBtn" class="cycle-more-btn" aria-label="${escapeHTML(t('ariaCycleActions'))}">&hellip;</button>`}
      </div>
    `;
  }

  function bindToolbarEvents(isReadOnlyRemote) {
    document.querySelectorAll('[data-staff-chip]').forEach(chip => {
      chip.addEventListener('click', () => {
        exitSelectMode(true);
        inspectedRemoteStaff = null;
        state.activeStaffId = chip.dataset.staffChip;
        state.viewMode = 'sheet';
        saveState();
        haptic(8);
        render();
      });
    });
    document.getElementById('addStaffBtn')?.addEventListener('click', () => openModal('add'));
    document.getElementById('renameStaffBtn')?.addEventListener('click', () => openModal('rename'));
    document.getElementById('cyclePrevBtn')?.addEventListener('click', () => stepCycle(-1, isReadOnlyRemote));
    document.getElementById('cycleNextBtn')?.addEventListener('click', () => stepCycle(1, isReadOnlyRemote));
    document.getElementById('cyclePickerBtn')?.addEventListener('click', () => {
      haptic(6);
      openCyclePickerSheet();
    });
    document.getElementById('cycleTodayChip')?.addEventListener('click', () => {
      if (state.viewMode === 'overview' || isReadOnlyRemote) {
        const t = getTodayKeyAndCycle();
        state.activeYear = t.year;
        state.activeCycle = t.cycle;
        if (!isReadOnlyRemote) saveState();
        haptic(10);
        render();
        return;
      }
      jumpToCurrentCycle();
    });
    document.getElementById('cycleActionsBtn')?.addEventListener('click', () => {
      haptic(6);
      openSheet('cycleActionsBackdrop');
    });
  }

  function getMissedPastDays(staff, dates) {
    const todayInfo = getTodayKeyAndCycle();
    const past = dates.filter(d => d.key < todayInfo.key);
    if (!past.length) return [];
    let lastMarkedIdx = -1;
    for (let i = past.length - 1; i >= 0; i--) {
      if (calcRow(getEntry(staff, past[i].key)).duty > 0) {
        lastMarkedIdx = i;
        break;
      }
    }
    if (lastMarkedIdx === -1) return [];
    const unmarked = past.slice(lastMarkedIdx + 1).filter(d => calcRow(getEntry(staff, d.key)).duty === 0);
    return unmarked.slice(-7);
  }

  function formatMissedDaysLabel(missed) {
    const count = missed.length;
    if (count <= 2) {
      const sameMonth = count === 2 && missed[0].monthShort === missed[1].monthShort;
      const desc = sameMonth
        ? `${missed[0].dayNum}, ${missed[1].dayNum} ${missed[1].monthShort}`
        : missed.map(d => `${d.dayNum} ${d.monthShort}`).join(', ');
      return t('notMarkedFill', { n: count, range: desc });
    }
    const first = missed[0];
    const last = missed[missed.length - 1];
    const range = first.monthShort === last.monthShort
      ? `${first.dayNum}–${last.dayNum} ${last.monthShort}`
      : `${first.dayNum} ${first.monthShort}–${last.dayNum} ${last.monthShort}`;
    return t('notMarkedFill', { n: count, range });
  }

  /* Ethical Engagement, Milestones & Share Card Helpers */
  function stepDateKey(dateKey, deltaDays) {
    const parts = String(dateKey || '').split('-').map(Number);
    if (parts.length !== 3) return dateKey;
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  function getTimeGreeting(name, hourOverride) {
    const h = typeof hourOverride === 'number' ? hourOverride : new Date().getHours();
    const salutation = h < 12 ? t('greetMorning') : (h < 17 ? t('greetAfternoon') : t('greetEvening'));
    const first = String(name || '').trim().split(/\s+/)[0] || '';
    return first ? `${salutation}, ${first}` : salutation;
  }

  function getCycleProgressMeta(year, cycleIndex, dates) {
    const total = dates.length || 30;
    const todayInfo = getTodayKeyAndCycle();
    if (year === todayInfo.year && cycleIndex === todayInfo.cycle) {
      const idx = dates.findIndex(d => d.key === todayInfo.key);
      const dayNum = idx >= 0 ? idx + 1 : 1;
      const left = Math.max(0, total - dayNum);
      const leftTxt = left === 0 ? t('lastDay') : (left === 1 ? t('oneDayLeft') : t('daysLeft', { n: left }));
      return {
        text: t('dayOf', { d: dayNum, t: total, left: leftTxt }),
        pct: Math.max(3, Math.min(100, Math.round((dayNum / total) * 100)))
      };
    }
    const lastKey = dates[dates.length - 1]?.key || '';
    if (lastKey && lastKey < todayInfo.key) {
      return { text: t('cycleComplete', { t: total }), pct: 100 };
    }
    return { text: t('upcoming', { t: total }), pct: 0 };
  }

  function calcSliceSalary(staff, datesSlice) {
    let activeDays = 0;
    let totalDuty = 0;
    let totalOt = 0;
    if (!staff || !Array.isArray(datesSlice)) {
      return { activeDays: 0, totalDuty: 0, totalOt: 0, salary: 0 };
    }
    datesSlice.forEach(d => {
      const { duty, ot } = calcRow(getEntry(staff, d.key));
      if (duty > 0) activeDays += 1;
      totalDuty += duty;
      totalOt += ot;
    });
    const salary = totalDuty * (Number(staff.dutyRate) || 0) + totalOt * (Number(staff.otRate) || 0);
    return { activeDays, totalDuty, totalOt, salary };
  }

  function calcStreakInfo(staff, todayKeyOverride) {
    if (!staff || !staff.records) return { current: 0, best: 0 };
    const markedSet = new Set();
    Object.keys(staff.records).forEach(k => {
      if (calcRow(getEntry(staff, k)).duty > 0) markedSet.add(k);
    });
    if (markedSet.size === 0) return { current: 0, best: 0 };

    const todayKey = todayKeyOverride || getTodayKeyAndCycle().key;
    const yesterdayKey = stepDateKey(todayKey, -1);
    let current = 0;
    if (markedSet.has(todayKey) || markedSet.has(yesterdayKey)) {
      let cursor = markedSet.has(todayKey) ? todayKey : yesterdayKey;
      let guard = 0;
      while (guard < 4000 && markedSet.has(cursor)) {
        guard += 1;
        current += 1;
        const prev1 = stepDateKey(cursor, -1);
        if (markedSet.has(prev1)) {
          cursor = prev1;
        } else if (markedSet.has(stepDateKey(cursor, -2))) {
          cursor = stepDateKey(cursor, -2);
        } else {
          break;
        }
      }
    }

    const sortedKeys = Array.from(markedSet).sort();
    let best = 0;
    let run = 0;
    let prev = null;
    sortedKeys.forEach(k => {
      if (!prev) {
        run = 1;
      } else {
        const pParts = prev.split('-').map(Number);
        const kParts = k.split('-').map(Number);
        const diffDays = Math.round((Date.UTC(kParts[0], kParts[1] - 1, kParts[2]) - Date.UTC(pParts[0], pParts[1] - 1, pParts[2])) / 86400000);
        run = diffDays <= 2 ? run + 1 : 1;
      }
      if (run > best) best = run;
      prev = k;
    });

    return { current, best: Math.max(current, best) };
  }

  function calcInsightsData(staff, year, cycleIndex, totals) {
    const prevCycle = cycleIndex === 0 ? 11 : cycleIndex - 1;
    const prevYear = cycleIndex === 0 ? year - 1 : year;
    const todayInfo = getTodayKeyAndCycle();
    const isCurrentCycle = (year === todayInfo.year && cycleIndex === todayInfo.cycle);
    const prevDates = getCycleDates(prevYear, prevCycle);
    let compareCurrentSalary = totals.salary;
    let comparePrev;
    let compareLabelKey = 'vsLastCycle';

    if (isCurrentCycle) {
      const curDates = Array.isArray(totals.dates) ? totals.dates : getCycleDates(year, cycleIndex);
      const todayIdx = curDates.findIndex(d => d.key === todayInfo.key);
      const elapsedCount = todayIdx >= 0 ? (todayIdx + 1) : curDates.length;
      compareCurrentSalary = calcSliceSalary(staff, curDates.slice(0, elapsedCount)).salary;
      comparePrev = calcSliceSalary(staff, prevDates.slice(0, Math.min(elapsedCount, prevDates.length)));
      compareLabelKey = 'vsSameDaysLastCycle';
    } else {
      comparePrev = calcSliceSalary(staff, prevDates);
    }

    const hasPrev = comparePrev.salary > 0 || comparePrev.activeDays > 0;
    const prevDiff = compareCurrentSalary - comparePrev.salary;
    const avgPerDuty = totals.totalDuty > 0 ? Math.round(totals.salary / totals.totalDuty) : 0;

    let bestCycle = null;
    const spark = [];
    for (let offset = 11; offset >= 0; offset--) {
      let c = cycleIndex - offset;
      let y = year;
      while (c < 0) {
        c += 12;
        y -= 1;
      }
      const ct = offset === 0 ? totals : calcCycleTotals(staff, y, c);
      if (ct.salary > 0 && (!bestCycle || ct.salary > bestCycle.salary)) {
        bestCycle = { year: y, cycle: c, salary: ct.salary, label: CYCLES[c].label };
      }
      if (offset < 6) {
        spark.push({
          year: y,
          cycle: c,
          label: CYCLES[c].label,
          salary: ct.salary,
          isCurrent: offset === 0
        });
      }
    }
    const maxSpark = Math.max(1, ...spark.map(s => s.salary));
    return { hasPrev, prevDiff, compareLabelKey, avgPerDuty, bestCycle, spark, maxSpark };
  }

  function renderStreakMarkup(streak) {
    if (!streak) return '';
    const isEn = getLang() === 'en';
    const text = streak.current > 0
      ? t('streakRun', { n: streak.current, s: isEn && streak.current !== 1 ? 's' : '' })
      : t('streakStart');
    const bestText = streak.best > 0
      ? `<span class="streak-best">${escapeHTML(t('streakBest', { n: streak.best, s: isEn && streak.best !== 1 ? 's' : '' }))}</span>`
      : '';
    return `
      <div class="streak-row" id="streakRow">
        <span class="streak-chip">${escapeHTML(text)}</span>
        ${bestText}
      </div>
    `;
  }

  function calcShiftMix(staff, dates) {
    let a = 0; let b = 0; let c = 0;
    if (!staff || !Array.isArray(dates)) return { a, b, c, total: 0 };
    dates.forEach(d => {
      const en = getEntry(staff, d.key);
      if (en.a) a += 1;
      if (en.b) b += 1;
      if (en.c) c += 1;
    });
    return { a, b, c, total: a + b + c };
  }

  function renderInsightsMarkup(insights, totals, staff) {
    if (!insights || uiStoreGet(UI_INSIGHTS_DISMISS_KEY, '') === '1') return '';
    const diffHtml = !insights.hasPrev
      ? `<span class="insight-val neg-amt">—</span>`
      : insights.prevDiff > 0
        ? `<span class="insight-val pos-amt">+${formatINR(insights.prevDiff)}</span>`
        : insights.prevDiff < 0
          ? `<span class="insight-val neg-amt">-${formatINR(Math.abs(insights.prevDiff))}</span>`
          : `<span class="insight-val neg-amt">${escapeHTML(t('sameAsLast'))}</span>`;
    const mix = calcShiftMix(staff || getActiveStaff(), totals ? totals.dates : []);
    const mixPctA = mix.total > 0 ? Math.round((mix.a / mix.total) * 100) : 0;
    const mixPctB = mix.total > 0 ? Math.round((mix.b / mix.total) * 100) : 0;
    const mixPctC = mix.total > 0 ? Math.max(0, 100 - mixPctA - mixPctB) : 0;
    return `
      <div class="insights-wrap" id="insightsWrap" role="region" aria-label="${escapeHTML(t('ariaCycleInsights'))}">
        <div class="insights-scroller">
          <div class="insight-card">
            <div class="insight-head">
              <span class="insight-icon" aria-hidden="true">↗</span>
              <span>${escapeHTML(t(insights.compareLabelKey || 'vsLastCycle'))}</span>
            </div>
            ${diffHtml}
          </div>
          <div class="insight-card">
            <div class="insight-head">
              <span class="insight-icon" aria-hidden="true">₹</span>
              <span>${escapeHTML(t('avgPerDuty'))}</span>
            </div>
            <div class="insight-val amt-nowrap">${formatINR(insights.avgPerDuty)}</div>
            <div class="insight-sub">${totals.totalDuty} ${escapeHTML(t('dutyWord'))}</div>
          </div>
          <div class="insight-card">
            <div class="insight-head">
              <span class="insight-icon" aria-hidden="true">◔</span>
              <span>${escapeHTML(t('shiftMix'))}</span>
            </div>
            <div class="shift-mix-bar" aria-hidden="true">
              ${mix.total > 0 ? `
                ${mix.a ? `<span class="shift-mix-seg is-a" style="width:${mixPctA}%;"></span>` : ''}
                ${mix.b ? `<span class="shift-mix-seg is-b" style="width:${mixPctB}%;"></span>` : ''}
                ${mix.c ? `<span class="shift-mix-seg is-c" style="width:${mixPctC}%;"></span>` : ''}
              ` : ''}
            </div>
            <div class="shift-mix-legend"><span>A:${mix.a}</span><span>B:${mix.b}</span><span>C:${mix.c}</span></div>
          </div>
          <div class="insight-card">
            <div class="insight-head">
              <span class="insight-icon" aria-hidden="true">★</span>
              <span>${escapeHTML(t('bestCycle'))}</span>
            </div>
            <div class="insight-val amt-nowrap">${insights.bestCycle ? formatINR(insights.bestCycle.salary) : '—'}</div>
            <div class="insight-sub">${insights.bestCycle ? `${escapeHTML(insights.bestCycle.label)} ${insights.bestCycle.year}` : escapeHTML(t('noHistory'))}</div>
          </div>
          <button type="button" class="insight-spark-btn" id="insightSparkBtn" aria-label="${escapeHTML(t('ariaViewTrend'))}">
            <div class="insight-head">
              <span class="insight-icon" aria-hidden="true">▥</span>
              <span>${escapeHTML(t('last6Cycles'))}</span>
            </div>
            <div class="spark-bars" aria-hidden="true">
              ${insights.spark.map(b => {
                const h = b.salary > 0 ? Math.max(4, Math.round((b.salary / insights.maxSpark) * 20)) : 3;
                return `<span class="spark-bar ${b.isCurrent ? 'is-active' : ''}" style="height:${h}px;"></span>`;
              }).join('')}
            </div>
          </button>
        </div>
        <button type="button" id="dismissInsightsBtn" class="insights-dismiss-btn" aria-label="${escapeHTML(t('ariaHideInsights'))}">✕</button>
      </div>
    `;
  }

  function bindInsightInteractions(rootEl) {
    if (!rootEl) return;
    rootEl.querySelector('#insightSparkBtn')?.addEventListener('click', () => {
      haptic(6);
      openCyclePickerSheet();
    });
    rootEl.querySelector('#dismissInsightsBtn')?.addEventListener('click', () => {
      uiStoreSet(UI_INSIGHTS_DISMISS_KEY, '1');
      rootEl.querySelector('#insightsWrap')?.remove();
    });
  }

  function launchConfetti() {
    if (prefersReducedMotion || !isFunEnabled()) return;
    const host = document.getElementById('confettiHost');
    if (!host) return;
    host.innerHTML = '';
    const colors = ['#B9A6FF', '#6C3FE0', '#FFFFFF', '#3DDC84', '#F5C542'];
    for (let i = 0; i < 24; i++) {
      const piece = document.createElement('span');
      piece.className = 'confetti-piece';
      const angle = (-155 + (i / 23) * 130) * (Math.PI / 180);
      const dist = 70 + (i % 5) * 32;
      const tx = Math.round(Math.cos(angle) * dist);
      const ty = Math.round(Math.sin(angle) * dist + 140 + (i % 4) * 28);
      const rot = (i % 2 === 0 ? 1 : -1) * (120 + i * 19);
      piece.style.background = colors[i % colors.length];
      piece.style.left = `${44 + ((i * 7) % 13)}%`;
      piece.style.setProperty('--tx', `${tx}px`);
      piece.style.setProperty('--ty', `${ty}px`);
      piece.style.setProperty('--rot', `${rot}deg`);
      host.appendChild(piece);
    }
    clearTimeout(launchConfetti._t);
    launchConfetti._t = setTimeout(() => {
      host.innerHTML = '';
    }, 950);
  }

  function spawnFloatingGain(delta) {
    if (!(delta > 0) || prefersReducedMotion || !isFunEnabled()) return;
    const wrap = document.getElementById('heroAmountWrap');
    if (!wrap) return;
    wrap.querySelectorAll('.float-gain').forEach(el => el.remove());
    const tag = document.createElement('span');
    tag.className = 'float-gain';
    tag.setAttribute('aria-hidden', 'true');
    tag.textContent = `+${formatINR(delta)}`;
    wrap.appendChild(tag);
    setTimeout(() => tag.remove(), 750);
  }

  function evaluateAndCelebrateMilestones(staff, prevTotals, nextTotals) {
    if (!isFunEnabled() || !staff || !prevTotals || !nextTotals) return;
    const earned = getEarnedMilestones();
    const scope = `${sanitizeStaffId(staff.id)}_${state.activeYear}_${state.activeCycle}`;
    if (!earned[scope] || typeof earned[scope] !== 'object') earned[scope] = {};
    const hit = earned[scope];

    const newlyReached = [];
    const prevTier = Math.floor((Number(prevTotals.salary) || 0) / 5000);
    const nextTier = Math.floor((Number(nextTotals.salary) || 0) / 5000);
    for (let tTier = prevTier + 1; tTier <= nextTier; tTier++) {
      if (tTier >= 1) {
        const key = `sal_${tTier * 5000}`;
        if (!hit[key]) {
          hit[key] = true;
          newlyReached.push(t('milestoneSalary', { amount: formatINR(tTier * 5000) }));
        }
      }
    }
    [10, 20, 25].forEach(d => {
      if (nextTotals.totalDuty >= d && prevTotals.totalDuty < d) {
        const key = `duty_${d}`;
        if (!hit[key]) {
          hit[key] = true;
          newlyReached.push(t('milestoneDutyDays', { n: d }));
        }
      }
    });
    const cycleLen = nextTotals.dates ? nextTotals.dates.length : 0;
    if (cycleLen > 0 && nextTotals.activeDays === cycleLen && prevTotals.activeDays < cycleLen) {
      if (!hit.cycle_full) {
        hit.cycle_full = true;
        newlyReached.push(t('milestoneFullCycle'));
      }
    }
    const goal = getStaffGoal(staff.id);
    const salaryGoalHit = goal.salary > 0 && nextTotals.salary >= goal.salary && prevTotals.salary < goal.salary;
    const dutyGoalHit = goal.duty > 0 && nextTotals.totalDuty >= goal.duty && prevTotals.totalDuty < goal.duty;
    if ((salaryGoalHit || dutyGoalHit) && !hit.goal_done) {
      hit.goal_done = true;
      newlyReached.push(t('goalReached'));
    }

    if (!newlyReached.length) return null;
    saveEarnedMilestones(earned);
    launchConfetti();
    haptic(18);
    return newlyReached[newlyReached.length - 1];
  }

  function handlePostMutationFeedback(staff, prevTotals, nextTotals, baseLabel, undoFn) {
    const delta = (nextTotals && prevTotals) ? (nextTotals.salary - prevTotals.salary) : 0;
    const deltaText = delta > 0 ? `+${formatINR(delta)}` : null;
    if (delta > 0) {
      spawnFloatingGain(delta);
    }
    const milestoneMsg = (delta > 0 || (nextTotals && prevTotals && (nextTotals.activeDays > prevTotals.activeDays || nextTotals.totalDuty > prevTotals.totalDuty)))
      ? evaluateAndCelebrateMilestones(staff, prevTotals, nextTotals)
      : null;
    const toastMsg = milestoneMsg ? `${baseLabel} · ${milestoneMsg}` : baseLabel;
    showToast(toastMsg, undoFn, deltaText);
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function loadImageForCanvas(src) {
    return new Promise(resolve => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function shareCycleSummary() {
    const staff = inspectedRemoteStaff || getActiveStaff();
    if (!staff) {
      showToast(t('toastNoSheetShare'));
      return;
    }
    closeSheet('cycleActionsBackdrop');
    haptic(10);

    const lang = getLang();
    const cardFont = lang !== 'en'
      ? '"Noto Sans Devanagari", "Plus Jakarta Sans", sans-serif'
      : '"Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
    const totals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const rangeLabel = getCycleRangeLabel(state.activeYear, state.activeCycle);
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');

    /* Charcoal Canvas Background + Subtle Purple Wash */
    ctx.fillStyle = '#121214';
    ctx.fillRect(0, 0, 1080, 1350);
    const topGlow = ctx.createRadialGradient(540, 80, 20, 540, 80, 680);
    topGlow.addColorStop(0, 'rgba(108, 63, 224, 0.24)');
    topGlow.addColorStop(1, 'rgba(108, 63, 224, 0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, 1080, 800);

    /* Header */
    ctx.fillStyle = '#B9A6FF';
    ctx.font = `700 28px ${cardFont}`;
    ctx.fillText(t('shareCardHeader'), 76, 104);
    if (lang === 'en') {
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.font = '500 26px "Noto Sans Devanagari", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('हाज़िरी रजिस्टर', 1004, 104);
      ctx.textAlign = 'left';
    }

    /* Purple Hero Block */
    drawRoundedRect(ctx, 72, 160, 936, 560, 44);
    const heroGrad = ctx.createLinearGradient(72, 160, 1008, 720);
    heroGrad.addColorStop(0, '#2B1670');
    heroGrad.addColorStop(0.55, '#4A25B8');
    heroGrad.addColorStop(1, '#6C3FE0');
    ctx.fillStyle = heroGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(185, 166, 255, 0.28)';
    ctx.lineWidth = 3;
    ctx.stroke();

    /* Avatar Circle (never leak owner photo onto a remote staff summary card) */
    const photoSrc = inspectedRemoteStaff
      ? getRemoteStaffPhotoSrc(inspectedRemoteStaff)
      : (getStaffPhotoSrc(staff) || getAccountPhotoSrc());
    const avatarImg = await loadImageForCanvas(photoSrc);
    const ax = 120;
    const ay = 208;
    const ar = 54;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ax + ar, ay + ar, ar, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (avatarImg) {
      const s = Math.max((ar * 2) / avatarImg.width, (ar * 2) / avatarImg.height);
      const dw = avatarImg.width * s;
      const dh = avatarImg.height * s;
      ctx.drawImage(avatarImg, ax + ar - dw / 2, ay + ar - dh / 2, dw, dh);
    } else {
      ctx.fillStyle = '#2B1670';
      ctx.fillRect(ax, ay, ar * 2, ar * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 40px ${cardFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(getInitials(staff.name), ax + ar, ay + ar + 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(ax + ar, ay + ar, ar, 0, Math.PI * 2);
    ctx.strokeStyle = '#B9A6FF';
    ctx.lineWidth = 4;
    ctx.stroke();

    /* Staff Name & Cycle */
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 46px ${cardFont}`;
    ctx.fillText(String(staff.name || 'Staff').slice(0, 24), 252, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `600 28px ${cardFont}`;
    ctx.fillText(rangeLabel, 252, 300);

    /* Estimated Salary */
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `600 28px ${cardFont}`;
    ctx.fillText(t('shareCardEstSalary'), 120, 412);

    const salaryNum = Number(totals.salary || 0).toLocaleString('en-IN');
    ctx.fillStyle = 'rgba(255,255,255,0.70)';
    ctx.font = '700 68px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('₹', 120, 520);
    const ruWidth = ctx.measureText('₹').width;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 104px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(salaryNum, 120 + ruWidth + 10, 524);

    /* Hero Bottom Divider & Breakdown */
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(120, 608);
    ctx.lineTo(960, 608);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = `500 28px ${cardFont}`;
    ctx.fillText(t('shareCardBreakdown', { d: totals.totalDuty, dr: formatINR(staff.dutyRate), o: totals.totalOt, or: formatINR(staff.otRate) }), 120, 668);

    /* Stats Neutral Charcoal Card */
    drawRoundedRect(ctx, 72, 764, 936, 260, 36);
    ctx.fillStyle = '#1B1B1E';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const stats = [
      { label: t('totalDuty'), value: String(totals.totalDuty), dot: '#3DDC84' },
      { label: t('totalOt'), value: String(totals.totalOt), dot: '#F5C542' },
      { label: t('activeDays'), value: `${totals.activeDays} / ${totals.dates.length}`, dot: '#FFFFFF' }
    ];
    stats.forEach((st, idx) => {
      const sx = 124 + idx * 300;
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.beginPath();
        ctx.moveTo(sx - 30, 814);
        ctx.lineTo(sx - 30, 974);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(sx + 10, 848, 8, 0, Math.PI * 2);
      ctx.fillStyle = st.dot;
      ctx.fill();
      ctx.fillStyle = '#A0A0AA';
      ctx.font = `600 26px ${cardFont}`;
      ctx.fillText(st.label, sx + 28, 857);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 56px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(st.value, sx, 944);
    });

    /* Rates Info Pill & Footer */
    drawRoundedRect(ctx, 72, 1068, 936, 96, 28);
    ctx.fillStyle = '#1B1B1E';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.stroke();
    ctx.fillStyle = '#A0A0AA';
    ctx.font = `600 28px ${cardFont}`;
    ctx.fillText(t('shareCardRates'), 120, 1126);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'right';
    ctx.fillText(t('shareCardRatesPair', { dr: formatINR(staff.dutyRate), or: formatINR(staff.otRate) }), 960, 1126);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#6C6C76';
    ctx.font = `500 24px ${cardFont}`;
    ctx.textAlign = 'center';
    ctx.fillText(t('shareCardFooter'), 540, 1272);
    ctx.textAlign = 'left';

    canvas.toBlob(async blob => {
      if (!blob) {
        showToast(t('toastShareCreateFailed'));
        return;
      }
      const fileName = `${staff.name.replace(/\s+/g, '_')}_${CYCLES[state.activeCycle].label}_${state.activeYear}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] }) && typeof navigator.share === 'function') {
          await navigator.share({
            title: `${staff.name} · ${rangeLabel}`,
            text: t('shareCardText', { name: staff.name, salary: formatINR(totals.salary), d: totals.totalDuty, o: totals.totalOt }),
            files: [file]
          });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t('toastShareSaved'));
    }, 'image/png');
  }

  function setupHeroObserver() {
    if (heroObserver) {
      heroObserver.disconnect();
      heroObserver = null;
    }
    const stickyBar = document.getElementById('stickySummaryBar');
    if (!stickyBar) return;
    stickyBar.classList.remove('is-visible');
    if (!isAuthenticatedUser() || state.viewMode !== 'sheet') return;
    const hero = document.getElementById('heroCard');
    if (!hero || typeof IntersectionObserver !== 'function') return;
    heroObserver = new IntersectionObserver(entries => {
      const entry = entries[0];
      const headerBottom = document.querySelector('.topbar-inner')?.getBoundingClientRect().bottom || 64;
      const show = state.viewMode === 'sheet' && !entry.isIntersecting && entry.boundingClientRect.bottom <= headerBottom;
      stickyBar.classList.toggle('is-visible', show);
    }, { threshold: 0 });
    heroObserver.observe(hero);
  }

  function renderCalendarMarkup(staff, dates, isReadOnlyRemote) {
    const todayInfo = getTodayKeyAndCycle();
    const firstParts = dates[0].key.split('-').map(Number);
    const startDow = new Date(firstParts[0], firstParts[1] - 1, firstParts[2]).getDay();
    const leading = Array.from({ length: startDow }, () => `<div class="cal-empty" aria-hidden="true"></div>`).join('');
    const totalCells = startDow + dates.length;
    const trailingCount = (7 - (totalCells % 7)) % 7;
    const trailing = Array.from({ length: trailingCount }, () => `<div class="cal-empty" aria-hidden="true"></div>`).join('');

    const cells = dates.map((d, idx) => {
      const en = getEntry(staff, d.key);
      const { duty, ot } = calcRow(en);
      const isWeekend = d.dayName === 'Saturday' || d.dayName === 'Sunday';
      const isFuture = d.key > todayInfo.key;
      const isSel = selectMode && selectedKeys.has(d.key);
      const statusText = duty === 0 ? t('statusOff') : (ot > 0 ? t('statusDutyOt', { ot }) : t('statusOneDuty'));
      const cls = [
        'cal-cell',
        isWeekend ? 'is-weekend' : '',
        isFuture ? 'is-future' : '',
        duty > 0 ? 'is-marked' : '',
        d.isToday ? 'is-today' : '',
        isSel ? 'is-selected' : ''
      ].filter(Boolean).join(' ');
      return `
        <button
          type="button"
          class="${cls}"
          style="--cal-i:${idx};"
          data-key="${d.key}"
          aria-label="${escapeHTML(`${d.dayNum} ${d.monthShort}, ${getDayNameLoc(d.dayName)}, ${statusText}`)}"
          ${isReadOnlyRemote && !selectMode ? 'data-readonly="1"' : ''}
        >
          ${isSel ? '<span class="cal-sel-check" aria-hidden="true">✓</span>' : ''}
          ${en.note ? '<span class="cal-note-dot" aria-hidden="true"></span>' : ''}
          ${d.isToday ? '<span class="cal-today-dot" aria-hidden="true"></span>' : ''}
          <span class="cal-day-num">${d.dayNum}</span>
          <span class="cal-badges">${getCalendarBadgesMarkup(duty, ot)}</span>
        </button>
      `;
    }).join('');

    return `
      <section class="calendar-wrap" aria-label="${escapeHTML(t('ariaCycleCalGrid'))}">
        <div class="cal-weekdays" aria-hidden="true">
          ${(t('weekdays')).map(wd => `<span class="cal-weekday">${escapeHTML(wd)}</span>`).join('')}
        </div>
        <div class="cal-grid ${selectMode ? 'is-select-mode' : ''}" id="calGrid">
          ${leading}${cells}${trailing}
        </div>
      </section>
    `;
  }

  function renderSheet(root, staff, isReadOnlyRemote) {
    document.body.dataset.view = 'sheet';
    const totals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    activeCycleDates = totals.dates;
    syncChrome();

    const funOn = !isReadOnlyRemote && isFunEnabled();
    const cacheKey = `${isReadOnlyRemote ? 'remote' : 'local'}_${staff.id}_${state.activeYear}_${state.activeCycle}`;
    const cachedHero = heroPrevCache.get(cacheKey);
    const startSalary = cachedHero ? cachedHero.salary : totals.salary;
    const startDuty = cachedHero ? cachedHero.duty : totals.totalDuty;
    const startOt = cachedHero ? cachedHero.ot : totals.totalOt;
    const startActive = cachedHero ? cachedHero.active : totals.activeDays;

    const progressMeta = funOn ? getCycleProgressMeta(state.activeYear, state.activeCycle, totals.dates) : null;
    const streakInfo = funOn ? calcStreakInfo(staff) : null;
    const insightsData = funOn ? calcInsightsData(staff, state.activeYear, state.activeCycle, totals) : null;

    const missedDays = isReadOnlyRemote ? [] : getMissedPastDays(staff, totals.dates);
    let lastMarkedKey = 'none';
    if (staff && staff.records) {
      const markedKeys = Object.keys(staff.records).filter(k => calcRow(getEntry(staff, k)).duty > 0).sort();
      if (markedKeys.length) lastMarkedKey = markedKeys[markedKeys.length - 1];
    }
    const missedSig = `${staff.id}_${state.activeYear}_${state.activeCycle}_${lastMarkedKey}`;
    const showMissed = !selectMode && missedDays.length > 0 && uiStoreGet(UI_MISSED_DISMISS_KEY, '') !== missedSig;
    const breakdownText = `${totals.totalDuty} ${t('dutyWord')} × ${formatINR(staff.dutyRate)} + ${totals.totalOt} ${t('otWord')} × ${formatINR(staff.otRate)}`;

    const heroHtml = `
      <section class="hero-card" id="heroCard" aria-label="${escapeHTML(t('ariaCycleSummary'))}">
        ${funOn && progressMeta ? `
          <div class="hero-greet-row">
            <span class="hero-greet">${escapeHTML(getTimeGreeting(staff.name))}</span>
            <span class="hero-cycle-progress-txt">${escapeHTML(progressMeta.text)}</span>
          </div>
          <div class="hero-progress-track" aria-hidden="true">
            <div class="hero-progress-fill" style="width:${progressMeta.pct}%;"></div>
          </div>
        ` : ''}
        <div class="hero-top">
          <div>
            <div class="hero-label">${escapeHTML(t('estSalary'))} (${CYCLES[state.activeCycle].label} ${state.activeYear})</div>
            <div class="hero-amount-wrap" id="heroAmountWrap">
              <div class="hero-amount" id="kpiSalary"><span class="hero-currency">₹</span>${escapeHTML(formatINR(startSalary).slice(1))}</div>
            </div>
          </div>
          <button type="button" id="heroRatesChip" class="hero-rates-chip" ${isReadOnlyRemote ? 'disabled' : ''} aria-label="${escapeHTML(t('ariaEditRates'))}">
            ${escapeHTML(t('dutyWord'))} ${formatINR(staff.dutyRate)} &middot; ${escapeHTML(t('otWord'))} ${formatINR(staff.otRate)}${isReadOnlyRemote ? '' : ' <span aria-hidden="true">✎</span>'}
          </button>
        </div>
        <div class="hero-metrics">
          <div class="hero-metric">
            <span class="hero-metric-label"><span class="metric-dot is-ok" aria-hidden="true"></span>${escapeHTML(t('totalDuty'))}</span>
            <span class="hero-metric-val" id="kpiDuty">${startDuty}</span>
          </div>
          <div class="hero-metric">
            <span class="hero-metric-label"><span class="metric-dot is-ot" aria-hidden="true"></span>${escapeHTML(t('totalOt'))}</span>
            <span class="hero-metric-val" id="kpiOt">${startOt}</span>
          </div>
          <div class="hero-metric">
            <span class="hero-metric-label"><span class="metric-dot is-ink" aria-hidden="true"></span>${escapeHTML(t('activeDays'))}</span>
            <span class="hero-metric-val" id="kpiActive">${startActive}</span>
          </div>
        </div>
        <div class="hero-meta-row">
          <span class="hero-breakdown" id="kpiBreakdown">${escapeHTML(breakdownText)}</span>
        </div>
        ${!isReadOnlyRemote ? (() => {
          const g = getStaffGoal(staff.id);
          const hasGoal = g.duty > 0 || g.salary > 0;
          const pctSalary = g.salary > 0 ? Math.min(100, Math.round((totals.salary / g.salary) * 100)) : -1;
          const pctDuty = g.duty > 0 ? Math.min(100, Math.round((totals.totalDuty / g.duty) * 100)) : -1;
          const mainPct = pctSalary >= 0 ? pctSalary : (pctDuty >= 0 ? pctDuty : 0);
          const goalTitle = !hasGoal
            ? t('setGoalShort')
            : (g.salary > 0 && g.duty > 0
              ? `${totals.totalDuty}/${g.duty} ${t('dutyWord')} · ${formatINR(totals.salary)} / ${formatINR(g.salary)}`
              : (g.salary > 0
                ? `${formatINR(totals.salary)} / ${formatINR(g.salary)}`
                : `${totals.totalDuty} / ${g.duty} ${t('dutyWord')}`));
          return `
            <button type="button" id="heroGoalBtn" class="hero-goal-row" aria-label="${escapeHTML(t('ariaEditGoal'))}">
              <div class="hero-goal-copy">
                <span class="hero-goal-title" id="heroGoalTitle">${escapeHTML(goalTitle)}</span>
                ${hasGoal ? `<div class="hero-goal-bar" aria-hidden="true"><div class="hero-goal-fill" id="heroGoalFill" style="width:${mainPct}%;"></div></div>` : ''}
              </div>
              <span class="hero-goal-pct" id="heroGoalPct">${hasGoal ? `${mainPct}%` : escapeHTML(t('setArrow'))}</span>
            </button>
          `;
        })() : ''}
      </section>
      ${funOn && !selectMode ? `<div id="engagementLiveHost">${renderStreakMarkup(streakInfo)}${renderInsightsMarkup(insightsData, totals, staff)}</div>` : ''}
    `;

    const todayObj = totals.dates.find(d => d.isToday);
    const todayQuickHtml = (!isReadOnlyRemote && !selectMode && todayObj) ? (() => {
      const tEn = getEntry(staff, todayObj.key);
      const { duty: tDuty, ot: tOt } = calcRow(tEn);
      const tSub = tDuty === 0 ? t('tapShiftToday') : (tOt > 0 ? `${t('loggedPrefix')}: ${tDuty} ${t('dutyWord')} + ${tOt} ${t('otWord')}` : `${t('loggedPrefix')}: ${tDuty} ${t('dutyWord')}`);
      return `
        <div class="today-quick-card" id="todayQuickCard" role="region" aria-label="${escapeHTML(t('ariaQuickToday'))}">
          <div class="today-quick-meta">
            <div class="today-quick-title">${escapeHTML(t('todayWord'))} · ${escapeHTML(`${todayObj.dayNum} ${todayObj.monthShort}`)}</div>
            <div class="today-quick-sub" id="todayQuickSub">${escapeHTML(tSub)}</div>
          </div>
          <div class="today-quick-btns">
            ${['a', 'b', 'c'].map(s => `
              <button type="button" class="today-pill-btn ${tEn[s] ? 'is-on' : ''}" data-today-shift="${s}" data-today-key="${todayObj.key}" aria-pressed="${tEn[s] ? 'true' : 'false'}" aria-label="${escapeHTML(t('ariaToggleShiftToday', { s: s.toUpperCase() }))}">
                ${s.toUpperCase()}
              </button>
            `).join('')}
          </div>
        </div>
      `;
    })() : '';

    const missedHtml = showMissed ? `
      <div class="missed-banner" id="missedBanner" role="region" aria-label="${escapeHTML(t('notMarkedPast'))}">
        <button type="button" id="fillMissedBtn" class="missed-banner-btn"><span class="missed-banner-text">${escapeHTML(formatMissedDaysLabel(missedDays))}</span></button>
        <button type="button" id="dismissMissedBtn" class="missed-banner-dismiss" aria-label="${escapeHTML(t('ariaDismissMissed'))}">✕</button>
      </div>
    ` : '';

    const viewSwitchHtml = `
      <div class="view-switch-row">
        <div class="view-switch-seg" role="tablist" aria-label="${escapeHTML(t('ariaViewMode'))}">
          <button type="button" role="tab" class="view-seg-btn ${uiView === 'calendar' ? 'is-active' : ''}" data-ui-view="calendar" aria-selected="${uiView === 'calendar' ? 'true' : 'false'}">${escapeHTML(t('calendar'))}</button>
          <button type="button" role="tab" class="view-seg-btn ${uiView === 'list' ? 'is-active' : ''}" data-ui-view="list" aria-selected="${uiView === 'list' ? 'true' : 'false'}">${escapeHTML(t('list'))}</button>
        </div>
        ${missedHtml}
      </div>
    `;

    const shortcutsHtml = selectMode ? `
      <div class="select-shortcuts-bar" aria-label="${escapeHTML(t('ariaSelectShortcuts'))}">
        <button type="button" class="shortcut-chip" data-sel-shortcut="unmarked-past">${escapeHTML(t('notMarkedPast'))}</button>
        <button type="button" class="shortcut-chip" data-sel-shortcut="this-week">${escapeHTML(t('thisWeek'))}</button>
        <button type="button" class="shortcut-chip" data-sel-shortcut="all">${escapeHTML(t('allDays'))}</button>
        <button type="button" class="shortcut-chip" data-sel-shortcut="clear">${escapeHTML(t('clearSelection'))}</button>
      </div>
    ` : '';

    const listHtml = `
      <!-- Mobile-First Day Cards -->
      <section class="day-cards-list" aria-label="${escapeHTML(t('ariaDailyCards'))}">
        ${totals.dates.map(d => {
          const en = getEntry(staff, d.key);
          const { duty, ot } = calcRow(en);
          const isWeekend = d.dayName === 'Saturday' || d.dayName === 'Sunday';
          const isSel = selectMode && selectedKeys.has(d.key);
          const cls = ['day-card', isWeekend ? 'is-weekend' : '', d.isToday ? 'is-today' : '', duty > 0 ? 'is-marked' : '', isSel ? 'is-selected' : ''].filter(Boolean).join(' ');
          return `
            <article class="${cls}" data-key="${d.key}">
              <div class="day-card-top">
                <button type="button" class="day-card-date-btn" data-open-day="${d.key}" ${isReadOnlyRemote ? 'disabled' : ''} aria-label="${escapeHTML(t('ariaEditDay', { date: `${d.dayNum} ${d.monthShort}`, day: getDayNameLoc(d.dayName) }))}">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="day-date-main">${d.dayNum} ${d.monthShort}</span>
                    <span class="day-name-sub">${escapeHTML(getDayNameLoc(d.dayName))}</span>
                    ${d.isToday ? `<span class="today-badge">${escapeHTML(t('todayWord'))}</span>` : ''}
                  </div>
                </button>
                <div class="day-status-wrap">${getStatusChipMarkup(duty, ot)}</div>
              </div>
              <div class="day-card-bottom">
                <div class="shift-chips-group">
                  <button type="button" class="shift-toggle-btn ${en.a ? 'is-on' : ''}" data-shift="a" ${isReadOnlyRemote ? 'disabled' : ''} aria-pressed="${en.a ? 'true' : 'false'}" aria-label="${escapeHTML(t('ariaShiftDay', { s: 'A', date: `${d.dayNum} ${d.monthShort}` }))}">
                    <span class="shift-mark-icon">${en.a ? '✓' : ''}</span><span>A</span>
                  </button>
                  <button type="button" class="shift-toggle-btn ${en.b ? 'is-on' : ''}" data-shift="b" ${isReadOnlyRemote ? 'disabled' : ''} aria-pressed="${en.b ? 'true' : 'false'}" aria-label="${escapeHTML(t('ariaShiftDay', { s: 'B', date: `${d.dayNum} ${d.monthShort}` }))}">
                    <span class="shift-mark-icon">${en.b ? '✓' : ''}</span><span>B</span>
                  </button>
                  <button type="button" class="shift-toggle-btn ${en.c ? 'is-on' : ''}" data-shift="c" ${isReadOnlyRemote ? 'disabled' : ''} aria-pressed="${en.c ? 'true' : 'false'}" aria-label="${escapeHTML(t('ariaShiftDay', { s: 'C', date: `${d.dayNum} ${d.monthShort}` }))}">
                    <span class="shift-mark-icon">${en.c ? '✓' : ''}</span><span>C</span>
                  </button>
                </div>
                <button type="button" class="day-note-trigger ${en.note ? 'has-note' : ''}" data-open-day="${d.key}" ${isReadOnlyRemote ? 'disabled' : ''} aria-label="${escapeHTML(t('ariaNoteForDay', { date: `${d.dayNum} ${d.monthShort}` }))}">
                  <span class="day-note-text">${en.note ? escapeHTML(en.note) : escapeHTML(isReadOnlyRemote ? t('noNote') : t('addNotePrompt'))}</span>
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </section>

      <!-- Mobile Cycle Footer Summary -->
      <div class="cycle-footer-card">
        <div>
          <div class="hero-metric-label">${escapeHTML(t('totalLabel'))} (${CYCLES[state.activeCycle].label})</div>
          <div class="mono amt-nowrap" style="font-weight:700;color:var(--ink);" id="mobFootSalary">${formatINR(totals.salary)}</div>
        </div>
        <div class="mono" style="font-size:0.875rem;color:var(--muted);">
          ${escapeHTML(t('dutyWord'))} <strong style="color:var(--ink);" id="mobFootDuty">${totals.totalDuty}</strong> &middot;
          ${escapeHTML(t('otWord'))} <strong style="color:var(--ink);" id="mobFootOt">${totals.totalOt}</strong>
        </div>
      </div>

      <!-- Desktop Table View -->
      <div class="desktop-ledger-wrap">
        <table class="ledger">
          <thead>
            <tr>
              <th>${escapeHTML(t('dateCol'))}</th>
              <th>${escapeHTML(t('dayCol'))}</th>
              <th class="center">A</th>
              <th class="center">B</th>
              <th class="center">C</th>
              <th class="right">${escapeHTML(t('dutyWord'))}</th>
              <th class="right">${escapeHTML(t('otWord'))}</th>
              <th>${escapeHTML(t('noteLabel'))}</th>
            </tr>
          </thead>
          <tbody>
            ${totals.dates.map(d => {
              const en = getEntry(staff, d.key);
              const { duty, ot } = calcRow(en);
              const isWeekend = d.dayName === 'Saturday' || d.dayName === 'Sunday';
              const cls = [isWeekend ? 'is-weekend' : '', d.isToday ? 'is-today' : '', duty > 0 ? 'is-marked' : ''].filter(Boolean).join(' ');
              return `
                <tr class="${cls}" data-key="${d.key}">
                  <td class="mono date-cell">
                    <button type="button" class="btn-quiet" data-open-day="${d.key}" ${isReadOnlyRemote ? 'disabled' : ''} style="padding:4px 8px;min-height:44px;color:inherit;font-weight:600;">
                      ${d.dayNum} ${d.monthShort}${d.isToday ? `<span class="today-badge">${escapeHTML(t('todayWord'))}</span>` : ''}
                    </button>
                  </td>
                  <td>${escapeHTML(getDayNameLoc(d.dayName))}</td>
                  <td class="center"><label class="shift-label"><input type="checkbox" class="shift-cb" data-shift="a" ${en.a ? 'checked' : ''} ${isReadOnlyRemote ? 'disabled' : ''} aria-label="${escapeHTML(t('ariaShiftDay', { s: 'A', date: `${d.dayNum} ${d.monthShort}` }))}" /></label></td>
                  <td class="center"><label class="shift-label"><input type="checkbox" class="shift-cb" data-shift="b" ${en.b ? 'checked' : ''} ${isReadOnlyRemote ? 'disabled' : ''} aria-label="${escapeHTML(t('ariaShiftDay', { s: 'B', date: `${d.dayNum} ${d.monthShort}` }))}" /></label></td>
                  <td class="center"><label class="shift-label"><input type="checkbox" class="shift-cb" data-shift="c" ${en.c ? 'checked' : ''} ${isReadOnlyRemote ? 'disabled' : ''} aria-label="${escapeHTML(t('ariaShiftDay', { s: 'C', date: `${d.dayNum} ${d.monthShort}` }))}" /></label></td>
                  <td class="right mono duty-cell">${duty}</td>
                  <td class="right mono ot-cell">${ot}</td>
                  <td><input type="text" class="note-input" data-note="1" value="${escapeHTML(en.note || '')}" ${isReadOnlyRemote ? 'disabled' : ''} placeholder="—" /></td>
                </tr>
              `;
            }).join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="5">${escapeHTML(t('totalLabel'))} (${CYCLES[state.activeCycle].label})</td>
              <td class="right mono" id="footDuty">${totals.totalDuty}</td>
              <td class="right mono" id="footOt">${totals.totalOt}</td>
              <td class="mono amt-nowrap" style="font-weight:700;color:var(--ink);" id="footSalary">${formatINR(totals.salary)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    root.innerHTML = `
      <div class="view-stage">
        ${isReadOnlyRemote ? (() => {
          const rPhoto = getRemoteStaffPhotoSrc(staff);
          return `
            <div class="remote-banner" role="region" aria-label="${escapeHTML(t('ariaSyncedBanner'))}">
              <div class="remote-banner-left">
                <button type="button" id="remoteBannerAvatarBtn" class="remote-banner-avatar" aria-label="${escapeHTML(t('ariaViewPhotoFor', { name: staff.name }))}">
                  ${renderAvatarMarkup(rPhoto, getInitials(staff.name))}
                </button>
                <div>
                  <div class="remote-banner-text">${escapeHTML(staff.name)} · ${escapeHTML(t('syncedReadOnly'))}</div>
                  <div class="remote-banner-sub">${escapeHTML(t('fromLabel'))} ${escapeHTML(staff.ownerEmail || t('staffAccountFallback'))}</div>
                </div>
              </div>
              <button type="button" id="backToOverviewBtn" class="btn-primary" style="min-height:40px;padding:6px 14px;">${escapeHTML(t('backToOverview'))}</button>
            </div>
          `;
        })() : renderStaffAndNavBar(staff)}

        ${renderCycleNavigator(isReadOnlyRemote, false)}

        ${uiView === 'calendar' ? `
          <div class="sheet-cal-layout">
            <div class="sheet-cal-sidebar">
              ${heroHtml}
            </div>
            <div>
              ${todayQuickHtml}
              ${viewSwitchHtml}
              ${shortcutsHtml}
              ${renderCalendarMarkup(staff, totals.dates, isReadOnlyRemote)}
            </div>
          </div>
        ` : `
          ${heroHtml}
          ${todayQuickHtml}
          ${viewSwitchHtml}
          ${shortcutsHtml}
          ${listHtml}
        `}
      </div>
    `;

    /* Animate hero numbers smoothly from cached values & keep sticky summary bar synced */
    animateCountUp(document.getElementById('kpiSalary'), totals.salary, formatINR, startSalary);
    animateCountUp(document.getElementById('kpiDuty'), totals.totalDuty, null, startDuty);
    animateCountUp(document.getElementById('kpiOt'), totals.totalOt, null, startOt);
    animateCountUp(document.getElementById('kpiActive'), totals.activeDays, null, startActive);
    heroPrevCache.set(cacheKey, { salary: totals.salary, duty: totals.totalDuty, ot: totals.totalOt, active: totals.activeDays });
    const sSal = document.getElementById('stickySalary');
    const sDut = document.getElementById('stickyDuty');
    const sOt = document.getElementById('stickyOt');
    if (sSal) sSal.textContent = formatINR(totals.salary);
    if (sDut) sDut.textContent = String(totals.totalDuty);
    if (sOt) sOt.textContent = String(totals.totalOt);
    setupHeroObserver();

    bindToolbarEvents(isReadOnlyRemote);
    bindInsightInteractions(root);
    document.getElementById('backToOverviewBtn')?.addEventListener('click', () => {
      inspectedRemoteStaff = null;
      state.viewMode = 'overview';
      render();
    });
    document.getElementById('remoteBannerAvatarBtn')?.addEventListener('click', () => {
      openPhotoViewer(getRemoteStaffPhotoSrc(staff), staff.name, staff.ownerEmail || t('staffAccountFallback'));
    });
    document.getElementById('heroGoalBtn')?.addEventListener('click', () => {
      if (!isReadOnlyRemote) openGoalSheet(staff);
    });
    root.querySelectorAll('.today-pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (isReadOnlyRemote) return;
        const s = btn.dataset.todayShift;
        const tKey = btn.dataset.todayKey;
        if (!s || !tKey) return;
        const cur = getEntry(staff, tKey);
        setEntry(staff, tKey, { [s]: !cur[s] });
        haptic(8);
        syncRowAndTotals(staff, tKey);
      });
    });
    document.getElementById('heroRatesChip')?.addEventListener('click', () => {
      if (!isReadOnlyRemote) openModal('rename');
    });
    document.querySelectorAll('[data-ui-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextView = btn.dataset.uiView === 'list' ? 'list' : 'calendar';
        if (nextView === uiView) return;
        uiView = nextView;
        uiStoreSet(UI_VIEW_KEY, uiView);
        haptic(6);
        render();
      });
    });

    document.getElementById('fillMissedBtn')?.addEventListener('click', () => {
      enterSelectMode(missedDays.map(d => d.key));
    });
    document.getElementById('dismissMissedBtn')?.addEventListener('click', () => {
      uiStoreSet(UI_MISSED_DISMISS_KEY, missedSig);
      document.getElementById('missedBanner')?.remove();
    });

    document.querySelectorAll('[data-sel-shortcut]').forEach(btn => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.selShortcut;
        const todayInfo = getTodayKeyAndCycle();
        haptic(8);
        if (kind === 'clear') {
          selectedKeys.clear();
        } else if (kind === 'all') {
          totals.dates.forEach(d => selectedKeys.add(d.key));
        } else if (kind === 'unmarked-past') {
          totals.dates.forEach(d => {
            if (d.key <= todayInfo.key && calcRow(getEntry(staff, d.key)).duty === 0) {
              selectedKeys.add(d.key);
            }
          });
        } else if (kind === 'this-week') {
          const anchor = totals.dates.find(d => d.key === todayInfo.key) || totals.dates[0];
          if (anchor) {
            const p = anchor.key.split('-').map(Number);
            const dt = new Date(p[0], p[1] - 1, p[2]);
            const start = new Date(dt);
            start.setDate(dt.getDate() - dt.getDay());
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            const fmt = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
            const sKey = fmt(start);
            const eKey = fmt(end);
            totals.dates.forEach(d => {
              if (d.key >= sKey && d.key <= eKey) selectedKeys.add(d.key);
            });
          }
        }
        syncSelectionUI();
      });
    });

    const dateLookup = {};
    totals.dates.forEach(d => { dateLookup[d.key] = d; });

    /* Calendar Cell Tap, Long-Press (350ms), and Drag-to-Select */
    const calGrid = document.getElementById('calGrid');
    if (calGrid && !isReadOnlyRemote) {
      let longPressTimer = null;
      let longPressTriggered = false;
      let pressStartX = 0;
      let pressStartY = 0;
      let dragSelecting = false;
      let dragTargetVal = true;
      let dragLastKey = null;

      calGrid.addEventListener('pointerdown', e => {
        const cell = e.target.closest('.cal-cell[data-key]');
        if (!cell) return;
        const key = cell.dataset.key;
        pressStartX = e.clientX;
        pressStartY = e.clientY;
        longPressTriggered = false;

        if (selectMode) {
          dragSelecting = true;
          dragLastKey = key;
          dragTargetVal = !selectedKeys.has(key);
          toggleDaySelection(key, dragTargetVal);
          if (e.pointerType !== 'mouse') {
            try { calGrid.setPointerCapture(e.pointerId); } catch {}
          }
          return;
        }

        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          longPressTriggered = true;
          enterSelectMode([key]);
        }, 350);
      });

      calGrid.addEventListener('pointermove', e => {
        if (longPressTimer) {
          if (Math.hypot(e.clientX - pressStartX, e.clientY - pressStartY) > 10) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
          }
        }
        if (!selectMode) {
          dragSelecting = false;
          return;
        }
        if (dragSelecting) {
          const target = document.elementFromPoint(e.clientX, e.clientY);
          const cell = target && target.closest('.cal-cell[data-key]');
          if (cell && cell.dataset.key !== dragLastKey) {
            dragLastKey = cell.dataset.key;
            toggleDaySelection(dragLastKey, dragTargetVal);
          }
        }
      });

      const cancelLongPress = () => {
        if (longPressTimer) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
        dragSelecting = false;
      };
      calGrid.addEventListener('pointerup', cancelLongPress);
      calGrid.addEventListener('pointercancel', cancelLongPress);
      calGrid.addEventListener('lostpointercapture', cancelLongPress);

      calGrid.addEventListener('click', e => {
        const cell = e.target.closest('.cal-cell[data-key]');
        if (!cell) return;
        if (longPressTriggered) {
          longPressTriggered = false;
          return;
        }
        if (selectMode) {
          if (e.detail === 0) {
            toggleDaySelection(cell.dataset.key);
          }
          return;
        }
        const d = dateLookup[cell.dataset.key];
        if (d) {
          haptic(8);
          openDaySheet(d);
        }
      });
    }

    if (isReadOnlyRemote) return;

    /* Mobile day card shift buttons & Select Mode card tap */
    root.querySelector('.day-cards-list')?.addEventListener('click', e => {
      if (!selectMode) return;
      const card = e.target.closest('.day-card[data-key]');
      if (card) {
        toggleDaySelection(card.dataset.key);
      }
    });

    root.querySelectorAll('.shift-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (selectMode) return;
        const card = btn.closest('.day-card');
        const key = card.dataset.key;
        const shift = btn.dataset.shift;
        const prev = Object.assign({}, getEntry(staff, key));
        const prevTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
        setEntry(staff, key, { [shift]: !prev[shift] });
        haptic(10);
        syncRowAndTotals(staff, key);
        const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
        handlePostMutationFeedback(staff, prevTotals, nextTotals, t(!prev[shift] ? 'toastShiftMarked' : 'toastShiftCleared', { shift: shift.toUpperCase() }), () => {
          setEntry(staff, key, prev);
          syncRowAndTotals(staff, key);
        });
      });
    });

    /* Open Day Entry Bottom Sheet */
    root.querySelectorAll('[data-open-day]').forEach(el => {
      el.addEventListener('click', () => {
        if (selectMode) return;
        const d = dateLookup[el.dataset.openDay];
        if (d) {
          haptic(8);
          openDaySheet(d);
        }
      });
    });

    /* Desktop table checkboxes & notes */
    root.querySelectorAll('input.shift-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const tr = cb.closest('tr');
        const key = tr.dataset.key;
        const shift = cb.dataset.shift;
        const prev = Object.assign({}, getEntry(staff, key));
        const prevTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
        setEntry(staff, key, { [shift]: cb.checked });
        haptic(10);
        syncRowAndTotals(staff, key);
        const nextTotals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
        handlePostMutationFeedback(staff, prevTotals, nextTotals, t(cb.checked ? 'toastShiftMarked' : 'toastShiftCleared', { shift: shift.toUpperCase() }), () => {
          setEntry(staff, key, prev);
          syncRowAndTotals(staff, key);
        });
      });
    });

    root.querySelectorAll('input.note-input').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.closest('tr').dataset.key;
        const prev = Object.assign({}, getEntry(staff, key));
        setEntry(staff, key, { note: inp.value.trim() });
        syncRowAndTotals(staff, key);
        showToast(t('toastNoteSaved'), () => {
          setEntry(staff, key, prev);
          syncRowAndTotals(staff, key);
        });
      });
    });
  }

  function updateLiveTotals(staff) {
    const totals = calcCycleTotals(staff, state.activeYear, state.activeCycle);
    const cacheKey = `${inspectedRemoteStaff ? 'remote' : 'local'}_${staff.id}_${state.activeYear}_${state.activeCycle}`;
    const prevCached = heroPrevCache.get(cacheKey);
    animateCountUp(document.getElementById('kpiSalary'), totals.salary, formatINR, prevCached ? prevCached.salary : undefined);
    animateCountUp(document.getElementById('kpiDuty'), totals.totalDuty, null, prevCached ? prevCached.duty : undefined);
    animateCountUp(document.getElementById('kpiOt'), totals.totalOt, null, prevCached ? prevCached.ot : undefined);
    animateCountUp(document.getElementById('kpiActive'), totals.activeDays, null, prevCached ? prevCached.active : undefined);
    heroPrevCache.set(cacheKey, { salary: totals.salary, duty: totals.totalDuty, ot: totals.totalOt, active: totals.activeDays });
    const sSal = document.getElementById('stickySalary');
    const sDut = document.getElementById('stickyDuty');
    const sOt = document.getElementById('stickyOt');
    if (sSal) sSal.textContent = formatINR(totals.salary);
    if (sDut) sDut.textContent = String(totals.totalDuty);
    if (sOt) sOt.textContent = String(totals.totalOt);
    const bd = document.getElementById('kpiBreakdown');
    if (bd) bd.textContent = `${totals.totalDuty} ${t('dutyWord')} × ${formatINR(staff.dutyRate)} + ${totals.totalOt} ${t('otWord')} × ${formatINR(staff.otRate)}`;
    const footDuty = document.getElementById('footDuty');
    const footOt = document.getElementById('footOt');
    const footSalary = document.getElementById('footSalary');
    const mobDuty = document.getElementById('mobFootDuty');
    const mobOt = document.getElementById('mobFootOt');
    const mobSalary = document.getElementById('mobFootSalary');
    if (footDuty) footDuty.textContent = totals.totalDuty;
    if (footOt) footOt.textContent = totals.totalOt;
    if (footSalary) footSalary.textContent = formatINR(totals.salary);
    if (mobDuty) mobDuty.textContent = totals.totalDuty;
    if (mobOt) mobOt.textContent = totals.totalOt;
    if (mobSalary) mobSalary.textContent = formatINR(totals.salary);

    if (!inspectedRemoteStaff) {
      const g = getStaffGoal(staff.id);
      const hasGoal = g.duty > 0 || g.salary > 0;
      const pctSalary = g.salary > 0 ? Math.min(100, Math.round((totals.salary / g.salary) * 100)) : -1;
      const pctDuty = g.duty > 0 ? Math.min(100, Math.round((totals.totalDuty / g.duty) * 100)) : -1;
      const mainPct = pctSalary >= 0 ? pctSalary : (pctDuty >= 0 ? pctDuty : 0);
      const goalTitleEl = document.getElementById('heroGoalTitle');
      const goalFillEl = document.getElementById('heroGoalFill');
      const goalPctEl = document.getElementById('heroGoalPct');
      if (goalTitleEl) {
        goalTitleEl.textContent = !hasGoal
          ? t('setGoalShort')
          : (g.salary > 0 && g.duty > 0
            ? `${totals.totalDuty}/${g.duty} ${t('dutyWord')} · ${formatINR(totals.salary)} / ${formatINR(g.salary)}`
            : (g.salary > 0
              ? `${formatINR(totals.salary)} / ${formatINR(g.salary)}`
              : `${totals.totalDuty} / ${g.duty} ${t('dutyWord')}`));
      }
      if (goalFillEl) goalFillEl.style.width = `${mainPct}%`;
      if (goalPctEl) goalPctEl.textContent = hasGoal ? `${mainPct}%` : t('setArrow');

      const todayCard = document.getElementById('todayQuickCard');
      if (todayCard) {
        const firstBtn = todayCard.querySelector('.today-pill-btn[data-today-key]');
        const tKey = firstBtn ? firstBtn.dataset.todayKey : '';
        if (tKey) {
          const tEn = getEntry(staff, tKey);
          const { duty: tDuty, ot: tOt } = calcRow(tEn);
          const subEl = document.getElementById('todayQuickSub');
          if (subEl) subEl.textContent = tDuty === 0 ? t('tapShiftToday') : (tOt > 0 ? `${t('loggedPrefix')}: ${tDuty} ${t('dutyWord')} + ${tOt} ${t('otWord')}` : `${t('loggedPrefix')}: ${tDuty} ${t('dutyWord')}`);
          todayCard.querySelectorAll('.today-pill-btn').forEach(btn => {
            const s = btn.dataset.todayShift;
            const on = !!tEn[s];
            btn.classList.toggle('is-on', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
      }
    }

    const engHost = document.getElementById('engagementLiveHost');
    if (engHost && !inspectedRemoteStaff && isFunEnabled() && !selectMode) {
      const streakInfo = calcStreakInfo(staff);
      const insightsData = calcInsightsData(staff, state.activeYear, state.activeCycle, totals);
      engHost.innerHTML = `${renderStreakMarkup(streakInfo)}${renderInsightsMarkup(insightsData, totals, staff)}`;
      bindInsightInteractions(engHost);
    }
  }

  function buildAdminOverviewList() {
    const merged = [];
    const seenDocIds = new Set();
    adminRemoteSheets.forEach(rs => {
      seenDocIds.add(rs.docId);
      const isOwnLocal = authUser && rs.ownerUid === authUser.uid
        ? state.staff.find(s => sanitizeStaffId(s.id) === rs.staffId)
        : null;
      const prof = adminProfileCache.get(rs.ownerUid);
      const ownerDisp = prof && prof.displayName ? prof.displayName.trim() : '';
      const ownerLabel = isOwnLocal
        ? t('ownerSheetSynced')
        : (ownerDisp && ownerDisp.toLowerCase() !== String(rs.name || '').trim().toLowerCase()
          ? `${ownerDisp} · ${rs.ownerEmail || t('syncedStaffFallback')}`
          : (rs.ownerEmail || t('syncedStaffFallback')));
      merged.push({
        staff: isOwnLocal || rs,
        localId: isOwnLocal ? isOwnLocal.id : null,
        remoteStaff: isOwnLocal ? null : rs,
        ownerLabel,
        keyId: rs.docId
      });
    });
    state.staff.forEach(ls => {
      const docId = authUser ? getCloudDocId(authUser.uid, ls.id) : null;
      if (docId && seenDocIds.has(docId)) return;
      merged.push({
        staff: ls,
        localId: ls.id,
        remoteStaff: null,
        ownerLabel: t('ownerLocalSheet'),
        keyId: ls.id
      });
    });
    return merged;
  }

  function renderOverview(root, activeStaff) {
    if (!isCurrentUserAdmin()) {
      state.viewMode = 'sheet';
      if (activeStaff) {
        renderSheet(root, activeStaff, false);
      } else {
        renderOnboarding(root);
      }
      return;
    }
    document.body.dataset.view = 'overview';
    ensureAdminOverviewListener();
    setupHeroObserver();
    syncChrome();

    const todayKey = getTodayKeyAndCycle().key;
    const prevSearch = document.getElementById('ovSearchInput');
    const wasSearchFocused = prevSearch && document.activeElement === prevSearch;
    const prevSelStart = wasSearchFocused ? prevSearch.selectionStart : null;
    const prevSelEnd = wasSearchFocused ? prevSearch.selectionEnd : null;

    const combined = buildAdminOverviewList();
    const remoteToHydrate = combined.filter(item => item.remoteStaff).map(item => item.remoteStaff);
    if (remoteToHydrate.length) {
      hydrateAdminRemotePhotos(remoteToHydrate, false);
    }
    const allRows = combined.map(item => {
      const t = calcCycleTotals(item.staff, state.activeYear, state.activeCycle);
      const todayRec = item.staff.records && item.staff.records[todayKey];
      const markedToday = !!(todayRec && (todayRec.a || todayRec.b || todayRec.c));
      const photoSrc = item.localId
        ? (getStaffPhotoSrc(item.staff) || getAccountPhotoSrc())
        : getRemoteStaffPhotoSrc(item.remoteStaff);
      return { ...item, ...t, markedToday, photoSrc };
    });

    const grandSalary = allRows.reduce((a, r) => a + r.salary, 0);
    const grandDuty = allRows.reduce((a, r) => a + r.totalDuty, 0);
    const grandOt = allRows.reduce((a, r) => a + r.totalOt, 0);
    const markedTodayCount = allRows.filter(r => r.markedToday).length;
    const avgSalary = allRows.length ? Math.round(grandSalary / allRows.length) : 0;

    const needle = (adminSearchQuery || '').trim().toLowerCase();
    const rows = allRows
      .filter(r => {
        if (!needle) return true;
        return (r.staff.name || '').toLowerCase().includes(needle)
          || (r.ownerLabel || '').toLowerCase().includes(needle);
      })
      .sort((a, b) => {
        if (adminSortMode === 'duty') return b.totalDuty - a.totalDuty || b.salary - a.salary;
        if (adminSortMode === 'ot') return b.totalOt - a.totalOt || b.salary - a.salary;
        if (adminSortMode === 'name') return String(a.staff.name || '').localeCompare(String(b.staff.name || ''));
        return b.salary - a.salary;
      });

    const ovCacheKey = `ov_${state.activeYear}_${state.activeCycle}`;
    const ovCached = heroPrevCache.get(ovCacheKey);
    const startOvSal = ovCached ? ovCached.salary : grandSalary;
    const startOvDut = ovCached ? ovCached.duty : grandDuty;
    const startOvOt = ovCached ? ovCached.ot : grandOt;
    const startOvCnt = ovCached ? ovCached.count : allRows.length;

    root.innerHTML = `
      <div class="view-stage">
        ${renderStaffAndNavBar(activeStaff)}
        ${renderCycleNavigator(false, true)}

        <section class="hero-card" id="heroCard" aria-label="${escapeHTML(t('ariaPayrollSummary'))}">
          <div class="hero-top">
            <div>
              <div class="hero-label">${escapeHTML(t('totalEstPayroll'))} (${CYCLES[state.activeCycle].label} ${state.activeYear})</div>
              <div class="hero-amount" id="ovSalary"><span class="hero-currency">₹</span>${escapeHTML(formatINR(startOvSal).slice(1))}</div>
            </div>
          </div>
          <div class="hero-metrics">
            <div class="hero-metric">
              <span class="hero-metric-label"><span class="metric-dot is-ok" aria-hidden="true"></span>${escapeHTML(t('totalDuty'))}</span>
              <span class="hero-metric-val" id="ovDuty">${startOvDut}</span>
            </div>
            <div class="hero-metric">
              <span class="hero-metric-label"><span class="metric-dot is-ot" aria-hidden="true"></span>${escapeHTML(t('totalOt'))}</span>
              <span class="hero-metric-val" id="ovOt">${startOvOt}</span>
            </div>
            <div class="hero-metric">
              <span class="hero-metric-label"><span class="metric-dot is-ink" aria-hidden="true"></span>${escapeHTML(t('staffCount'))}</span>
              <span class="hero-metric-val" id="ovCount">${startOvCnt}</span>
            </div>
          </div>
          <div class="hero-meta-row">
            <span class="hero-breakdown">${escapeHTML(t('markedTodayMeta', { m: markedTodayCount, t: allRows.length, avg: formatINR(avgSalary) }))}</span>
          </div>
        </section>

        <div class="ov-controls-bar" role="region" aria-label="${escapeHTML(t('ariaFilterSort'))}">
          <div class="ov-search-row">
            <input id="ovSearchInput" type="search" class="ov-search-input" value="${escapeHTML(adminSearchQuery)}" placeholder="${escapeHTML(t('searchPlaceholder'))}" aria-label="${escapeHTML(t('searchPlaceholder'))}" />
            <button type="button" id="ovRefreshBtn" class="ov-sort-chip" style="min-height:44px;padding:6px 14px;" aria-label="${escapeHTML(t('refresh'))}">${escapeHTML(t('refresh'))}</button>
          </div>
          <div class="ov-sort-scroller" role="group" aria-label="${escapeHTML(t('ariaSortList'))}">
            ${[
              { id: 'salary', label: t('sortSalary') },
              { id: 'duty', label: t('sortDuty') },
              { id: 'ot', label: t('sortOt') },
              { id: 'name', label: t('sortName') }
            ].map(opt => `
              <button type="button" class="ov-sort-chip ${adminSortMode === opt.id ? 'is-active' : ''}" data-ov-sort="${opt.id}" aria-pressed="${adminSortMode === opt.id ? 'true' : 'false'}">${escapeHTML(opt.label)}</button>
            `).join('')}
          </div>
        </div>

        ${allRows.length === 0 ? `
          <section class="onboarding" style="text-align:center;">
            <h2>${escapeHTML(t('noSyncedTitle'))}</h2>
            <p>${escapeHTML(t('noSyncedSub'))}</p>
          </section>
        ` : rows.length === 0 ? `
          <section class="onboarding" style="text-align:center;">
            <h2>${escapeHTML(t('noMatchTitle'))}</h2>
            <p>${escapeHTML(t('noMatchSub', { q: adminSearchQuery }))}</p>
          </section>
        ` : `
          <!-- Mobile Overview Cards -->
          <section class="overview-cards" aria-label="${escapeHTML(t('ariaPayrollCards'))}">
            ${rows.map((r, idx) => `
              <div class="overview-card">
                <div class="overview-card-head">
                  <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                    <button type="button" class="ov-avatar-btn" data-ov-photo="${idx}" aria-label="${escapeHTML(t('ariaViewPhotoFor', { name: r.staff.name }))}">
                      <span class="staff-avatar" aria-hidden="true">${renderAvatarMarkup(r.photoSrc, getInitials(r.staff.name))}</span>
                    </button>
                    <button type="button" class="btn-quiet open-staff-btn" data-ov-idx="${idx}" style="padding:0;min-height:auto;text-align:left;min-width:0;flex:1;justify-content:flex-start;">
                      <div style="min-width:0;">
                        <div style="font-weight:700;font-size:1rem;color:var(--ink);">${escapeHTML(r.staff.name)} ${r.markedToday ? `<span class="today-badge">${escapeHTML(t('todayWord'))}</span>` : ''}</div>
                        <div class="owner-meta-tag">${escapeHTML(r.ownerLabel)}</div>
                        <div class="day-name-sub mono">${escapeHTML(t('dutyWord'))} ${formatINR(r.staff.dutyRate)} · ${escapeHTML(t('otWord'))} ${formatINR(r.staff.otRate)}</div>
                      </div>
                    </button>
                  </div>
                  <button type="button" class="btn-quiet open-staff-btn" data-ov-idx="${idx}" style="padding:4px 0 4px 8px;min-height:auto;">
                    <span class="mono amt-nowrap" style="font-weight:700;font-size:1.05rem;color:var(--ink);">${formatINR(r.salary)}</span>
                  </button>
                </div>
                <button type="button" class="overview-card-stats open-staff-btn" data-ov-idx="${idx}" style="width:100%;background:transparent;border:none;padding:0;text-align:left;cursor:pointer;">
                  <div class="hero-metric">
                    <span class="hero-metric-label">${escapeHTML(t('activeDays'))}</span>
                    <span class="mono" style="font-weight:600;color:var(--ink);">${r.activeDays}</span>
                  </div>
                  <div class="hero-metric">
                    <span class="hero-metric-label">${escapeHTML(t('totalDuty'))}</span>
                    <span class="mono" style="font-weight:600;color:var(--ink);">${r.totalDuty}</span>
                  </div>
                  <div class="hero-metric">
                    <span class="hero-metric-label">${escapeHTML(t('totalOt'))}</span>
                    <span class="mono" style="font-weight:600;color:var(--ink);">${r.totalOt}</span>
                  </div>
                </button>
              </div>
            `).join('')}
          </section>

          <!-- Desktop Overview Table -->
          <div class="desktop-ledger-wrap">
            <table class="ledger">
              <thead>
                <tr>
                  <th>${escapeHTML(t('staffNameCol'))}</th>
                  <th>${escapeHTML(t('accountCol'))}</th>
                  <th class="right">${escapeHTML(t('dutyRateLabel'))}</th>
                  <th class="right">${escapeHTML(t('otRateLabel'))}</th>
                  <th class="right">${escapeHTML(t('activeDays'))}</th>
                  <th class="right">${escapeHTML(t('totalDuty'))}</th>
                  <th class="right">${escapeHTML(t('totalOt'))}</th>
                  <th class="right">${escapeHTML(t('estSalaryCol'))}</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((r, idx) => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px;">
                        <button type="button" class="ov-avatar-btn" data-ov-photo="${idx}" aria-label="${escapeHTML(t('ariaViewPhotoFor', { name: r.staff.name }))}">
                          <span class="staff-avatar" style="width:32px;height:32px;font-size:0.75rem;" aria-hidden="true">${renderAvatarMarkup(r.photoSrc, getInitials(r.staff.name))}</span>
                        </button>
                        <button type="button" class="btn-quiet open-staff-btn" data-ov-idx="${idx}" style="padding-left:0;color:var(--ink);font-weight:600;">${escapeHTML(r.staff.name)}${r.markedToday ? `<span class="today-badge">${escapeHTML(t('todayWord'))}</span>` : ''}</button>
                      </div>
                    </td>
                    <td class="owner-meta-tag">${escapeHTML(r.ownerLabel)}</td>
                    <td class="right mono amt-nowrap" style="color:var(--muted);">${formatINR(r.staff.dutyRate)}</td>
                    <td class="right mono amt-nowrap" style="color:var(--muted);">${formatINR(r.staff.otRate)}</td>
                    <td class="right mono">${r.activeDays}</td>
                    <td class="right mono">${r.totalDuty}</td>
                    <td class="right mono">${r.totalOt}</td>
                    <td class="right mono amt-nowrap" style="font-weight:700;color:var(--ink);">${formatINR(r.salary)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}

        ${adminOverviewHasMore ? `
          <div class="ov-load-more-wrap">
            <button type="button" id="ovLoadMoreBtn" class="btn-primary" style="min-height:44px;padding:8px 20px;" ${adminOverviewLoadingMore ? 'disabled' : ''}>
              ${escapeHTML(adminOverviewLoadingMore ? t('loadingMore') : t('loadMoreStaff'))}
            </button>
          </div>
        ` : ''}
      </div>
    `;

    animateCountUp(document.getElementById('ovSalary'), grandSalary, formatINR, startOvSal);
    animateCountUp(document.getElementById('ovDuty'), grandDuty, null, startOvDut);
    animateCountUp(document.getElementById('ovOt'), grandOt, null, startOvOt);
    animateCountUp(document.getElementById('ovCount'), allRows.length, null, startOvCnt);
    heroPrevCache.set(ovCacheKey, { salary: grandSalary, duty: grandDuty, ot: grandOt, count: allRows.length });

    bindToolbarEvents(false);

    const searchEl = document.getElementById('ovSearchInput');
    if (searchEl) {
      if (wasSearchFocused) {
        searchEl.focus();
        if (prevSelStart !== null && prevSelEnd !== null) {
          try { searchEl.setSelectionRange(prevSelStart, prevSelEnd); } catch {}
        }
      }
      searchEl.addEventListener('input', () => {
        adminSearchQuery = searchEl.value;
        renderOverview(root, activeStaff);
      });
    }

    document.getElementById('ovRefreshBtn')?.addEventListener('click', () => {
      haptic(6);
      unsubscribeAdminOverview();
      ensureAdminOverviewListener();
      renderOverview(root, activeStaff);
      showToast(t('toastOverviewRefreshed'));
    });

    root.querySelectorAll('[data-ov-sort]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextSort = btn.dataset.ovSort;
        if (!nextSort || nextSort === adminSortMode) return;
        adminSortMode = nextSort;
        haptic(6);
        renderOverview(root, activeStaff);
      });
    });

    document.getElementById('ovLoadMoreBtn')?.addEventListener('click', () => {
      haptic(6);
      loadMoreAdminOverview();
    });

    root.querySelectorAll('[data-ov-photo]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const idx = Number(btn.dataset.ovPhoto);
        const item = rows[idx];
        if (!item) return;
        haptic(6);
        openPhotoViewer(item.photoSrc, item.staff.name, item.ownerLabel);
      });
    });

    root.querySelectorAll('.open-staff-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.ovIdx);
        const item = rows[idx];
        if (!item) return;
        haptic(8);
        if (item.localId) {
          inspectedRemoteStaff = null;
          state.activeStaffId = item.localId;
          state.viewMode = 'sheet';
          saveState();
          render();
        } else if (item.remoteStaff) {
          inspectedRemoteStaff = item.remoteStaff;
          state.viewMode = 'sheet';
          render();
        }
      });
    });
  }

  /* =========================================================
     JOIN + INVITE (ONBOARDING) & ADDA TEAM BOARD
     Strictly isolated from payroll, duty/OT rates, and salaries.
     Only { name, shift } is ever published to adda_daily/{today}.
     ========================================================= */

  function getAddaJoinedKey(uid) {
    return `${UI_ADDA_JOINED_PREFIX}${uid}`;
  }
  function getAddaOptInKey(uid) {
    return `${UI_ADDA_OPTIN_PREFIX}${uid}`;
  }
  function getAddaNameKey(uid) {
    return `${UI_ADDA_NAME_PREFIX}${uid}`;
  }
  function getAddaCacheKey(dateKey) {
    return `${UI_ADDA_CACHE_PREFIX}${dateKey}`;
  }

  function isClientOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function sanitizeAddaName(raw) {
    return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  }

  function getCommunityPhotoUrl(optIn) {
    if (!optIn) return '';
    const src = String(getAccountPhotoSrc() || '').trim();
    if (!src || src.length > 65000) return '';
    if (/^https:\/\/[^\s]{1,500}$/.test(src)) return src;
    if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
    return '';
  }

  function saveAddaLocalCache() {
    const dk = addaState.dateKey || getTodayKeyAndCycle().key;
    if (!dk) return;
    try {
      localStorage.setItem(getAddaCacheKey(dk), JSON.stringify({
        dateKey: dk,
        members: addaState.members || {},
        reactions: addaState.reactions || {},
        poll: addaState.poll || null,
        pollVotes: addaState.pollVotes || {},
        savedAt: Date.now()
      }));
    } catch {}
  }

  function loadAddaLocalCache(dateKey) {
    try {
      const raw = localStorage.getItem(getAddaCacheKey(dateKey));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return false;
      addaState.members = (parsed.members && typeof parsed.members === 'object') ? parsed.members : {};
      addaState.reactions = (parsed.reactions && typeof parsed.reactions === 'object') ? parsed.reactions : {};
      addaState.poll = (parsed.poll && typeof parsed.poll === 'object') ? parsed.poll : null;
      addaState.pollVotes = (parsed.pollVotes && typeof parsed.pollVotes === 'object') ? parsed.pollVotes : {};
      addaState.loadedOnce = true;
      return true;
    } catch {
      return false;
    }
  }

  function unsubscribeAddaToday() {
    if (addaState.unsubs && addaState.unsubs.length) {
      addaState.unsubs.forEach(fn => {
        try { if (typeof fn === 'function') fn(); } catch {}
      });
      addaState.unsubs = [];
    }
    addaState.dateKey = '';
    unsubscribeSwaps();
  }

  function resetAddaState() {
    addaEpoch += 1;
    addaMutationInFlight = false;
    clearTimeout(addaState.syncTimer);
    addaState.syncTimer = null;
    unsubscribeAddaToday();
    addaState.checked = false;
    addaState.joined = false;
    addaState.optIn = true;
    addaState.name = '';
    addaState.members = {};
    addaState.reactions = {};
    addaState.poll = null;
    addaState.pollVotes = {};
    addaState.filterShift = 'A';
    addaState.filterTouched = false;
    addaState.searchQuery = '';
    addaState.lastPublishedHash = '';
    addaState.loadedOnce = false;
    addaState.offlineError = false;
    resetSwapState();
  }

  function isAddaActive() {
    return !!(addaState.joined && addaState.optIn);
  }

  function getOwnTodayShiftInfo(staffOverride) {
    const todayKey = getTodayKeyAndCycle().key;
    const staff = staffOverride || getActiveStaff();
    if (!staff) return { marked: false, shift: 'OFF' };
    const entry = getEntry(staff, todayKey);
    if (!entry.a && !entry.b && !entry.c) return { marked: false, shift: 'OFF' };
    // Publish ONLY primary shift so OT / multi-shift count stays private
    const shift = entry.a ? 'A' : entry.b ? 'B' : entry.c ? 'C' : 'OFF';
    return { marked: true, shift };
  }

  function getAutoAddaName() {
    const staff = getActiveStaff();
    const staffName = staff ? sanitizeAddaName(staff.name) : '';
    if (isValidRequiredName(staffName)) return staffName;
    const googleName = sanitizeAddaName(authUser?.displayName || '');
    if (isValidRequiredName(googleName)) return googleName;
    const profileName = sanitizeAddaName(getEffectiveDisplayName());
    if (isValidRequiredName(profileName)) return profileName;
    const cached = sanitizeAddaName(addaState.name);
    if (isValidRequiredName(cached)) return cached;
    return sanitizeAddaName(authUser?.email ? authUser.email.split('@')[0] : '') || 'Member';
  }

  function getOwnAddaDisplayName() {
    const fromState = sanitizeAddaName(addaState.name);
    if (fromState) return fromState;
    return getAutoAddaName();
  }

  function getInviteMessage() {
    const link = (typeof window !== 'undefined' && window.location && window.location.origin) ? window.location.origin : '';
    return t('inviteMessage', { link });
  }

  function getWhatsAppInviteUrl() {
    return `https://wa.me/?text=${encodeURIComponent(getInviteMessage())}`;
  }

  async function copyInviteMessage() {
    const msg = getInviteMessage();
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(msg);
      } else {
        const ta = document.createElement('textarea');
        ta.value = msg;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      haptic(10);
      showToast(t('inviteCopied'));
    } catch {
      showToast(t('inviteCopyFailed'));
    }
  }

  function formatAddaDisplayDate(dateKey) {
    try {
      const [y, m, d] = String(dateKey || '').split('-').map(Number);
      if (!y || !m || !d) return dateKey;
      const dt = new Date(y, m - 1, d);
      const locale = (LANG_META[getLang()] && LANG_META[getLang()].htmlLang) || 'en';
      return dt.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    } catch {
      return dateKey;
    }
  }

  async function loadOwnCommunityRecord(user) {
    if (!user || !user.uid) return;
    const epoch = addaEpoch;
    const uid = user.uid;
    let cachedJoined = false;
    let cachedOptIn = true;
    let cachedName = '';
    try {
      cachedJoined = localStorage.getItem(getAddaJoinedKey(uid)) === '1';
      const optRaw = localStorage.getItem(getAddaOptInKey(uid));
      if (optRaw === '0') cachedOptIn = false;
      cachedName = sanitizeAddaName(localStorage.getItem(getAddaNameKey(uid)) || '');
    } catch {}

    addaState.joined = cachedJoined;
    addaState.optIn = cachedOptIn;
    addaState.name = cachedName;

    if (!fbDb || isClientOffline()) {
      addaState.checked = true;
      return;
    }

    try {
      const snap = await getDoc(doc(fbDb, 'community', uid));
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return;
      if (snap.exists()) {
        const data = snap.data() || {};
        addaState.joined = true;
        addaState.optIn = data.optIn !== false;
        addaState.name = sanitizeAddaName(data.name || cachedName || getEffectiveDisplayName());
        try {
          localStorage.setItem(getAddaJoinedKey(uid), '1');
          localStorage.setItem(getAddaOptInKey(uid), addaState.optIn ? '1' : '0');
          if (addaState.name) localStorage.setItem(getAddaNameKey(uid), addaState.name);
        } catch {}
        if (addaState.optIn) {
          scheduleAddaTodaySync();
        }
      } else {
        addaState.joined = false;
        addaState.optIn = true;
        try {
          localStorage.removeItem(getAddaJoinedKey(uid));
        } catch {}
      }
    } catch (err) {
      if (epoch !== addaEpoch) return;
      console.warn('Community profile read skipped:', err && err.code ? err.code : err);
    } finally {
      if (epoch === addaEpoch && authUser && authUser.uid === uid) {
        addaState.checked = true;
      }
    }
  }

  async function joinCommunityOneTap() {
    if (!isAuthenticatedUser()) {
      showToast(t('addaSignInPrompt'));
      return false;
    }
    if (!fbDb || isClientOffline()) {
      showToast(t('addaOfflineJoinHint'));
      return false;
    }
    if (addaMutationInFlight) return false;
    const epoch = addaEpoch;
    const uid = authUser.uid;
    const name = getAutoAddaName();
    const photoUrl = getCommunityPhotoUrl(true);
    addaMutationInFlight = true;

    try {
      const ref = doc(fbDb, 'community', uid);
      const existingSnap = await getDoc(ref);
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return false;
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          name,
          photoUrl,
          optIn: true
        });
      } else {
        await setDoc(ref, {
          name,
          photoUrl,
          optIn: true,
          joinedAt: serverTimestamp()
        });
      }
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return false;
      addaState.joined = true;
      addaState.optIn = true;
      addaState.name = name;
      addaState.checked = true;
      addaState.offlineError = false;
      try {
        localStorage.setItem(getAddaJoinedKey(uid), '1');
        localStorage.setItem(getAddaOptInKey(uid), '1');
        localStorage.setItem(getAddaNameKey(uid), name);
      } catch {}
      await syncTodayShiftToAdda();
      if (epoch !== addaEpoch) return false;
      haptic(14);
      showToast(t('addaJoinedToast'));
      if (state.viewMode === 'adda') subscribeAddaToday();
      syncProfileSheetUI();
      render();
      return true;
    } catch (err) {
      if (epoch !== addaEpoch) return false;
      console.warn('Join community failed:', err && err.code ? err.code : err);
      showToast(t('addaJoinFailedToast'));
      return false;
    } finally {
      if (epoch === addaEpoch) {
        addaMutationInFlight = false;
      }
    }
  }

  async function updateCommunityOptIn(nextOptIn) {
    if (nextOptIn) {
      return joinCommunityOneTap();
    }
    if (!fbDb || !isAuthenticatedUser() || !addaState.joined) return false;
    if (isClientOffline()) {
      showToast(t('addaOfflineJoinHint'));
      return false;
    }
    if (addaMutationInFlight) return false;
    const epoch = addaEpoch;
    const uid = authUser.uid;
    const name = getOwnAddaDisplayName();
    addaMutationInFlight = true;
    try {
      clearTimeout(addaState.syncTimer);
      addaState.syncTimer = null;
      // Remove self from today's board BEFORE setting optIn: false so Firestore rules allow the update
      await removeSelfFromAddaToday();
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return false;
      await updateDoc(doc(fbDb, 'community', uid), {
        name,
        photoUrl: '',
        optIn: false
      });
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return false;
      unsubscribeAddaToday();
      addaState.optIn = false;
      addaState.lastPublishedHash = '';
      try {
        localStorage.setItem(getAddaOptInKey(uid), '0');
      } catch {}
      showToast(t('addaOptInSavedOff'));
      syncProfileSheetUI();
      if (state.viewMode === 'adda') render();
      return true;
    } catch (err) {
      if (epoch !== addaEpoch) return false;
      console.warn('Opt-in update failed:', err && err.code ? err.code : err);
      showToast(t('addaOptInFailedToast'));
      return false;
    } finally {
      if (epoch === addaEpoch) {
        addaMutationInFlight = false;
      }
    }
  }

  async function syncCommunityIdentity() {
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || isClientOffline()) return;
    const uid = authUser.uid;
    const name = sanitizeAddaName(getEffectiveDisplayName()) || getOwnAddaDisplayName();
    const photoUrl = getCommunityPhotoUrl(true);
    try {
      await updateDoc(doc(fbDb, 'community', uid), {
        name,
        photoUrl,
        optIn: true
      });
      addaState.name = name;
      try { localStorage.setItem(getAddaNameKey(uid), name); } catch {}
      scheduleAddaTodaySync();
    } catch (err) {
      console.warn('Community identity sync skipped:', err && err.code ? err.code : err);
    }
  }

  async function removeSelfFromAddaToday() {
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive()) return;
    const uid = authUser.uid;
    const todayKey = getTodayKeyAndCycle().key;
    const ref = doc(fbDb, 'adda_daily', todayKey);
    try {
      await updateDoc(ref, {
        [`members.${uid}`]: deleteField()
      });
      addaState.lastPublishedHash = '';
      if (addaState.members && addaState.members[uid]) {
        delete addaState.members[uid];
        saveAddaLocalCache();
      }
    } catch (err) {
      const code = err && err.code;
      if (code === 'not-found') {
        addaState.lastPublishedHash = '';
        return;
      }
      console.warn('Adda remove-self skipped:', code || err);
    }
  }

  async function syncTodayShiftToAdda(staffOverride) {
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || isClientOffline()) return;
    const info = getOwnTodayShiftInfo(staffOverride);
    if (!info.marked) {
      await removeSelfFromAddaToday();
      return;
    }
    const epoch = addaEpoch;
    const uid = authUser.uid;
    const todayKey = getTodayKeyAndCycle().key;
    const name = getOwnAddaDisplayName();
    const payload = { name, shift: info.shift };
    const hash = `${todayKey}|${name}|${info.shift}`;
    if (addaState.lastPublishedHash === hash) return;

    const ref = doc(fbDb, 'adda_daily', todayKey);
    try {
      await updateDoc(ref, {
        [`members.${uid}`]: payload
      });
      if (epoch === addaEpoch) addaState.lastPublishedHash = hash;
    } catch (err) {
      if (epoch !== addaEpoch) return;
      const code = err && err.code;
      if (code === 'not-found') {
        try {
          await setDoc(ref, {
            members: { [uid]: payload }
          });
          if (epoch === addaEpoch) addaState.lastPublishedHash = hash;
        } catch (createErr) {
          console.warn('Adda create today failed:', createErr && createErr.code ? createErr.code : createErr);
        }
      } else {
        console.warn('Adda update today failed:', code || err);
      }
    }
  }

  function scheduleAddaTodaySync() {
    if (!isAuthenticatedUser() || !isAddaActive()) return;
    clearTimeout(addaState.syncTimer);
    addaState.syncTimer = null;
    if (isClientOffline()) return;
    addaState.syncTimer = setTimeout(() => {
      addaState.syncTimer = null;
      syncTodayShiftToAdda().catch(() => {});
    }, 600);
  }

  function subscribeAddaToday() {
    const todayKey = getTodayKeyAndCycle().key;
    if (addaState.dateKey === todayKey && (addaState.unsubs.length > 0 || (isClientOffline() && addaState.offlineError))) return;
    unsubscribeAddaToday();
    addaState.dateKey = todayKey;

    loadAddaLocalCache(todayKey);

    if (!addaState.filterTouched) {
      const ownInfo = getOwnTodayShiftInfo();
      if (ownInfo.marked) {
        addaState.filterShift = ownInfo.shift;
      } else if (authUser && addaState.members[authUser.uid]?.shift) {
        addaState.filterShift = addaState.members[authUser.uid].shift;
      } else {
        addaState.filterShift = 'A';
      }
    }

    if (!fbDb || !isAuthenticatedUser() || !isAddaActive()) return;
    if (isClientOffline()) {
      addaState.offlineError = true;
      subscribeSwaps();
      return;
    }
    addaState.offlineError = false;
    subscribeSwaps();

    const epoch = addaEpoch;
    const uid = authUser.uid;
    const renderIfAdda = () => {
      if (state.viewMode === 'adda') {
        const activeEl = document.activeElement;
        const isSearching = activeEl && activeEl.id === 'addaSearchInput';
        if (isSearching) {
          updateAddaMembersListOnly();
        } else {
          render();
        }
      }
    };

    // 1) Single doc listener for today's shift board
    const dailyRef = doc(fbDb, 'adda_daily', todayKey);
    const unsubDaily = onSnapshot(dailyRef, snap => {
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return;
      const data = snap.exists() ? (snap.data() || {}) : {};
      addaState.members = (data.members && typeof data.members === 'object') ? data.members : {};
      addaState.loadedOnce = true;
      addaState.offlineError = false;
      if (!addaState.filterTouched) {
        const ownMember = addaState.members[uid];
        if (ownMember && ['A', 'B', 'C', 'OFF'].includes(ownMember.shift)) {
          addaState.filterShift = ownMember.shift;
        }
      }
      saveAddaLocalCache();
      renderIfAdda();
    }, err => {
      if (epoch !== addaEpoch) return;
      console.warn('Adda daily listener error:', err && err.code ? err.code : err);
      addaState.offlineError = true;
      renderIfAdda();
    });

    // 2) Today's reactions (bounded to 200 docs for Spark free tier)
    const reactQ = query(collection(fbDb, 'adda_daily', todayKey, 'reactions'), limit(200));
    const unsubReact = onSnapshot(reactQ, snap => {
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return;
      const map = {};
      snap.forEach(d => {
        const val = d.data() || {};
        if (val.fromUid && val.toUid && ADDA_REACTIONS.includes(val.emoji)) {
          map[d.id] = val;
        }
      });
      addaState.reactions = map;
      saveAddaLocalCache();
      renderIfAdda();
    }, err => {
      if (epoch !== addaEpoch) return;
      console.warn('Adda reactions listener error:', err && err.code ? err.code : err);
    });

    // 3) Single doc listener for today's poll
    const pollRef = doc(fbDb, 'adda_poll', todayKey);
    const unsubPoll = onSnapshot(pollRef, snap => {
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return;
      addaState.poll = snap.exists() ? (snap.data() || null) : null;
      saveAddaLocalCache();
      renderIfAdda();
    }, err => {
      if (epoch !== addaEpoch) return;
      console.warn('Adda poll listener error:', err && err.code ? err.code : err);
    });

    // 4) Today's poll votes (bounded to 200 docs for Spark free tier)
    const votesQ = query(collection(fbDb, 'adda_daily', todayKey, 'poll_votes'), limit(200));
    const unsubVotes = onSnapshot(votesQ, snap => {
      if (epoch !== addaEpoch || !authUser || authUser.uid !== uid) return;
      const map = {};
      snap.forEach(d => {
        const val = d.data() || {};
        if (typeof val.choice === 'number') {
          map[d.id] = val.choice;
        }
      });
      addaState.pollVotes = map;
      saveAddaLocalCache();
      renderIfAdda();
    }, err => {
      if (epoch !== addaEpoch) return;
      console.warn('Adda poll votes listener error:', err && err.code ? err.code : err);
    });

    addaState.unsubs = [unsubDaily, unsubReact, unsubPoll, unsubVotes];
  }

  async function toggleAddaReaction(toUid, emoji) {
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || !toUid || !ADDA_REACTIONS.includes(emoji)) return;
    if (isClientOffline()) {
      showToast(t('addaOfflineEmpty'));
      return;
    }
    const todayKey = addaState.dateKey || getTodayKeyAndCycle().key;
    const fromUid = authUser.uid;
    const reactionId = `${fromUid}_${toUid}`;
    const ref = doc(fbDb, 'adda_daily', todayKey, 'reactions', reactionId);
    const existing = addaState.reactions[reactionId];
    try {
      haptic(8);
      if (existing && existing.emoji === emoji) {
        await deleteDoc(ref);
      } else if (existing) {
        await updateDoc(ref, { emoji, at: serverTimestamp() });
      } else {
        await setDoc(ref, {
          fromUid,
          toUid,
          emoji,
          at: serverTimestamp()
        });
      }
    } catch (err) {
      console.warn('Reaction toggle failed:', err && err.code ? err.code : err);
      showToast(t('addaReactionFailedToast'));
    }
  }

  async function voteAddaPoll(choiceIdx) {
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || !addaState.poll) return;
    if (isClientOffline()) {
      showToast(t('addaOfflineEmpty'));
      return;
    }
    const opts = Array.isArray(addaState.poll.options) ? addaState.poll.options : [];
    const choice = Number(choiceIdx);
    if (!Number.isInteger(choice) || choice < 0 || choice >= opts.length) return;
    const todayKey = addaState.dateKey || getTodayKeyAndCycle().key;
    const uid = authUser.uid;
    const ref = doc(fbDb, 'adda_daily', todayKey, 'poll_votes', uid);
    try {
      haptic(10);
      if (typeof addaState.pollVotes[uid] === 'number') {
        await updateDoc(ref, { choice, at: serverTimestamp() });
      } else {
        await setDoc(ref, { choice, at: serverTimestamp() });
      }
    } catch (err) {
      console.warn('Poll vote failed:', err && err.code ? err.code : err);
      showToast(t('addaPollVoteFailedToast'));
    }
  }

  function openPollModal() {
    if (!isCurrentUserAdmin()) return;
    const qInput = document.getElementById('pollQuestionInput');
    const qErr = document.getElementById('pollQuestionError');
    const oErr = document.getElementById('pollOptionsError');
    const delZone = document.getElementById('pollDeleteZone');
    if (qErr) { qErr.textContent = ''; qErr.classList.remove('visible'); }
    if (oErr) { oErr.textContent = ''; oErr.classList.remove('visible'); }
    const existing = addaState.poll;
    if (qInput) {
      qInput.value = existing && existing.question ? existing.question : '';
      qInput.classList.remove('is-invalid');
    }
    for (let i = 0; i < 4; i++) {
      const el = document.getElementById(`pollOpt${i}`);
      if (el) {
        el.value = (existing && Array.isArray(existing.options) && existing.options[i]) ? existing.options[i] : '';
        el.classList.remove('is-invalid');
      }
    }
    if (delZone) delZone.style.display = existing ? 'block' : 'none';
    openSheet('pollModalBackdrop');
  }

  async function saveAddaPoll(e) {
    e.preventDefault();
    if (!fbDb || !isCurrentUserAdmin()) return;
    const qInput = document.getElementById('pollQuestionInput');
    const qErr = document.getElementById('pollQuestionError');
    const oErr = document.getElementById('pollOptionsError');
    const question = String(qInput ? qInput.value : '').trim().slice(0, 200);
    const options = [];
    for (let i = 0; i < 4; i++) {
      const el = document.getElementById(`pollOpt${i}`);
      const val = String(el ? el.value : '').trim().slice(0, 80);
      if (val) options.push(val);
    }

    let valid = true;
    if (question.length < 2) {
      if (qInput) qInput.classList.add('is-invalid');
      if (qErr) { qErr.textContent = t('addaPollQuestionErr'); qErr.classList.add('visible'); }
      valid = false;
    } else {
      if (qInput) qInput.classList.remove('is-invalid');
      if (qErr) { qErr.textContent = ''; qErr.classList.remove('visible'); }
    }
    if (options.length < 2) {
      if (oErr) { oErr.textContent = t('addaPollOptionsErr'); oErr.classList.add('visible'); }
      valid = false;
    } else {
      if (oErr) { oErr.textContent = ''; oErr.classList.remove('visible'); }
    }
    if (!valid) return;

    const todayKey = addaState.dateKey || getTodayKeyAndCycle().key;
    const ref = doc(fbDb, 'adda_poll', todayKey);
    try {
      if (addaState.poll) {
        await updateDoc(ref, { question, options });
      } else {
        await setDoc(ref, {
          question,
          options,
          createdBy: authUser.uid
        });
      }
      closeSheet('pollModalBackdrop');
      haptic(12);
      showToast(t('addaPollSavedToast'));
    } catch (err) {
      console.warn('Poll save failed:', err && err.code ? err.code : err);
      showToast(t('addaPollVoteFailedToast'));
    }
  }

  function confirmDeleteAddaPoll() {
    if (!isCurrentUserAdmin() || !addaState.poll) return;
    closeSheet('pollModalBackdrop');
    openConfirmSheet({
      title: t('addaPollConfirmDeleteTitle'),
      message: t('addaPollConfirmDeleteMsg'),
      confirmLabel: t('addaPollDeleteBtn'),
      onConfirm: async () => {
        if (!fbDb) return;
        const todayKey = addaState.dateKey || getTodayKeyAndCycle().key;
        try {
          await deleteDoc(doc(fbDb, 'adda_poll', todayKey));
          addaState.poll = null;
          saveAddaLocalCache();
          haptic(12);
          showToast(t('addaPollDeletedToast'));
          render();
        } catch (err) {
          console.warn('Poll delete failed:', err && err.code ? err.code : err);
          showToast(t('addaPollVoteFailedToast'));
        }
      }
    });
  }

  document.getElementById('pollModalCloseX')?.addEventListener('click', () => closeSheet('pollModalBackdrop'));
  document.getElementById('pollCancelBtn')?.addEventListener('click', () => closeSheet('pollModalBackdrop'));
  document.getElementById('pollModalForm')?.addEventListener('submit', saveAddaPoll);
  document.getElementById('pollDeleteBtn')?.addEventListener('click', confirmDeleteAddaPoll);

  function renderAddaJoinScreen(root) {
    document.body.dataset.view = 'adda';
    unsubscribeAddaToday();
    setupHeroObserver();
    syncChrome();

    if (!isAuthenticatedUser()) {
      root.innerHTML = `
        <section class="onboarding view-stage" aria-label="${escapeHTML(t('navAdda'))}">
          <div class="onboarding-illustration" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
          </div>
          <p style="margin:0 0 16px;color:var(--ink);font-size:0.95rem;font-weight:600;text-align:center;">${escapeHTML(t('addaSignInPrompt'))}</p>
          <button type="button" id="addaSignInBtn" class="btn-primary" style="width:100%;min-height:48px;">${escapeHTML(t('signInGoogle'))}</button>
        </section>
      `;
      document.getElementById('addaSignInBtn')?.addEventListener('click', () => signInWithGoogle());
      return;
    }

    if (isClientOffline()) {
      root.innerHTML = `
        <section class="onboarding view-stage" aria-label="${escapeHTML(t('navAdda'))}">
          <div class="adda-offline-banner" role="status" style="margin:0;text-align:center;">${escapeHTML(t('addaOfflineJoinHint'))}</div>
        </section>
      `;
      return;
    }

    root.innerHTML = `
      <section class="onboarding view-stage" aria-label="${escapeHTML(t('navAdda'))}">
        <p style="margin:0 0 14px;font-family:var(--font-display);font-size:1.125rem;font-weight:700;color:var(--ink);text-align:center;line-height:1.35;">${escapeHTML(t('addaOneTapLine'))}</p>
        <div class="join-privacy-box" role="note" style="margin-bottom:18px;font-size:0.78rem;text-align:center;">${escapeHTML(t('joinPrivacyNotice'))}</div>
        <button type="button" id="addaOneTapJoinBtn" class="btn-primary" style="width:100%;min-height:52px;font-size:1rem;">${escapeHTML(t('joinBtn'))}</button>
      </section>
    `;

    const joinBtn = document.getElementById('addaOneTapJoinBtn');
    joinBtn?.addEventListener('click', async () => {
      joinBtn.disabled = true;
      await joinCommunityOneTap();
      joinBtn.disabled = false;
    });
  }

  function getFilteredAddaMembersMarkup() {
    const uid = authUser ? authUser.uid : '';
    const filter = addaState.filterShift || 'A';
    const q = String(addaState.searchQuery || '').trim().toLowerCase();
    const entries = Object.entries(addaState.members || {})
      .filter(([mUid, m]) => {
        if (!m || typeof m !== 'object') return false;
        if (!['A', 'B', 'C', 'OFF'].includes(m.shift)) return false;
        if (m.shift !== filter) return false;
        if (q && !String(m.name || '').toLowerCase().includes(q)) return false;
        return !!mUid;
      })
      .sort((a, b) => String(a[1].name || '').localeCompare(String(b[1].name || '')));

    if (!entries.length) {
      const shiftLabel = filter === 'OFF' ? t('addaShiftFilterOff') : t('addaShiftBadge', { s: filter });
      const msg = q
        ? t('addaEmptySearch', { q: addaState.searchQuery.trim() })
        : t('addaEmptyShift', { shift: shiftLabel });
      return `<div class="card" style="padding:18px;text-align:center;color:var(--muted);font-size:0.875rem;">${escapeHTML(msg)}</div>`;
    }

    const ownPhoto = getAccountPhotoSrc();
    return entries.map(([mUid, m]) => {
      const isMe = mUid === uid;
      const safeName = sanitizeAddaName(m.name) || '?';
      const avatarSrc = isMe ? ownPhoto : '';
      const shiftCls = m.shift === 'A' ? 'is-a' : m.shift === 'B' ? 'is-b' : m.shift === 'C' ? 'is-c' : '';
      const shiftText = m.shift === 'OFF' ? t('addaShiftFilterOff') : t('addaShiftBadge', { s: m.shift });
      const myReactionKey = `${uid}_${mUid}`;
      const myEmoji = (addaState.reactions[myReactionKey] && addaState.reactions[myReactionKey].emoji) || '';
      const counts = { '👏': 0, '🔥': 0, '☕': 0 };
      Object.values(addaState.reactions || {}).forEach(r => {
        if (r && r.toUid === mUid && typeof counts[r.emoji] === 'number') {
          counts[r.emoji] += 1;
        }
      });

      const reactBtns = ADDA_REACTIONS.map(em => {
        const active = myEmoji === em;
        const cnt = counts[em];
        return `<button type="button" class="adda-react-btn${active ? ' is-active' : ''}" data-react-to="${escapeHTML(mUid)}" data-react-emoji="${escapeHTML(em)}" aria-pressed="${active ? 'true' : 'false'}" aria-label="${escapeHTML(t('ariaAddaReaction', { emoji: em, name: safeName }))}"><span>${em}</span>${cnt > 0 ? `<span>${cnt}</span>` : ''}</button>`;
      }).join('');

      return `
        <article class="adda-member-row">
          <div class="adda-member-left">
            <span class="profile-avatar-circle" style="width:40px;height:40px;font-size:0.875rem;flex-shrink:0;">${renderAvatarMarkup(avatarSrc, getInitials(safeName))}</span>
            <div class="adda-member-info">
              <div class="adda-member-name">
                <span>${escapeHTML(safeName)}</span>
                ${isMe ? `<span class="adda-you-pill">${escapeHTML(t('addaYouBadge'))}</span>` : ''}
              </div>
              <div class="adda-member-meta">
                <span class="adda-shift-badge ${shiftCls}">${escapeHTML(shiftText)}</span>
              </div>
            </div>
          </div>
          <div class="adda-reactions">${reactBtns}</div>
        </article>
      `;
    }).join('');
  }

  function wireAddaReactionButtons(container) {
    if (!container) return;
    container.querySelectorAll('[data-react-to][data-react-emoji]').forEach(btn => {
      btn.addEventListener('click', () => {
        toggleAddaReaction(btn.dataset.reactTo, btn.dataset.reactEmoji);
      });
    });
  }

  function updateAddaMembersListOnly() {
    const listEl = document.getElementById('addaMembersList');
    if (!listEl) return;
    listEl.innerHTML = getFilteredAddaMembersMarkup();
    wireAddaReactionButtons(listEl);
  }

  function renderAdda(root) {
    document.body.dataset.view = 'adda';
    setupHeroObserver();
    syncChrome();

    const todayKey = addaState.dateKey || getTodayKeyAndCycle().key;
    const displayDate = formatAddaDisplayDate(todayKey);
    const isOffline = isClientOffline() || addaState.offlineError;
    const membersObj = addaState.members || {};
    const memberEntries = Object.entries(membersObj).filter(([, m]) => m && ['A', 'B', 'C', 'OFF'].includes(m.shift));
    const totalMembers = memberEntries.length;

    const shiftCounts = { A: 0, B: 0, C: 0, OFF: 0 };
    memberEntries.forEach(([, m]) => {
      shiftCounts[m.shift] = (shiftCounts[m.shift] || 0) + 1;
    });
    const offCount = shiftCounts.OFF;
    const summaryLines = ['A', 'B', 'C'].map(s => {
      const line = t('addaShiftCountLine', { s, duty: shiftCounts[s], off: offCount });
      return `<div class="adda-shift-summary-line${shiftCounts[s] === 0 ? ' is-muted' : ''}"><span>${escapeHTML(line)}</span></div>`;
    }).join('');

    const waUrl = getWhatsAppInviteUrl();
    const uid = authUser ? authUser.uid : '';
    const adminMode = isCurrentUserAdmin();

    // Daily poll card (hidden completely for non-admins when no poll today)
    let pollMarkup = '';
    if (addaState.poll && Array.isArray(addaState.poll.options) && addaState.poll.options.length >= 2) {
      const votesMap = addaState.pollVotes || {};
      const myChoice = typeof votesMap[uid] === 'number' ? votesMap[uid] : -1;
      const voteCounts = addaState.poll.options.map(() => 0);
      let totalVotes = 0;
      Object.values(votesMap).forEach(v => {
        if (Number.isInteger(v) && v >= 0 && v < voteCounts.length) {
          voteCounts[v] += 1;
          totalVotes += 1;
        }
      });
      const showResults = myChoice >= 0;
      const optsHtml = addaState.poll.options.map((label, idx) => {
        const chosen = myChoice === idx;
        const pct = totalVotes > 0 ? Math.round((voteCounts[idx] / totalVotes) * 100) : 0;
        return `
          <button type="button" class="adda-poll-opt${chosen ? ' is-chosen' : ''}" data-poll-choice="${idx}" aria-pressed="${chosen ? 'true' : 'false'}">
            ${showResults ? `<span class="adda-poll-bar" style="width:${pct}%;"></span>` : ''}
            <span class="adda-poll-opt-label">${escapeHTML(label)}</span>
            ${showResults ? `<span class="adda-poll-opt-pct">${pct}%</span>` : ''}
          </button>
        `;
      }).join('');

      pollMarkup = `
        <section class="adda-poll-card" aria-label="${escapeHTML(t('ariaAddaPoll'))}">
          <div class="adda-poll-head">
            <span class="adda-poll-kicker">${escapeHTML(t('addaPollTitle'))}</span>
            ${adminMode ? `<button type="button" id="addaEditPollBtn" class="btn-quiet" style="min-height:32px;padding:4px 10px;font-size:0.75rem;">${escapeHTML(t('addaPollEditBtn'))}</button>` : ''}
          </div>
          <h3 class="adda-poll-question">${escapeHTML(addaState.poll.question)}</h3>
          <div class="adda-poll-options">${optsHtml}</div>
          <div class="adda-poll-foot">
            <span>${escapeHTML(t('addaPollVotes', { n: totalVotes, s: getLang() === 'en' && totalVotes !== 1 ? 's' : '' }))}</span>
          </div>
        </section>
      `;
    } else if (adminMode) {
      pollMarkup = `
        <div style="margin-bottom:12px;">
          <button type="button" id="addaCreatePollBtn" style="width:100%;">${escapeHTML(t('addaPollCreateBtn'))}</button>
        </div>
      `;
    }

    // Empty state for first users (< 4 people in Adda today)
    let emptyStateMarkup = '';
    if (totalMembers < ADDA_EMPTY_THRESHOLD && !(isOffline && !addaState.loadedOnce)) {
      const remaining = Math.max(1, ADDA_EMPTY_THRESHOLD - totalMembers);
      const myName = getOwnAddaDisplayName();
      const myShiftInfo = getOwnTodayShiftInfo();
      const myShiftLabel = myShiftInfo.marked
        ? (myShiftInfo.shift === 'OFF' ? t('addaShiftFilterOff') : t('addaShiftBadge', { s: myShiftInfo.shift }))
        : t('addaNoShiftToday');
      const myShiftCls = myShiftInfo.marked
        ? (myShiftInfo.shift === 'A' ? 'is-a' : myShiftInfo.shift === 'B' ? 'is-b' : myShiftInfo.shift === 'C' ? 'is-c' : '')
        : '';
      emptyStateMarkup = `
        <section class="adda-empty-card">
          <div class="adda-preview-label">${escapeHTML(t('addaPreviewLabel'))}</div>
          <div class="adda-member-row">
            <div class="adda-member-left">
              <span class="profile-avatar-circle" style="width:40px;height:40px;font-size:0.875rem;flex-shrink:0;">${renderAvatarMarkup(getAccountPhotoSrc(), getInitials(myName))}</span>
              <div class="adda-member-info">
                <div class="adda-member-name">
                  <span>${escapeHTML(myName)}</span>
                  <span class="adda-you-pill">${escapeHTML(t('addaYouBadge'))}</span>
                </div>
                <div class="adda-member-meta">
                  <span class="adda-shift-badge ${myShiftCls}">${escapeHTML(myShiftLabel)}</span>
                </div>
              </div>
            </div>
            <div class="adda-reactions" aria-hidden="true">
              ${ADDA_REACTIONS.map(em => `<span class="adda-react-btn" style="pointer-events:none;">${em}</span>`).join('')}
            </div>
          </div>
          <div class="adda-empty-progress">${escapeHTML(t('addaEmptyProgress', { n: remaining, s: getLang() === 'en' && remaining !== 1 ? 's' : '' }))}</div>
        </section>
      `;
    }

    const offlineBanner = isOffline
      ? `<div class="adda-offline-banner" role="status">${escapeHTML(addaState.loadedOnce ? t('addaOfflineBanner') : t('addaOfflineEmpty'))}</div>`
      : '';

    const filters = [
      { key: 'A', label: t('addaShiftFilterA') },
      { key: 'B', label: t('addaShiftFilterB') },
      { key: 'C', label: t('addaShiftFilterC') },
      { key: 'OFF', label: t('addaShiftFilterOff') }
    ];
    const filterButtons = filters.map(f => {
      const active = addaState.filterShift === f.key;
      return `<button type="button" class="adda-filter-chip${active ? ' is-active' : ''}" data-adda-filter="${f.key}" aria-pressed="${active ? 'true' : 'false'}">${escapeHTML(f.label)} (${shiftCounts[f.key] || 0})</button>`;
    }).join('');

    root.innerHTML = `
      <section class="view-stage" aria-label="${escapeHTML(t('navAdda'))}">
        ${offlineBanner}
        <div class="hero-card" aria-label="${escapeHTML(t('ariaAddaSummary'))}">
          <div class="hero-top-row">
            <span class="hero-label">${escapeHTML(t('addaHeaderPrefix', { date: displayDate }))}</span>
          </div>
          <div class="adda-shift-summary-list">${summaryLines}</div>
        </div>

        <div class="adda-invite-bar">
          <a href="${escapeHTML(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-primary adda-invite-wa">${escapeHTML(t('inviteWhatsApp'))}</a>
          <button type="button" id="addaCopyInviteBtn" class="adda-invite-copy">${escapeHTML(t('inviteCopy'))}</button>
        </div>

        ${pollMarkup}
        ${renderSwapSectionMarkup()}
        ${emptyStateMarkup}

        <div class="adda-filter-row" role="group" aria-label="${escapeHTML(t('ariaAddaFilters'))}">
          ${filterButtons}
        </div>

        <div class="ov-search-row" style="margin-bottom:10px;">
          <input id="addaSearchInput" class="ov-search-input" type="search" value="${escapeHTML(addaState.searchQuery)}" placeholder="${escapeHTML(t('addaSearchPlaceholder'))}" aria-label="${escapeHTML(t('addaSearchPlaceholder'))}" autocomplete="off" />
        </div>

        <div id="addaMembersList" class="adda-members-list">
          ${getFilteredAddaMembersMarkup()}
        </div>
      </section>
    `;

    document.getElementById('addaCopyInviteBtn')?.addEventListener('click', copyInviteMessage);
    document.getElementById('addaCreatePollBtn')?.addEventListener('click', openPollModal);
    document.getElementById('addaEditPollBtn')?.addEventListener('click', openPollModal);
    wireSwapHandlers(root);
    root.querySelectorAll('[data-poll-choice]').forEach(btn => {
      btn.addEventListener('click', () => {
        voteAddaPoll(btn.dataset.pollChoice);
      });
    });
    root.querySelectorAll('[data-adda-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        addaState.filterShift = btn.dataset.addaFilter;
        addaState.filterTouched = true;
        haptic(6);
        render();
      });
    });
    document.getElementById('addaSearchInput')?.addEventListener('input', e => {
      addaState.searchQuery = e.target.value || '';
      updateAddaMembersListOnly();
    });
    wireAddaReactionButtons(document.getElementById('addaMembersList'));
  }

  /* =========================================================
     SHIFT SWAP (Inside Adda — Adda-joined users only)
     No salary/duty/OT fields. Never auto-modifies Hajri sheets.
     Neutral term "Authority" used everywhere.
     ========================================================= */

  function getSwapCacheKey(uid) {
    return `${UI_SWAP_CACHE_PREFIX}${uid}`;
  }
  function getSwapLastSeenKey(uid) {
    return `${UI_SWAP_LAST_SEEN_PREFIX}${uid}`;
  }

  function formatDateKeyLocal(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addDaysToDateKey(dateKey, deltaDays) {
    const [y, m, d] = String(dateKey || '').split('-').map(Number);
    if (!y || !m || !d) return dateKey;
    const dt = new Date(y, m - 1, d + deltaDays);
    return formatDateKeyLocal(dt);
  }

  function getSwapWindowBounds() {
    const todayKey = getTodayKeyAndCycle().key;
    const maxDateKey = addDaysToDateKey(todayKey, SWAP_WINDOW_DAYS);
    return { todayKey, maxDateKey };
  }

  function getSwapDateOptions() {
    const todayKey = getTodayKeyAndCycle().key;
    const list = [];
    for (let i = 0; i <= SWAP_WINDOW_DAYS; i++) {
      list.push(addDaysToDateKey(todayKey, i));
    }
    return list;
  }

  function getShiftStartMs(dateKey, shift) {
    const timeStr = SHIFT_START_TIMES[shift];
    if (!timeStr) return 0;
    const [y, m, d] = String(dateKey || '').split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return 0;
    return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
  }

  function getSwapDeadlineMs(dateKey, myShift, wantShift) {
    const s1 = getShiftStartMs(dateKey, myShift);
    const s2 = getShiftStartMs(dateKey, wantShift);
    if (!s1 || !s2) return 0;
    return Math.min(s1, s2) - SWAP_DEADLINE_HOURS * 3600000;
  }

  function tsToMs(val) {
    if (!val) return 0;
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.seconds === 'number') return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
    return 0;
  }

  function normalizeSwapDoc(id, raw) {
    const d = raw || {};
    return {
      id: String(id || ''),
      fromUid: String(d.fromUid || ''),
      fromName: String(d.fromName || ''),
      date: String(d.date || ''),
      myShift: String(d.myShift || ''),
      wantShift: String(d.wantShift || ''),
      note: String(d.note || '').slice(0, 100),
      status: String(d.status || 'open'),
      toUid: String(d.toUid || ''),
      toName: String(d.toName || ''),
      permissionByUid: String(d.permissionByUid || ''),
      permissionByName: String(d.permissionByName || ''),
      authorityName: String(d.authorityName || '').slice(0, 50),
      createdAtMs: typeof d.createdAtMs === 'number' ? d.createdAtMs : tsToMs(d.createdAt),
      updatedAtMs: typeof d.updatedAtMs === 'number' ? d.updatedAtMs : tsToMs(d.updatedAt)
    };
  }

  function getSwapMeta(swap, nowMs = Date.now()) {
    const deadlineMs = getSwapDeadlineMs(swap.date, swap.myShift, swap.wantShift);
    const pastDeadline = deadlineMs > 0 && nowMs >= deadlineMs;
    const isExpiredOpen = swap.status === 'open' && pastDeadline;
    const isExpiredAccepted = swap.status === 'accepted' && pastDeadline;
    const remainingMs = Math.max(0, deadlineMs - nowMs);
    const isUrgent = swap.status === 'accepted' && !pastDeadline && remainingMs < SWAP_URGENT_HOURS * 3600000;
    return { deadlineMs, pastDeadline, isExpiredOpen, isExpiredAccepted, remainingMs, isUrgent };
  }

  function formatSwapDateLabel(dateKey) {
    try {
      const todayKey = getTodayKeyAndCycle().key;
      const tomorrowKey = addDaysToDateKey(todayKey, 1);
      const [y, m, d] = String(dateKey || '').split('-').map(Number);
      if (!y || !m || !d) return dateKey;
      const dt = new Date(y, m - 1, d);
      const locale = (LANG_META[getLang()] && LANG_META[getLang()].htmlLang) || 'en';
      const dayMonth = dt.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
      if (dateKey === todayKey) return `${t('swapTodayWord')} ${dayMonth}`;
      if (dateKey === tomorrowKey) return `${t('swapTomorrowWord')} ${dayMonth}`;
      const weekday = dt.toLocaleDateString(locale, { weekday: 'short' });
      return `${weekday} ${dayMonth}`;
    } catch {
      return dateKey;
    }
  }

  function formatSwapDateTime(ms) {
    if (!ms) return '';
    try {
      const locale = (LANG_META[getLang()] && LANG_META[getLang()].htmlLang) || 'en';
      return new Date(ms).toLocaleString(locale, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit'
      });
    } catch {
      return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function formatSwapRemaining(ms) {
    const totalMins = Math.max(1, Math.ceil(ms / 60000));
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    if (h > 0 && m > 0) return t('swapTimeUnitHm', { h, m });
    if (h > 0) return t('swapTimeUnitH', { h });
    return t('swapTimeUnitM', { m });
  }

  function getOwnShiftForDate(dateKey) {
    const staff = getActiveStaff();
    if (!staff || !dateKey) return '';
    const entry = getEntry(staff, dateKey);
    if (entry.a) return 'A';
    if (entry.b) return 'B';
    if (entry.c) return 'C';
    return '';
  }

  function isWithinRetention(timestampMs, nowMs) {
    if (!timestampMs) return true;
    return (nowMs - timestampMs) <= SWAP_RETENTION_DAYS * 86400000;
  }

  function mergeSwapRecords(liveItems, cachedItems, uid, nowMs = Date.now()) {
    const map = new Map();
    (cachedItems || []).forEach(raw => {
      const item = normalizeSwapDoc(raw.id, raw);
      if (!item.id) return;
      const isMine = uid && (item.fromUid === uid || item.toUid === uid);
      if (!isMine) return;
      const meta = getSwapMeta(item, nowMs);
      if (item.status === 'final' || item.status === 'denied') {
        if (isWithinRetention(item.updatedAtMs || meta.deadlineMs, nowMs)) map.set(item.id, item);
      } else if (meta.isExpiredAccepted) {
        if (isWithinRetention(meta.deadlineMs || item.updatedAtMs, nowMs)) map.set(item.id, item);
      }
    });
    (liveItems || []).forEach(raw => {
      const item = normalizeSwapDoc(raw.id, raw);
      if (!item.id) return;
      map.set(item.id, item);
    });
    return Array.from(map.values());
  }

  function saveSwapLocalCache(uid) {
    if (!uid) return;
    try {
      const nowMs = Date.now();
      const kept = (swapState.items || []).filter(item => {
        const meta = getSwapMeta(item, nowMs);
        if (item.status === 'cancelled' || meta.isExpiredOpen) return false;
        const isMine = item.fromUid === uid || item.toUid === uid;
        if (item.status === 'final' || item.status === 'denied') {
          return isMine && isWithinRetention(item.updatedAtMs || meta.deadlineMs, nowMs);
        }
        if (meta.isExpiredAccepted) {
          return isMine && isWithinRetention(meta.deadlineMs || item.updatedAtMs, nowMs);
        }
        return true;
      });
      swapState.localHistory = kept.filter(item => item.fromUid === uid || item.toUid === uid);
      localStorage.setItem(getSwapCacheKey(uid), JSON.stringify({
        items: kept,
        savedAt: nowMs
      }));
    } catch {}
  }

  function loadSwapLocalCache(uid) {
    if (!uid) return false;
    try {
      const raw = localStorage.getItem(getSwapCacheKey(uid));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.items)) return false;
      const nowMs = Date.now();
      const normalized = parsed.items.map(it => normalizeSwapDoc(it.id, it)).filter(it => !!it.id);
      swapState.items = mergeSwapRecords([], normalized, uid, nowMs);
      swapState.localHistory = normalized.filter(it => it.fromUid === uid || it.toUid === uid);
      // Keep non-expired open items from cache when offline
      normalized.forEach(it => {
        const meta = getSwapMeta(it, nowMs);
        if (it.status === 'open' && !meta.isExpiredOpen && !swapState.items.some(x => x.id === it.id)) {
          swapState.items.push(it);
        }
      });
      swapState.loadedOnce = true;
      return true;
    } catch {
      return false;
    }
  }

  function getSwapLastSeen(uid) {
    if (!uid) return 0;
    try {
      const n = Number(localStorage.getItem(getSwapLastSeenKey(uid)) || 0);
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
      return 0;
    }
  }

  function markSwapSeen() {
    const uid = authUser ? authUser.uid : '';
    if (!uid) return;
    try {
      localStorage.setItem(getSwapLastSeenKey(uid), String(Date.now()));
    } catch {}
    swapState.badgeHasDot = false;
    syncAddaBadgeDot();
  }

  function syncAddaBadgeDot() {
    const dot = document.getElementById('navAddaBadge');
    const tab = document.getElementById('navAddaTab');
    const show = !!(isAuthenticatedUser() && isAddaActive() && swapState.badgeHasDot && state.viewMode !== 'adda');
    if (dot) dot.style.display = show ? '' : 'none';
    if (tab) {
      if (show) {
        tab.setAttribute('aria-label', `${t('navAdda')} — ${t('ariaSwapBadge')}`);
      } else {
        tab.setAttribute('aria-label', t('navAdda'));
      }
    }
  }

  function evaluateSwapBadge(records, uid) {
    if (!uid || !isAddaActive()) {
      swapState.badgeHasDot = false;
      syncAddaBadgeDot();
      return;
    }
    if (state.viewMode === 'adda') {
      markSwapSeen();
      return;
    }
    const lastSeen = getSwapLastSeen(uid);
    const nowMs = Date.now();
    let hasNew = false;
    for (const raw of records || []) {
      const s = normalizeSwapDoc(raw.id, raw);
      const meta = getSwapMeta(s, nowMs);
      if (s.status === 'open' && !meta.isExpiredOpen && s.fromUid !== uid) {
        const myShiftThatDay = getOwnShiftForDate(s.date);
        if (myShiftThatDay && myShiftThatDay === s.wantShift && s.createdAtMs > lastSeen) {
          hasNew = true;
          break;
        }
      }
      const isMine = s.fromUid === uid || s.toUid === uid;
      if (isMine) {
        if (s.status !== 'open' && s.updatedAtMs > lastSeen) {
          hasNew = true;
          break;
        }
        if (meta.isExpiredAccepted && meta.deadlineMs > lastSeen && meta.deadlineMs <= nowMs) {
          hasNew = true;
          break;
        }
      }
    }
    swapState.badgeHasDot = hasNew;
    syncAddaBadgeDot();
  }

  async function checkSwapBadgeOnce(force = false) {
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || isClientOffline()) return;
    if (state.viewMode === 'adda') return;
    if (swapState.badgeCheckDone && !force) return;
    const epoch = swapEpoch;
    swapState.badgeCheckDone = true;
    const uid = authUser.uid;
    const { todayKey, maxDateKey } = getSwapWindowBounds();
    try {
      const q = query(
        collection(fbDb, 'swaps'),
        where('date', '>=', todayKey),
        where('date', '<=', maxDateKey),
        limit(SWAP_QUERY_LIMIT)
      );
      const snap = await getDocs(q);
      if (epoch !== swapEpoch || !authUser || authUser.uid !== uid || state.viewMode === 'adda') return;
      const liveItems = [];
      snap.forEach(docSnap => {
        liveItems.push(normalizeSwapDoc(docSnap.id, docSnap.data()));
      });
      const merged = mergeSwapRecords(liveItems, swapState.localHistory, uid, Date.now());
      swapState.items = merged;
      saveSwapLocalCache(uid);
      evaluateSwapBadge(merged, uid);
    } catch (err) {
      if (epoch !== swapEpoch) return;
      console.warn('Swap badge check skipped:', err && err.code ? err.code : err);
    }
  }

  function unsubscribeSwaps() {
    if (typeof swapState.unsub === 'function') {
      try { swapState.unsub(); } catch {}
    }
    swapState.unsub = null;
    swapState.windowKey = '';
  }

  function resetSwapState() {
    swapEpoch += 1;
    swapMutationInFlight = false;
    unsubscribeSwaps();
    swapState.items = [];
    swapState.localHistory = [];
    swapState.loadedOnce = false;
    swapState.offlineError = false;
    swapState.badgeHasDot = false;
    swapState.badgeCheckDone = false;
    swapState.permSwapId = null;
    syncAddaBadgeDot();
  }

  function subscribeSwaps() {
    if (!isAuthenticatedUser() || !isAddaActive() || state.viewMode !== 'adda') return;
    const uid = authUser.uid;
    const { todayKey, maxDateKey } = getSwapWindowBounds();
    const wKey = `${todayKey}_${maxDateKey}`;
    if (swapState.windowKey === wKey && (typeof swapState.unsub === 'function' || (isClientOffline() && swapState.offlineError))) return;
    unsubscribeSwaps();
    swapState.windowKey = wKey;
    loadSwapLocalCache(uid);
    markSwapSeen();

    if (!fbDb || isClientOffline()) {
      swapState.offlineError = true;
      return;
    }
    swapState.offlineError = false;

    const epoch = swapEpoch;
    const q = query(
      collection(fbDb, 'swaps'),
      where('date', '>=', todayKey),
      where('date', '<=', maxDateKey),
      limit(SWAP_QUERY_LIMIT)
    );
    swapState.unsub = onSnapshot(q, snap => {
      if (epoch !== swapEpoch || !authUser || authUser.uid !== uid) return;
      const liveItems = [];
      snap.forEach(docSnap => {
        liveItems.push(normalizeSwapDoc(docSnap.id, docSnap.data()));
      });
      swapState.items = mergeSwapRecords(liveItems, swapState.localHistory, uid, Date.now());
      swapState.loadedOnce = true;
      swapState.offlineError = false;
      saveSwapLocalCache(uid);
      if (state.viewMode === 'adda') {
        markSwapSeen();
        const activeEl = document.activeElement;
        if (!(activeEl && activeEl.id === 'addaSearchInput')) {
          render();
        }
      } else {
        evaluateSwapBadge(swapState.items, uid);
      }
    }, err => {
      if (epoch !== swapEpoch) return;
      console.warn('Swaps listener error:', err && err.code ? err.code : err);
      swapState.offlineError = true;
      if (state.viewMode === 'adda') render();
    });
  }

  function hasUserActiveSwap(uid, nowMs = Date.now()) {
    if (!uid) return false;
    return (swapState.items || []).some(s => {
      const isMine = s.fromUid === uid || s.toUid === uid;
      if (!isMine) return false;
      const meta = getSwapMeta(s, nowMs);
      if (s.status === 'open' && !meta.isExpiredOpen) return true;
      if (s.status === 'accepted' && !meta.isExpiredAccepted) return true;
      return false;
    });
  }

  function getSwapById(swapId) {
    return (swapState.items || []).find(s => s.id === swapId) || null;
  }

  function generateSwapId() {
    return `sw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getSwapRequestFormDeadline() {
    if (!swapState.reqDate || !swapState.reqMyShift || !swapState.reqWantShift) return 0;
    if (swapState.reqMyShift === swapState.reqWantShift) return 0;
    return getSwapDeadlineMs(swapState.reqDate, swapState.reqMyShift, swapState.reqWantShift);
  }

  function syncSwapRequestFormUI() {
    const dateSel = document.getElementById('swapDateSelect');
    if (dateSel && dateSel.value !== swapState.reqDate) {
      dateSel.value = swapState.reqDate;
    }
    document.querySelectorAll('[data-swap-my]').forEach(btn => {
      const s = btn.dataset.swapMy;
      btn.classList.toggle('is-active', swapState.reqMyShift === s);
      btn.setAttribute('aria-pressed', swapState.reqMyShift === s ? 'true' : 'false');
    });
    document.querySelectorAll('[data-swap-want]').forEach(btn => {
      const s = btn.dataset.swapWant;
      const sameAsMine = s === swapState.reqMyShift;
      btn.disabled = sameAsMine;
      btn.classList.toggle('is-active', !sameAsMine && swapState.reqWantShift === s);
      btn.setAttribute('aria-pressed', !sameAsMine && swapState.reqWantShift === s ? 'true' : 'false');
    });

    const deadlineBox = document.getElementById('swapFormDeadlineBox');
    const submitBtn = document.getElementById('swapRequestSubmitBtn');
    const errEl = document.getElementById('swapFormError');
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.remove('visible');
    }

    const deadlineMs = getSwapRequestFormDeadline();
    const nowMs = Date.now();
    if (deadlineBox && deadlineMs > 0) {
      deadlineBox.style.display = '';
      if (nowMs >= deadlineMs) {
        deadlineBox.classList.add('is-expired');
        deadlineBox.textContent = t('swapDeadlinePassedErr');
        if (submitBtn) submitBtn.disabled = true;
      } else {
        deadlineBox.classList.remove('is-expired');
        deadlineBox.textContent = t('swapFormDeadline', { dt: formatSwapDateTime(deadlineMs) });
        if (submitBtn) submitBtn.disabled = false;
      }
    } else if (deadlineBox) {
      deadlineBox.style.display = 'none';
      if (submitBtn) submitBtn.disabled = swapState.reqMyShift === swapState.reqWantShift;
    }
  }

  function openSwapRequestSheet() {
    if (!isAuthenticatedUser() || !isAddaActive()) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    const uid = authUser.uid;
    if (hasUserActiveSwap(uid)) {
      showToast(t('swapActiveLimitErr'));
      return;
    }
    const dateOptions = getSwapDateOptions();
    const dateSel = document.getElementById('swapDateSelect');
    if (dateSel) {
      dateSel.innerHTML = dateOptions.map(dk =>
        `<option value="${escapeHTML(dk)}">${escapeHTML(formatSwapDateLabel(dk))}</option>`
      ).join('');
    }
    const defaultDate = dateOptions[1] || dateOptions[0];
    const marked = getOwnShiftForDate(defaultDate);
    swapState.reqDate = defaultDate;
    swapState.reqMyShift = marked || 'A';
    swapState.reqWantShift = SWAP_SHIFTS.find(s => s !== swapState.reqMyShift) || 'B';
    swapState.reqNote = '';
    const noteEl = document.getElementById('swapNoteInput');
    if (noteEl) noteEl.value = '';
    syncSwapRequestFormUI();
    openSheet('swapRequestBackdrop');
  }

  async function submitSwapRequest(e) {
    if (e) e.preventDefault();
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || swapMutationInFlight) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    const errEl = document.getElementById('swapFormError');
    const showErr = msg => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.add('visible');
      } else {
        showToast(msg);
      }
    };
    const epoch = swapEpoch;
    const uid = authUser.uid;
    if (hasUserActiveSwap(uid)) {
      showErr(t('swapActiveLimitErr'));
      return;
    }
    const dateKey = swapState.reqDate;
    const myShift = swapState.reqMyShift;
    const wantShift = swapState.reqWantShift;
    if (!SWAP_SHIFTS.includes(myShift) || !SWAP_SHIFTS.includes(wantShift)) {
      showErr(t('swapNeedShiftToast'));
      return;
    }
    if (myShift === wantShift) {
      showErr(t('swapSameShiftErr'));
      return;
    }
    const deadlineMs = getSwapDeadlineMs(dateKey, myShift, wantShift);
    if (!deadlineMs || Date.now() >= deadlineMs) {
      showErr(t('swapDeadlinePassedErr'));
      return;
    }
    const noteEl = document.getElementById('swapNoteInput');
    const note = String(noteEl ? noteEl.value : swapState.reqNote).trim().slice(0, 100);
    const fromName = getOwnAddaDisplayName().slice(0, 100);
    const swapId = generateSwapId();
    const submitBtn = document.getElementById('swapRequestSubmitBtn');
    swapMutationInFlight = true;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await setDoc(doc(fbDb, 'swaps', swapId), {
        fromUid: uid,
        fromName,
        date: dateKey,
        myShift,
        wantShift,
        note,
        status: 'open',
        toUid: '',
        toName: '',
        permissionByUid: '',
        permissionByName: '',
        authorityName: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      if (epoch !== swapEpoch) return;
      closeSheet('swapRequestBackdrop');
      haptic(12);
      showToast(t('swapCreatedToast'));
    } catch (err) {
      if (epoch !== swapEpoch) return;
      console.warn('Create swap failed:', err && err.code ? err.code : err);
      showErr(t('swapActionFailedToast'));
    } finally {
      if (epoch === swapEpoch) swapMutationInFlight = false;
      if (submitBtn) {
        const currentDeadline = getSwapRequestFormDeadline();
        submitBtn.disabled = !currentDeadline || Date.now() >= currentDeadline || swapState.reqMyShift === swapState.reqWantShift;
      }
    }
  }

  function confirmAcceptSwap(swap) {
    if (!swap || !isAuthenticatedUser() || !isAddaActive() || swapMutationInFlight) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    const uid = authUser.uid;
    if (swap.fromUid === uid) return;
    const meta = getSwapMeta(swap);
    if (swap.status !== 'open' || meta.isExpiredOpen) {
      showToast(t('swapDeadlinePassedErr'));
      return;
    }
    if (hasUserActiveSwap(uid)) {
      showToast(t('swapActiveLimitErr'));
      return;
    }
    openConfirmSheet({
      title: t('swapAcceptConfirmTitle'),
      message: t('swapAcceptConfirmMsg', {
        want: swap.wantShift,
        name: swap.fromName,
        my: swap.myShift,
        date: formatSwapDateLabel(swap.date)
      }),
      confirmLabel: t('swapAcceptBtn'),
      isDanger: false,
      onConfirm: async () => {
        if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || swapMutationInFlight) return;
        const epoch = swapEpoch;
        swapMutationInFlight = true;
        try {
          await updateDoc(doc(fbDb, 'swaps', swap.id), {
            toUid: uid,
            toName: getOwnAddaDisplayName().slice(0, 100),
            status: 'accepted',
            updatedAt: serverTimestamp()
          });
          if (epoch !== swapEpoch) return;
          haptic(14);
          showToast(t('swapAcceptedToast'));
        } catch (err) {
          if (epoch !== swapEpoch) return;
          console.warn('Accept swap failed:', err && err.code ? err.code : err);
          showToast(t('swapActionFailedToast'));
        } finally {
          if (epoch === swapEpoch) swapMutationInFlight = false;
        }
      }
    });
  }

  function confirmCancelSwap(swap) {
    if (!swap || !isAuthenticatedUser() || swapMutationInFlight) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    openConfirmSheet({
      title: t('swapCancelConfirmTitle'),
      message: t('swapCancelConfirmMsg', { date: formatSwapDateLabel(swap.date) }),
      confirmLabel: t('swapCancelBtn'),
      isDanger: true,
      onConfirm: async () => {
        if (!fbDb || !isAuthenticatedUser() || swapMutationInFlight) return;
        const epoch = swapEpoch;
        swapMutationInFlight = true;
        try {
          await updateDoc(doc(fbDb, 'swaps', swap.id), {
            status: 'cancelled',
            updatedAt: serverTimestamp()
          });
          if (epoch !== swapEpoch) return;
          haptic(10);
          showToast(t('swapCancelledToast'));
        } catch (err) {
          if (epoch !== swapEpoch) return;
          console.warn('Cancel swap failed:', err && err.code ? err.code : err);
          showToast(t('swapActionFailedToast'));
        } finally {
          if (epoch === swapEpoch) swapMutationInFlight = false;
        }
      }
    });
  }

  function openSwapPermissionSheet(swap) {
    if (!swap || !isAuthenticatedUser() || !isAddaActive()) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    const meta = getSwapMeta(swap);
    if (swap.status !== 'accepted' || meta.isExpiredAccepted) {
      showToast(t('swapDeadlinePassedErr'));
      return;
    }
    swapState.permSwapId = swap.id;
    const input = document.getElementById('swapAuthorityInput');
    const errEl = document.getElementById('swapAuthorityError');
    if (input) {
      input.value = '';
      input.classList.remove('is-invalid');
    }
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.remove('visible');
    }
    openSheet('swapPermissionBackdrop');
  }

  async function submitSwapPermission(e) {
    if (e) e.preventDefault();
    if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || swapMutationInFlight) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    const swap = getSwapById(swapState.permSwapId);
    if (!swap) {
      closeSheet('swapPermissionBackdrop');
      return;
    }
    const input = document.getElementById('swapAuthorityInput');
    const errEl = document.getElementById('swapAuthorityError');
    const authorityName = String(input ? input.value : '').trim().replace(/\s+/g, ' ').slice(0, 50);
    if (!authorityName) {
      if (input) input.classList.add('is-invalid');
      if (errEl) {
        errEl.textContent = t('swapPermAuthorityRequiredErr');
        errEl.classList.add('visible');
      }
      return;
    }
    const meta = getSwapMeta(swap);
    if (swap.status !== 'accepted' || meta.isExpiredAccepted) {
      closeSheet('swapPermissionBackdrop');
      showToast(t('swapDeadlinePassedErr'));
      return;
    }
    const epoch = swapEpoch;
    const submitBtn = document.getElementById('swapPermissionSubmitBtn');
    swapMutationInFlight = true;
    if (submitBtn) submitBtn.disabled = true;
    try {
      await updateDoc(doc(fbDb, 'swaps', swap.id), {
        status: 'final',
        permissionByUid: authUser.uid,
        permissionByName: getOwnAddaDisplayName().slice(0, 100),
        authorityName,
        updatedAt: serverTimestamp()
      });
      if (epoch !== swapEpoch) return;
      closeSheet('swapPermissionBackdrop');
      haptic(14);
      showToast(t('swapFinalToast'));
    } catch (err) {
      if (epoch !== swapEpoch) return;
      console.warn('Finalize swap failed:', err && err.code ? err.code : err);
      if (errEl) {
        errEl.textContent = t('swapActionFailedToast');
        errEl.classList.add('visible');
      }
    } finally {
      if (epoch === swapEpoch) swapMutationInFlight = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  function confirmDenySwap(swap) {
    if (!swap || !isAuthenticatedUser() || !isAddaActive() || swapMutationInFlight) return;
    if (isClientOffline()) {
      showToast(t('swapOfflineMsg'));
      return;
    }
    openConfirmSheet({
      title: t('swapDeniedConfirmTitle'),
      message: t('swapDeniedConfirmMsg'),
      confirmLabel: t('swapPermDeniedBtn'),
      isDanger: true,
      onConfirm: async () => {
        if (!fbDb || !isAuthenticatedUser() || !isAddaActive() || swapMutationInFlight) return;
        const epoch = swapEpoch;
        swapMutationInFlight = true;
        try {
          await updateDoc(doc(fbDb, 'swaps', swap.id), {
            status: 'denied',
            permissionByUid: authUser.uid,
            permissionByName: getOwnAddaDisplayName().slice(0, 100),
            authorityName: '',
            updatedAt: serverTimestamp()
          });
          if (epoch !== swapEpoch) return;
          haptic(10);
          showToast(t('swapDeniedToast'));
        } catch (err) {
          if (epoch !== swapEpoch) return;
          console.warn('Deny swap failed:', err && err.code ? err.code : err);
          showToast(t('swapActionFailedToast'));
        } finally {
          if (epoch === swapEpoch) swapMutationInFlight = false;
        }
      }
    });
  }

  function jumpToDateInSheet(dateKey) {
    const [y, m, d] = String(dateKey || '').split('-').map(Number);
    if (!y || !m || !d) return;
    let cy = y;
    let cm = m - 1;
    if (d >= 26) {
      cm = (cm + 1) % 12;
      if (cm === 0) cy += 1;
    }
    if (YEARS.includes(cy)) {
      state.activeYear = cy;
      state.activeCycle = cm;
    }
    unsubscribeAddaToday();
    inspectedRemoteStaff = null;
    state.viewMode = 'sheet';
    saveState();
    render();
    const targetObj = activeCycleDates.find(item => item.key === dateKey);
    if (targetObj) {
      openDaySheet(targetObj);
    }
  }

  function renderSwapSectionMarkup() {
    const uid = authUser ? authUser.uid : '';
    const adminMode = isCurrentUserAdmin();
    const nowMs = Date.now();
    const isOffline = isClientOffline() || swapState.offlineError;
    const allItems = swapState.items || [];

    const myCards = [];
    const openCards = [];

    allItems.forEach(s => {
      const meta = getSwapMeta(s, nowMs);
      const isMine = uid && (s.fromUid === uid || s.toUid === uid);
      if (s.status === 'cancelled') return;

      if (s.status === 'accepted') {
        if (isMine) {
          if (!meta.isExpiredAccepted || isWithinRetention(meta.deadlineMs || s.updatedAtMs, nowMs)) {
            myCards.push({ swap: s, meta });
          }
        }
        return;
      }
      if ((s.status === 'final' || s.status === 'denied') && isMine) {
        if (isWithinRetention(s.updatedAtMs || meta.deadlineMs, nowMs)) {
          myCards.push({ swap: s, meta });
        }
        return;
      }
      if (s.status === 'open' && !meta.isExpiredOpen) {
        openCards.push({ swap: s, meta });
      }
    });

    // Pin active accepted swaps first, then newest updated
    myCards.sort((a, b) => {
      const aActive = a.swap.status === 'accepted' && !a.meta.isExpiredAccepted ? 0 : 1;
      const bActive = b.swap.status === 'accepted' && !b.meta.isExpiredAccepted ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return (b.swap.updatedAtMs || b.swap.createdAtMs) - (a.swap.updatedAtMs || a.swap.createdAtMs);
    });
    openCards.sort((a, b) => a.swap.date.localeCompare(b.swap.date) || (b.swap.createdAtMs - a.swap.createdAtMs));

    const myHtml = myCards.length ? `
      <div class="swap-subhead">${escapeHTML(t('swapMySectionTitle'))}</div>
      <div class="swap-list">
        ${myCards.map(({ swap, meta }) => {
          const dateLabel = formatSwapDateLabel(swap.date);
          const pairLine = t('swapAcceptedWith', {
            from: swap.fromName,
            my: swap.myShift,
            to: swap.toName || '—',
            want: swap.wantShift,
            date: dateLabel
          });
          if (swap.status === 'accepted' && !meta.isExpiredAccepted) {
            const timeLeft = t('swapTimeLeft', { time: formatSwapRemaining(meta.remainingMs) });
            return `
              <article class="swap-card is-accepted">
                <div class="swap-card-main">${escapeHTML(pairLine)}</div>
                <div class="swap-status-line">${escapeHTML(t('swapAcceptedStatus'))}</div>
                <div class="swap-deadline${meta.isUrgent ? ' is-urgent' : ''}">${escapeHTML(timeLeft)}</div>
                <div class="swap-actions">
                  <button type="button" class="btn-primary" data-swap-perm-ok="${escapeHTML(swap.id)}">${escapeHTML(t('swapPermGrantedBtn'))}</button>
                  <button type="button" class="btn-danger" data-swap-perm-no="${escapeHTML(swap.id)}">${escapeHTML(t('swapPermDeniedBtn'))}</button>
                </div>
                ${adminMode ? `<div class="swap-actions"><button type="button" class="btn-quiet" data-swap-cancel="${escapeHTML(swap.id)}">${escapeHTML(t('swapCancelBtn'))}</button></div>` : ''}
              </article>
            `;
          }
          if (swap.status === 'accepted' && meta.isExpiredAccepted) {
            return `
              <article class="swap-card is-expired">
                <div class="swap-card-main">${escapeHTML(pairLine)}</div>
                <div class="swap-status-line">${escapeHTML(t('swapExpiredStatus'))}</div>
              </article>
            `;
          }
          if (swap.status === 'final') {
            return `
              <article class="swap-card is-final">
                <div class="swap-card-main">${escapeHTML(pairLine)}</div>
                <div class="swap-status-line">${escapeHTML(t('swapFinalStatus', { authority: swap.authorityName, by: swap.permissionByName }))}</div>
                <div class="swap-reminder-box">
                  <span>${escapeHTML(t('swapSheetReminder'))}</span>
                  <button type="button" class="swap-reminder-btn" data-swap-jump="${escapeHTML(swap.date)}">${escapeHTML(t('swapJumpToDateBtn', { date: dateLabel }))}</button>
                </div>
              </article>
            `;
          }
          return `
            <article class="swap-card is-denied">
              <div class="swap-card-main">${escapeHTML(pairLine)}</div>
              <div class="swap-status-line">${escapeHTML(t('swapDeniedStatus'))}</div>
            </article>
          `;
        }).join('')}
      </div>
    ` : '';

    const openHtml = openCards.length ? openCards.map(({ swap, meta }) => {
      const dateLabel = formatSwapDateLabel(swap.date);
      const isOwn = uid && swap.fromUid === uid;
      const line = t('swapOpenCardLine', {
        name: swap.fromName,
        date: dateLabel,
        my: swap.myShift,
        want: swap.wantShift
      });
      const deadlineLine = t('swapCardDeadline', { dt: formatSwapDateTime(meta.deadlineMs) });
      const canCancel = isOwn || adminMode;
      return `
        <article class="swap-card">
          <div class="swap-card-main">${escapeHTML(line)}</div>
          ${swap.note ? `<div class="swap-card-note">${escapeHTML(swap.note)}</div>` : ''}
          <div class="swap-deadline${meta.remainingMs < SWAP_URGENT_HOURS * 3600000 ? ' is-urgent' : ''}">${escapeHTML(deadlineLine)}</div>
          <div class="swap-actions">
            ${!isOwn ? `<button type="button" class="btn-primary" data-swap-accept="${escapeHTML(swap.id)}">${escapeHTML(t('swapAcceptBtn'))}</button>` : ''}
            ${canCancel ? `<button type="button" class="btn-danger" data-swap-cancel="${escapeHTML(swap.id)}">${escapeHTML(t('swapCancelBtn'))}</button>` : ''}
          </div>
        </article>
      `;
    }).join('') : `<div class="swap-empty-note">${escapeHTML(t('swapOpenEmpty'))}</div>`;

    const hasActive = hasUserActiveSwap(uid, nowMs);
    return `
      <section class="swap-section" aria-label="${escapeHTML(t('ariaSwapSection'))}">
        <div class="swap-section-head">
          <h3 class="swap-section-title">${escapeHTML(t('swapSectionTitle'))}</h3>
          <button type="button" id="swapRequestBtn" class="btn-primary swap-request-btn"${hasActive ? ' disabled' : ''}>${escapeHTML(t('swapRequestBtn'))}</button>
        </div>
        ${isOffline ? `<div class="swap-empty-note" role="status">${escapeHTML(t('swapOfflineMsg'))}</div>` : ''}
        ${myHtml}
        <div class="swap-subhead">${escapeHTML(t('swapOpenSectionTitle'))}</div>
        <div class="swap-list">${openHtml}</div>
      </section>
    `;
  }

  function wireSwapHandlers(container) {
    if (!container) return;
    document.getElementById('swapRequestBtn')?.addEventListener('click', openSwapRequestSheet);
    container.querySelectorAll('[data-swap-accept]').forEach(btn => {
      btn.addEventListener('click', () => {
        const swap = getSwapById(btn.dataset.swapAccept);
        if (swap) confirmAcceptSwap(swap);
      });
    });
    container.querySelectorAll('[data-swap-cancel]').forEach(btn => {
      btn.addEventListener('click', () => {
        const swap = getSwapById(btn.dataset.swapCancel);
        if (swap) confirmCancelSwap(swap);
      });
    });
    container.querySelectorAll('[data-swap-perm-ok]').forEach(btn => {
      btn.addEventListener('click', () => {
        const swap = getSwapById(btn.dataset.swapPermOk);
        if (swap) openSwapPermissionSheet(swap);
      });
    });
    container.querySelectorAll('[data-swap-perm-no]').forEach(btn => {
      btn.addEventListener('click', () => {
        const swap = getSwapById(btn.dataset.swapPermNo);
        if (swap) confirmDenySwap(swap);
      });
    });
    container.querySelectorAll('[data-swap-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        jumpToDateInSheet(btn.dataset.swapJump);
      });
    });
  }

  // Static modal listeners for Shift Swap sheets
  document.getElementById('swapRequestCloseX')?.addEventListener('click', () => closeSheet('swapRequestBackdrop'));
  document.getElementById('swapRequestCancelBtn')?.addEventListener('click', () => closeSheet('swapRequestBackdrop'));
  document.getElementById('swapRequestForm')?.addEventListener('submit', submitSwapRequest);
  document.getElementById('swapDateSelect')?.addEventListener('change', e => {
    const nextDate = e.target.value;
    swapState.reqDate = nextDate;
    const marked = getOwnShiftForDate(nextDate);
    if (marked) {
      swapState.reqMyShift = marked;
      if (swapState.reqWantShift === swapState.reqMyShift) {
        swapState.reqWantShift = SWAP_SHIFTS.find(s => s !== swapState.reqMyShift) || 'B';
      }
    }
    syncSwapRequestFormUI();
  });
  document.querySelectorAll('[data-swap-my]').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.swapMy;
      if (!SWAP_SHIFTS.includes(s)) return;
      swapState.reqMyShift = s;
      if (swapState.reqWantShift === s) {
        swapState.reqWantShift = SWAP_SHIFTS.find(x => x !== s) || 'B';
      }
      haptic(6);
      syncSwapRequestFormUI();
    });
  });
  document.querySelectorAll('[data-swap-want]').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.swapWant;
      if (!SWAP_SHIFTS.includes(s) || s === swapState.reqMyShift) return;
      swapState.reqWantShift = s;
      haptic(6);
      syncSwapRequestFormUI();
    });
  });
  document.getElementById('swapNoteInput')?.addEventListener('input', e => {
    swapState.reqNote = String(e.target.value || '').slice(0, 100);
  });

  document.getElementById('swapPermissionCloseX')?.addEventListener('click', () => closeSheet('swapPermissionBackdrop'));
  document.getElementById('swapPermissionCancelBtn')?.addEventListener('click', () => closeSheet('swapPermissionBackdrop'));
  document.getElementById('swapPermissionForm')?.addEventListener('submit', submitSwapPermission);
  document.getElementById('swapAuthorityInput')?.addEventListener('input', e => {
    e.target.classList.remove('is-invalid');
    const errEl = document.getElementById('swapAuthorityError');
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.remove('visible');
    }
  });

  function render() {
    const root = document.getElementById('appRoot');
    if (!isAuthenticatedUser()) {
      unsubscribeAddaToday();
      renderAuthGate(root);
      return;
    }

    const adminMode = isCurrentUserAdmin();

    if (state.viewMode === 'adda') {
      if (isAddaActive()) {
        subscribeAddaToday();
        renderAdda(root);
      } else {
        renderAddaJoinScreen(root);
      }
      return;
    }

    unsubscribeAddaToday();

    if (inspectedRemoteStaff && adminMode) {
      renderSheet(root, inspectedRemoteStaff, true);
      return;
    }
    inspectedRemoteStaff = null;

    const staff = getActiveStaff();
    if (adminMode && state.viewMode === 'overview') {
      renderOverview(root, staff);
      return;
    }
    if (!staff) {
      renderOnboarding(root);
      return;
    }
    if (!isValidRequiredName(staff.name)) {
      renderSheet(root, staff, false);
      openModal('rename');
      const nameEl = document.getElementById('modalName');
      const nameErr = document.getElementById('modalNameError');
      if (nameEl && nameErr) {
        nameEl.classList.add('is-invalid');
        nameErr.textContent = t('nameRequiredErr');
        nameErr.classList.add('visible');
      }
      return;
    }
    renderSheet(root, staff, false);
  }

  lastKnownDateKey = getTodayKeyAndCycle().key;
  syncInstallAppUI();
  syncAuthUI();
  applyLanguageUI();
  render();
  window.__hajriBooted = true;
  initFirebase();
})();
