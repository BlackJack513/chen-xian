const BOOK_TITLE = '沉仙';

const $ = (s, p) => (p || document).querySelector(s);
const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }
};

const state = {
  manifest: null,
  flat: [],
  idx: -1,
  chapterCache: new Map(),
  settings: store.get('chenxian:settings', { theme: 'auto', fs: '2', rate: 1, voiceURI: '' }),
  progress: store.get('chenxian:progress', null)
};

function applySettings() {
  const html = document.documentElement;
  html.dataset.fs = state.settings.fs;
  if (state.settings.theme === 'auto') {
    html.removeAttribute('data-theme');
  } else {
    html.dataset.theme = state.settings.theme;
  }
}

function saveSettings() {
  store.set('chenxian:settings', state.settings);
}

function saveProgress() {
  store.set('chenxian:progress', state.progress);
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderInline(s) {
  return escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function parseChapter(text) {
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  const lines = text.split(/\r?\n/);
  let title = '';
  const paras = [];
  let buf = [];
  const flush = () => {
    if (buf.length) {
      paras.push(buf.join(''));
      buf = [];
    }
  };
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) { flush(); continue; }
    if (!title && /^#\s+/.test(t)) { title = t.replace(/^#\s+/, ''); continue; }
    buf.push(t);
  }
  flush();
  return { title: title || '正文', paras };
}

async function loadChapter(item) {
  if (state.chapterCache.has(item.file)) return state.chapterCache.get(item.file);
  const res = await fetch(encodeURI(item.file));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const parsed = parseChapter(await res.text());
  state.chapterCache.set(item.file, parsed);
  return parsed;
}

function chapterNumber(i) {
  const item = state.flat[i];
  const m = item.title.match(/第(.+?)章/);
  return m ? m[0] : String(i + 1);
}

function buildToc(container, currentIdx) {
  let html = '';
  state.manifest.volumes.forEach(vol => {
    html += `<div class="vol-name">${escapeHtml(vol.name)}</div>`;
    vol.chapters.forEach(ch => {
      const gi = state.flat.findIndex(f => f.file === ch.file);
      const cur = gi === currentIdx ? ' current' : '';
      html += `<button class="chapter-link${cur}" data-idx="${gi}">
        <span class="num">${escapeHtml(chapterNumber(gi))}</span>
        <span>${escapeHtml(ch.title.replace(/^第.+?章\s*/, ''))}</span>
      </button>`;
    });
  });
  container.innerHTML = html;
  container.querySelectorAll('.chapter-link').forEach(el => {
    el.addEventListener('click', () => {
      closeDrawer();
      location.hash = `#/c/${el.dataset.idx}`;
    });
  });
}

function renderHome() {
  window.scrollTo(0, 0);
  $('#bar').hidden = true;
  $('#fab').hidden = true;
  tts.stop();
  const resume = state.progress && state.progress.idx >= 0 && state.progress.idx < state.flat.length
    ? `<button id="btn-resume" class="resume">继续阅读 · ${escapeHtml(state.flat[state.progress.idx].title)}</button>`
    : '';
  const vol = state.manifest.volumes[0];
  const listHtml = vol.chapters.map(ch => {
    const gi = state.flat.findIndex(f => f.file === ch.file);
    return `<button class="chapter-link${gi === (state.progress ? state.progress.idx : -1) ? ' current' : ''}" data-idx="${gi}">
      <span class="num">${escapeHtml(chapterNumber(gi))}</span>
      <span>${escapeHtml(ch.title.replace(/^第.+?章\s*/, ''))}</span>
    </button>`;
  }).join('');
  $('#main').innerHTML = `
    <div class="home">
      <div class="home-hero">
        <h1 class="home-book">${BOOK_TITLE}</h1>
        <p class="home-sub">${escapeHtml(vol.name)}</p>
      </div>
      ${resume}
      <div class="vol-name">${escapeHtml(vol.name)}</div>
      ${listHtml}
    </div>`;
  const btnResume = $('#btn-resume');
  if (btnResume) btnResume.addEventListener('click', () => { location.hash = `#/c/${state.progress.idx}`; });
  $('#main').querySelectorAll('.chapter-link').forEach(el => {
    el.addEventListener('click', () => { location.hash = `#/c/${el.dataset.idx}`; });
  });
}

async function renderChapter(idx) {
  tts.stop();
  $('#bar').hidden = false;
  $('#bar-title').textContent = '';
  $('#fab').hidden = false;
  $('#main').innerHTML = `<div class="loading">正在加载……</div>`;
  window.scrollTo(0, 0);
  const item = state.flat[idx];
  let parsed;
  try {
    parsed = await loadChapter(item);
  } catch (e) {
    $('#main').innerHTML = `<div class="loading">章节加载失败<br><br><button id="btn-retry" class="tts-mini">重试</button></div>`;
    $('#btn-retry').addEventListener('click', () => renderChapter(idx));
    return;
  }
  const prev = idx > 0 ? idx - 1 : -1;
  const next = idx < state.flat.length - 1 ? idx + 1 : -1;
  const parasHtml = parsed.paras.map((p, i) => `<p data-idx="${i}">${renderInline(p)}</p>`).join('');
  $('#main').innerHTML = `
    <article class="reader">
      <div class="chapter-meta">${escapeHtml(item.vol)}</div>
      <h1 class="chapter-title">${escapeHtml(parsed.title)}</h1>
      <div class="text" id="text">${parasHtml}</div>
      <nav class="chapter-nav">
        <button id="btn-prev" ${prev < 0 ? 'disabled' : ''}>上一章</button>
        <span class="chapter-pos">${idx + 1} / ${state.flat.length}</span>
        <button id="btn-next" ${next < 0 ? 'disabled' : ''}>下一章</button>
      </nav>
    </article>`;
  $('#bar-title').textContent = parsed.title;
  if (prev >= 0) $('#btn-prev').addEventListener('click', () => { location.hash = `#/c/${prev}`; });
  if (next >= 0) $('#btn-next').addEventListener('click', () => { location.hash = `#/c/${next}`; });
  tts.prepare(parsed.paras);
  if (state.progress && state.progress.idx === idx && state.progress.top > 0) {
    window.scrollTo(0, state.progress.top);
  }
  state.idx = idx;
  updateProgressLine();
}

function updateProgressLine() {
  if (state.idx < 0) return;
  const doc = document.documentElement;
  const max = doc.scrollHeight - window.innerHeight;
  const pct = max > 0 ? Math.min(100, Math.round(window.scrollY / max * 100)) : 0;
  $('#read-progress').style.width = pct + '%';
}

let scrollTimer = null;
window.addEventListener('scroll', () => {
  updateProgressLine();
  if (state.idx >= 0) {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      state.progress = { idx: state.idx, top: window.scrollY };
      saveProgress();
    }, 400);
  }
}, { passive: true });

