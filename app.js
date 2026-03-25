const CONFIG = {
  youtubeApiKey: "AIzaSyDNv8BTekhcMSZicWj7W23ejefb5ijKbcw",
  firebaseConfig: {
    apiKey: "AIzaSyAlIby7RfkPXrnGwd0SSXQPZMeGyyf2r3A",
    authDomain: "watch-4-c17a6.firebaseapp.com",
    databaseURL: "https://watch-4-c17a6-default-rtdb.firebaseio.com",
    projectId: "watch-4-c17a6",
    storageBucket: "watch-4-c17a6.firebasestorage.app",
    messagingSenderId: "635155896259",
    appId: "1:635155896259:web:975658ab1acd2c7afd4f76",
    measurementId: "G-T1FCM7TVZJ"
  }
};

const state = {
  authMode: 'login',
  user: null,
  profile: {},
  currentView: 'homeView',
  sections: { movies: [], series: [], popular: [] },
  youtubeFeed: [],
  youtubeLoaded: false,
  homeLoaded: false,
  heroSlides: [],
  heroIndex: 0,
  heroTimer: null,
  currentItem: null,
  player: null,
  playerReady: false,
  suppressPlayerEvents: false,
  pendingRemoteSync: null,
  roomId: null,
  roomMeta: null,
  isHost: false,
  roomMembers: {},
  roomMessages: {},
  lastSyncSeq: 0,
  heartbeatTimer: null,
  favorites: {},
  watchLater: {},
  listeners: { global: [], user: [], room: [] },
  pendingRoute: { room: null, video: null },
  routeApplied: false,
  authReady: false
};

let app = null;
let auth = null;
let db = null;

const $ = (id) => document.getElementById(id);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (s) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[s]));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function initialOf(name = 'U') {
  return String(name).trim().charAt(0).toUpperCase() || 'U';
}

function toast(message, type = 'success') {
  const div = document.createElement('div');
  div.className = `toast ${type}`;
  div.textContent = message;
  $('toastWrap').appendChild(div);
  setTimeout(() => div.remove(), 3200);
}

function showFatal(error) {
  const screen = $('fatalScreen');
  screen.classList.add('show');
  $('fatalText').textContent = String(error && error.stack ? error.stack : error);
}

function setSplash(percent, text) {
  $('splashBar').style.width = `${percent}%`;
  $('splashStatus').textContent = text;
}

function hideSplash() {
  const splash = $('splashScreen');
  splash.classList.add('hide');
  setTimeout(() => splash.remove(), 800);
}

function setUrlParams(params = {}) {
  const url = new URL(location.href);
  Object.keys(params).forEach((key) => {
    const value = params[key];
    if (value === null || value === undefined || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  });
  history.replaceState({}, '', url);
}

function parseInitialRoute() {
  const url = new URL(location.href);
  state.pendingRoute.room = url.searchParams.get('room');
  state.pendingRoute.video = url.searchParams.get('v');
}

function makeFallbackItem(videoId) {
  return {
    id: videoId,
    videoId,
    title: 'فيديو من الرابط',
    description: 'تم فتح هذا الفيديو من رابط مباشر داخل التطبيق.',
    channelTitle: 'YouTube',
    publishedAt: '',
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration: '',
    views: ''
  };
}

function formatViews(n) {
  const num = Number(n || 0);
  if (num >= 1000000) return `${(num / 1000000).toFixed(1).replace('.0', '')}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace('.0', '')}K`;
  return String(num);
}

function parseDuration(iso = '') {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return '';
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  const parts = [];
  if (h) parts.push(String(h));
  parts.push(String(min).padStart(h ? 2 : 1, '0'));
  parts.push(String(s).padStart(2, '0'));
  return parts.join(':');
}

function randomRoomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function sameVideo(a, b) {
  return !!(a && b && a.videoId && b.videoId && a.videoId === b.videoId);
}

function getAllItems() {
  return [
    ...state.sections.movies,
    ...state.sections.series,
    ...state.sections.popular,
    ...state.youtubeFeed,
    ...Object.values(state.favorites || {}),
    ...Object.values(state.watchLater || {})
  ];
}

function findItemByVideoId(videoId) {
  return getAllItems().find((item) => item.videoId === videoId) || null;
}

async function safeCopy(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMessage || 'تم النسخ');
  } catch (err) {
    window.prompt('انسخ النص يدويًا:', text);
  }
}

function clearListenerBucket(bucket) {
  state.listeners[bucket].forEach((item) => {
    try {
      item.ref.off(item.event, item.callback);
    } catch (e) {}
  });
  state.listeners[bucket] = [];
}

function bindDb(path, event, callback, bucket = 'global') {
  const ref = db.ref(path);
  ref.on(event, callback);
  state.listeners[bucket].push({ ref, event, callback });
  return ref;
}

