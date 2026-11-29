const form = document.querySelector('#resolve-form');
const input = document.querySelector('#url');
const pasteButton = document.querySelector('#paste');
const statusElement = document.querySelector('#status');
const resultElement = document.querySelector('#result');
const resultList = document.querySelector('#result-list');
const batchBar = document.querySelector('#batch-bar');
const batchSummary = document.querySelector('#batch-summary');
const batchDownload = document.querySelector('#batch-download');
const submitButton = form.querySelector('button[type="submit"]');
const footerState = document.querySelector('#footer-state');
const platformSummary = document.querySelector('#platform-summary');
const platformsToggle = document.querySelector('#platforms-toggle');
const platformsSection = document.querySelector('#platforms');
const platformList = document.querySelector('#platform-list');
const platformSave = document.querySelector('#platforms-save');
const platformClose = document.querySelector('#platforms-close');
const platformMessage = document.querySelector('#platform-message');
const cookiesToggle = document.querySelector('#cookies-toggle');
const cookiesSection = document.querySelector('#cookies');
const cookiesClose = document.querySelector('#cookies-close');
const cookieBilibili = document.querySelector('#cookie-bilibili');
const cookieXiaohongshu = document.querySelector('#cookie-xiaohongshu');
const cookieBilibiliState = document.querySelector('#cookie-bilibili-state');
const cookieXiaohongshuState = document.querySelector('#cookie-xiaohongshu-state');
const cookieBilibiliClear = document.querySelector('#cookie-bilibili-clear');
const cookieXiaohongshuClear = document.querySelector('#cookie-xiaohongshu-clear');
const cookiesSave = document.querySelector('#cookies-save');
const cookieMessage = document.querySelector('#cookie-message');
const importFileButton = document.querySelector('#import-file');
const fileInput = document.querySelector('#file-input');
const importPanel = document.querySelector('#import-panel');
const importNote = document.querySelector('#import-note');
const importList = document.querySelector('#import-list');
const importCount = document.querySelector('#import-count');
const importToggle = document.querySelector('#import-toggle');
const importParse = document.querySelector('#import-parse');
const importClear = document.querySelector('#import-clear');
const historyToggle = document.querySelector('#history-toggle');
const historySection = document.querySelector('#history');
const historyList = document.querySelector('#history-list');
const historyExport = document.querySelector('#history-export');
const historyClear = document.querySelector('#history-clear');
const historyClose = document.querySelector('#history-close');

const PLATFORM_NAMES = {
  douyin: '抖音',
  bilibili: '哔哩哔哩',
  xiaohongshu: '小红书',
};
const COOKIE_NAMES = {
  douyin: '抖音',
  bilibili: 'B站',
  xiaohongshu: '小红书',
};

const MAX_BATCH = 100;
const URL_PATTERN = /https?:\/\/[^\s"'<>【】「」『』《》〈〉，。；！？、]+/gi;
const TRAILING_URL_PUNCTUATION = /[),.;!?，。；！？、】」』》〉]+$/u;

let health = { ffmpeg: false, browser: false, cookies: {} };
let platforms = [];
let cookieConfigured = { bilibili: false, xiaohongshu: false };
let busy = false;
let batchBusy = false;
let resolvedItems = [];
let historyKeys = new Set();
let resolvedKeys = new Set();

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
}

function setStatus(message, tone = '') {
  statusElement.textContent = message;
  statusElement.dataset.tone = tone;
}

function cleanShortUrl(value) {
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.toLowerCase();
    const shortHost =
      host === 'b23.tv' ||
      host.endsWith('.b23.tv') ||
      host === 'bili2233.cn' ||
      host === 'v.douyin.com' ||
      host === 'xhslink.com' ||
      host.endsWith('.xhslink.com') ||
      host === 'xhslink.cn';
    if (!shortHost) return value;

    const code = parsed.pathname.match(/^\/[A-Za-z0-9]+/)?.[0];
    if (!code) return value;
    const isB23 = host === 'b23.tv' || host.endsWith('.b23.tv') || host === 'bili2233.cn';
    const normalizedCode = isB23 && code.slice(1).length > 7 ? `/${code.slice(1, 8)}` : code;
    const rest = parsed.pathname.slice(code.length);
    if (
      normalizedCode !== code ||
      (rest && (rest.startsWith('.') || /^\/?\d+(?:\.\d+)?\/?$/.test(rest)))
    ) {
      parsed.pathname = isB23 ? normalizedCode : `${normalizedCode}/`;
      return parsed.toString();
    }
  } catch {
    // 非法 URL 交给服务端继续校验
  }
  return value;
}

function analyzeUrls(value) {
  const urls = [];
  const seen = new Set();
  let duplicateCount = 0;
  let cleanedCount = 0;
  for (const match of value.match(URL_PATTERN) ?? []) {
    const base = match.replace(TRAILING_URL_PUNCTUATION, '');
    if (!base) continue;
    const url = cleanShortUrl(base);
    if (url !== base) cleanedCount += 1;
    const key = url.replace(/\/+$/, '');
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    urls.push(url);
  }
  return { urls, duplicateCount, cleanedCount };
}

