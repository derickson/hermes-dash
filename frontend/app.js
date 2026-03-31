// ============================================
// Hermes Dashboard — Frontend Logic
// ============================================

(() => {
  'use strict';

  // --- State ---
  let lastUpdated = null;
  let refreshInterval = null;
  let countdownInterval = null;
  let expandedSessionId = null;
  let expandedCronId = null;
  const REFRESH_SECONDS = 120;

  // --- DOM refs ---
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const els = {
    lastUpdated: $('#last-updated'),
    refreshBtn: $('#refresh-btn'),
    connStatus: $('#connection-status'),
    errorOverlay: $('#error-overlay'),
    statsGrid: $('#stats-grid'),
    sessionsCount: $('#sessions-count'),
    sessionsList: $('#sessions-list'),
    cronList: $('#cron-list'),
    toolsTotal: $('#tools-total'),
    toolsChart: $('#tools-chart'),
    sourcesBar: $('#sources-bar'),
  };

  // --- Helpers ---
  function relativeTime(dateStr) {
    if (!dateStr) return '—';
    const now = Date.now();
    const then = new Date(dateStr).getTime();
    const diff = Math.max(0, now - then);
    const secs = Math.floor(diff / 1000);
    if (secs < 60) return `${secs}s ago`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function timeUntil(dateStr) {
    if (!dateStr) return '—';
    const now = Date.now();
    const then = new Date(dateStr).getTime();
    const diff = Math.max(0, then - now);
    const secs = Math.floor(diff / 1000);
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `in ${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `in ${hrs}h ${mins % 60}m`;
    const days = Math.floor(hrs / 24);
    return `in ${days}d`;
  }

  function formatCost(val) {
    if (val == null) return '$0.00';
    return `$${val.toFixed(2)}`;
  }

  function formatDuration(seconds) {
    if (!seconds && seconds !== 0) return '—';
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    if (mins < 60) return `${mins}m ${secs}s`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }

  function shortenModel(model) {
    if (!model) return '—';
    return model
      .replace('anthropic/', '')
      .replace('openai/', '')
      .replace('google/', '');
  }

  function sourceIcon(source) {
    const icons = { cli: '🖥️', discord: '💬', cron: '⏰' };
    return icons[source] || '❓';
  }

  function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function truncate(str, len = 200) {
    if (!str) return '';
    return str.length > len ? str.slice(0, len) + '…' : str;
  }

  // --- API ---
  async function apiFetch(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // --- Render: Overview Stats ---
  function renderOverview(data) {
    $('#stat-sessions').textContent = data.sessions_today ?? 0;
    $('#stat-sessions-sub').textContent = `${data.total_sessions ?? 0} total`;

    $('#stat-messages').textContent = data.total_messages ?? 0;
    $('#stat-messages-sub').textContent = `${data.sessions_this_week ?? 0} sessions this week`;

    const toolsToday = data.tool_calls_today ?? data.total_tool_calls ?? 0;
    $('#stat-tools').textContent = toolsToday;
    $('#stat-tools-sub').textContent = `${data.total_tool_calls ?? 0} total`;

    $('#stat-cost').textContent = formatCost(data.cost_today_usd);
    $('#stat-cost-sub').textContent = `${formatCost(data.total_cost_usd)} total`;

    // Source breakdown
    if (data.sources) {
      els.sourcesBar.innerHTML = Object.entries(data.sources)
        .map(([src, count]) => `
          <div class="source-badge">${sourceIcon(src)} ${src}: ${count}</div>
        `).join('');
    }

    // Pulse animation
    $$('.stat-card').forEach(card => {
      card.classList.remove('pulse');
      void card.offsetWidth; // force reflow
      card.classList.add('pulse');
    });
  }

  // --- Render: Sessions ---
  function renderSessions(data) {
    els.sessionsCount.textContent = `(${data.total ?? data.sessions?.length ?? 0})`;
    const sessions = data.sessions || [];

    if (!sessions.length) {
      els.sessionsList.innerHTML = '<div class="loading-placeholder">No sessions found</div>';
      return;
    }

    els.sessionsList.innerHTML = sessions.map(s => `
      <div class="session-item ${expandedSessionId === s.id ? 'expanded' : ''}" data-id="${s.id}">
        <div class="session-header">
          <span class="session-source">${sourceIcon(s.source)}</span>
          <div class="session-info">
            <div class="session-title">${escapeHtml(s.title || s.id)}</div>
            <div class="session-id">${s.id}</div>
          </div>
          <span class="session-model">${shortenModel(s.model)}</span>
          <div class="session-meta">
            <span class="session-meta-item" title="Duration">${formatDuration(s.duration_seconds)}</span>
            <span class="session-meta-item" title="Messages">💬 ${s.message_count ?? 0}</span>
            <span class="session-meta-item" title="Tool calls">🔧 ${s.tool_call_count ?? 0}</span>
            <span class="session-meta-item" title="Cost">${formatCost(s.estimated_cost_usd)}</span>
            <span class="session-meta-item" title="Started">${relativeTime(s.started_at)}</span>
          </div>
        </div>
        <div class="session-detail">
          <div class="session-messages" id="session-msgs-${s.id}">
            <div class="message-loading">Click to load messages...</div>
          </div>
        </div>
      </div>
    `).join('');

    // Attach click handlers
    $$('.session-item').forEach(el => {
      el.querySelector('.session-header').addEventListener('click', () => {
        toggleSession(el.dataset.id);
      });
    });
  }

  async function toggleSession(id) {
    const el = $(`.session-item[data-id="${id}"]`);
    if (!el) return;

    if (expandedSessionId === id) {
      el.classList.remove('expanded');
      expandedSessionId = null;
      return;
    }

    // Collapse previous
    const prev = $('.session-item.expanded');
    if (prev) prev.classList.remove('expanded');

    expandedSessionId = id;
    el.classList.add('expanded');

    const msgContainer = $(`#session-msgs-${id}`);
    msgContainer.innerHTML = '<div class="message-loading">Loading messages...</div>';

    try {
      const data = await apiFetch(`/api/sessions/${id}`);
      const messages = data.messages || [];

      if (!messages.length) {
        msgContainer.innerHTML = '<div class="message-loading">No messages</div>';
        return;
      }

      msgContainer.innerHTML = messages.map(m => {
        const role = m.role || 'unknown';
        let content = '';

        if (m.tool_calls && m.tool_calls.length) {
          const calls = typeof m.tool_calls === 'string' ? JSON.parse(m.tool_calls) : m.tool_calls;
          content = calls.map(tc => `🔧 ${tc.function?.name || tc.name || 'tool'}`).join(', ');
          if (m.content) content += '\n' + truncate(m.content);
        } else if (role === 'tool') {
          content = `⇐ ${m.tool_name || 'tool'}: ${truncate(m.content, 150)}`;
        } else {
          content = truncate(m.content, 300);
        }

        return `
          <div class="message-item">
            <span class="message-role ${role}">${role}</span>
            <div class="message-content">${escapeHtml(content)}</div>
          </div>
        `;
      }).join('');
    } catch (err) {
      msgContainer.innerHTML = `<div class="message-loading">Error loading messages</div>`;
    }
  }

  // --- Render: Cron Jobs ---
  function renderCron(data) {
    const jobs = data.jobs || [];

    if (!jobs.length) {
      els.cronList.innerHTML = '<div class="loading-placeholder">No cron jobs configured</div>';
      return;
    }

    els.cronList.innerHTML = jobs.map(job => {
      const statusClass = !job.enabled ? 'disabled'
        : job.last_status === 'error' ? 'error'
        : job.state === 'scheduled' ? 'ok'
        : 'pending';

      return `
        <div class="cron-card ${expandedCronId === job.id ? 'expanded' : ''}" data-id="${job.id}">
          <div class="cron-header">
            <span class="status-dot ${statusClass}"></span>
            <div class="cron-info">
              <div class="cron-name">${escapeHtml(job.name)}</div>
              <div class="cron-schedule">${escapeHtml(job.schedule_display)}</div>
            </div>
            <div class="cron-meta">
              <span class="cron-next">${job.next_run_at ? timeUntil(job.next_run_at) : '—'}</span>
              ${job.last_status ? `<span class="cron-last-status ${job.last_status}">${job.last_status}</span>` : ''}
            </div>
          </div>
          <div class="cron-detail">
            <div class="cron-outputs" id="cron-outputs-${job.id}">
              ${renderCronOutputsList(job)}
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Attach click handlers
    $$('.cron-card').forEach(el => {
      el.querySelector('.cron-header').addEventListener('click', () => {
        toggleCron(el.dataset.id);
      });
    });

    // Attach output click handlers
    $$('.cron-output-item').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        loadCronOutput(el.dataset.jobId, el.dataset.file, el);
      });
    });
  }

  function renderCronOutputsList(job) {
    const outputs = job.recent_outputs || [];
    if (!outputs.length) {
      return '<div class="cron-no-outputs">No recent outputs</div>';
    }
    return outputs.map(o => `
      <div class="cron-output-item" data-job-id="${job.id}" data-file="${o.file}">
        📄 ${o.file} <span style="color:var(--text-muted);margin-left:auto">${relativeTime(o.timestamp)}</span>
      </div>
    `).join('');
  }

  function toggleCron(id) {
    const el = $(`.cron-card[data-id="${id}"]`);
    if (!el) return;

    if (expandedCronId === id) {
      el.classList.remove('expanded');
      expandedCronId = null;
      return;
    }

    const prev = $('.cron-card.expanded');
    if (prev) prev.classList.remove('expanded');

    expandedCronId = id;
    el.classList.add('expanded');
  }

  async function loadCronOutput(jobId, file, el) {
    // Check if content already loaded
    const existing = el.nextElementSibling;
    if (existing && existing.classList.contains('cron-output-content')) {
      existing.remove();
      return;
    }

    const contentEl = document.createElement('div');
    contentEl.className = 'cron-output-content';
    contentEl.textContent = 'Loading...';
    el.after(contentEl);

    try {
      const res = await fetch(`/api/cron/${jobId}/output/${file}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      contentEl.textContent = text || '(empty)';
    } catch (err) {
      contentEl.textContent = 'Error loading output';
    }
  }

  // --- Render: Tool Usage ---
  function renderTools(data) {
    els.toolsTotal.textContent = `(${data.tool_calls_total ?? 0} total, ${data.tool_calls_today ?? 0} today)`;
    const tools = data.tools || [];

    if (!tools.length) {
      els.toolsChart.innerHTML = '<div class="loading-placeholder">No tool usage data</div>';
      return;
    }

    const maxCount = Math.max(...tools.map(t => t.count), 1);

    els.toolsChart.innerHTML = tools.map(t => {
      const pct = Math.max(2, (t.count / maxCount) * 100);
      const labelInside = pct > 15;
      return `
        <div class="tool-bar-row">
          <span class="tool-name" title="${escapeHtml(t.name)}">${escapeHtml(t.name)}</span>
          <div class="tool-bar-container">
            <div class="tool-bar" style="width: ${pct}%">
              ${labelInside ? `<span class="tool-bar-label">${t.count}</span>` : ''}
            </div>
          </div>
          ${!labelInside ? `<span class="tool-bar-label outside">${t.count}</span>` : ''}
        </div>
      `;
    }).join('');
  }

  // --- Refresh Logic ---
  async function refreshAll() {
    const btn = els.refreshBtn;
    btn.classList.add('spinning');

    try {
      const [overview, sessions, tools, cron] = await Promise.all([
        apiFetch('/api/overview'),
        apiFetch('/api/sessions?limit=20'),
        apiFetch('/api/tools'),
        apiFetch('/api/cron'),
      ]);

      renderOverview(overview);
      renderSessions(sessions);
      renderTools(tools);
      renderCron(cron);

      lastUpdated = Date.now();
      setConnectionOk();
    } catch (err) {
      console.error('Refresh failed:', err);
      setConnectionError();
    } finally {
      btn.classList.remove('spinning');
    }
  }

  function setConnectionOk() {
    els.connStatus.className = 'connection-status ok';
    els.errorOverlay.classList.add('hidden');
  }

  function setConnectionError() {
    els.connStatus.className = 'connection-status error';
    els.errorOverlay.classList.remove('hidden');
  }

  function updateCountdown() {
    if (!lastUpdated) {
      els.lastUpdated.textContent = 'Loading...';
      return;
    }
    const secsAgo = Math.floor((Date.now() - lastUpdated) / 1000);
    els.lastUpdated.textContent = `Updated ${secsAgo}s ago`;
  }

  // --- Init ---
  function init() {
    refreshAll();
    refreshInterval = setInterval(refreshAll, REFRESH_SECONDS * 1000);
    countdownInterval = setInterval(updateCountdown, 1000);

    els.refreshBtn.addEventListener('click', () => {
      clearInterval(refreshInterval);
      refreshAll();
      refreshInterval = setInterval(refreshAll, REFRESH_SECONDS * 1000);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
