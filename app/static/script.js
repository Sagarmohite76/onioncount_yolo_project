/* ─────────────────────────────────────────────────
   OnionAI Industrial — Vision Dashboard 2.0 Logic
   Real-World Edition: Persistence, Batch, Export
───────────────────────────────────────────────── */

// ── State ────────────────────────────────────────
const state = {
  queue:         [], // For batch processing
  history:       JSON.parse(localStorage.getItem('onion_history')) || [],
  config: {
    conf: parseFloat(localStorage.getItem('onion_conf')) || 0.25
  },
  isProcessing:  false,
  stats: {
    totalSessionSessions: 0,
    totalDetections: 0
  }
};

// ── DOM Refs ─────────────────────────────────────
const dropZone       = document.getElementById('drop-zone');
const fileInput      = document.getElementById('file-input');
const analyzeBtn     = document.getElementById('analyze-btn');
const loadingOverlay = document.getElementById('loading-overlay');
const idleState      = document.getElementById('idle-state');
const resultImg      = document.getElementById('result-img');
const visionHud      = document.getElementById('vision-hud');
const historyList    = document.getElementById('history-list');
const sidebar        = document.querySelector('.sidebar');
const menuToggle     = document.getElementById('menu-toggle');
const consoleEl      = document.getElementById('system-console');
const statusText     = document.getElementById('status-text');

// Controls
const confSlider     = document.getElementById('conf-slider');
const confVal        = document.getElementById('conf-val');
const clearBtn       = document.getElementById('clear-session');
const exportBtn      = document.getElementById('export-csv');

// HUD/Stats
const hudId        = document.getElementById('hud-id');
const hudCount     = document.getElementById('hud-count');
const hudSpeed     = document.getElementById('hud-speed');
const hudTs        = document.getElementById('hud-ts');
const statCount    = document.getElementById('stat-count');
const statSpeed    = document.getElementById('stat-speed');
const statConf     = document.getElementById('stat-conf');
const statTotal    = document.getElementById('stat-total');

// Batch UI
const batchIndicator = document.getElementById('batch-indicator');
const batchCurrent   = document.getElementById('batch-current');
const batchTotal     = document.getElementById('batch-total');

const toast = document.getElementById('toast');

// ── Initialization ───────────────────────────────

function init() {
  confSlider.value = state.config.conf;
  confVal.textContent = state.config.conf.toFixed(2);
  updateHistoryUI();
  updateGlobalStats();
  logSystem('System initialized. Ready for input.');
}

// ── Events ───────────────────────────────────────

dropZone.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  if (fileInput.files.length) handleFiles(Array.from(fileInput.files));
});

dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
['dragleave', 'dragend', 'drop'].forEach(ev => dropZone.addEventListener(ev, () => dropZone.classList.remove('drag-over')));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
  if (files.length) handleFiles(files);
});

analyzeBtn.addEventListener('click', startProcessingQueue);

confSlider.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  state.config.conf = v;
  confVal.textContent = v.toFixed(2);
  localStorage.setItem('onion_conf', v);
});

clearBtn.addEventListener('click', () => {
  if (confirm('Clear all session history?')) {
    state.history = [];
    saveHistory();
    updateHistoryUI();
    updateGlobalStats();
    logSystem('Session history cleared.');
    showToast('🗑️ History cleared');
  }
});

exportBtn.addEventListener('click', exportToCSV);

if (menuToggle) {
  menuToggle.addEventListener('click', (e) => { e.stopPropagation(); sidebar.classList.toggle('open'); });
}

document.addEventListener('click', (e) => {
  if (window.innerWidth <= 768 && sidebar.classList.contains('open') && !sidebar.contains(e.target)) {
    sidebar.classList.remove('open');
  }
});

// ── Core Logic ────────────────────────────────────

function handleFiles(files) {
  state.queue = files;
  analyzeBtn.disabled = false;
  statusText.textContent = `SYSTEM: ${files.length} FILES READY`;
  logSystem(`${files.length} images queued for analysis.`);
  
  if (files.length > 1) {
    batchTotal.textContent = files.length;
    batchIndicator.hidden = false;
  } else {
    batchIndicator.hidden = true;
  }
  
  showToast(`📸 ${files.length} images loaded`);
}

async function startProcessingQueue() {
  if (state.isProcessing || !state.queue.length) return;
  
  state.isProcessing = true;
  analyzeBtn.disabled = true;
  loadingOverlay.hidden = false;
  
  for (let i = 0; i < state.queue.length; i++) {
    const file = state.queue[i];
    batchCurrent.textContent = i + 1;
    statusText.textContent = `SYSTEM: PROCESSING ${i + 1}/${state.queue.length}`;
    
    try {
      await processFile(file);
    } catch (err) {
      const isTimeout = err.name === 'AbortError';
      const msg = isTimeout ? 'Request timed out (Render cold-start or low resources)' : err.message;
      logSystem(`Error processing ${file.name}: ${msg}`);
      showToast('❌ Processing failed');
    }
  }
  
  state.isProcessing = false;
  state.queue = [];
  loadingOverlay.hidden = true;
  batchIndicator.hidden = true;
  statusText.textContent = 'SYSTEM: STANDBY';
  logSystem('Batch analysis complete.');
  showToast('✅ Batch complete');
}