function openDrawer() {
  closePanels();
  buildToc($('#toc-list'), state.idx);
  $('#drawer-mask').hidden = false;
  requestAnimationFrame(() => {
    $('#drawer-mask').classList.add('show');
    $('#drawer').classList.add('open');
    const cur = $('#toc-list .chapter-link.current');
    if (cur) cur.scrollIntoView({ block: 'center' });
  });
}

function closeDrawer() {
  const mask = $('#drawer-mask');
  mask.classList.remove('show');
  $('#drawer').classList.remove('open');
  setTimeout(() => { mask.hidden = true; }, 260);
}

function closePanels() {
  $('#ttsbar').hidden = true;
  $('#fab').classList.remove('ttsbar-open');
  $('#font-panel').hidden = true;
}

function buildFontPanel() {
  document.querySelectorAll('.fp-size-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.fs === state.settings.fs);
    b.addEventListener('click', () => {
      state.settings.fs = b.dataset.fs;
      saveSettings();
      applySettings();
      buildFontPanel();
    });
  });
  const themeBtns = { auto: $('#btn-theme-auto'), light: $('#btn-theme-light'), dark: $('#btn-theme-dark') };
  Object.keys(themeBtns).forEach(k => {
    themeBtns[k].classList.toggle('active', state.settings.theme === k);
    themeBtns[k].addEventListener('click', () => {
      state.settings.theme = k;
      saveSettings();
      applySettings();
      buildFontPanel();
    });
  });
}

