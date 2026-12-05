// Benchmarks view script.
import { summaryScript } from './summary.js';

export const benchmarksScript = summaryScript + String.raw`  // Speed tests live in the terminal (nativ bench); this screen has no folds.
  function renderBenchmarks() {
    return '<div class="bench">' + benchSummary() + '</div>';
  }

  Studio.registerPage('benchmarks', {
    onShow: function () { loadSummary(); },
    render: function () { return renderBenchmarks(); },
    actions: {
      'bsum-by': function (el) { bsum.by = el.getAttribute('data-pill'); loadSummary(); },
      'bsum-retry': function () { loadSummary(); },
      'bsum-models': function () { Studio.go('models'); }
    }
  });
`;
