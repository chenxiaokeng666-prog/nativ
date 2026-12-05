// The folded "More settings" area of the Models page: number settings and the Tier 1 AI row.
export const modelsSettingsScript = String.raw`  var NUM_FIELDS = [
    ['queue.concurrency', 'Agents at once'],
    ['checks.timeoutSeconds', 'Check timeout (seconds)'],
    ['review.timeoutSeconds', 'Review timeout (seconds)'],
    ['limits.cooldownMinutes.default', 'Cooldown after a limit (minutes)'],
    ['activity.retainDays', 'Keep activity (days)'],
    ['benchmarks.targets.firstTryRate', 'Target: first-try rate'],
    ['benchmarks.targets.fixAttempts', 'Target: fix attempts'],
    ['benchmarks.targets.minutesToVerified', 'Target: minutes to verified'],
    ['benchmarks.targets.scopeViolations', 'Target: scope violations']
  ];

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function setPath(obj, path, value) {
    var keys = path.split('.');
    var last = keys.pop();
    var at = keys.reduce(function (o, k) { o[k] = o[k] || {}; return o[k]; }, obj);
    at[last] = value;
  }

  function numField(path, label) {
    var edit = m.nums[path];
    var cur = edit !== undefined ? edit : getPath(m.settings, path);
    var def = getPath(m.defaults, path);
    var shown = cur === undefined ? '' : cur;
    return '<label>' + esc(label) + '<input type="number" data-field="num" data-path="' + esc(path) +
      '" value="' + esc(shown) + '"><span class="default">Default: ' + esc(def === undefined ? 'not set' : def) +
      '</span></label>';
  }

  function tier1Row() {
    return '<div class="more-tier"><span>Tier 1 AI</span>' +
      '<button type="button" class="more-open" data-act="models-tier1">Open</button></div>';
  }

  function moreArea() {
    var open = !!m.more;
    var head = '<button type="button" class="more-toggle" data-act="models-more" aria-expanded="' + open +
      '">More settings</button>';
    if (!open) return '<div class="more">' + head + '</div>';
    return '<div class="more">' + head + '<div class="settings">' +
      NUM_FIELDS.map(function (f) { return numField(f[0], f[1]); }).join('') + '</div>' + tier1Row() + '</div>';
  }
`;
