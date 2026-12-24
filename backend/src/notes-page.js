// Mobile notes page served by the backend so the phone browser can read and
// copy full notes (including transcripts) without the Zepp app.

export function renderNotesPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b0b0d" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#f4f4f6" media="(prefers-color-scheme: light)">
<title>Brain Dump Notes</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f4f4f6;
    --card: #ffffff;
    --text: #1c1c1e;
    --muted: #6b6b73;
    --line: #e2e2e8;
    --accent: #0a84ff;
    --accent-text: #ffffff;
    --danger: #b3261e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #000000;
      --card: #1c1c1e;
      --text: #f2f2f7;
      --muted: #8e8e93;
      --line: #2c2c2e;
      --accent: #0a84ff;
      --accent-text: #ffffff;
      --danger: #ff6b6b;
    }
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 16px;
    line-height: 1.45;
    -webkit-text-size-adjust: 100%;
  }
  main {
    max-width: 720px;
    margin: 0 auto;
    padding: 16px 16px calc(32px + env(safe-area-inset-bottom));
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 4px 0 16px;
  }
  h1 {
    font-size: 26px;
    line-height: 1.15;
    margin: 0;
    flex: 1;
  }
  button {
    font: inherit;
    border: 0;
    border-radius: 12px;
    padding: 10px 14px;
    min-height: 44px;
    background: var(--accent);
    color: var(--accent-text);
    font-weight: 600;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  button:active { opacity: 0.75; }
  button.secondary {
    background: var(--card);
    color: var(--text);
    border: 1px solid var(--line);
  }
  button.small {
    min-height: 36px;
    padding: 6px 12px;
    font-size: 14px;
    border-radius: 10px;
  }
  .sub {
    color: var(--muted);
    font-size: 14px;
    margin: 0 0 14px;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 16px;
    padding: 14px;
    margin-bottom: 12px;
  }
  .card-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 4px;
  }
  .note-title {
    flex: 1;
    font-size: 18px;
    font-weight: 700;
    line-height: 1.3;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .note-date {
    color: var(--muted);
    font-size: 13px;
    margin: 0 0 10px;
  }
  .label {
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    margin: 10px 0 2px;
  }
  .summary, .transcript {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .transcript { color: var(--muted); }
  details summary {
    cursor: pointer;
    color: var(--muted);
    font-size: 13px;
    margin-top: 10px;
    list-style: none;
  }
  details summary::-webkit-details-marker { display: none; }
  details[open] summary { margin-bottom: 4px; }
  .empty, .error {
    color: var(--muted);
    text-align: center;
    padding: 40px 16px;
  }
  .error { color: var(--danger); }
  .token-form {
    display: flex;
    gap: 8px;
    max-width: 420px;
    margin: 24px auto;
  }
  .token-form input {
    flex: 1;
    font: inherit;
    min-height: 44px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--card);
    color: var(--text);
    padding: 0 12px;
  }
  .hidden { display: none; }
</style>
</head>
<body>
<main>
  <div id="token-view" class="hidden">
    <h1>Brain Dump Notes</h1>
    <p class="sub">Enter your notes token to open this page.</p>
    <form id="token-form" class="token-form">
      <input id="token-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Notes token" aria-label="Notes token">
      <button type="submit">Open</button>
    </form>
  </div>
  <div id="notes-view" class="hidden">
    <header>
      <h1>Brain Dump</h1>
      <button id="copy-all" class="secondary small" type="button">Copy all</button>
      <button id="refresh" class="small" type="button">Refresh</button>
    </header>
    <p id="count" class="sub"></p>
    <div id="status" class="error hidden"></div>
    <div id="notes"></div>
  </div>
</main>
<script>
(function () {
  var params = new URLSearchParams(location.search);
  var token = params.get('token') || '';
  var tokenView = document.getElementById('token-view');
  var notesView = document.getElementById('notes-view');
  var statusEl = document.getElementById('status');
  var notesEl = document.getElementById('notes');
  var countEl = document.getElementById('count');
  var refreshBtn = document.getElementById('refresh');
  var copyAllBtn = document.getElementById('copy-all');
  var currentNotes = [];

  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }

  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return value || '';
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(date);
    } catch (error) {
      return date.toLocaleString();
    }
  }

  function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
    document.body.removeChild(area);
    return ok;
  }

  function copyText(text, button) {
    var done = function () {
      var old = button.textContent;
      button.textContent = 'Copied';
      setTimeout(function () { button.textContent = old; }, 1400);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () {
        if (fallbackCopy(text)) done();
      });
    } else if (fallbackCopy(text)) {
      done();
    }
  }

  function noteText(note) {
    var parts = [];
    parts.push(note.title || 'Untitled note');
    parts.push(formatDate(note.recordedAt || note.createdAt));
    if (note.summary) parts.push('', note.summary);
    if (note.transcript) parts.push('', 'Transcript', note.transcript);
    return parts.join('\\n');
  }

  function renderNotes(notes) {
    currentNotes = notes;
    notesEl.textContent = '';
    countEl.textContent = notes.length === 1 ? '1 note' : notes.length + ' notes';
    if (notes.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No notes yet. Record one on your watch.';
      notesEl.appendChild(empty);
      return;
    }
    notes.forEach(function (note) {
      var card = document.createElement('article');
      card.className = 'card';

      var head = document.createElement('div');
      head.className = 'card-head';
      var title = document.createElement('h2');
      title.className = 'note-title';
      title.textContent = note.title || 'Untitled note';
      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'secondary small';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', function () {
        copyText(noteText(note), copyBtn);
      });
      head.appendChild(title);
      head.appendChild(copyBtn);
      card.appendChild(head);

      var date = document.createElement('p');
      date.className = 'note-date';
      date.textContent = formatDate(note.recordedAt || note.createdAt);
      card.appendChild(date);

      if (note.summary) {
        var summaryLabel = document.createElement('div');
        summaryLabel.className = 'label';
        summaryLabel.textContent = 'Summary';
        var summary = document.createElement('p');
        summary.className = 'summary';
        summary.textContent = note.summary;
        card.appendChild(summaryLabel);
        card.appendChild(summary);
      }

      if (note.transcript) {
        var details = document.createElement('details');
        var toggle = document.createElement('summary');
        toggle.textContent = 'Show transcript';
        var transcript = document.createElement('p');
        transcript.className = 'transcript';
        transcript.textContent = note.transcript;
        details.appendChild(toggle);
        details.appendChild(transcript);
        card.appendChild(details);
      }

      notesEl.appendChild(card);
    });
  }

  function showStatus(message) {
    statusEl.textContent = message;
    if (message) show(statusEl);
    else hide(statusEl);
  }

  function loadNotes() {
    showStatus('');
    hide(tokenView);
    show(notesView);
    var url = '/notes?limit=100&token=' + encodeURIComponent(token);
    fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (response) {
        if (response.status === 401) {
          throw new Error('Invalid or missing notes token.');
        }
        if (!response.ok) {
          throw new Error('Could not load notes (' + response.status + ').');
        }
        return response.json();
      })
      .then(function (body) {
        renderNotes(Array.isArray(body.notes) ? body.notes : []);
      })
      .catch(function (error) {
        showStatus(error && error.message ? error.message : 'Could not load notes.');
      });
  }

  document.getElementById('token-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var input = document.getElementById('token-input');
    var value = input.value.trim();
    if (!value) return;
    params.set('token', value);
    location.search = params.toString();
  });

  refreshBtn.addEventListener('click', loadNotes);
  copyAllBtn.addEventListener('click', function () {
    if (currentNotes.length === 0) return;
    copyText(currentNotes.map(noteText).join('\\n\\n---\\n\\n'), copyAllBtn);
  });

  if (!token) {
    show(tokenView);
    return;
  }
  loadNotes();
})();
</script>
</body>
</html>
`
}