const tts = {
  paras: [],
  segs: [],
  seg: 0,
  charIndex: 0,
  status: 'idle',
  u: null,
  suppress: false,
  lastPIdx: -1,

  prepare(paras) {
    this.stop();
    this.paras = paras;
    this.segs = [];
    paras.forEach((p, pIdx) => {
      const parts = p.replace(/\*\*/g, '').match(/[^。！？!?；;…]+[。！？!?；;…]*\s*/g) || [p.replace(/\*\*/g, '')];
      parts.forEach(part => {
        const t = part.trim();
        if (t) this.segs.push({ pIdx, text: t });
      });
    });
  },

  speakAt(segIdx, offset) {
    if (segIdx >= this.segs.length) {
      this.finish();
      return;
    }
    this.seg = segIdx;
    const s = this.segs[segIdx];
    const text = offset ? s.text.slice(offset) : s.text;
    if (!text) {
      this.speakAt(segIdx + 1, 0);
      return;
    }
    this.charIndex = 0;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = state.settings.rate;
    const voice = ttsVoices.find(v => v.voiceURI === state.settings.voiceURI);
    if (voice) u.voice = voice;
    this.u = u;
    this.suppress = false;
    const myToken = ++this.token;
    u.onboundary = e => {
      if (this.status !== 'playing' || myToken !== this.token) return;
      if (typeof e.charIndex === 'number' && e.name === 'word') {
        this.charIndex = e.charIndex;
      }
    };
    u.onend = () => {
      if (myToken !== this.token) return;
      if (this.suppress) return;
      this.speakAt(segIdx + 1, 0);
    };
    u.onerror = () => {
      if (myToken !== this.token) return;
      if (this.suppress) return;
      this.speakAt(segIdx + 1, 0);
    };
    this.highlight(s.pIdx);
    this.setStatus('playing');
    speechSynthesis.speak(u);
  },

  highlight(pIdx) {
    const text = $('#text');
    if (!text) return;
    if (pIdx !== this.lastPIdx) {
      text.querySelectorAll('p.speaking').forEach(el => el.classList.remove('speaking'));
      const el = text.querySelector(`p[data-idx="${pIdx}"]`);
      if (el) {
        el.classList.add('speaking');
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      this.lastPIdx = pIdx;
    }
  },

  clearHighlight() {
    const text = $('#text');
    if (text) text.querySelectorAll('p.speaking').forEach(el => el.classList.remove('speaking'));
    this.lastPIdx = -1;
  },

  visibleStartSeg() {
    const text = $('#text');
    if (!text) return 0;
    const ps = text.querySelectorAll('p');
    let pIdx = 0;
    for (const p of ps) {
      if (p.getBoundingClientRect().bottom > 100) { pIdx = Number(p.dataset.idx); break; }
      pIdx = Number(p.dataset.idx);
    }
    const seg = this.segs.findIndex(s => s.pIdx >= pIdx);
    return seg < 0 ? 0 : seg;
  },

  start() {
    if (!('speechSynthesis' in window)) {
      toast('当前浏览器不支持听书功能');
      return;
    }
    this.token = this.token || 0;
    speechSynthesis.cancel();
    this.setStatus('playing');
    this.speakAt(this.visibleStartSeg(), 0);
  },

  pause() {
    if (this.status !== 'playing') return;
    this.suppress = true;
    this.token++;
    speechSynthesis.cancel();
    this.setStatus('paused');
  },

  resume() {
    if (this.status !== 'paused') return;
    this.speakAt(this.seg, this.charIndex);
  },

  stop() {
    this.token++;
    this.suppress = true;
    speechSynthesis.cancel();
    this.status = 'idle';
    this.seg = 0;
    this.charIndex = 0;
    this.clearHighlight();
    this.syncUi();
  },

  finish() {
    this.token++;
    this.status = 'idle';
    this.clearHighlight();
    this.syncUi();
    toast('本章朗读完毕');
  },

  toggle() {
    if (this.status === 'idle') this.start();
    else if (this.status === 'playing') this.pause();
    else this.resume();
  },

  setStatus(s) {
    this.status = s;
    this.syncUi();
  },

  syncUi() {
    const fabIcon = $('#fab-icon');
    const playing = this.status === 'playing';
    const paused = this.status === 'paused';
    $('#fab').classList.toggle('listening', this.status !== 'idle');
    fabIcon.className = playing ? 'i-pause' : 'i-play';
    $('#fab').setAttribute('aria-label', this.status === 'idle' ? '朗读本章' : (playing ? '暂停朗读' : '继续朗读'));
    if (this.status === 'idle') {
      $('#ttsbar').hidden = true;
      $('#fab').classList.remove('ttsbar-open');
    } else {
      $('#ttsbar').hidden = false;
      $('#fab').classList.add('ttsbar-open');
      const st = $('#tts-status');
      st.textContent = playing ? '正在朗读' : '已暂停';
      st.classList.toggle('paused', paused);
    }
  },

  token: 0
};

let ttsVoices = [];

function refreshVoiceList() {
  if (!('speechSynthesis' in window)) return;
  const all = speechSynthesis.getVoices();
  ttsVoices = all.filter(v => /^zh/i.test(v.lang));
  const sel = $('#tts-voice');
  const options = ttsVoices.map(v => `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name)}（${escapeHtml(v.lang)}）</option>`).join('');
  sel.innerHTML = options || '<option value="">（未检测到中文语音）</option>';
  if (!state.settings.voiceURI && ttsVoices.length) {
    const preferred = ttsVoices.find(v => /xiao|yun|hui|ting|mei|female|女/i.test(v.name)) || ttsVoices[0];
    state.settings.voiceURI = preferred.voiceURI;
    saveSettings();
  }
  if (state.settings.voiceURI) sel.value = state.settings.voiceURI;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 2200);
}