function isVideo(entry) {
  return entry.item.kind === 'video' && (entry.item.variants?.length ?? 0) > 0;
}

function videoEntries() {
  return resolvedItems.filter(isVideo);
}

function imageEntries() {
  return resolvedItems.filter((entry) => (entry.item.images?.length ?? 0) > 0);
}

function selectedImageIds(entry) {
  const inputs = entry.card ? [...entry.card.querySelectorAll('[data-image-id]')] : [];
  if (inputs.length > 0) {
    return inputs.filter((input) => input.checked).map((input) => input.dataset.imageId);
  }
  return (entry.item.images ?? []).map((image) => image.id);
}

function defaultVariant(item) {
  const variants = item.variants ?? [];
  if (variants.length === 0) return undefined;
  if (health.ffmpeg) return variants[0];
  return variants.find((variant) => !variant.requiresFfmpeg);
}

function clearResults() {
  resolvedItems = [];
  resolvedKeys = new Set();
  resultList.innerHTML = '';
  resultElement.hidden = true;
  updateBatchBar();
}

function updateBatchBar() {
  const videos = videoEntries();
  const images = imageEntries();
  batchBar.hidden = videos.length + images.length === 0;
  const parts = [];
  if (videos.length) parts.push(`${videos.length} 个视频`);
  if (images.length) parts.push(`${images.length} 个图集`);
  batchSummary.textContent = parts.length
    ? `${parts.join(' · ')}；视频使用最高清晰度，图集保存当前勾选`
    : '';
  batchDownload.disabled = batchBusy || busy || videos.length + images.length === 0;
}

function startFrameDownload(path) {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = '下载文件';
  frame.src = path;
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 120_000);
}

