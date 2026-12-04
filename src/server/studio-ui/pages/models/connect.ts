// Connect pieces for the Models page. The typed key is read from the input on click, never kept in state.
export const modelsConnectScript = String.raw`  var conn = {};
  var STORE_DOWN = 'Failed: no system credential store on this machine. Set NATIV_<FAMILY>_API_KEY instead.';
  var KEY_HELP = "Saved once for all your projects in your system credential store, never in this project's .env.";

  function isApi(id) { return /-api$/.test(id); }
  function hasSessionKey() {
    return typeof pipe !== 'undefined' && !!pipe.session && pipe.session.human === true;
  }
  function retryBtn(id) {
    return '<button type="button" class="btn small" data-act="models-connect" data-provider="' + esc(id) +
      '">Retry</button>';
  }

  function cliSlot(p, c) {
    var id = esc(p.id);
    if (c.phase === 'waiting') return '<span class="conn-state" role="status">Waiting for browser...</span>';
    if (c.phase === 'connecting') return '<span class="conn-state" role="status">Connecting...</span>';
    if (c.phase === 'connected') return '<span class="conn-state" data-tone="ok" role="status">Connected</span>';
    if (c.phase === 'failed') {
      return '<span class="conn-state" data-tone="bad" role="alert">Failed: ' +
        esc(c.reason || 'sign-in did not finish') + '</span>' + retryBtn(p.id);
    }
    if (p.state === 'connected') return '';
    return '<button type="button" class="btn small" data-act="models-connect" data-provider="' + id +
      '">Connect</button>';
  }

  function disconnectPart(p, c) {
    if (c.source === 'environment' || p.keySource === 'environment') {
      return '<span class="conn-help">Set by an environment variable; unset it to disconnect</span>';
    }
    return '<button type="button" class="btn small" data-act="models-disconnect" data-provider="' + esc(p.id) +
      '">Disconnect</button>';
  }

  function keyPresent(p, c) {
    var env = c.source === 'environment' || p.keySource === 'environment';
    var word = env ? 'Key from nativ environment variable' : 'Key saved in system credential store';
    if (c.phase !== 'saved') word = 'Key present';
    return '<span class="conn-state" data-tone="ok" role="status">' + word + '</span>' + disconnectPart(p, c);
  }

  function keyForm(p, c) {
    var fail = '';
    if (c.phase === 'failed') {
      fail = '<span class="conn-state" data-tone="bad" role="alert">' +
        esc(c.store ? STORE_DOWN : 'Failed: ' + (c.reason || 'the key was not accepted')) + '</span>' + retryBtn(p.id);
      if (c.store) return fail;
    }
    return '<input type="password" autocomplete="off" data-key-for="' + esc(p.id) + '" aria-label="API key for ' +
      esc(p.label) + '"><button type="button" class="btn small" data-act="models-save-key" data-provider="' +
      esc(p.id) + '"' + (c.phase === 'saving' ? ' disabled' : '') + '>Save key</button>' +
      '<span class="conn-help">' + esc(KEY_HELP) + '</span>' + fail;
  }

  function apiSlot(p, c) {
    if (p.state === 'connected' || c.phase === 'saved') return keyPresent(p, c);
    return keyForm(p, c);
  }

  function connectSlot(m, providerId) {
    var p = providerOf(m, providerId);
    if (!p || !hasSessionKey()) return '';
    var c = conn[providerId] || {};
    return isApi(providerId) ? apiSlot(p, c) : cliSlot(p, c);
  }

  function afterConnect(id, patch) {
    conn[id] = patch;
    Studio.repaint('models');
    if (patch.phase === 'connected' || patch.phase === 'saved') return loadModels(true);
  }

  function postJson(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body) }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (b) { return { ok: res.ok, body: b }; });
    });
  }

  function failure(r) {
    var b = r.body || {};
    var text = typeof b.error === 'string' ? b.error : b.reason;
    return { phase: 'failed', reason: text || 'Request failed', store: b.code === 'CREDENTIAL_STORE_UNAVAILABLE' };
  }

  function startCli(id) {
    conn[id] = { phase: 'waiting' };
    Studio.repaint('models');
    return postJson('/api/pipeline/providers/connect', { provider: id }).then(function (r) {
      if (!r.ok) return afterConnect(id, failure(r));
      if (r.body.state === 'connected') return afterConnect(id, { phase: 'connected' });
      if (r.body.state === 'connecting') return afterConnect(id, { phase: 'connecting' });
      return afterConnect(id, { phase: 'failed', reason: r.body.reason });
    }, function (e) { return afterConnect(id, { phase: 'failed', reason: e.message }); });
  }

  function readKey(el) {
    var slot = el.closest ? el.closest('[data-slot]') : null;
    var input = slot ? slot.querySelector('input[type="password"]') : null;
    var value = input ? input.value : '';
    if (input) input.value = '';
    return value;
  }

  function saveKey(el) {
    var id = el.getAttribute('data-provider');
    var key = readKey(el);
    if (!key.trim()) {
      conn[id] = { phase: 'failed', reason: 'type your key first' };
      Studio.repaint('models');
      return;
    }
    conn[id] = { phase: 'saving' };
    Studio.repaint('models');
    return postJson('/api/pipeline/providers/key', { provider: id, key: key }).then(function (r) {
      if (r.ok && r.body.ok !== false) {
        var env = /environment/.test(r.body.source || '');
        return afterConnect(id, { phase: 'saved', source: env ? 'environment' : 'store' });
      }
      return afterConnect(id, failure(r));
    }, function (e) { return afterConnect(id, { phase: 'failed', reason: e.message }); });
  }

  function disconnectKey(el) {
    var id = el.getAttribute('data-provider');
    var p = providerOf(m, id);
    var ask = "Remove nativ's saved key for " + (p ? p.label : id) + ' from this computer?';
    if (typeof window !== 'undefined' && !window.confirm(ask)) return;
    return postJson('/api/pipeline/providers/disconnect', { provider: id }).then(function (r) {
      if (!r.ok) { toast(typeof r.body.error === 'string' ? r.body.error : 'Could not remove the key'); return; }
      conn[id] = {};
      return loadModels(true);
    }, function (e) { toast('Could not remove the key: ' + e.message); });
  }
`;