function route() {
  const m = location.hash.match(/^#\/c\/(\d+)/);
  if (!m || !state.flat.length) {
    state.idx = -1;
    renderHome();
    return;
  }
  const idx = Number(m[1]);
  if (idx >= 0 && idx < state.flat.length) {
    if (state.idx === idx) return;
    renderChapter(idx);
  } else {
    location.hash = '#/';
  }
}

async function init() {
  applySettings();
  buildFontPanel();
  try {
    const res = await fetch('manifest.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.manifest = await res.json();
  } catch (e) {
    $('#main').innerHTML = `<div class="loading">章节目录加载失败，请刷新重试</div>`;
    return;
  }
  state.manifest.volumes.forEach(vol => {
    vol.chapters.forEach(ch => {
      state.flat.push({ vol: vol.name, file: ch.file, title: ch.title });
    });
  });
  if ('speechSynthesis' in window) {
    speechSynthesis.onvoiceschanged = refreshVoiceList;
    refreshVoiceList();
  }
  $('#btn-back').addEventListener('click', () => { location.hash = '#/'; });
  $('#btn-toc').addEventListener('click', openDrawer);
  $('#btn-toc-close').addEventListener('click', closeDrawer);
  $('#drawer-mask').addEventListener('click', closeDrawer);
  $('#btn-font').addEventListener('click', () => {
    const panel = $('#font-panel');
    const wasHidden = panel.hidden;
    closePanels();
    panel.hidden = !wasHidden;
  });
  $('#fab').addEventListener('click', () => { tts.toggle(); });
  $('#tts-rate').addEventListener('input', e => {
    state.settings.rate = Number(e.target.value);
    $('#tts-rate-val').textContent = state.settings.rate.toFixed(1) + 'x';
    saveSettings();
  });
  $('#tts-rate').value = state.settings.rate;
  $('#tts-rate-val').textContent = state.settings.rate.toFixed(1) + 'x';
  $('#tts-voice').addEventListener('change', e => {
    state.settings.voiceURI = e.target.value;
    saveSettings();
  });
  $('#btn-tts-restart').addEventListener('click', () => {
    tts.token++;
    speechSynthesis.cancel();
    tts.suppress = false;
    tts.seg = 0;
    tts.charIndex = 0;
    tts.speakAt(0, 0);
  });
  $('#btn-tts-stop').addEventListener('click', () => { tts.stop(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && tts.status === 'playing') tts.pause();
  });
  window.addEventListener('hashchange', () => {
    closePanels();
    route();
  });
  route();
}

init();
