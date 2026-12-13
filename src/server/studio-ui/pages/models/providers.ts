import { PROVIDER_FAMILIES, PROVIDER_FAMILY_OF, PROVIDER_IDS } from '../../../../providers/types.js';

// Routes of each family, in the registry order (cli first, then api).
const ROUTES = Object.fromEntries(
  PROVIDER_FAMILIES.map((f) => [f, PROVIDER_IDS.filter((id) => PROVIDER_FAMILY_OF[id] === f)]),
);

// One card per provider family: Claude, OpenAI, Gemini, Antigravity. Cards paint in place, so an
// open key form is never rebuilt by another card's answer.
export const modelsProvidersScript = String.raw`  var ROUTES = ${JSON.stringify(ROUTES)};
  var FAMILIES = [['claude', 'Claude', 'Claude Code CLI'], ['openai', 'OpenAI', 'Codex CLI'],
    ['gemini', 'Gemini', 'Gemini CLI'], ['antigravity', 'Antigravity', 'Antigravity CLI']];
  var NO_ANSWER_MS = 15000;
  var famView = { since: 0, open: {}, checking: {}, painted: {}, timer: null };

  function syncProviders() { m.providers = pipe.providers || []; }

  function familyList(f) {
    return ROUTES[f].map(function (id) { return providerOf(m, id); }).filter(Boolean);
  }

  // checking, none (no answer) or ready; a family is ready as soon as one route answered.
  function familyPhase(f) {
    if (famView.checking[f]) return 'checking';
    if (familyList(f).length) return 'ready';
    var failed = ROUTES[f].every(function (id) { return pipe.providerErrors[id]; });
    if (failed || Date.now() - famView.since >= NO_ANSWER_MS) return 'none';
    return 'checking';
  }

  function daysLeft(list) {
    var days = list.filter(function (p) { return p.expiresAt; }).map(function (p) {
      return Math.ceil((Date.parse(p.expiresAt) - Date.now()) / 86400000);
    });
    return days.length ? Math.min.apply(null, days) : null;
  }

  function familyStatus(f, phase) {
    if (phase === 'checking') return { word: 'Checking...', ink: 'var(--fg-3)' };
    if (phase === 'none') return { word: 'No answer', ink: 'var(--warn)' };
    var connected = familyList(f).filter(function (p) { return p.state === 'connected'; });
    if (!connected.length) return { word: 'Not signed in', ink: 'var(--warn)' };
    var days = daysLeft(connected);
    if (days === null || days < 0) return { word: 'Connected', ink: 'var(--ok)' };
    return { word: 'Expires in ' + days + (days === 1 ? ' day' : ' days'), ink: 'var(--ok)' };
  }

  function modelCount(connected) {
    var seen = {};
    connected.forEach(function (p) { p.models.forEach(function (x) { seen[x.id] = x; }); });
    return Object.keys(seen).map(function (k) { return seen[k]; });
  }

  function foundLine(f, phase) {
    if (phase === 'checking') return '';
    if (phase === 'none') return 'The check did not finish. Try again.';
    var connected = familyList(f).filter(function (p) { return p.state === 'connected'; });
    if (!connected.length) return 'No subscription or API key found · its models are locked';
    var found = modelCount(connected);
    var line = found.length + (found.length === 1 ? ' model' : ' models') + ' found';
    var efforts = found.some(function (x) { return x.efforts && x.efforts.length; });
    if (efforts) return line + ' · effort levels supported';
    if (f === 'gemini' && found.length) return line + ' · thinking budget supported';
    return line;
  }

  function viaLine(f, cli) {
    var hasApi = ROUTES[f].some(isApi);
    return cli + (hasApi ? ' · API key' : '');
  }

  function cardAction(f, phase) {
    var data = function (act) { return { name: 'act', value: act }; };
    if (phase === 'checking') return '';
    var btn = function (text, act) {
      return Studio.ui.button({ text: text, size: 'lg', data: data(act) });
    };
    if (phase === 'none') return btn('Retry', 'models-retry-family');
    var connected = familyList(f).some(function (p) { return p.state === 'connected'; });
    return connected ? btn('Re-check', 'models-recheck') : btn('How to get access', 'models-access');
  }

  function headHtml(f) {
    var row = FAMILIES.filter(function (x) { return x[0] === f; })[0];
    var phase = familyPhase(f);
    var status = familyStatus(f, phase);
    var tint = Studio.names.tint(f);
    var avatar = '<div class="fam-avatar" style="background:' + tint.bg + ';color:' + tint.color + '">' +
      esc(row[1].charAt(0)) + '</div>';
    return '<div class="fam-top">' + avatar + '<div class="fam-who"><div class="fam-name">' + esc(row[1]) +
      '</div><div class="fam-via">' + esc(viaLine(f, row[2])) + '</div></div><span class="fam-status" ' +
      'style="color:' + status.ink + '" role="status">● ' + esc(status.word) + '</span></div>' +
      '<div class="fam-found">' + esc(foundLine(f, phase)) + '</div><div class="fam-act">' +
      cardAction(f, phase).replace('<button ', '<button data-family="' + f + '" ') + '</div>';
  }

  var CLI_STEP = { claude: 'Run claude auth login in a terminal on this machine.',
    openai: 'Run codex login in a terminal on this machine.' };

  function routeSteps(f, id) {
    if (isApi(id)) {
      return 'Or set NATIV_' + f.toUpperCase() + '_API_KEY on this machine and restart nativ.';
    }
    return CLI_STEP[f] || 'Sign in with the ' + f + ' command line tool on this machine.';
  }

  function routeName(f, id) {
    var row = FAMILIES.filter(function (x) { return x[0] === f; })[0];
    return isApi(id) ? 'API key' : row[2] + ' sign-in';
  }

  function routeHtml(f, id) {
    return '<div class="fam-route"><div class="fam-route-name">' + esc(routeName(f, id)) + '</div>' +
      '<div data-slot="connect" data-provider="' + esc(id) + '">' + connectSlot(m, id) + '</div>' +
      '<div class="conn-help">' + esc(routeSteps(f, id)) + '</div></div>';
  }

  function formHtml(f) {
    if (!famView.open[f]) return '';
    var gate = hasSessionKey() ? '' : '<div class="conn-help">Buttons to sign in or save a key show ' +
      'when Studio runs for its owner. The steps below work on your own machine.</div>';
    return gate + ROUTES[f].map(function (id) { return routeHtml(f, id); }).join('') +
      '<button type="button" class="fam-close" data-act="models-access" data-family="' + f + '">Close</button>';
  }

  function cardHtml(row) {
    var f = row[0];
    var head = headHtml(f);
    var form = formHtml(f);
    famView.painted[f + 'head'] = head;
    famView.painted[f + 'form'] = form;
    return '<section class="fam-card" data-family="' + f + '"><div class="fam-head" data-part="head">' + head +
      '</div><div class="fam-form" data-part="form">' + form + '</div></section>';
  }

  function cardsHtml() {
    syncProviders();
    return '<div class="fam-grid">' + FAMILIES.map(cardHtml).join('') + '</div>';
  }

  function paintPart(panel, f, part, build) {
    var el = panel.querySelector('[data-family="' + f + '"] [data-part="' + part + '"]');
    if (!el) return;
    var html = build(f);
    if (famView.painted[f + part] === html) return;
    el.innerHTML = html;
    famView.painted[f + part] = html;
  }

  // Writes only the card parts whose markup changed; a typed key in another card stays put.
  function paintFamilies() {
    var panel = document.getElementById('panel-models');
    if (!panel || Studio.state.view !== 'models') return;
    syncProviders();
    FAMILIES.forEach(function (row) {
      paintPart(panel, row[0], 'head', headHtml);
      paintPart(panel, row[0], 'form', formHtml);
    });
  }

  function armNoAnswer() {
    if (famView.timer) clearTimeout(famView.timer);
    famView.timer = setTimeout(function () { famView.timer = null; paintFamilies(); }, NO_ANSWER_MS + 50);
  }

  function askProvider(id, fresh) {
    if (!fresh || !hasSessionKey()) return fetchProviderOne(id);
    return postJson('/api/pipeline/providers/refresh', { provider: id }).then(function (body) {
      var found = (body.providers || []).filter(function (x) { return x.id === id; })[0];
      if (found) setProvider(found);
      pipe.providerErrors[id] = null;
    }, function (e) { pipe.providerErrors[id] = e.message || 'Request failed'; });
  }

  function checkFamily(f, fresh) {
    famView.since = Date.now();
    famView.checking[f] = true;
    paintFamilies();
    armNoAnswer();
    return Promise.all(ROUTES[f].map(function (id) { return askProvider(id, fresh); })).then(function () {
      famView.checking[f] = false;
      paintFamilies();
    });
  }

  function familyOf(id) {
    return FAMILIES.map(function (x) { return x[0]; }).filter(function (f) { return ROUTES[f].indexOf(id) >= 0; })[0];
  }

  function toggleAccess(f) {
    famView.open[f] = !famView.open[f];
    paintFamilies();
  }

  // Entry point for Ctrl K: the family's existing connect form, open in its card.
  Studio.openProviderForm = function (f) {
    famView.open[f] = true;
    Studio.go('models');
    paintFamilies();
  };

  function startFamilies() {
    famView.since = Date.now();
    armNoAnswer();
    return fetchPipeline(['providers']);
  }

  if (Studio.onPaint) Studio.onPaint(paintFamilies);
`;