function makeSkeletonCards(count = 6) {
  return `
    <div class="skeleton-wrap">
      ${Array.from({ length: count }).map(() => `
        <div class="skeleton-card">
          <div class="skeleton-thumb"></div>
          <div class="skeleton-body">
            <div class="skeleton-line md"></div>
            <div class="skeleton-line sm"></div>
            <div class="skeleton-line md"></div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function showAuthScreen() {
  $('authScreen').classList.add('active');
  $('appShell').classList.remove('active');
}

function showAppShell() {
  $('authScreen').classList.remove('active');
  $('appShell').classList.add('active');
}

function renderAuthMode() {
  const isRegister = state.authMode === 'register';
  $('authName').hidden = !isRegister;
  $('authTitle').textContent = isRegister ? 'إنشاء حساب' : 'تسجيل الدخول';
  $('authSub').textContent = isRegister
    ? 'أنشئ حسابًا جديدًا ثم ادخل إلى تطبيق شاهد 4U.'
    : 'ادخل إلى تطبيق شاهد 4U عبر البريد الإلكتروني وكلمة المرور.';
  $('authSubmitBtn').innerHTML = isRegister
    ? '<i class="fa-solid fa-user-plus"></i> إنشاء الحساب'
    : '<i class="fa-solid fa-right-to-bracket"></i> تسجيل الدخول';
  $('loginModeBtn').classList.toggle('active', !isRegister);
  $('registerModeBtn').classList.toggle('active', isRegister);
}

function showView(viewId) {
  state.currentView = viewId;
  $$('.view').forEach((view) => view.classList.remove('active'));
  $(viewId).classList.add('active');

  $$('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });
  $$('.bottom-item[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });

  if (viewId === 'profileView') renderProfile();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function navigateTo(viewId) {
  showView(viewId);
  if (viewId === 'youtubeView' && !state.youtubeLoaded) {
    await loadYouTubeFeed('official trailer', 'viewCount', true);
  }
}

function renderHeaderUser() {
  if (!state.user) {
    $('headerUserArea').innerHTML = '';
    return;
  }

  const name = state.profile.displayName || state.user.email || 'مستخدم';
  $('headerUserArea').innerHTML = `
    <div class="row">
      <div class="user-chip">
        <div class="avatar">${escapeHtml(initialOf(name))}</div>
        <div>
          <strong>${escapeHtml(name)}</strong>
          <div class="muted" style="font-size:12px">${escapeHtml(state.user.email || '')}</div>
        </div>
      </div>
      <button class="btn ghost" id="headerLogoutBtn"><i class="fa-solid fa-right-from-bracket"></i> خروج</button>
    </div>
  `;

  $('headerLogoutBtn').onclick = logoutUser;
}

function normalizeVideoItem(item) {
  const thumbs = item.snippet?.thumbnails || {};
  return {
    id: item.id.videoId || item.id,
    videoId: item.id.videoId || item.id,
    title: item.snippet?.title || 'بدون عنوان',
    description: item.snippet?.description || 'بدون وصف',
    channelTitle: item.snippet?.channelTitle || 'YouTube',
    publishedAt: item.snippet?.publishedAt || '',
    thumbnail: thumbs.maxres?.url || thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url || '',
    duration: '',
    views: ''
  };
}

async function hydrateVideoMeta(items) {
  const ids = items.map((item) => item.videoId).filter(Boolean).join(',');
  if (!ids) return items;

  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'contentDetails,statistics');
  url.searchParams.set('id', ids);
  url.searchParams.set('key', CONFIG.youtubeApiKey);

  const res = await fetch(url);
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error.message || 'تعذر جلب تفاصيل الفيديو');
  }

  const metaMap = {};
  (data.items || []).forEach((video) => {
    metaMap[video.id] = video;
  });

  return items.map((item) => {
    const meta = metaMap[item.videoId];
    if (!meta) return item;
    return {
      ...item,
      duration: parseDuration(meta.contentDetails?.duration || ''),
      views: meta.statistics?.viewCount || ''
    };
  });
}

async function youtubeSearch(query, order = 'relevance', maxResults = 12) {
  const url = new URL('https://www.googleapis.com/youtube/v3/search');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('type', 'video');
  url.searchParams.set('videoEmbeddable', 'true');
  url.searchParams.set('videoSyndicated', 'true');
  url.searchParams.set('maxResults', String(maxResults));
  url.searchParams.set('q', query);
  url.searchParams.set('order', order);
  url.searchParams.set('safeSearch', 'moderate');
  url.searchParams.set('relevanceLanguage', 'ar');
  url.searchParams.set('key', CONFIG.youtubeApiKey);

  const res = await fetch(url);
  const data = await res.json();
  if (data.error) {
    throw new Error(data.error.message || 'فشل جلب نتائج YouTube');
  }

  const items = (data.items || []).map(normalizeVideoItem);
  return hydrateVideoMeta(items);
}

function itemCardHtml(item, mode = 'default') {
  const inFav = !!state.favorites[item.videoId];
  const inLater = !!state.watchLater[item.videoId];

  const defaultActions = `
    <button class="btn primary" data-action="play" data-video="${item.videoId}"><i class="fa-solid fa-play"></i> مشاهدة</button>
    <button class="btn ghost" data-action="details" data-video="${item.videoId}"><i class="fa-solid fa-circle-info"></i> تفاصيل</button>
    <button class="btn ghost" data-action="favorite" data-video="${item.videoId}"><i class="fa-${inFav ? 'solid' : 'regular'} fa-heart"></i> مفضلة</button>
    <button class="btn ghost" data-action="later" data-video="${item.videoId}"><i class="fa-${inLater ? 'solid' : 'regular'} fa-clock"></i> لاحقًا</button>
  `;

  const youtubeActions = `
    <button class="btn primary" data-action="room-now" data-video="${item.videoId}"><i class="fa-solid fa-users-viewfinder"></i> غرفة الآن</button>
    <button class="btn secondary" data-action="play" data-video="${item.videoId}"><i class="fa-solid fa-play"></i> مشاهدة</button>
    <button class="btn ghost" data-action="details" data-video="${item.videoId}"><i class="fa-solid fa-circle-info"></i> تفاصيل</button>
  `;

  return `
    <article class="card">
      <div class="card-cover">
        <span class="card-badge"><i class="fa-regular fa-clock"></i> ${escapeHtml(item.duration || '—')}</span>
        <img src="${escapeHtml(item.thumbnail)}" alt="${escapeHtml(item.title)}" loading="lazy" />
      </div>
      <div class="card-body">
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <div class="card-meta">
          <span><i class="fa-solid fa-tv"></i> ${escapeHtml(item.channelTitle || 'YouTube')}</span>
          ${item.views ? `<span><i class="fa-regular fa-eye"></i> ${escapeHtml(formatViews(item.views))}</span>` : ''}
        </div>
        <div class="card-actions">
          ${mode === 'youtube' ? youtubeActions : defaultActions}
        </div>
      </div>
    </article>
  `;
}

function renderRow(rowId, items) {
  const root = $(rowId);
  if (!items.length) {
    root.innerHTML = `<div class="panel glass muted">لا توجد عناصر حاليًا.</div>`;
    return;
  }
  root.innerHTML = items.map((item) => itemCardHtml(item, 'default')).join('');
}

function renderYouTubeGrid() {
  const root = $('youtubeGrid');
  if (!state.youtubeFeed.length) {
    root.innerHTML = `<div class="panel glass muted">لا توجد نتائج حالية. جرّب البحث أو اختر تصنيفًا سريعًا.</div>`;
    return;
  }
  root.innerHTML = state.youtubeFeed.map((item) => itemCardHtml(item, 'youtube')).join('');
}

function renderHero() {
  const slidesRoot = $('heroSlides');
  const dotsRoot = $('heroDots');
  const slides = state.heroSlides;

  if (!slides.length) {
    slidesRoot.innerHTML = `
      <div class="hero-slide active" style="background-image:url('https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?q=80&w=1600&auto=format&fit=crop')">
        <div class="hero-overlay"></div>
        <div class="hero-content">
          <span class="badge"><i class="fa-solid fa-clapperboard"></i> شاهد 4U</span>
          <h2 class="hero-title">واجهة تطبيق ويب احترافية</h2>
          <p class="hero-desc">أضف مفاتيحك وفعّل Firebase ليعمل التطبيق بكامل قوته.</p>
        </div>
      </div>
    `;
    dotsRoot.innerHTML = '';
    return;
  }

  slidesRoot.innerHTML = slides.map((item, index) => `
    <div class="hero-slide ${index === 0 ? 'active' : ''}" style="background-image:url('${escapeHtml(item.thumbnail)}')">
      <div class="hero-overlay"></div>
      <div class="hero-content">
        <span class="badge"><i class="fa-solid fa-fire-flame-curved"></i> الأكثر مشاهدة</span>
        <h2 class="hero-title">${escapeHtml(item.title)}</h2>
        <p class="hero-desc">${escapeHtml(item.description || 'بدون وصف')}</p>
        <div class="hero-meta">
          <span class="badge"><i class="fa-regular fa-eye"></i> ${escapeHtml(formatViews(item.views || 0))}</span>
          <span class="badge"><i class="fa-regular fa-clock"></i> ${escapeHtml(item.duration || '—')}</span>
          <span class="badge"><i class="fa-solid fa-tv"></i> ${escapeHtml(item.channelTitle || 'YouTube')}</span>
        </div>
        <div class="hero-actions">
          <button class="btn primary" data-hero-action="play" data-video="${item.videoId}"><i class="fa-solid fa-play"></i> ابدأ المشاهدة</button>
          <button class="btn ghost" data-hero-action="details" data-video="${item.videoId}"><i class="fa-solid fa-circle-info"></i> التفاصيل</button>
        </div>
      </div>
    </div>
  `).join('');

  dotsRoot.innerHTML = slides.map((_, index) => `
    <button class="hero-dot ${index === 0 ? 'active' : ''}" data-hero-dot="${index}"></button>
  `).join('');

  state.heroIndex = 0;
  clearInterval(state.heroTimer);
  state.heroTimer = setInterval(() => {
    const next = (state.heroIndex + 1) % slides.length;
    setHeroIndex(next);
  }, 4500);
}

function setHeroIndex(index) {
  state.heroIndex = index;
  $$('.hero-slide', $('heroSlides')).forEach((slide, i) => {
    slide.classList.toggle('active', i === index);
  });
  $$('.hero-dot', $('heroDots')).forEach((dot, i) => {
    dot.classList.toggle('active', i === index);
  });
}

function renderDetails(item) {
  const related = state.sections.popular.filter((x) => x.videoId !== item.videoId).slice(0, 6);
  $('detailsContainer').innerHTML = `
    <div class="back-link" id="backToHomeBtn"><i class="fa-solid fa-arrow-right"></i> رجوع إلى الرئيسية</div>

    <div class="details-layout">
      <div class="poster"><img src="${escapeHtml(item.thumbnail)}" alt="${escapeHtml(item.title)}" /></div>

      <div class="detail-card glass">
        <span class="badge"><i class="fa-solid fa-circle-info"></i> صفحة التفاصيل</span>
        <h1 class="detail-title">${escapeHtml(item.title)}</h1>
        <p class="detail-desc">${escapeHtml(item.description || 'بدون وصف متاح لهذا العنصر.')}</p>

        <div class="info-grid">
          <div class="info-box"><strong>${escapeHtml(item.channelTitle || 'YouTube')}</strong><span class="muted">القناة</span></div>
          <div class="info-box"><strong>${escapeHtml(item.duration || '—')}</strong><span class="muted">المدة</span></div>
          <div class="info-box"><strong>${item.views ? escapeHtml(formatViews(item.views)) : '—'}</strong><span class="muted">المشاهدات</span></div>
          <div class="info-box"><strong>${item.publishedAt ? new Date(item.publishedAt).toLocaleDateString('ar-EG') : '—'}</strong><span class="muted">تاريخ النشر</span></div>
        </div>

        <div class="row">
          <button class="btn primary" id="detailsWatchBtn"><i class="fa-solid fa-play"></i> مشاهدة</button>
          <button class="btn secondary" id="detailsRoomBtn"><i class="fa-solid fa-users-viewfinder"></i> غرفة الآن</button>
          <button class="btn ghost" id="detailsFavBtn"><i class="fa-${state.favorites[item.videoId] ? 'solid' : 'regular'} fa-heart"></i> مفضلة</button>
          <button class="btn ghost" id="detailsLaterBtn"><i class="fa-${state.watchLater[item.videoId] ? 'solid' : 'regular'} fa-clock"></i> لاحقًا</button>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-head">
        <div>
          <h2 class="title"><i class="fa-solid fa-layer-group"></i> مقترحات مشابهة</h2>
          <p class="sub">عناصر إضافية من القسم الرائج.</p>
        </div>
      </div>
      <div class="grid-cards">${related.map((x) => itemCardHtml(x, 'default')).join('')}</div>
    </div>
  `;

  $('backToHomeBtn').onclick = () => navigateTo('homeView');
  $('detailsWatchBtn').onclick = () => handleWatchItem(item);
  $('detailsRoomBtn').onclick = () => createOrUseRoomForItem(item);
  $('detailsFavBtn').onclick = () => toggleFavorite(item);
  $('detailsLaterBtn').onclick = () => toggleWatchLater(item);

  showView('detailsView');
}

function renderProfile() {
  const name = state.profile.displayName || state.user?.email || 'مستخدم';
  $('profileAvatar').textContent = initialOf(name);
  $('profileName').textContent = name;
  $('profileEmail').textContent = state.user?.email || '—';
  $('profileDisplayNameInput').value = state.profile.displayName || '';
  $('favCount').textContent = Object.keys(state.favorites || {}).length;
  $('laterCount').textContent = Object.keys(state.watchLater || {}).length;
  $('roomsCreatedCount').textContent = state.profile.roomsCreated || 0;

  const favorites = Object.values(state.favorites || {});
  const later = Object.values(state.watchLater || {});

  $('favoritesGrid').innerHTML = favorites.length
    ? favorites.map((item) => itemCardHtml(item, 'default')).join('')
    : `<div class="panel glass muted">لا توجد عناصر في المفضلة.</div>`;

  $('watchLaterGrid').innerHTML = later.length
    ? later.map((item) => itemCardHtml(item, 'default')).join('')
    : `<div class="panel glass muted">لا توجد عناصر في متابعة لاحقًا.</div>`;
}

function renderMembers() {
  const root = $('membersList');
  const members = Object.values(state.roomMembers || {});
  if (!members.length) {
    root.innerHTML = `<div class="panel glass muted">لا يوجد أعضاء داخل الغرفة.</div>`;
    return;
  }

  const hostUid = state.roomMeta?.hostUid;
  root.innerHTML = members
    .sort((a, b) => (a.uid === hostUid ? -1 : 1))
    .map((member) => `
      <div class="member">
        <div class="row">
          <div class="avatar" style="width:36px;height:36px">${escapeHtml(initialOf(member.name || 'U'))}</div>
          <div>
            <div>${escapeHtml(member.name || 'عضو')}</div>
            <div class="muted" style="font-size:12px">${escapeHtml(member.email || '')}</div>
          </div>
        </div>
        <div>
          ${member.uid === hostUid ? `<span class="badge"><i class="fa-solid fa-crown"></i> المضيف</span>` : `<span class="badge"><i class="fa-solid fa-user"></i> عضو</span>`}
        </div>
      </div>
    `).join('');
}

function renderMessages() {
  const root = $('chatList');
  const messages = Object.values(state.roomMessages || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!messages.length) {
    root.innerHTML = `<div class="panel glass muted">لا توجد رسائل بعد.</div>`;
    return;
  }
  root.innerHTML = messages.map((msg) => `
    <div class="chat-msg">
      <strong>${escapeHtml(msg.userName || 'عضو')}</strong>
      <div>${escapeHtml(msg.text || '')}</div>
    </div>
  `).join('');
  root.scrollTop = root.scrollHeight;
}

function renderRoomRole() {
  const inRoom = !!state.roomId;
  const canControl = !inRoom || state.isHost;
  $$('.host-sensitive').forEach((btn) => { btn.disabled = !canControl; });

  if (!inRoom) {
    $('watchRoleBadge').innerHTML = '<i class="fa-solid fa-user"></i> مشاهدة فردية';
    $('watchRoleNote').textContent = 'في الوضع الفردي يمكنك التحكم بحرية كاملة.';
  } else if (state.isHost) {
    $('watchRoleBadge').innerHTML = '<i class="fa-solid fa-crown"></i> أنت المضيف';
    $('watchRoleNote').textContent = 'أنت المضيف، لذلك أزرار التحكم والمزامنة متاحة لك.';
  } else {
    $('watchRoleBadge').innerHTML = '<i class="fa-solid fa-user-group"></i> عضو في الغرفة';
    $('watchRoleNote').textContent = 'داخل الغرفة، المضيف فقط يمكنه تغيير الفيديو أو التحكم بالتشغيل.';
  }
}

async function toggleFavorite(item) {
  if (!state.user) {
    showAuthScreen();
    toast('سجّل الدخول أولًا', 'warn');
    return;
  }
  const ref = db.ref(`favorites/${state.user.uid}/${item.videoId}`);
  if (state.favorites[item.videoId]) {
    await ref.remove();
    toast('تمت إزالة العنصر من المفضلة', 'warn');
  } else {
    await ref.set(item);
    toast('تمت إضافة العنصر إلى المفضلة');
  }
}

async function toggleWatchLater(item) {
  if (!state.user) {
    showAuthScreen();
    toast('سجّل الدخول أولًا', 'warn');
    return;
  }
  const ref = db.ref(`watchLater/${state.user.uid}/${item.videoId}`);
  if (state.watchLater[item.videoId]) {
    await ref.remove();
    toast('تمت إزالة العنصر من متابعة لاحقًا', 'warn');
  } else {
    await ref.set(item);
    toast('تمت إضافة العنصر إلى متابعة لاحقًا');
  }
}

function onYouTubeIframeAPIReady() {
  const playerVars = {
    rel: 0,
    modestbranding: 1,
    playsinline: 1,
    fs: 1
  };
  if (/^https?:/.test(location.origin)) {
    playerVars.origin = location.origin;
  }

  state.player = new YT.Player('youtubePlayer', {
    videoId: '',
    playerVars,
    events: {
      onReady: () => {
        state.playerReady = true;
        if (state.currentItem) {
          state.suppressPlayerEvents = true;
          state.player.cueVideoById(state.currentItem.videoId);
          setTimeout(() => { state.suppressPlayerEvents = false; }, 700);
        }
        if (state.pendingRemoteSync) {
          applyRemoteSync(state.pendingRemoteSync);
          state.pendingRemoteSync = null;
        }
      },
      onStateChange: onPlayerStateChange
    }
  });
}
window.onYouTubeIframeAPIReady = onYouTubeIframeAPIReady;

function onPlayerStateChange(event) {
  if (!state.roomId || !state.isHost || state.suppressPlayerEvents || !state.currentItem) return;
  if (event.data === YT.PlayerState.PLAYING) sendRoomSync('play');
  if (event.data === YT.PlayerState.PAUSED) sendRoomSync('pause');
  if (event.data === YT.PlayerState.ENDED) sendRoomSync('pause');
}

function setCurrentItem(item, options = {}) {
  const { remote = false, autoplay = false } = options;
  state.currentItem = item;
  $('watchTitle').textContent = item.title;
  $('watchDesc').textContent = item.description || 'بدون وصف';
  $('watchMeta').innerHTML = `<i class="fa-brands fa-youtube"></i> ${escapeHtml(item.channelTitle || 'YouTube')}${item.duration ? ` • ${escapeHtml(item.duration)}` : ''}${item.views ? ` • ${escapeHtml(formatViews(item.views))}` : ''}`;
  $('playerPlaceholder').hidden = true;

  if (state.playerReady && state.player) {
    try {
      state.suppressPlayerEvents = true;
      if (autoplay) state.player.loadVideoById(item.videoId);
      else state.player.cueVideoById(item.videoId);
      setTimeout(() => { state.suppressPlayerEvents = false; }, 800);
    } catch (e) {}
  }

  setUrlParams({ v: item.videoId });
  if (!remote) showView('watchView');
}

async function handleWatchItem(item) {
  if (state.roomId && !state.isHost && !sameVideo(item, state.currentItem)) {
    toast('المضيف فقط يستطيع تغيير الفيديو أثناء وجود غرفة نشطة', 'warn');
    showView('watchView');
    return;
  }

  setCurrentItem(item, { autoplay: true });
  showView('watchView');

  if (state.roomId && state.isHost) {
    await db.ref(`rooms/${state.roomId}/meta/currentVideo`).set(item);
    await sendRoomSync('load', 0);
  }
}

function localResetRoomState(notify = false) {
  clearListenerBucket('room');
  if (state.heartbeatTimer) {
    clearInterval(state.heartbeatTimer);
    state.heartbeatTimer = null;
  }
  state.roomId = null;
  state.roomMeta = null;
  state.isHost = false;
  state.roomMembers = {};
  state.roomMessages = {};
  state.lastSyncSeq = 0;
  $('activeRoomCode').textContent = '—';
  $('roomStateText').textContent = 'لا توجد غرفة نشطة حاليًا.';
  renderMembers();
  renderMessages();
  renderRoomRole();
  setUrlParams({ room: null });
  if (notify) toast('تم إنهاء الغرفة أو حذفها', 'warn');
}

async function createRoomWithItem(item) {
  const roomId = randomRoomCode();
  const roomName = (item.title || 'غرفة مشاهدة').slice(0, 70);
  const hostName = state.profile.displayName || state.user.email || 'Host';

  await db.ref(`rooms/${roomId}/meta`).set({
    roomId,
    roomName,
    hostUid: state.user.uid,
    hostName,
    currentVideo: item,
    createdAt: firebase.database.ServerValue.TIMESTAMP
  });

  await db.ref(`profiles/${state.user.uid}/roomsCreated`).transaction((value) => (value || 0) + 1);

  await joinRoom(roomId, true);
  setCurrentItem(item, { autoplay: true });
  await sendRoomSync('load', 0);
  toast(`تم إنشاء الغرفة ${roomId}`);
}

async function createOrUseRoomForItem(item) {
  if (!state.user) {
    showAuthScreen();
    toast('سجّل الدخول أولًا لإنشاء الغرفة', 'warn');
    return;
  }

  if (state.roomId) {
    if (!state.isHost) {
      toast('أنت داخل غرفة يملكها مضيف آخر. غادر أولًا أو اطلب من المضيف تغيير الفيديو.', 'warn');
      showView('watchView');
      return;
    }
    setCurrentItem(item, { autoplay: true });
    await db.ref(`rooms/${state.roomId}/meta/currentVideo`).set(item);
    await sendRoomSync('load', 0);
    toast('تم تحديث فيديو الغرفة الحالية');
    showView('watchView');
    return;
  }

  await createRoomWithItem(item);
  showView('watchView');
}

async function joinRoom(roomIdValue, skipToast = false) {
  if (!state.user) {
    showAuthScreen();
    toast('سجّل الدخول أولًا', 'warn');
    return;
  }

  const roomId = (roomIdValue || $('roomCodeInput').value.trim()).toUpperCase();
  if (!roomId) {
    toast('أدخل رمز الغرفة', 'error');
    return;
  }

  const metaSnap = await db.ref(`rooms/${roomId}/meta`).once('value');
  if (!metaSnap.exists()) {
    toast('الغرفة غير موجودة', 'error');
    return;
  }

  localResetRoomState(false);

  const meta = metaSnap.val();
  state.roomId = roomId;
  state.roomMeta = meta;
  state.isHost = !!(meta && meta.hostUid === state.user.uid);
  $('roomCodeInput').value = roomId;
  $('activeRoomCode').textContent = roomId;

  const memberRef = db.ref(`roomMembers/${roomId}/${state.user.uid}`);
  await memberRef.set({
    uid: state.user.uid,
    name: state.profile.displayName || state.user.email || 'عضو',
    email: state.user.email || '',
    joinedAt: firebase.database.ServerValue.TIMESTAMP
  });
  try { memberRef.onDisconnect().remove(); } catch (e) {}

  bindDb(`rooms/${roomId}/meta`, 'value', (snap) => {
    const roomMeta = snap.val();
    if (!roomMeta) {
      localResetRoomState(true);
      return;
    }
    state.roomMeta = roomMeta;
    state.isHost = !!(roomMeta.hostUid === state.user?.uid);
    renderRoomRole();

    $('roomStateText').textContent = `الغرفة: ${roomMeta.roomName || roomId} • المضيف: ${roomMeta.hostName || '—'}`;

    if (roomMeta.currentVideo && (!state.currentItem || !sameVideo(state.currentItem, roomMeta.currentVideo))) {
      if (!state.isHost) {
        setCurrentItem(roomMeta.currentVideo, { remote: true, autoplay: false });
      }
    }
  }, 'room');

  bindDb(`roomMembers/${roomId}`, 'value', (snap) => {
    state.roomMembers = snap.val() || {};
    renderMembers();
  }, 'room');

  bindDb(`roomMessages/${roomId}`, 'value', (snap) => {
    state.roomMessages = snap.val() || {};
    renderMessages();
  }, 'room');

  bindDb(`roomSync/${roomId}`, 'value', (snap) => {
    const sync = snap.val();
    if (!sync) return;
    if (state.isHost) return;
    if (Number(sync.seq || 0) <= state.lastSyncSeq) return;
    state.lastSyncSeq = Number(sync.seq || 0);
    applyRemoteSync(sync);
  }, 'room');

  const syncSnap = await db.ref(`roomSync/${roomId}`).once('value');
  if (syncSnap.exists() && !state.isHost) {
    const sync = syncSnap.val();
    state.lastSyncSeq = Number(sync.seq || 0);
    applyRemoteSync(sync);
  }

  if (meta.currentVideo && (!state.currentItem || !sameVideo(state.currentItem, meta.currentVideo))) {
    setCurrentItem(meta.currentVideo, { remote: true, autoplay: false });
  }

  renderRoomRole();
  if (state.isHost) startHostHeartbeat();
  setUrlParams({ room: roomId, v: state.currentItem?.videoId || meta.currentVideo?.videoId || null });
  showView('watchView');

  if (!skipToast) toast('تم الانضمام إلى الغرفة');
}

async function leaveRoom(showToast = true) {
  if (!state.roomId) return;
  const roomId = state.roomId;
  const wasHost = state.isHost;

  try {
    if (wasHost) {
      await db.ref(`roomSync/${roomId}`).remove();
      await db.ref(`roomMessages/${roomId}`).remove();
      await db.ref(`roomMembers/${roomId}`).remove();
      await db.ref(`rooms/${roomId}`).remove();
    } else if (state.user) {
      await db.ref(`roomMembers/${roomId}/${state.user.uid}`).remove();
    }
  } catch (err) {}

  localResetRoomState(false);
  if (showToast) {
    toast(wasHost ? 'تم إنهاء الغرفة' : 'تمت مغادرة الغرفة');
  }
}

async function sendChat() {
  if (!state.roomId) {
    toast('انضم إلى غرفة أولًا', 'error');
    return;
  }
  if (!state.user) {
    showAuthScreen();
    toast('سجّل الدخول أولًا', 'warn');
    return;
  }

  const text = $('chatInput').value.trim();
  if (!text) return;

  await db.ref(`roomMessages/${state.roomId}`).push({
    text,
    userName: state.profile.displayName || state.user.email || 'عضو',
    createdAt: firebase.database.ServerValue.TIMESTAMP
  });
  $('chatInput').value = '';
}

async function sendRoomSync(action, customTime = null) {
  if (!state.roomId || !state.isHost || !state.currentItem || !state.playerReady || !state.player) return;

  const t = customTime !== null
    ? Number(customTime)
    : Number(state.player.getCurrentTime ? state.player.getCurrentTime() : 0);

  const payload = {
    seq: Date.now(),
    action,
    videoId: state.currentItem.videoId,
    t,
    at: Date.now(),
    by: state.user.uid
  };

  if (action === 'load') {
    await db.ref(`rooms/${state.roomId}/meta/currentVideo`).set(state.currentItem);
  }

  await db.ref(`roomSync/${state.roomId}`).set(payload);
  $('roomStateText').textContent = `آخر مزامنة: ${new Date().toLocaleTimeString('ar-EG')}`;
}

function applyRemoteSync(sync) {
  if (!state.playerReady || !state.player) {
    state.pendingRemoteSync = sync;
    return;
  }

  const item = findItemByVideoId(sync.videoId) || makeFallbackItem(sync.videoId);
  if (!state.currentItem || state.currentItem.videoId !== sync.videoId) {
    setCurrentItem(item, { remote: true, autoplay: false });
  }

  const now = Date.now();
  let targetTime = Number(sync.t || 0);
  if (sync.action === 'play') {
    targetTime += Math.max(0, (now - Number(sync.at || now)) / 1000);
  }

  const localTime = Number(state.player.getCurrentTime ? state.player.getCurrentTime() : 0);
  const drift = Math.abs(localTime - targetTime);

  state.suppressPlayerEvents = true;

  if (sync.action === 'load') {
    state.player.loadVideoById(sync.videoId, targetTime);
    state.player.pauseVideo();
  } else if (sync.action === 'play') {
    if (drift > 1.3) state.player.seekTo(targetTime, true);
    state.player.playVideo();
  } else if (sync.action === 'pause') {
    if (drift > 1) state.player.seekTo(targetTime, true);
    state.player.pauseVideo();
  } else if (sync.action === 'seek') {
    state.player.seekTo(targetTime, true);
  }

  setTimeout(() => { state.suppressPlayerEvents = false; }, 900);
}

function startHostHeartbeat() {
  if (state.heartbeatTimer) clearInterval(state.heartbeatTimer);
  state.heartbeatTimer = setInterval(() => {
    try {
      if (
        state.roomId &&
        state.isHost &&
        state.playerReady &&
        state.player &&
        state.player.getPlayerState &&
        state.player.getPlayerState() === YT.PlayerState.PLAYING
      ) {
        sendRoomSync('play');
      }
    } catch (e) {}
  }, 4000);
}

function paintHomeLoadingState() {
  $('moviesRow').innerHTML = `<div style="min-width:100%;width:100%">${makeSkeletonCards(4)}</div>`;
  $('seriesRow').innerHTML = `<div style="min-width:100%;width:100%">${makeSkeletonCards(4)}</div>`;
  $('popularRow').innerHTML = `<div style="min-width:100%;width:100%">${makeSkeletonCards(4)}</div>`;
}

async function loadHomeData() {
  if (state.homeLoaded) return;
  paintHomeLoadingState();

  const movies = await youtubeSearch('official movie trailer', 'relevance', 12);
  const series = await youtubeSearch('official series trailer', 'relevance', 12);
  const popular = await youtubeSearch('official trailer', 'viewCount', 12);

  state.sections.movies = movies;
  state.sections.series = series;
  state.sections.popular = popular;
  state.heroSlides = popular.slice(0, 4);
  state.homeLoaded = true;

  renderRow('moviesRow', movies);
  renderRow('seriesRow', series);
  renderRow('popularRow', popular);
  renderHero();

  $('statMovies').textContent = movies.length;
  $('statSeries').textContent = series.length;
  $('statPopular').textContent = popular.length;
}

async function loadYouTubeFeed(query = 'official trailer', order = 'viewCount', firstLoad = false) {
  $('youtubeGrid').innerHTML = makeSkeletonCards(8);
  try {
    state.youtubeFeed = await youtubeSearch(query, order, 18);
    state.youtubeLoaded = true;
    renderYouTubeGrid();
    if (!firstLoad) toast('تم تحديث فيديوهات يوتيوب');
  } catch (err) {
    $('youtubeGrid').innerHTML = `<div class="panel glass muted">فشل جلب فيديوهات يوتيوب: ${escapeHtml(err.message || String(err))}</div>`;
    toast('فشل جلب فيديوهات يوتيوب', 'error');
  }
}

function bindRoomsCounter() {
  bindDb('rooms', 'value', (snap) => {
    if (typeof snap.numChildren === 'function') {
      $('statRooms').textContent = snap.numChildren();
    } else {
      $('statRooms').textContent = Object.keys(snap.val() || {}).length;
    }
  }, 'global');
}

async function ensureProfile(user) {
  const snap = await db.ref(`profiles/${user.uid}`).once('value');
  const existing = snap.val() || {};
  await db.ref(`profiles/${user.uid}`).update({
    displayName: existing.displayName || user.email.split('@')[0],
    email: user.email || '',
    roomsCreated: existing.roomsCreated || 0,
    updatedAt: firebase.database.ServerValue.TIMESTAMP
  });
}

function bindUserData(uid) {
  clearListenerBucket('user');

  bindDb(`profiles/${uid}`, 'value', (snap) => {
    state.profile = snap.val() || {};
    renderHeaderUser();
    renderProfile();
  }, 'user');

  bindDb(`favorites/${uid}`, 'value', (snap) => {
    state.favorites = snap.val() || {};
    renderProfile();
  }, 'user');

  bindDb(`watchLater/${uid}`, 'value', (snap) => {
    state.watchLater = snap.val() || {};
    renderProfile();
  }, 'user');
}

async function logoutUser() {
  if (state.roomId) await leaveRoom(false);
  await auth.signOut();
  toast('تم تسجيل الخروج');
}

async function submitAuth() {
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value.trim();
  const name = $('authName').value.trim();

  if (!email || !password) {
    toast('أدخل البريد الإلكتروني وكلمة المرور', 'error');
    return;
  }

  if (state.authMode === 'register') {
    const cred = await auth.createUserWithEmailAndPassword(email, password);
    await db.ref(`profiles/${cred.user.uid}`).update({
      displayName: name || email.split('@')[0],
      email,
      roomsCreated: 0,
      updatedAt: firebase.database.ServerValue.TIMESTAMP
    });
    toast('تم إنشاء الحساب');
  } else {
    await auth.signInWithEmailAndPassword(email, password);
    toast('تم تسجيل الدخول');
  }
}

async function applyPendingRoute() {
  if (state.routeApplied || !state.user) return;
  const { room, video } = state.pendingRoute;

  if (video) {
    const item = findItemByVideoId(video) || makeFallbackItem(video);
    setCurrentItem(item, { remote: true, autoplay: false });
  }

  if (room) {
    await joinRoom(room, true);
  }

  state.routeApplied = true;
}

async function syncAuthState(user) {
  state.user = user;
  if (user) {
    await ensureProfile(user);
    bindUserData(user.uid);
    showAppShell();
    renderHeaderUser();
    if (!state.homeLoaded) await loadHomeData();
    renderProfile();
    await applyPendingRoute();
  } else {
    clearListenerBucket('user');
    localResetRoomState(false);
    state.profile = {};
    state.favorites = {};
    state.watchLater = {};
    state.routeApplied = false;
    renderHeaderUser();
    renderProfile();
    showAuthScreen();
  }
}

async function initFirebase() {
  app = firebase.initializeApp(CONFIG.firebaseConfig);
  auth = firebase.auth();
  db = firebase.database();

  try {
    await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
  } catch (err) {}

  await new Promise((resolve, reject) => {
    let first = true;
    auth.onAuthStateChanged(async (user) => {
      try {
        await syncAuthState(user);
        state.authReady = true;
        if (first) {
          first = false;
          resolve();
        }
      } catch (err) {
        if (first) reject(err);
        else showFatal(err);
      }
    }, reject);
  });
}

function bindUI() {
  $('yearNow').textContent = new Date().getFullYear();
  $('fatalReloadBtn').onclick = () => location.reload();

  $('loginModeBtn').onclick = () => {
    state.authMode = 'login';
    renderAuthMode();
  };
  $('registerModeBtn').onclick = () => {
    state.authMode = 'register';
    renderAuthMode();
  };

  $('authSubmitBtn').onclick = () => submitAuth().catch((err) => toast(err.message || String(err), 'error'));
  $('authPassword').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitAuth().catch((err) => toast(err.message || String(err), 'error'));
  });

  $$('.nav-btn').forEach((btn) => {
    btn.onclick = () => navigateTo(btn.dataset.view).catch((err) => toast(err.message || String(err), 'error'));
  });
  $$('.bottom-item[data-view]').forEach((btn) => {
    btn.onclick = () => navigateTo(btn.dataset.view).catch((err) => toast(err.message || String(err), 'error'));
  });

  $('youtubeSearchBtn').onclick = () => {
    const q = $('youtubeSearchInput').value.trim();
    if (!q) {
      toast('اكتب عبارة بحث أولًا', 'error');
      return;
    }
    loadYouTubeFeed(q, $('youtubeOrderSelect').value).catch((err) => toast(err.message || String(err), 'error'));
  };
  $('youtubeSearchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('youtubeSearchBtn').click();
  });

  $$('[data-youtube-query]').forEach((btn) => {
    btn.onclick = () => {
      $('youtubeSearchInput').value = btn.dataset.youtubeQuery;
      loadYouTubeFeed(btn.dataset.youtubeQuery, $('youtubeOrderSelect').value).catch((err) => toast(err.message || String(err), 'error'));
    };
  });

  document.body.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('[data-action]');
    const heroAction = e.target.closest('[data-hero-action]');
    const heroDot = e.target.closest('[data-hero-dot]');
    const scrollBtn = e.target.closest('[data-scroll-target]');

    if (actionBtn) {
      const action = actionBtn.dataset.action;
      const videoId = actionBtn.dataset.video;
      const item = findItemByVideoId(videoId);
      if (!item) return;

      if (action === 'play') await handleWatchItem(item);
      if (action === 'details') renderDetails(item);
      if (action === 'favorite') await toggleFavorite(item);
      if (action === 'later') await toggleWatchLater(item);
      if (action === 'room-now') await createOrUseRoomForItem(item);
    }

    if (heroAction) {
      const item = findItemByVideoId(heroAction.dataset.video);
      if (!item) return;
      if (heroAction.dataset.heroAction === 'play') await handleWatchItem(item);
      if (heroAction.dataset.heroAction === 'details') renderDetails(item);
    }

    if (heroDot) {
      setHeroIndex(Number(heroDot.dataset.heroDot));
    }

    if (scrollBtn) {
      const row = $(scrollBtn.dataset.scrollTarget);
      const dir = Number(scrollBtn.dataset.scrollDir || 1);
      row.scrollBy({ left: dir * 260, behavior: 'smooth' });
    }
  });

  $('copyWatchLinkBtn').onclick = async () => {
    if (!state.currentItem) {
      toast('لا يوجد فيديو محدد', 'error');
      return;
    }
    const url = `${location.origin}${location.pathname}?v=${encodeURIComponent(state.currentItem.videoId)}${state.roomId ? `&room=${encodeURIComponent(state.roomId)}` : ''}`;
    await safeCopy(url, 'تم نسخ رابط المشاهدة');
  };

  $('sendToRoomBtn').onclick = async () => {
    if (!state.currentItem) {
      toast('اختر فيديو أولًا', 'error');
      return;
    }
    if (!state.roomId) {
      toast('أنشئ غرفة أو انضم إلى غرفة أولًا', 'error');
      return;
    }
    if (!state.isHost) {
      toast('المضيف فقط يستطيع إرسال الفيديو إلى الغرفة', 'warn');
      return;
    }
    await sendRoomSync('load', 0);
    toast('تم إرسال الفيديو إلى الغرفة');
  };

  $('playBtn').onclick = async () => {
    if (!state.currentItem || !state.playerReady || !state.player) return;
    if (state.roomId && !state.isHost) {
      toast('المضيف فقط يستطيع التحكم أثناء الغرفة', 'warn');
      return;
    }
    state.player.playVideo();
    if (state.roomId && state.isHost) await sendRoomSync('play');
  };

  $('pauseBtn').onclick = async () => {
    if (!state.currentItem || !state.playerReady || !state.player) return;
    if (state.roomId && !state.isHost) {
      toast('المضيف فقط يستطيع التحكم أثناء الغرفة', 'warn');
      return;
    }
    state.player.pauseVideo();
    if (state.roomId && state.isHost) await sendRoomSync('pause');
  };

  $('rewindBtn').onclick = async () => {
    if (!state.currentItem || !state.playerReady || !state.player) return;
    if (state.roomId && !state.isHost) {
      toast('المضيف فقط يستطيع التحكم أثناء الغرفة', 'warn');
      return;
    }
    const t = Math.max(0, Number(state.player.getCurrentTime() || 0) - 10);
    state.player.seekTo(t, true);
    if (state.roomId && state.isHost) await sendRoomSync('seek', t);
  };

  $('forwardBtn').onclick = async () => {
    if (!state.currentItem || !state.playerReady || !state.player) return;
    if (state.roomId && !state.isHost) {
      toast('المضيف فقط يستطيع التحكم أثناء الغرفة', 'warn');
      return;
    }
    const t = Number(state.player.getCurrentTime() || 0) + 10;
    state.player.seekTo(t, true);
    if (state.roomId && state.isHost) await sendRoomSync('seek', t);
  };

  $('syncBtn').onclick = async () => {
    if (!state.roomId) {
      toast('لا توجد غرفة نشطة', 'error');
      return;
    }
    if (!state.isHost) {
      toast('المضيف فقط يستطيع المزامنة', 'warn');
      return;
    }
    if (!state.playerReady || !state.player) return;
    const playing = state.player.getPlayerState() === YT.PlayerState.PLAYING;
    await sendRoomSync(playing ? 'play' : 'pause');
    toast('تمت المزامنة');
  };

  $('createRoomBtn').onclick = async () => {
    if (!state.user) {
      showAuthScreen();
      toast('سجّل الدخول أولًا', 'warn');
      return;
    }
    if (!state.currentItem) {
      const roomId = ($('roomCodeInput').value.trim() || randomRoomCode()).toUpperCase();
      const roomName = $('roomNameInput').value.trim() || 'غرفة مشاهدة';
      const hostName = state.profile.displayName || state.user.email || 'Host';
      await db.ref(`rooms/${roomId}/meta`).set({
        roomId,
        roomName,
        hostUid: state.user.uid,
        hostName,
        currentVideo: null,
        createdAt: firebase.database.ServerValue.TIMESTAMP
      });
      await db.ref(`profiles/${state.user.uid}/roomsCreated`).transaction((value) => (value || 0) + 1);
      await joinRoom(roomId);
      return;
    }
    await createOrUseRoomForItem(state.currentItem);
  };

  $('joinRoomBtn').onclick = () => joinRoom().catch((err) => toast(err.message || String(err), 'error'));
  $('leaveRoomBtn').onclick = () => leaveRoom().catch((err) => toast(err.message || String(err), 'error'));
  $('sendChatBtn').onclick = () => sendChat().catch((err) => toast(err.message || String(err), 'error'));
  $('chatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat().catch((err) => toast(err.message || String(err), 'error'));
  });

  $('copyRoomCodeBtn').onclick = async () => {
    if (!state.roomId) return toast('لا توجد غرفة نشطة', 'error');
    await safeCopy(state.roomId, 'تم نسخ كود الغرفة');
  };
  $('copyRoomLinkBtn').onclick = async () => {
    if (!state.roomId) return toast('لا توجد غرفة نشطة', 'error');
    const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(state.roomId)}${state.currentItem?.videoId ? `&v=${encodeURIComponent(state.currentItem.videoId)}` : ''}`;
    await safeCopy(url, 'تم نسخ رابط الغرفة');
  };

  $('saveProfileBtn').onclick = async () => {
    if (!state.user) return;
    const displayName = $('profileDisplayNameInput').value.trim();
    if (!displayName) return toast('أدخل الاسم الظاهر', 'error');
    await db.ref(`profiles/${state.user.uid}`).update({
      displayName,
      updatedAt: firebase.database.ServerValue.TIMESTAMP
    });
    toast('تم حفظ التعديلات');
  };

  $('logoutBtnProfile').onclick = logoutUser;
}

async function bootApp() {
  try {
    parseInitialRoute();
    bindUI();
    renderAuthMode();
    renderRoomRole();
    renderMembers();
    renderMessages();

    const minimumSplash = sleep(2000);

    setSplash(12, 'تهيئة الواجهة...');
    await sleep(100);
    setSplash(28, 'تهيئة Firebase...');
    await initFirebase();
    setSplash(58, 'تهيئة عداد الغرف...');
    bindRoomsCounter();
    setSplash(74, 'تحميل التطبيق...');
    await sleep(120);
    setSplash(100, 'تم التحميل');
    await minimumSplash;
    hideSplash();

    if (state.user) showAppShell();
    else showAuthScreen();
  } catch (err) {
    showFatal(err);
  }
}

window.addEventListener('error', (e) => showFatal(e.error || e.message || 'Unknown Error'));
window.addEventListener('unhandledrejection', (e) => showFatal(e.reason || 'Unhandled Promise Rejection'));

document.addEventListener('DOMContentLoaded', bootApp);
