import { FILLED_LINE_ICONS, LINE_ICONS, LINE_ICON_WIDTHS } from './line-icons.js';

// Plain names, tints and wording helpers every screen shares. Pure, no DOM; runs after format.ts.
export const namesScript = String.raw`  // ─── Plain names and wording helpers (pure) ───────────────────────────────
  var ROLE_WORD = { worker: 'Worker', verifier: 'Verifier', pm: 'Project manager', architect: 'Architect',
    explorer: 'Explorer', researcher: 'Researcher', documenter: 'Documenter', triage: 'Triage',
    backend: 'Backend worker', frontend: 'Frontend worker', database: 'Database worker',
    'db-migration': 'Migration worker', 'devops-agent': 'DevOps worker', 'flutter-developer': 'Flutter worker',
    'qa-tester': 'QA worker', 'security-auditor': 'Security worker', main: 'Project manager' };
  var ROLE_JOB = {
    worker: 'Builds one task at a time in its own worktree.',
    verifier: 'Checks finished work against the plan and reports defects.',
    pm: 'Runs the task loop, hands out work and reports to you.',
    architect: 'Designs the contracts and settles disagreements.',
    explorer: 'Reads the code and reports what exists.',
    researcher: 'Looks things up in docs and on the web.',
    documenter: 'Updates the docs after a milestone passes.',
    triage: 'Sorts new work and decides who takes it.',
    backend: 'Builds server code for one task in its own worktree.',
    frontend: 'Builds screens for one task in its own worktree.',
    database: 'Changes the schema for one task in its own worktree.',
    'db-migration': 'Writes and checks database migrations.',
    'devops-agent': 'Builds pipelines and deploy setup for one task.',
    'flutter-developer': 'Builds the mobile app for one task.',
    'qa-tester': 'Writes and runs tests for finished work.',
    'security-auditor': 'Looks for security problems and reports them.',
    main: 'Runs the task loop, hands out work and reports to you.'
  };
  var FAMILIES = [['claude', 'Claude'], ['anthropic', 'Claude'], ['gpt', 'OpenAI'], ['openai', 'OpenAI'],
    ['codex', 'OpenAI'], ['gemini', 'Gemini'], ['google', 'Gemini'], ['antigravity', 'Antigravity']];
  var FAMILY_TINT = { Claude: 'run', OpenAI: 'warn', Gemini: 'violet', Antigravity: 'ok' };
  var EFFORTS = { low: 'low', med: 'med', medium: 'med', high: 'high', max: 'max', xhigh: 'xhigh' };
  var UNKNOWN = 'unknown';

  function lower(v) { return String(v == null ? '' : v).toLowerCase(); }
  function roleKey(role) {
    var key = lower(role).replace(/^nativ:/, '');
    return ROLE_WORD[key] ? key : '';
  }

  var names = {
    unknown: UNKNOWN,
    role: function (role) { return ROLE_WORD[roleKey(role)] || UNKNOWN; },
    roleJob: function (role) { return ROLE_JOB[roleKey(role)] || UNKNOWN; },
    model: function (id) {
      var v = lower(id).replace(/^.*\//, '').replace(/^claude-/, '');
      return v || UNKNOWN;
    },
    provider: function (id) {
      var v = lower(id);
      for (var i = 0; i < FAMILIES.length; i++) {
        if (v.indexOf(FAMILIES[i][0]) !== -1) return FAMILIES[i][1];
      }
      return UNKNOWN;
    },
    effort: function (value) {
      var word = EFFORTS[lower(value)];
      return word ? 'effort ' + word : UNKNOWN;
    },
    avatar: function (role) {
      var word = names.role(role);
      return word === UNKNOWN ? '?' : word.charAt(0);
    },
    /** Series tint from a provider id, model id or family word; unknown gets the neutral pair. */
    tint: function (id) {
      var key = FAMILY_TINT[names.provider(id)];
      if (!key) return { color: 'var(--fg-3)', bg: 'var(--surface-2)' };
      return { color: 'var(--' + key + ')', bg: 'var(--' + key + '-soft)' };
    }
  };

  function groupThousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  var baseMoney = Studio.fmt.money;
  Studio.fmt.money = function (v) {
    if (v == null || isNaN(v)) return '-';
    var n = Number(v);
    if (Math.abs(n) < 100) return baseMoney(v);
    return (n < 0 ? '-$' : '$') + groupThousands(Math.round(Math.abs(n)));
  };
  Studio.fmt.pct = function (v) {
    if (v == null || isNaN(v)) return '-';
    return Math.round(Number(v) * 100) + '%';
  };
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  /** Weekday of a YYYY-MM-DD date, from its parts in UTC so no time zone shifts it. */
  Studio.fmt.weekday = function (date) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
    if (!m) return '-';
    return DAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  };

  var LINE = ${JSON.stringify(LINE_ICONS)};
  var LINE_FILLED = ${JSON.stringify(FILLED_LINE_ICONS)};
  var LINE_WIDTH = ${JSON.stringify(LINE_ICON_WIDTHS)};
  /** A canvas line icon (24 box, canvas stroke width, aria-hidden); an unknown name gives an empty string. */
  Studio.ui.line = function (name, size) {
    if (!LINE[name]) return '';
    var px = size || 16;
    var width = LINE_WIDTH[name] || 1.8;
    var paint = LINE_FILLED.indexOf(name) !== -1 ? 'fill="currentColor"' :
      'fill="none" stroke="currentColor" stroke-width="' + width + '"';
    return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 24 24" ' + paint +
      ' aria-hidden="true">' + LINE[name] + '</svg>';
  };
  Studio.names = names;
`;
