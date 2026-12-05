import { activityScript } from '../activity/script.js';
import { activityCss } from '../activity/styles.js';

// The list of all runs inside Transcripts: the rows come from the activity code, composed by import.
export const runsListCss = activityCss;

export const runsListScript = activityScript + String.raw`
  function runsListHtml() {
    var header = Studio.ui.pageHeader({ title: 'Transcripts', sub: 'Every agent run in the time window.',
      actions: windowPills() });
    return '<div class="runs-list">' + header + listBodyHtml() + '</div>';
  }

  var runsListActions = {
    'act-window': setWindow,
    'act-retry': function () { lv.error = ''; lv.loaded = false; Studio.repaint('transcripts'); return fetchList(); },
    'act-open': withLane(function (l) { Studio.openTranscript(l.runId || l.id, l.task ? l.task.id : ''); }),
    'act-console': withLane(function (l) { openConsole(l.task.id, false, 'logs'); }),
    'act-changes': withLane(function (l) { openConsole(l.task.id, false, 'diff'); })
  };
`;
