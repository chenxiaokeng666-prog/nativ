// Pure right-panel chunk: Studio.right.messageAgent (+ sendWithRollback).
export const messageAgentScript = String.raw`  // ─── Right panel: message an agent (pure) ───────────────────────────────────
  Studio.right = Studio.right || {};

  function msgChipHtml(chip, selected) {
    return '<button type="button" class="chip" data-agent="' + esc(chip.key) + '"' +
      ' aria-pressed="' + (chip.key === selected) + '">' + esc(chip.label) + '</button>';
  }

  function msgBubbleHtml(m) {
    var state = m.sending ? ' <span class="muted">Sending...</span>' : '';
    return '<div class="bubble owner" data-id="' + esc(m.id) + '">' + esc(m.text) + state + '</div>';
  }

  function msgDeliveryLine(messages, agentStep) {
    var sent = messages.filter(function (m) { return !m.sending; });
    if (sent.length === 0) return '';
    var last = sent[sent.length - 1];
    var step = last.deliveredStep == null ? agentStep : last.deliveredStep;
    var text = last.deliveredAt ? 'Delivered at step ' + step : "Waiting: hasn't checked in";
    return '<div class="delivery muted">' + esc(text) + '</div>';
  }

  function msgInputHtml(props) {
    if (!props.hasKey) return '<p class="muted">Sign in to the session to send messages.</p>';
    var label = props.selected;
    props.agents.forEach(function (a) { if (a.key === props.selected) label = a.label; });
    return '<form class="msg-form"><label for="msg-input">Message to ' + esc(label) + '</label>' +
      '<input id="msg-input" name="text" maxlength="2000"' +
      ' placeholder="Ask or steer this agent...">' +
      '<button type="submit" class="btn primary" aria-label="Send message">Send</button></form>';
  }

  /**
   * props = { agents: { key, label }[], selected, messages: InboxMessage[] (sending?: true),
   *   agentStep, hasKey, error? }.
   */
  Studio.right.messageAgent = function (props) {
    var chips = props.agents.map(function (a) { return msgChipHtml(a, props.selected); }).join('');
    var thread = props.messages.map(msgBubbleHtml).join('');
    var error = props.error ? '<p class="bad" role="alert">' + esc(props.error) + '</p>' : '';
    return '<section class="message-agent"><h3>Message an agent</h3>' +
      '<div class="chips">' + chips + '</div><div class="thread">' + thread + '</div>' +
      msgDeliveryLine(props.messages, props.agentStep) + error + msgInputHtml(props) + '</section>';
  };

  function msgWith(props, changes) {
    var next = {};
    Object.keys(props).forEach(function (k) { next[k] = props[k]; });
    Object.keys(changes).forEach(function (k) { next[k] = changes[k]; });
    return next;
  }

  /**
   * Shows the text at once as sending; swaps in the saved message, or rolls back on failure.
   * post(agent, text) returns a promise of the saved message; render(props) repaints.
   */
  Studio.right.sendWithRollback = function (props, text, post, render) {
    var draft = {
      id: 'draft-' + Date.now(), at: '', from: 'owner', text: text,
      deliveredAt: null, deliveredStep: null, via: null, sending: true
    };
    render(msgWith(props, { error: undefined, messages: props.messages.concat([draft]) }));
    return Promise.resolve().then(function () {
      return post(props.selected, text);
    }).then(function (saved) {
      var done = msgWith(props, { error: undefined, messages: props.messages.concat([saved]) });
      render(done);
      return done;
    }, function (err) {
      var failed = msgWith(props, { error: 'Not sent: ' + err.message });
      render(failed);
      return failed;
    });
  };

`;