function startDownload(jobId, variantId) {
  startFrameDownload(`/api/download/${encodeURIComponent(jobId)}/${encodeURIComponent(variantId)}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(path, options = {}) {
  const response = await fetch(path, { cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `请求失败（${response.status}）`);
  }
  return data;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`;
}

function formatHistoryTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function renderVariants(item) {
  const variants = item.variants ?? [];
  const needsFfmpeg = variants.some((variant) => variant.requiresFfmpeg);
  const hints = [];

  if (item.platform === 'douyin') {
    hints.push('<p class="hint">抖音网页端已不提供带水印版本，这里是无水印源。</p>');
  }
  if (needsFfmpeg && !health.ffmpeg) {
    hints.push(
      '<p class="hint warn">未检测到 ffmpeg：高清 DASH 版本需要先安装 ffmpeg，或选择“单文件”版本。</p>',
    );
  }
  if (item.platform === 'douyin' && !health.ffmpeg) {
    hints.push('<p class="hint warn">提取音频需要 ffmpeg。</p>');
  }

  const rows = variants
    .map((variant) => {
      const disabled = Boolean(variant.requiresFfmpeg) && !health.ffmpeg;
      const tags = [];
      if (item.platform === 'douyin') tags.push('无水印');
      if (variant.requiresFfmpeg) tags.push(health.ffmpeg ? '音视频合并' : '需要 ffmpeg');

      return `<button type="button" class="variant" data-variant="${escapeHtml(variant.id)}" data-disabled="${disabled ? '1' : '0'}" ${disabled ? 'aria-disabled="true"' : ''}>
        <span class="variant-label">${escapeHtml(variant.label)}</span>
        <span class="variant-side">${tags.map((tag) => `<span class="tag">${tag}</span>`).join('')}<span class="arrow" aria-hidden="true">↓</span></span>
      </button>`;
    })
    .join('');

  const canExtractAudio = health.ffmpeg || Boolean(item.music?.url);
  const wechat =
    variants.length > 0
      ? `<button type="button" class="variant wechat-variant" data-wechat="1" data-variant="${escapeHtml(variants[0].id)}" data-disabled="${health.ffmpeg ? '0' : '1'}" ${health.ffmpeg ? '' : 'aria-disabled="true"'}>
          <span class="variant-label">导出微信版 · ≤5 分钟</span>
          <span class="variant-side"><span class="tag">H.264 / AAC</span><span class="arrow" aria-hidden="true">↓</span></span>
        </button>`
      : '';

  const audio =
    item.platform === 'douyin' && variants.length > 0
      ? `<button type="button" class="variant audio-variant" data-audio="1" data-variant="${escapeHtml(variants[0].id)}" data-disabled="${canExtractAudio ? '0' : '1'}" ${canExtractAudio ? '' : 'aria-disabled="true"'}>
          <span class="variant-label">提取音频 · M4A</span>
          <span class="variant-side"><span class="tag">仅音频</span><span class="arrow" aria-hidden="true">↓</span></span>
        </button>`
      : '';

  return `${hints.join('')}<div class="variants">${rows}${audio}${wechat}</div>`;
}

function renderImages(item, jobId) {
  const images = item.images ?? [];
  const thumbs = images
    .map(
      (image) => `<div class="thumb-item">
        <a class="thumb" href="/api/image/${encodeURIComponent(jobId)}/${encodeURIComponent(image.id)}?download=1&format=jpg" title="${escapeHtml(image.label ?? '下载图片')}">
          <img src="/api/image/${encodeURIComponent(jobId)}/${encodeURIComponent(image.id)}" alt="${escapeHtml(image.label ?? '')}" loading="lazy" />
        </a>
        <label class="thumb-pick">
          <input type="checkbox" data-image-id="${escapeHtml(image.id)}" checked />
          <span>选择</span>
        </label>
      </div>`,
    )
    .join('');

  const audio = item.music?.url
    ? `<div class="variants">
        <button type="button" class="variant audio-variant" data-audio="1" data-variant="music" data-disabled="0">
          <span class="variant-label">提取音频 · 配乐</span>
          <span class="variant-side"><span class="tag">图文配乐</span><span class="arrow" aria-hidden="true">↓</span></span>
        </button>
      </div>`
    : '';

  const hasAnimation = images.some((image) => image.animation);
  return `<p class="hint">共 ${images.length} 张图片，可全选或勾选后保存；静态图转 JPG${hasAnimation ? '，动图保存为 GIF' : ''}。</p>
    <div class="thumbs">${thumbs}</div>
    <div class="image-actions">
      <span class="image-count" data-image-count>已选 ${images.length} / ${images.length}</span>
      <button type="button" class="ghost small" data-image-toggle-all>取消全选</button>
      <button type="button" class="primary small" data-image-save="all">全部保存</button>
      <button type="button" class="primary small" data-image-save="selected">保存选中</button>
    </div>${audio}`;
}

function bindVariants(jobId, card) {
  for (const button of card.querySelectorAll('.variant')) {
    button.addEventListener('click', () => {
      const action =
        button.dataset.wechat === '1'
          ? 'wechat'
          : button.dataset.audio === '1'
            ? 'audio'
            : 'download';
      if (button.dataset.disabled === '1') {
        setStatus(
          action === 'wechat'
            ? '导出微信版需要 ffmpeg。'
            : action === 'audio'
              ? '提取音频需要 ffmpeg。'
              : '这个版本需要 ffmpeg 合并音视频，请先安装 ffmpeg，或选择单文件版本。',
          'error',
        );
        return;
      }
      if (button.dataset.busy === '1') return;

      button.dataset.busy = '1';
      const label = button.querySelector('.variant-label');
      const original = label.textContent;
      label.textContent =
        action === 'wechat' ? '正在转码…' : action === 'audio' ? '准备提取…' : '准备下载…';
      if (action === 'wechat') {
        startFrameDownload(
          `/api/wechat/${encodeURIComponent(jobId)}/${encodeURIComponent(button.dataset.variant)}`,
        );
        setStatus('正在导出微信版（截取前 5 分钟，转 H.264/AAC）…', 'ok');
      } else if (action === 'audio') {
        startFrameDownload(
          `/api/audio/${encodeURIComponent(jobId)}/${encodeURIComponent(button.dataset.variant)}`,
        );
        setStatus('正在提取音频，稍后会出现在下载列表中。', 'ok');
      } else {
        startDownload(jobId, button.dataset.variant);
        setStatus('正在准备文件，稍后会出现在浏览器下载列表中。', 'ok');
      }

      setTimeout(
        () => {
          label.textContent = original;
          button.dataset.busy = '0';
        },
        action === 'wechat' ? 60_000 : 4000,
      );
    });
  }
}

function cardHtml(item, jobId, seenBefore = false) {
  const cover = item.coverUrl
    ? `<img class="cover" src="/api/cover/${encodeURIComponent(jobId)}" alt="" loading="lazy" />`
    : '<div class="cover cover-empty"></div>';
  const meta = [item.author, item.durationSec ? formatDuration(item.durationSec) : null]
    .filter(Boolean)
    .join(' · ');

  return `
    <article class="card">
      <header class="card-head">
        ${cover}
        <div class="card-meta">
          <div class="badges">
            <span class="badge badge-${escapeHtml(item.platform)}">${escapeHtml(PLATFORM_NAMES[item.platform] ?? item.platformName)}</span>
            <span class="badge ghost">${item.kind === 'images' ? `${item.images?.length ?? 0} 张图片` : '视频'}</span>
            ${seenBefore ? '<span class="badge ghost">历史已下载</span>' : ''}
          </div>
          <h2>${escapeHtml(item.title)}</h2>
          <p class="meta">${escapeHtml(meta)}</p>
        </div>
      </header>
      ${item.kind === 'images' ? renderImages(item, jobId) : renderVariants(item)}
    </article>
  `;
}

function updateImageCount(card) {
  const inputs = [...card.querySelectorAll('[data-image-id]')];
  const selected = inputs.filter((input) => input.checked).length;
  const count = card.querySelector('[data-image-count]');
  if (count) count.textContent = `已选 ${selected} / ${inputs.length}`;
  const toggle = card.querySelector('[data-image-toggle-all]');
  if (toggle) toggle.textContent = selected === inputs.length ? '取消全选' : '全选';
}

function bindImages(jobId, card) {
  const inputs = [...card.querySelectorAll('[data-image-id]')];
  if (inputs.length === 0) return;

  for (const input of inputs) {
    input.addEventListener('change', () => updateImageCount(card));
  }

  card.querySelector('[data-image-toggle-all]')?.addEventListener('click', () => {
    const allSelected = inputs.every((input) => input.checked);
    for (const input of inputs) input.checked = !allSelected;
    updateImageCount(card);
  });

  for (const button of card.querySelectorAll('[data-image-save]')) {
    button.addEventListener('click', async () => {
      if (button.dataset.busy === '1') return;
      const selected = inputs.filter((input) => input.checked);
      const targets = button.dataset.imageSave === 'all' ? inputs : selected;
      if (targets.length === 0) {
        setStatus('请至少选择一张图片。', 'error');
        return;
      }

      button.dataset.busy = '1';
      for (const [index, input] of targets.entries()) {
        startFrameDownload(
          `/api/image/${encodeURIComponent(jobId)}/${encodeURIComponent(input.dataset.imageId)}?download=1&format=jpg`,
        );
        setStatus(`正在发起图片下载 ${index + 1}/${targets.length}…`, 'ok');
        if (index < targets.length - 1) await sleep(900);
      }
      setStatus(`已发起 ${targets.length} 张图片下载，稍后会出现在下载列表。`, 'ok');
      button.dataset.busy = '0';
    });
  }
}

function addResult(item, jobId, seenBefore = false) {
  resultList.insertAdjacentHTML('beforeend', cardHtml(item, jobId, seenBefore));
  const card = resultList.lastElementChild;
  if (!card) return;

  const coverImage = card.querySelector('.cover');
  coverImage?.addEventListener('error', () => coverImage.remove(), { once: true });
  bindVariants(jobId, card);
  bindImages(jobId, card);
  resolvedItems.push({ jobId, item, card });
  resultElement.hidden = false;
  updateBatchBar();
}

function addResultError(url, message) {
  resultList.insertAdjacentHTML(
    'beforeend',
    `<article class="card error-card">
      <div class="badges"><span class="badge ghost">解析失败</span></div>
      <h2>无法解析这个链接</h2>
      <p class="error-url">${escapeHtml(url)}</p>
      <p class="hint warn">${escapeHtml(message)}</p>
    </article>`,
  );
  resultElement.hidden = false;
}

batchDownload.addEventListener('click', async () => {
  if (batchBusy || busy) return;

  let skipped = 0;
  const tasks = [];
  for (const entry of videoEntries()) {
    const variant = defaultVariant(entry.item);
    if (!variant) {
      skipped += 1;
      continue;
    }
    tasks.push({
      path: `/api/download/${encodeURIComponent(entry.jobId)}/${encodeURIComponent(variant.id)}`,
      delay: 1200,
    });
  }
  for (const entry of imageEntries()) {
    const imageIds = selectedImageIds(entry);
    if (imageIds.length === 0) {
      skipped += 1;
      continue;
    }
    for (const imageId of imageIds) {
      tasks.push({
        path: `/api/image/${encodeURIComponent(entry.jobId)}/${encodeURIComponent(imageId)}?download=1&format=jpg`,
        delay: 700,
      });
    }
  }

  if (tasks.length === 0) {
    setStatus(skipped ? '没有可下载的内容，请检查勾选或清晰度。' : '没有可下载的内容。', 'error');
    return;
  }

  batchBusy = true;
  batchDownload.disabled = true;
  submitButton.disabled = true;
  batchDownload.textContent = '正在发起…';

  try {
    for (const [index, task] of tasks.entries()) {
      startFrameDownload(task.path);
      setStatus(`正在发起下载 ${index + 1}/${tasks.length}…`, 'ok');
      if (index < tasks.length - 1) await sleep(task.delay);
    }

    const skippedText = skipped ? `，跳过 ${skipped} 个没有可下载内容的结果` : '';
    setStatus(
      `已发起 ${tasks.length} 个下载${skippedText}。浏览器如提示多文件下载，请选择允许。`,
      'ok',
    );
  } finally {
    batchBusy = false;
    submitButton.disabled = false;
    batchDownload.textContent = '一键下载';
    updateBatchBar();
  }
});

async function loadHealth() {
  try {
    health = await api('/api/health');
  } catch {
    setStatus('无法连接本地服务，请确认终端里的服务仍在运行。', 'error');
  }

  const parts = [
    health.ffmpeg ? 'ffmpeg 已就绪' : 'ffmpeg 未安装',
    health.browser ? '浏览器已就绪' : '未找到 Chrome/Edge',
  ];
  const cookies = Object.entries(COOKIE_NAMES)
    .filter(([id]) => health.cookies?.[id])
    .map(([, name]) => name);
  parts.push(cookies.length ? `Cookie：${cookies.join('、')}` : '未配置 Cookie');
  footerState.textContent = parts.join(' · ');
  footerState.dataset.warn = String(!health.ffmpeg || !health.browser);
}

function setPlatformMessage(message, tone = '') {
  platformMessage.textContent = message;
  platformMessage.dataset.tone = tone;
}

function renderPlatforms() {
  platformList.innerHTML = platforms
    .map(
      (platform) => `<label class="platform-option">
        <input type="checkbox" value="${escapeHtml(platform.id)}" ${platform.enabled ? 'checked' : ''} />
        <span>${escapeHtml(platform.name)}</span>
      </label>`,
    )
    .join('');

  const names = platforms.filter((platform) => platform.enabled).map((platform) => platform.name);
  platformSummary.textContent = names.length ? names.join(' · ') : '尚未启用平台';
}

async function loadPlatforms() {
  try {
    const data = await api('/api/platforms');
    platforms = Array.isArray(data.platforms) ? data.platforms : [];
    renderPlatforms();
  } catch {
    // 页面仍可打开；保存时会再次提示服务错误
  }
}

function setPlatformsOpen(open) {
  platformsSection.hidden = !open;
  platformsToggle.setAttribute('aria-expanded', String(open));
  if (open) {
    setPlatformMessage('');
    renderPlatforms();
    platformsSection.querySelector('h2')?.focus();
  }
}

function setCookieMessage(message, tone = '') {
  cookieMessage.textContent = message;
  cookieMessage.dataset.tone = tone;
}

function renderCookieState() {
  const entries = [
    ['bilibili', cookieBilibili, cookieBilibiliState],
    ['xiaohongshu', cookieXiaohongshu, cookieXiaohongshuState],
  ];
  for (const [id, input, state] of entries) {
    const configured = Boolean(cookieConfigured[id]);
    state.textContent = configured ? '已配置' : '未配置';
    state.dataset.configured = String(configured);
    input.placeholder = configured
      ? '已配置；输入新 Cookie 可覆盖'
      : id === 'bilibili'
        ? 'SESSDATA=...; bili_jct=...;'
        : 'a1=...; web_session=...;';
  }
}

async function loadCookies() {
  try {
    const data = await api('/api/cookies');
    cookieConfigured = data.cookies ?? cookieConfigured;
    renderCookieState();
  } catch {
    setCookieMessage('无法读取 Cookie 设置，请确认本地服务仍在运行。', 'error');
  }
}

function setCookiesOpen(open) {
  cookiesSection.hidden = !open;
  cookiesToggle.setAttribute('aria-expanded', String(open));
  if (open) {
    setCookieMessage('');
    void loadCookies();
    cookiesSection.querySelector('h2')?.focus();
  }
}

async function clearCookie(platform) {
  setCookieMessage('正在清除…');
  try {
    const data = await api('/api/cookies', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [platform]: null }),
    });
    cookieConfigured = data.cookies ?? cookieConfigured;
    renderCookieState();
    setCookieMessage('已清除', 'ok');
    setStatus('Cookie 已清除', 'ok');
    void loadHealth();
  } catch (error) {
    setCookieMessage(error instanceof Error ? error.message : String(error), 'error');
  }
}