async function processFile(file) {
  logSystem(`Reading ${file.name}...`);
  const formData = new FormData();
  formData.append('file', file);
  formData.append('conf', state.config.conf);

  const controller = new AbortController();
  // Increased to 120s for slow Render Free Tier / Cold starts
  const timeoutId = setTimeout(() => controller.abort(), 120000);

  const res = await fetch(`/detect?conf=${state.config.conf}`, { 
    method: 'POST', 
    body: formData,
    signal: controller.signal
  });

  clearTimeout(timeoutId);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const data = await res.json();
  const entry = {
    id: '#' + Math.floor(Math.random() * 9000 + 1000),
    name: file.name,
    count: data.onion_count,
    speed: data.inference_ms,
    conf: data.detections.length ? Math.round(data.detections.reduce((a, d) => a + d.confidence, 0) / data.detections.length * 100) : 0,
    img: `data:image/jpeg;base64,${data.image_b64}`,
    ts: new Date().toLocaleTimeString(),
    date: new Date().toLocaleDateString(),
    raw_detections: data.detections
  };

  state.history.unshift(entry);
  if (state.history.length > 50) state.history.pop(); // Cap history
  
  saveHistory();
  displayEntry(entry);
  updateHistoryUI();
  updateGlobalStats();
  
  logSystem(`Inference finished: ${data.onion_count} onions found.`);
}

function displayEntry(item) {
  idleState.hidden  = true;
  resultImg.src     = item.img;
  resultImg.hidden  = false;
  visionHud.hidden  = false;
  
  hudId.textContent    = item.id;
  hudCount.textContent = item.count;
  hudSpeed.textContent = item.speed + 'ms';
  hudTs.textContent    = item.ts;
  
  animateValue(statCount, item.count);
  animateValue(statSpeed, item.speed);
  animateValue(statConf,  item.conf);
}

function updateHistoryUI() {
  historyList.innerHTML = '';
  if (!state.history.length) {
    historyList.innerHTML = '<p class="stat-label" style="text-align: center; padding: 1.5rem; opacity: 0.3;">NO RECORDS</p>';
    return;
  }
  
  state.history.forEach((item, idx) => {
    const div = document.createElement('div');
    div.className = 'history-item';
    div.onclick = () => {
      displayEntry(item);
      if (window.innerWidth <= 768) sidebar.classList.remove('open');
    };
    
    div.innerHTML = `
      <img src="${item.img}" class="history-thumb" />
      <div class="history-info">
        <div class="history-name">${item.name}</div>
        <div class="history-meta">${item.ts} · ${item.count} detections</div>
      </div>
    `;
    historyList.appendChild(div);
  });
}

function updateGlobalStats() {
  const total = state.history.reduce((a, b) => a + b.count, 0);
  animateValue(statTotal, total);
}

// ── Reporting ─────────────────────────────────────

function exportToCSV() {
  if (!state.history.length) {
    showToast('❌ No data to export');
    return;
  }
  
  let csv = 'ID,Filename,Timestamp,Count,AvgConfidence,SpeedMS\n';
  state.history.forEach(h => {
    csv += `${h.id},"${h.name}",${h.ts},${h.count},${h.conf}%,${h.speed}\n`;
  });
  
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `onion_inference_report_${Date.now()}.csv`;
  a.click();
  
  logSystem('CSV Report generated and downloaded.');
  showToast('📊 Report exported');
}

// ── Utils ─────────────────────────────────────────

function saveHistory() {
  // We only save the last 20 images to keep localStorage within 5MB limit
  const liteHistory = state.history.slice(0, 20);
  localStorage.setItem('onion_history', JSON.stringify(liteHistory));
}

function logSystem(msg) {
  const p = document.createElement('div');
  p.className = 'console-line';
  p.textContent = msg;
  consoleEl.appendChild(p);
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

function animateValue(el, target) {
  const start = parseInt(el.textContent) || 0;
  const duration = 600;
  const startTime = performance.now();
  
  function update(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const value = Math.floor(start + (target - start) * progress);
    el.textContent = (value < 10 ? '0' : '') + value;
    if (progress < 1) requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
}

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3500);
}

// Init
init();

// Global drag prevention
window.addEventListener('dragover', e => e.preventDefault(), false);
window.addEventListener('drop', e => e.preventDefault(), false);
