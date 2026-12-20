/* Storage, UI, Calendar & Firebase Configuration Constants */
export const STORAGE_KEY = 'hajri_ledger_v2_data';
export const OWNER_UID_KEY = 'hajri_ledger_owner_uid';
export const LOCAL_TS_KEY = 'hajri_ledger_local_ts';
export const THEME_KEY = 'hajri_ledger_theme';
export const RECOVERY_KEY = 'hajri_ledger_recovery_v1';

export const UI_VIEW_KEY = 'hajri_ui_view';
export const UI_MISSED_DISMISS_KEY = 'hajri_ui_missed_dismissed';
export const UI_FUN_KEY = 'hajri_ui_fun';
export const UI_MILESTONES_KEY = 'hajri_ui_milestones';
export const UI_INSIGHTS_DISMISS_KEY = 'hajri_ui_insights_dismissed';
export const UI_REMINDER_TIME_KEY = 'hajri_ui_reminder_time';
export const UI_GOALS_KEY = 'hajri_ui_goals';
export const UI_LANG_KEY = 'hajri_ui_lang_v1';
export const UI_PENDING_DELETES_KEY = 'hajri_ui_pending_deletes';

export const LANG_META = {
  en: { code: 'en', label: 'English', sub: 'English (Default)', htmlLang: 'en' },
  hi: { code: 'hi', label: 'हिन्दी', sub: 'हिन्दी (Hindi)', htmlLang: 'hi' },
  hr: { code: 'hr', label: 'हरियाणवी', sub: 'हरियाणवी (हिन्दी लिपि)', htmlLang: 'hi' },
  pa: { code: 'pa', label: 'पंजाबी', sub: 'पंजाबी (हिन्दी लिपि)', htmlLang: 'hi' },
  raj: { code: 'raj', label: 'राजस्थानी', sub: 'राजस्थानी (हिन्दी लिपि)', htmlLang: 'hi' }
};

export const ADMIN_EMAILS = ['sa8518430@gmail.com'];
export const ADMIN_PAGE_SIZE = 30;
export const YEARS = Array.from({ length: 15 }, (_, i) => 2026 + i);
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* Google Sheets backup scope (non-sensitive per-file access) */
export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

/* Community / Adda configuration */
export const ADDA_EMPTY_THRESHOLD = 4;
export const ADDA_REACTIONS = ['👏', '🔥', '☕'];
export const UI_ADDA_JOINED_PREFIX = 'hajri_adda_joined_';
export const UI_ADDA_OPTIN_PREFIX = 'hajri_adda_optin_';
export const UI_ADDA_NAME_PREFIX = 'hajri_adda_name_';
export const UI_ADDA_CACHE_PREFIX = 'hajri_adda_cache_';

/* Shift Swap configuration */
export const SHIFT_START_TIMES = { A: '06:00', B: '14:00', C: '22:00' };
export const SWAP_SHIFTS = ['A', 'B', 'C'];
export const SWAP_DEADLINE_HOURS = 7;
export const SWAP_URGENT_HOURS = 2;
export const SWAP_WINDOW_DAYS = 7;
export const SWAP_RETENTION_DAYS = 3;
export const SWAP_QUERY_LIMIT = 50;
export const UI_SWAP_LAST_SEEN_PREFIX = 'hajri_swap_last_seen_';
export const UI_SWAP_CACHE_PREFIX = 'hajri_swap_cache_';