cookiesSave.addEventListener('click', async () => {
  const updates = {};
  if (cookieBilibili.value.trim()) updates.bilibili = cookieBilibili.value.trim();
  if (cookieXiaohongshu.value.trim()) updates.xiaohongshu = cookieXiaohongshu.value.trim();
  if (Object.keys(updates).length === 0) {
    setCookieMessage('请输入新的 Cookie，或使用清除按钮。', 'error');
    return;
  }

  cookiesSave.disabled = true;
  setCookieMessage('正在保存…');
  try {
    const data = await api('/api/cookies', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(updates),
    });
    cookieConfigured = data.cookies ?? cookieConfigured;
    cookieBilibili.value = '';
    cookieXiaohongshu.value = '';
    renderCookieState();
    setCookieMessage('已保存，重新解析即可生效', 'ok');
    setStatus('Cookie 已保存', 'ok');
    void loadHealth();
  } catch (error) {
    setCookieMessage(error instanceof Error ? error.message : String(error), 'error');
  } finally {
    cookiesSave.disabled = false;
  }
});

function renderHistory(items) {
  if (items.length === 0) {
    historyList.innerHTML = '<p class="history-empty">还没有下载记录。</p>';
    return;
  }

  historyList.innerHTML = items
    .map((entry) => {
      const platform = PLATFORM_NAMES[entry.platform] ?? entry.platformName;
      const kind = entry.kind === 'images' ? `${entry.imageCount ?? 0} 张图片` : '视频';
      const meta = [entry.author, formatHistoryTime(entry.lastDownloadedAt)]
        .filter(Boolean)
        .join(' · ');
      const downloads = (entry.downloads ?? [])
        .map(
          (download) =>
            `<span class="history-download" title="${escapeHtml(download.filename ?? '')}">${escapeHtml(download.label ?? download.filename)}</span>`,
        )
        .join('');

      return `<article class="history-item">
        <div class="history-main">
          <div class="badges">
            <span class="badge badge-${escapeHtml(entry.platform)}">${escapeHtml(platform)}</span>
            <span class="badge ghost">${escapeHtml(kind)}</span>
          </div>
          <h3>${escapeHtml(entry.title)}</h3>
          <p class="history-meta">${escapeHtml(meta)}</p>
          <div class="history-downloads">${downloads}</div>
        </div>
        <div class="history-buttons">
          <button type="button" class="ghost small" data-action="resolve" data-url="${escapeHtml(entry.pageUrl)}">重新解析</button>
          <button type="button" class="ghost small" data-action="open" data-url="${escapeHtml(entry.pageUrl)}">打开作品页</button>
          <button type="button" class="ghost small" data-action="delete" data-id="${escapeHtml(entry.id)}">删除</button>
        </div>
      </article>`;
    })
    .join('');
}

