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
    if (p.state === 'connected') return '<span class="conn-state" data-tone="ok" role="status">Connected</span>';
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
    paintFamilies();
    if (patch.phase === 'connected' || patch.phase === 'saved') return checkFamily(familyOf(id), true);
  }

  // The shell helper throws an Error with .code and .status on any failed reply.
  function failure(e) {
    return { phase: 'failed', reason: e.message || 'Request failed', store: e.code === 'CREDENTIAL_STORE_UNAVAILABLE' };
  }

  function startCli(id) {
    conn[id] = { phase: 'waiting' };
    paintFamilies();
    return postJson('/api/pipeline/providers/connect', { provider: id }).then(function (body) {
      if (body.state === 'connected') return afterConnect(id, { phase: 'connected' });
      if (body.state === 'connecting') return afterConnect(id, { phase: 'connecting' });
      return afterConnect(id, { phase: 'failed', reason: body.reason });
    }, function (e) { return afterConnect(id, failure(e)); });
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
      paintFamilies();
      return;
    }
    conn[id] = { phase: 'saving' };
    paintFamilies();
    return postJson('/api/pipeline/providers/key', { provider: id, key: key }).then(function (body) {
      var env = /environment/.test(body.source || '');
      return afterConnect(id, { phase: 'saved', source: env ? 'environment' : 'store' });
    }, function (e) { return afterConnect(id, failure(e)); });
  }

  function disconnectKey(el) {
    var id = el.getAttribute('data-provider');
    var p = providerOf(m, id);
    var ask = "Remove nativ's saved key for " + (p ? p.label : id) + ' from this computer?';
    if (typeof window !== 'undefined' && !window.confirm(ask)) return;
    return postJson('/api/pipeline/providers/disconnect', { provider: id }).then(function () {
      conn[id] = {};
      return checkFamily(familyOf(id), true);
    }, function (e) { toast('Could not remove the key: ' + e.message); });
  }
`;
