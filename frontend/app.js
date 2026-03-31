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
    gatewayStatus: $('#gateway-status'),
    activityHistogram: $('#activity-histogram'),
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

  function describeCron(expr) {
    if (!expr) return '';
    const parts = expr.trim().split(/\s+/);
    if (parts.length < 5) return expr;
    const [min, hour, dom, mon, dow] = parts;
    const timeStr = `${hour.padStart(2, '0')}:${min.padStart(2, '0')}`;
    const days = { '0': 'Sun', '1': 'Mon', '2': 'Tue', '3': 'Wed', '4': 'Thu', '5': 'Fri', '6': 'Sat', '7': 'Sun' };
    if (dom === '*' && mon === '*' && dow === '*') return `Daily at ${timeStr}`;
    if (dom === '*' && mon === '*' && dow !== '*') {
      const dayNames = dow.split(',').map(d => days[d] || d).join(', ');
      return `${dayNames} at ${timeStr}`;
    }
    if (mon === '*' && dow === '*' && dom !== '*') return `${dom} of each month at ${timeStr}`;
    return expr;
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

  // --- Render: Gateway Status ---
  function renderGateway(data) {
    const dot = els.gatewayStatus.querySelector('.gateway-dot');
    const label = els.gatewayStatus.querySelector('.gateway-label');
    const detail = els.gatewayStatus.querySelector('.gateway-detail');

    if (!data || data.state === 'unknown') {
      dot.className = 'gateway-dot off';
      label.textContent = 'Gateway';
      detail.textContent = 'not found';
      return;
    }

    const running = data.running;
    const platforms = data.platforms || {};
    const platformStates = Object.entries(platforms);

    if (running) {
      const hasError = platformStates.some(([, p]) => p.state === 'fatal' || p.state === 'error');
      dot.className = hasError ? 'gateway-dot warn' : 'gateway-dot on';
    } else {
      dot.className = 'gateway-dot off';
    }

    label.textContent = 'Gateway';
    const parts = [];
    if (running) parts.push('running');
    else parts.push('stopped');
    for (const [name, info] of platformStates) {
      if (info.state === 'fatal' || info.state === 'error') {
        parts.push(`${name}: ${info.error_message || info.state}`);
      } else {
        parts.push(`${name}: ${info.state}`);
      }
    }
    detail.textContent = parts.join(' · ');
    els.gatewayStatus.title = data.exit_reason || parts.join('\n');
  }

  // --- Render: Activity Histogram (Chart.js) ---
  let activityChart = null;

  function renderActivity(data) {
    const buckets = data || [];
    if (!buckets.length) return;

    const sourceColors = { cli: '#58a6ff', discord: '#a855f7', cron: '#d29922' };
    const sources = ['cli', 'discord', 'cron'];

    // Index sparse buckets by hour key
    const byHour = {};
    for (const b of buckets) byHour[b.hour] = b.sources || {};

    // Fill in every hour from first to last
    const first = buckets[0].hour;  // "YYYY-MM-DD HH"
    const last = buckets[buckets.length - 1].hour;
    const startDate = new Date(first.replace(' ', 'T') + ':00:00');
    const endDate = new Date(last.replace(' ', 'T') + ':00:00');
    const labels = [];
    const filledData = {};
    for (const s of sources) filledData[s] = [];

    for (let d = new Date(startDate); d <= endDate; d.setHours(d.getHours() + 1)) {
      const key = d.getFullYear() + '-' +
        String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0') + ' ' +
        String(d.getHours()).padStart(2, '0');
      labels.push(key);
      const src = byHour[key] || {};
      for (const s of sources) filledData[s].push(src[s] || 0);
    }
    const datasets = sources.map(src => ({
      label: src,
      data: filledData[src],
      backgroundColor: sourceColors[src],
      borderWidth: 0,
      borderSkipped: false,
      barPercentage: 0.9,
      categoryPercentage: 0.95,
    }));

    const canvas = document.getElementById('activity-chart');
    const ctx = canvas.getContext('2d');

    if (activityChart) {
      activityChart.data.labels = labels;
      activityChart.data.datasets = datasets;
      activityChart.update();
      return;
    }

    activityChart = new Chart(ctx, {
      type: 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#8b949e',
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              boxWidth: 10,
              padding: 12,
            },
          },
          tooltip: {
            backgroundColor: '#1c2129',
            borderColor: '#30363d',
            borderWidth: 1,
            titleColor: '#e6edf3',
            bodyColor: '#8b949e',
            titleFont: { family: "'JetBrains Mono', monospace", size: 11 },
            bodyFont: { family: "'JetBrains Mono', monospace", size: 11 },
            callbacks: {
              title: (items) => {
                const raw = items[0].label;
                // "YYYY-MM-DD HH" → "YYYY-MM-DD HH:00"
                return raw.length > 10 ? raw + ':00' : raw;
              },
            },
          },
        },
        scales: {
          x: {
            stacked: true,
            grid: { color: 'rgba(48, 54, 61, 0.4)', lineWidth: 0.5 },
            ticks: {
              color: '#484f58',
              font: { family: "'JetBrains Mono', monospace", size: 9 },
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: 15,
              callback: function(value, index) {
                const label = this.getLabelForValue(value);
                const [date, hour] = (label || '').split(' ');
                // Show date on first tick of each day, hour otherwise
                if (index === 0) return date ? date.slice(5) : label;
                const prevLabel = this.getLabelForValue(value - 1) || '';
                const prevDate = prevLabel.split(' ')[0];
                if (date !== prevDate) return date ? date.slice(5) : label;
                return hour ? hour + 'h' : '';
              },
            },
            border: { color: '#30363d' },
          },
          y: {
            stacked: true,
            beginAtZero: true,
            grid: { color: 'rgba(48, 54, 61, 0.4)', lineWidth: 0.5 },
            ticks: {
              color: '#484f58',
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              stepSize: 1,
              precision: 0,
            },
            border: { color: '#30363d' },
            title: {
              display: true,
              text: 'sessions',
              color: '#484f58',
              font: { family: "'JetBrains Mono', monospace", size: 10 },
            },
          },
        },
      },
    });
  }

  // --- Render: Cron Jobs ---
  function renderCron(data) {
    const jobs = Array.isArray(data) ? data : (data.jobs || []);

    if (!jobs.length) {
      els.cronList.innerHTML = '<div class="loading-placeholder">No cron jobs configured</div>';
      return;
    }

    els.cronList.innerHTML = jobs.map(job => {
      const statusClass = !job.enabled ? 'disabled'
        : job.last_status === 'error' ? 'error'
        : job.state === 'scheduled' ? 'ok'
        : 'pending';

      const cronDesc = describeCron(job.schedule_expr);

      return `
        <div class="cron-card ${expandedCronId === job.id ? 'expanded' : ''}" data-id="${job.id}">
          <div class="cron-header">
            <span class="status-dot ${statusClass}"></span>
            <div class="cron-info">
              <div class="cron-name">${escapeHtml(job.name)}</div>
              <div class="cron-schedule">${escapeHtml(cronDesc)} <span class="cron-expr">${escapeHtml(job.schedule_display || '')}</span></div>
              <div class="cron-prompt">${escapeHtml(job.prompt || '')}</div>
            </div>
            <div class="cron-meta">
              <span class="cron-timing">
                ${job.last_run_at ? `<span title="Last run">ran ${relativeTime(job.last_run_at)}</span>` : ''}
                ${job.next_run_at ? `<span title="Next run">next ${timeUntil(job.next_run_at)}</span>` : ''}
              </span>
              <span class="cron-meta-tags">
                ${job.last_status ? `<span class="cron-last-status ${job.last_status}">${job.last_status}</span>` : ''}
                ${job.origin_platform ? `<span class="cron-origin">${sourceIcon(job.origin_platform)} ${job.origin_platform}</span>` : ''}
                ${job.deliver ? `<span class="cron-deliver">→ ${job.deliver}</span>` : ''}
              </span>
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
    return outputs.map(filename => {
      // Filenames are like "2026-03-31_03-30-25.md" — parse date from name
      const dateMatch = filename.match(/^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})/);
      const ts = dateMatch ? `${dateMatch[1]}T${dateMatch[2]}:${dateMatch[3]}:${dateMatch[4]}` : null;
      return `
        <div class="cron-output-item" data-job-id="${job.id}" data-file="${filename}">
          📄 ${filename} <span style="color:var(--text-muted);margin-left:auto">${relativeTime(ts)}</span>
        </div>`;
    }).join('');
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
      const [overview, sessions, tools, cron, gatewayData, activity] = await Promise.all([
        apiFetch('/api/overview'),
        apiFetch('/api/sessions?limit=20'),
        apiFetch('/api/tools'),
        apiFetch('/api/cron'),
        apiFetch('/api/gateway'),
        apiFetch('/api/activity'),
      ]);

      renderOverview(overview);
      renderSessions(sessions);
      renderTools(tools);
      renderCron(cron);
      renderGateway(gatewayData);
      renderActivity(activity);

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