async function loadHistoryKeys() {
  try {
    const data = await api('/api/history?all=1');
    historyKeys = new Set(
      (data.items ?? []).map((entry) => `${entry.platform}:${entry.platformItemId}`),
    );
  } catch {
    historyKeys = new Set();
  }
}

async function loadHistory() {
  historyList.innerHTML = '<p class="history-empty">正在读取历史…</p>';
  try {
    const data = await api('/api/history');
    renderHistory(data.items ?? []);
  } catch (error) {
    historyList.innerHTML = `<p class="history-empty">${escapeHtml(
      error instanceof Error ? error.message : '历史读取失败',
    )}</p>`;
  }
}

function setHistoryOpen(open) {
  historySection.hidden = !open;
  historyToggle.setAttribute('aria-expanded', String(open));
  if (open) {
    void loadHistory();
    historySection.querySelector('h2')?.focus();
  }
}

cookiesToggle.addEventListener('click', () => {
  const open = cookiesSection.hidden;
  if (open) {
    setHistoryOpen(false);
    setPlatformsOpen(false);
  }
  setCookiesOpen(open);
  if (!open) cookiesToggle.focus();
});

cookiesClose.addEventListener('click', () => {
  setCookiesOpen(false);
  cookiesToggle.focus();
});

cookieBilibiliClear.addEventListener('click', () => void clearCookie('bilibili'));
cookieXiaohongshuClear.addEventListener('click', () => void clearCookie('xiaohongshu'));

platformsToggle.addEventListener('click', () => {
  const open = platformsSection.hidden;
  if (open) {
    setHistoryOpen(false);
    setCookiesOpen(false);
  }
  setPlatformsOpen(open);
  if (!open) platformsToggle.focus();
});

platformClose.addEventListener('click', () => {
  setPlatformsOpen(false);
  platformsToggle.focus();
});

platformSave.addEventListener('click', async () => {
  const enabled = [...platformList.querySelectorAll('input[type="checkbox"]')]
    .filter((input) => input.checked)
    .map((input) => input.value);
  if (enabled.length === 0) {
    setPlatformMessage('至少保留一个平台', 'error');
    return;
  }

  platformSave.disabled = true;
  setPlatformMessage('正在保存…');
  try {
    const data = await api('/api/platforms', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    platforms = Array.isArray(data.platforms) ? data.platforms : platforms;
    renderPlatforms();
    setPlatformMessage('已保存', 'ok');
    setStatus('平台设置已保存', 'ok');
  } catch (error) {
    setPlatformMessage(error instanceof Error ? error.message : String(error), 'error');
  } finally {
    platformSave.disabled = false;
  }
});

historyToggle.addEventListener('click', () => {
  setPlatformsOpen(false);
  setCookiesOpen(false);
  setHistoryOpen(historySection.hidden);
});

historyClose.addEventListener('click', () => {
  setHistoryOpen(false);
  historyToggle.focus();
});

historyExport.addEventListener('click', () => {
  startFrameDownload('/api/history/export');
  setStatus('正在导出历史…', 'ok');
  historyExport.disabled = true;
  setTimeout(() => {
    historyExport.disabled = false;
  }, 2000);
});

historyClear.addEventListener('click', async () => {
  if (!window.confirm('清空所有下载历史？')) return;
  try {
    await api('/api/history', { method: 'DELETE' });
    await loadHistory();
    setStatus('历史已清空', 'ok');
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), 'error');
  }
});

historyList.addEventListener('click', (event) => {
  const target =
    event.target instanceof Element ? event.target.closest('button[data-action]') : null;
  if (!target) return;

  const action = target.dataset.action;
  if (action === 'resolve') {
    const url = target.dataset.url;
    if (!url) return;
    input.value = url;
    resizeInput();
    setHistoryOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    form.requestSubmit();
    return;
  }

  if (action === 'open') {
    const url = target.dataset.url;
    if (!url) return;
    const opened = window.open(url, 'media-saver-source');
    if (opened) {
      try {
        opened.opener = null;
      } catch {
        // 跨域窗口可能不允许设置 opener
      }
    }
    target.disabled = true;
    setTimeout(() => {
      target.disabled = false;
    }, 2000);
    return;
  }

  if (action === 'delete') {
    const id = target.dataset.id;
    if (!id) return;
    void (async () => {
      try {
        await api(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadHistory();
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error), 'error');
      }
    })();
  }
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const raw = input.value.trim();
  if (!raw || busy || batchBusy) return;

  const analysis = analyzeUrls(raw);
  const urls = analysis.urls;
  if (urls.length === 0) urls.push(raw);
  if (urls.length > MAX_BATCH) {
    setStatus(`一次最多解析 ${MAX_BATCH} 个链接，请分批粘贴。`, 'error');
    return;
  }
  void resolveUrls(urls, analysis);
});

async function resolveUrls(urls, extraction = {}) {
  if (busy || batchBusy || urls.length === 0) return;
  if (urls.length > MAX_BATCH) {
    setStatus(`一次最多解析 ${MAX_BATCH} 个链接，请分批粘贴。`, 'error');
    return;
  }

  busy = true;
  submitButton.disabled = true;
  updateImportSelection();
  submitButton.textContent = urls.length > 1 ? '批量解析中…' : '解析中…';
  clearResults();
  setStatus(urls.length > 1 ? `正在解析 1/${urls.length}…` : '正在解析链接…');

  const slowTimer = setTimeout(() => {
    if (busy) setStatus('部分平台需要启动本机浏览器，首次解析可能多等几秒…');
  }, 4500);

  await loadHistoryKeys();
  let succeeded = 0;
  let failed = 0;
  let skippedDuplicates = 0;
  let seenCount = 0;
  try {
    for (const [index, url] of urls.entries()) {
      if (urls.length > 1) setStatus(`正在解析 ${index + 1}/${urls.length}…`);
      try {
        const data = await api('/api/resolve', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        const itemKey = `${data.item.platform}:${data.item.platformItemId}`;
        if (resolvedKeys.has(itemKey)) {
          skippedDuplicates += 1;
          continue;
        }
        resolvedKeys.add(itemKey);
        const seenBefore = historyKeys.has(itemKey);
        if (seenBefore) seenCount += 1;
        addResult(data.item, data.jobId, seenBefore);
        succeeded += 1;
      } catch (error) {
        addResultError(url, error instanceof Error ? error.message : String(error));
        failed += 1;
      }
    }

    if (urls.length === 1) {
      if (succeeded === 0) {
        setStatus('解析失败', 'error');
      } else {
        const notes = [];
        if (seenCount > 0) notes.push('这条以前下载过，可再次下载');
        if (extraction.cleanedCount > 0) notes.push(`已清理 ${extraction.cleanedCount} 个数字尾巴`);
        setStatus(notes.join('，'), notes.length > 0 ? 'ok' : '');
      }
    } else {
      const parts = [`已解析 ${succeeded} 个链接`];
      if (failed > 0) parts.push(`${failed} 个失败`);
      if (skippedDuplicates > 0) parts.push(`跳过 ${skippedDuplicates} 个重复作品`);
      if (extraction.duplicateCount > 0) parts.push(`跳过 ${extraction.duplicateCount} 个重复链接`);
      if (seenCount > 0) parts.push(`${seenCount} 个历史已下载`);
      if (extraction.cleanedCount > 0) parts.push(`清理 ${extraction.cleanedCount} 个数字尾巴`);
      const videos = videoEntries().length;
      if (videos > 1) parts.push(`可批量下载 ${videos} 个视频`);
      setStatus(parts.join('，'), failed > 0 ? 'error' : 'ok');
    }
  } finally {
    clearTimeout(slowTimer);
    busy = false;
    submitButton.disabled = false;
    submitButton.textContent = '解析';
    updateBatchBar();
    updateImportSelection();
    resizeInput();
  }
}

function selectedImportUrls() {
  return [...importList.querySelectorAll('input[type="checkbox"]')]
    .filter((input) => input.checked)
    .map((input) => input.value);
}

function updateImportSelection() {
  const selected = selectedImportUrls().length;
  const total = importList.querySelectorAll('input[type="checkbox"]').length;
  importCount.textContent = total ? `已选 ${selected} / ${total}` : '';
  importCount.dataset.tone = selected ? '' : 'error';
  importToggle.textContent = selected > 0 ? '取消全选' : '全选';
  importParse.disabled = selected === 0 || busy || batchBusy;
}

function renderImportLinks(urls, sourceName) {
  importNote.textContent =
    urls.length > MAX_BATCH
      ? `从 ${sourceName} 识别到 ${urls.length} 个链接，已默认勾选前 ${MAX_BATCH} 个；一次最多解析 ${MAX_BATCH} 个。`
      : `从 ${sourceName} 识别到 ${urls.length} 个链接，勾选后点“解析选中”。`;
  importList.innerHTML = urls
    .map(
      (url, index) => `<label class="link-option">
        <input type="checkbox" value="${escapeHtml(url)}" ${index < MAX_BATCH ? 'checked' : ''} />
        <span class="link-url">${escapeHtml(url)}</span>
      </label>`,
    )
    .join('');
  importPanel.hidden = false;
  updateImportSelection();
}

async function loadLinkFile(file) {
  if (busy || batchBusy) {
    setStatus('请等待当前任务完成后再导入文件。', 'error');
    return;
  }
  const isTextFile =
    file.type.startsWith('text/') || /\.(txt|md|markdown|text|log|csv)$/i.test(file.name);
  if (!isTextFile) {
    setStatus('只支持 .txt / .md 等文本文件。', 'error');
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    setStatus('文件过大，请控制在 2MB 以内。', 'error');
    return;
  }

  setStatus(`正在读取 ${file.name}…`);
  try {
    const text = await file.text();
    const analysis = analyzeUrls(text);
    const urls = analysis.urls;
    if (urls.length === 0) {
      setStatus('文件里没有找到链接。', 'error');
      return;
    }
    const details = [];
    if (analysis.duplicateCount > 0) details.push(`跳过 ${analysis.duplicateCount} 个重复链接`);
    if (analysis.cleanedCount > 0) details.push(`清理 ${analysis.cleanedCount} 个数字尾巴`);
    clearResults();
    renderImportLinks(urls, file.name);
    setStatus(
      `已识别 ${urls.length} 个链接${details.length > 0 ? `，${details.join('，')}` : ''}，勾选后点“解析选中”。`,
      'ok',
    );
  } catch (error) {
    setStatus(`读取文件失败：${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}

importFileButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file) void loadLinkFile(file);
});

importList.addEventListener('change', (event) => {
  const input = event.target instanceof HTMLInputElement ? event.target : null;
  if (!input) return;
  if (selectedImportUrls().length > MAX_BATCH) {
    input.checked = false;
    setStatus(`一次最多选择 ${MAX_BATCH} 个链接。`, 'error');
  }
  updateImportSelection();
});

importToggle.addEventListener('click', () => {
  const boxes = [...importList.querySelectorAll('input[type="checkbox"]')];
  const hasSelected = boxes.some((box) => box.checked);
  boxes.forEach((box, index) => {
    box.checked = hasSelected ? false : index < MAX_BATCH;
  });
  updateImportSelection();
});

importParse.addEventListener('click', () => {
  const selected = selectedImportUrls();
  if (selected.length === 0) {
    importCount.textContent = '至少选择一个链接';
    importCount.dataset.tone = 'error';
    return;
  }
  if (busy || batchBusy) return;

  input.value = selected.join('\n');
  resizeInput();
  setStatus(`正在解析选中的 ${selected.length} 个链接…`);
  void resolveUrls(selected);
});

importClear.addEventListener('click', () => {
  importPanel.hidden = true;
  importList.innerHTML = '';
  importNote.textContent = '';
  importCount.textContent = '';
  importCount.dataset.tone = '';
  importFileButton.focus();
});

form.addEventListener('dragover', (event) => {
  event.preventDefault();
  form.classList.add('dragging');
});
form.addEventListener('dragleave', () => form.classList.remove('dragging'));
form.addEventListener('drop', (event) => {
  event.preventDefault();
  form.classList.remove('dragging');
  const file = event.dataTransfer?.files?.[0];
  if (file) void loadLinkFile(file);
});

function resizeInput() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 168)}px`;
}

input.addEventListener('input', resizeInput);
window.addEventListener('resize', resizeInput);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    form.requestSubmit();
  }
});

pasteButton.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text.trim()) {
      input.value = text.trim();
      resizeInput();
      input.focus();
    }
  } catch {
    input.focus();
    setStatus('浏览器没有授权读取剪贴板，请手动粘贴。', 'error');
  }
});

const sharedUrl = new URLSearchParams(location.search).get('url');
if (sharedUrl) {
  input.value = sharedUrl;
  resizeInput();
  form.requestSubmit();
}

resizeInput();
void loadHealth();
void loadPlatforms();
void loadCookies();
