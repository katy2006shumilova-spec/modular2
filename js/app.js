/**
 * ============================================================================
 * ЛОГИКА ПРИЛОЖЕНИЯ (js/app.js)
 * ============================================================================
 * Чистый Vanilla JS без внешних зависимостей.
 * Отвечает за:
 * 1. Входную модалку 18+ с сохранением в localStorage
 * 2. Заполнение Hero-шапки и fallback фонового изображения
 * 3. Переключение 5 вкладок с URL hash и автопаузой подкаста
 * 4. Вкладку «Запись спектакля» (Google Drive iframe + справка)
 * 5. Вкладку «Подкаст» (универсальный плеер mp4/mp3, карусель, шаринг, расшифровка)
 * 6. Вкладку «Интерактив» (пошаговый квиз)
 * 7. Вкладку «Доп. материалы» (фильтрация + карточки)
 * 8. Вкладку «Библиография» (категории источников)
 */

(function () {
  'use strict';

  const DATA = window.SITE_DATA || {};
  const AGE_STORAGE_KEY = 'theater_course_age_confirmed_v1';
  const VALID_TABS = ['performance', 'podcast', 'interactive', 'materials', 'bibliography'];

  // Состояние приложения
  const state = {
    activeTab: 'performance',
    podcastIndex: 0,
    podcastIsPlaying: false,
    podcastMediaLoaded: false,
    podcastMediaBroken: false,
    quizIndex: 0,
    quizScore: 0,
    quizAnswered: false,
    materialFilter: 'Все'
  };

  let toastTimer = null;

  /* ==========================================================================
     ВСПОМОГАТЕЛЬНЫЕ УТИЛИТЫ
     ========================================================================== */

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      // Игнорируем в приватном режиме или при запрете storage
    }
  }

  function storageRemove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (_) {
      // Игнорируем
    }
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTranscriptParagraph(text) {
    const safe = escapeHtml(text);
    return safe.replace(
      /^(Стася:|Алина:|Екатерина:?)/,
      '<strong><em>$1</em></strong>'
    );
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const paddedSecs = secs < 10 ? '0' + secs : String(secs);
    if (hrs > 0) {
      const paddedMins = mins < 10 ? '0' + mins : String(mins);
      return `${hrs}:${paddedMins}:${paddedSecs}`;
    }
    return `${mins}:${paddedSecs}`;
  }

  function parseTimecodeToSeconds(tc) {
    if (!tc || typeof tc !== 'string') return 0;
    const parts = tc.split(':').map(Number);
    if (parts.some(Number.isNaN)) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 2600);
  }

  /**
   * Загружает картинку в элемент <img> с автоматическим откатом на fallbackUrl,
   * если локальный файл ещё не добавлен в репозиторий.
   */
  function setImageWithFallback(imgEl, primaryUrl, fallbackUrl) {
    if (!imgEl) return;
    imgEl.onerror = null;

    if (!primaryUrl && !fallbackUrl) {
      imgEl.removeAttribute('src');
      imgEl.style.opacity = '0';
      return;
    }

    imgEl.style.opacity = '';
    const primary = primaryUrl || fallbackUrl;

    imgEl.onerror = function () {
      if (fallbackUrl && imgEl.getAttribute('data-used-fallback') !== 'true' && primary !== fallbackUrl) {
        imgEl.setAttribute('data-used-fallback', 'true');
        imgEl.src = fallbackUrl;
      } else {
        // Оба источника недоступны — прячем битую иконку, оставляя красивый фон
        imgEl.onerror = null;
        imgEl.style.opacity = '0';
      }
    };

    imgEl.removeAttribute('data-used-fallback');
    imgEl.src = primary;
  }

  /* ==========================================================================
     А. ВХОДНАЯ ПЛАШКА 18+
     ========================================================================== */

  function initAgeGate() {
    const cfg = DATA.ageGate || {};
    const modal = document.getElementById('age-gate');
    const stepMain = document.getElementById('age-gate-step-main');
    const stepDenied = document.getElementById('age-gate-step-denied');
    const resetBtn = document.getElementById('reset-age-gate-btn');

    if (!modal) return;

    // Заполняем тексты из data.js
    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined) el.textContent = val;
    };

    setText('age-gate-badge', cfg.badge || '18+');
    setText('age-gate-title', cfg.title || 'Подтвердите возраст');
    setText('age-gate-text', cfg.text || 'Материалы проекта предназначены для аудитории 18+.');
    setText('age-btn-yes', cfg.yesButton || 'Да, мне есть 18');
    setText('age-btn-no', cfg.noButton || 'Нет');
    setText('age-denied-title', cfg.deniedTitle || 'Возвращайтесь позже');
    setText('age-denied-text', cfg.deniedText || 'Контент доступен только совершеннолетним.');
    setText('age-btn-reconsider', cfg.reconsiderButton || 'Ладно, мне есть 18');

    function openGate() {
      stepMain.hidden = false;
      stepDenied.hidden = true;
      modal.classList.remove('is-closing');
      modal.hidden = false;
      document.body.classList.add('is-locked');
    }

    function acceptAndClose() {
      storageSet(AGE_STORAGE_KEY, 'true');
      modal.classList.add('is-closing');
      document.body.classList.remove('is-locked');
      setTimeout(() => {
        modal.hidden = true;
        modal.classList.remove('is-closing');
      }, 340);
    }

    document.getElementById('age-btn-yes')?.addEventListener('click', acceptAndClose);
    document.getElementById('age-btn-reconsider')?.addEventListener('click', acceptAndClose);

    document.getElementById('age-btn-no')?.addEventListener('click', () => {
      stepMain.hidden = true;
      stepDenied.hidden = false;
    });

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        storageRemove(AGE_STORAGE_KEY);
        openGate();
      });
    }

    const isConfirmed = storageGet(AGE_STORAGE_KEY) === 'true';
    if (cfg.enabled !== false && !isConfirmed) {
      openGate();
    }
  }

  /* ==========================================================================
     Б. ПОСТОЯННАЯ ШАПКА КУРСА (HERO) И ФУТЕР
     ========================================================================== */

  function renderHeroAndMeta() {
    if (DATA.pageTitle) {
      document.title = DATA.pageTitle;
    }

    const hero = DATA.hero || {};
    const imgEl = document.getElementById('hero-bg-img');
    if (imgEl) {
      imgEl.alt = hero.imageAlt || '';
      setImageWithFallback(imgEl, hero.localImage, hero.fallbackImage);
    }

    const categoryEl = document.getElementById('hero-category');
    const titleEl = document.getElementById('hero-title');
    const countEl = document.getElementById('hero-count');
    const annotationEl = document.getElementById('hero-annotation');
    const authorsBlock = document.getElementById('hero-authors-block');
    const authorsLabel = document.getElementById('hero-authors-label');
    const authorsList = document.getElementById('hero-authors-list');

    if (categoryEl) {
      categoryEl.textContent = hero.category || 'Курс';
      categoryEl.hidden = !hero.category;
    }
    if (titleEl) {
      titleEl.textContent = hero.title || 'Название проекта';
    }
    if (countEl) {
      countEl.textContent = hero.materialsCount || '';
      countEl.hidden = !hero.materialsCount;
    }
    if (annotationEl) {
      annotationEl.textContent = hero.annotation || '';
      annotationEl.hidden = !hero.annotation;
    }
    if (authorsBlock) {
      if (hero.authors) {
        if (authorsLabel) authorsLabel.textContent = hero.authorsLabel || 'Авторы';
        if (authorsList) authorsList.textContent = hero.authors;
        authorsBlock.hidden = false;
      } else {
        authorsBlock.hidden = true;
      }
    }

    const footerText = document.getElementById('footer-text');
    if (footerText) {
      footerText.textContent = (DATA.footer && DATA.footer.text) || '';
    }
  }

  /* ==========================================================================
     НАВИГАЦИЯ ПО ВКЛАДКАМ + URL HASH
     ========================================================================== */

  function parseHash() {
    const raw = (window.location.hash || '').replace(/^#/, '').trim();
    if (!raw) return { tab: 'performance', episodeIndex: null };

    // Поддержка прямых ссылок на выпуск подкаста вида #podcast-2
    const podcastMatch = raw.match(/^podcast-(\d+)$/);
    if (podcastMatch) {
      const idx = Math.max(0, parseInt(podcastMatch[1], 10) - 1);
      return { tab: 'podcast', episodeIndex: idx };
    }

    if (VALID_TABS.includes(raw)) {
      return { tab: raw, episodeIndex: null };
    }

    return { tab: 'performance', episodeIndex: null };
  }

  function switchTab(tabName, options = {}) {
    if (!VALID_TABS.includes(tabName)) tabName = 'performance';
    const { updateHash = true } = options;

    // При уходе со вкладки «Подкаст» ставим воспроизведение на паузу
    if (state.activeTab === 'podcast' && tabName !== 'podcast') {
      pausePodcast();
    }

    state.activeTab = tabName;

    // Обновляем кнопки вкладок
    document.querySelectorAll('.tab-pill[data-tab]').forEach((btn) => {
      const isCurrent = btn.getAttribute('data-tab') === tabName;
      btn.classList.toggle('is-active', isCurrent);
      btn.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
    });

    // Показываем только активную панель
    VALID_TABS.forEach((name) => {
      const panel = document.getElementById(`panel-${name}`);
      if (!panel) return;
      const isCurrent = name === tabName;
      panel.hidden = !isCurrent;
      panel.classList.toggle('is-active', isCurrent);
    });

    if (updateHash) {
      const targetHash = `#${tabName}`;
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(null, '', targetHash);
        } catch (_) {
          window.location.hash = targetHash;
        }
      }
    }
  }

  function initTabs() {
    const tabsList = document.getElementById('tabs-list');
    if (tabsList) {
      tabsList.addEventListener('click', (event) => {
        const btn = event.target.closest('.tab-pill[data-tab]');
        if (!btn) return;
        const target = btn.getAttribute('data-tab');
        switchTab(target, { updateHash: true });
      });
    }

    window.addEventListener('hashchange', () => {
      const parsed = parseHash();
      if (parsed.tab === 'podcast' && parsed.episodeIndex !== null) {
        loadPodcastEpisode(parsed.episodeIndex, { syncHash: false });
      }
      switchTab(parsed.tab, { updateHash: false });
    });

    // Начальное состояние по URL hash (по умолчанию — performance)
    const initial = parseHash();
    if (initial.tab === 'podcast' && initial.episodeIndex !== null) {
      state.podcastIndex = initial.episodeIndex;
    }
    switchTab(initial.tab, { updateHash: false });
  }

  /* ==========================================================================
     1. ВКЛАДКА «ЗАПИСЬ СПЕКТАКЛЯ»
     ========================================================================== */

  function renderPerformanceTab() {
    const perf = DATA.performance || {};
    const playerWrap = document.getElementById('performance-player-wrap');
    const infoWrap = document.getElementById('performance-info');

    if (playerWrap) {
      if (perf.embedUrl) {
        playerWrap.innerHTML = `
          <iframe
            src="${escapeHtml(perf.embedUrl)}"
            title="${escapeHtml(perf.iframeTitle || 'Запись спектакля')}"
            allow="autoplay; fullscreen"
            allowfullscreen
          ></iframe>
        `;
      } else {
        playerWrap.innerHTML = `
          <div class="video-frame__fallback">
            <p>Ссылка на видеозапись ещё не добавлена в <code>js/data.js</code>.</p>
          </div>
        `;
      }
    }

    if (infoWrap) {
      const parts = [];
      if (perf.sectionKicker) {
        parts.push(`<span class="section-kicker">${escapeHtml(perf.sectionKicker)}</span>`);
      }
      if (perf.heading) {
        parts.push(`<h2 class="performance-info__title">${escapeHtml(perf.heading)}</h2>`);
      }
      if (Array.isArray(perf.paragraphs)) {
        perf.paragraphs.forEach((p) => {
          if (p) parts.push(`<p class="performance-info__text">${escapeHtml(p)}</p>`);
        });
      }
      if (Array.isArray(perf.credits) && perf.credits.length > 0) {
        const creditsHtml = perf.credits
          .filter((c) => c && (c.label || c.value))
          .map(
            (c) => `
              <div>
                <span class="performance-credit__label">${escapeHtml(c.label)}</span>
                <span class="performance-credit__value">${escapeHtml(c.value)}</span>
              </div>
            `
          )
          .join('');
        if (creditsHtml) {
          parts.push(`<div class="performance-credits">${creditsHtml}</div>`);
        }
      }
      if (perf.note) {
        parts.push(`<div class="performance-note">${escapeHtml(perf.note)}</div>`);
      }

      infoWrap.innerHTML = parts.length
        ? parts.join('')
        : '<div class="empty-state">Справка о постановке пока не заполнена.</div>';
    }
  }

  /* ==========================================================================
     2. ВКЛАДКА «ПОДКАСТ» (УНИВЕРСАЛЬНЫЙ ПЛЕЕР MP4 / MP3 + РАСШИФРОВКА)
     ========================================================================== */

  function getEpisodes() {
    return (DATA.podcast && Array.isArray(DATA.podcast.episodes)) ? DATA.podcast.episodes : [];
  }

  function getActiveMediaElement() {
    const episodes = getEpisodes();
    const ep = episodes[state.podcastIndex];
    if (!ep) return null;
    return ep.type === 'video'
      ? document.getElementById('podcast-video')
      : document.getElementById('podcast-audio');
  }

  function updatePlayButtonUI(playing) {
    const playerBox = document.getElementById('podcast-player');
    const playBtn = document.getElementById('podcast-play-btn');
    if (!playerBox || !playBtn) return;

    const iconPlay = playBtn.querySelector('.icon-play');
    const iconPause = playBtn.querySelector('.icon-pause');

    state.podcastIsPlaying = playing;
    playerBox.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизвести');
    if (iconPlay) iconPlay.hidden = playing;
    if (iconPause) iconPause.hidden = !playing;
  }

  function updateSeekUI(currentSec, totalSec) {
    const currentEl = document.getElementById('podcast-time-current');
    const totalEl = document.getElementById('podcast-time-total');
    const seekEl = document.getElementById('podcast-seek');

    if (currentEl) currentEl.textContent = formatTime(currentSec);

    if (Number.isFinite(totalSec) && totalSec > 0) {
      if (totalEl) totalEl.textContent = formatTime(totalSec);
      const pct = Math.min(100, Math.max(0, (currentSec / totalSec) * 100));
      if (seekEl) {
        seekEl.value = String(pct);
        seekEl.style.setProperty('--progress', `${pct}%`);
      }
    } else if (seekEl) {
      seekEl.value = '0';
      seekEl.style.setProperty('--progress', '0%');
    }
  }

  function showPodcastNotice(text) {
    const notice = document.getElementById('podcast-notice');
    if (!notice) return;
    if (!text) {
      notice.hidden = true;
      notice.textContent = '';
    } else {
      notice.textContent = text;
      notice.hidden = false;
    }
  }

  function pausePodcast() {
    const videoEl = document.getElementById('podcast-video');
    const audioEl = document.getElementById('podcast-audio');
    if (videoEl && !videoEl.paused) videoEl.pause();
    if (audioEl && !audioEl.paused) audioEl.pause();
    updatePlayButtonUI(false);
  }

  function ensureEpisodeMediaAttached(ep) {
    const videoEl = document.getElementById('podcast-video');
    const audioEl = document.getElementById('podcast-audio');
    if (!ep || !ep.mediaSrc) {
      state.podcastMediaBroken = true;
      return null;
    }

    const mediaEl = ep.type === 'video' ? videoEl : audioEl;
    if (!mediaEl) return null;

    if (!state.podcastMediaLoaded) {
      mediaEl.src = ep.mediaSrc;
      if (ep.type === 'video') {
        videoEl.hidden = false;
      }
      state.podcastMediaLoaded = true;
    }
    return mediaEl;
  }

  function togglePodcastPlayback() {
    const episodes = getEpisodes();
    const ep = episodes[state.podcastIndex];
    if (!ep) return;

    if (state.podcastIsPlaying) {
      pausePodcast();
      return;
    }

    if (!ep.mediaSrc) {
      showPodcastNotice('Медиафайл для этого выпуска ещё не указан в js/data.js.');
      return;
    }

    const mediaEl = ensureEpisodeMediaAttached(ep);
    if (!mediaEl) return;

    const playPromise = mediaEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          state.podcastMediaBroken = false;
          showPodcastNotice('');
          updatePlayButtonUI(true);
        })
        .catch(() => {
          state.podcastMediaBroken = true;
          updatePlayButtonUI(false);
          if (ep.type === 'video') {
            const videoEl = document.getElementById('podcast-video');
            if (videoEl) videoEl.hidden = true;
          }
          showPodcastNotice(
            `Файл «${ep.mediaSrc}» пока не добавлен в папку проекта. Поместите его в assets/media/, чтобы включить воспроизведение.`
          );
        });
    }
  }

  function buildShareUrl(index) {
    const base = window.location.href.split('#')[0];
    return `${base}#podcast-${index + 1}`;
  }

  function updateShareLinks(ep, index) {
    const shareUrl = buildShareUrl(index);
    const shareText = `${ep.title || 'Выпуск подкаста'} — ${(DATA.hero && DATA.hero.title) || 'Подкаст'}`;
    const encUrl = encodeURIComponent(shareUrl);
    const encText = encodeURIComponent(shareText);

    const tg = document.getElementById('share-tg');
    const vk = document.getElementById('share-vk');
    const wa = document.getElementById('share-wa');

    if (tg) tg.href = `https://t.me/share/url?url=${encUrl}&text=${encText}`;
    if (vk) vk.href = `https://vk.com/share.php?url=${encUrl}&title=${encText}`;
    if (wa) wa.href = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`;
  }

  function renderTranscript(ep) {
    const headingEl = document.getElementById('transcript-heading');
    const bodyEl = document.getElementById('podcast-transcript');

    if (headingEl) {
      headingEl.textContent = ep.title || 'Текстовая версия';
    }

    if (!bodyEl) return;

    if (!Array.isArray(ep.transcript) || ep.transcript.length === 0) {
      bodyEl.innerHTML = '<div class="empty-state">Расшифровка этого выпуска скоро появится.</div>';
      return;
    }

   bodyEl.innerHTML = ep.transcript
      .map((block) => {
        const tcHtml = block.timecode
          ? `<button type="button" class="transcript-timecode" data-timecode="${escapeHtml(block.timecode)}" title="Перемотать к ${escapeHtml(block.timecode)}">${escapeHtml(block.timecode)}</button>`
          : '';
        const subHtml = block.subheading
          ? `<h4 class="transcript-block__subheading">${escapeHtml(block.subheading)}</h4>`
          : '';
        const headHtml = tcHtml || subHtml
          ? `<div class="transcript-block__head">${tcHtml}${subHtml}</div>`
          : '';

        const paragraphsHtml = Array.isArray(block.paragraphs)
          ? block.paragraphs.map((p) => `<p>${formatTranscriptParagraph(p)}</p>`).join('')
          : '';

        const quoteHtml = block.quote
          ? `<blockquote class="transcript-quote">${escapeHtml(block.quote)}</blockquote>`
          : '';

        return `<div class="transcript-block">${headHtml}${paragraphsHtml}${quoteHtml}</div>`;
      })
      .join('');
  }

  function renderPodcastDots(total, currentIndex) {
    const dotsWrap = document.getElementById('podcast-dots');
    if (!dotsWrap) return;
    if (total <= 1) {
      dotsWrap.innerHTML = '';
      return;
    }

    dotsWrap.innerHTML = Array.from({ length: total }, (_, idx) => {
      const active = idx === currentIndex ? 'is-active' : '';
      return `<button type="button" class="podcast-dot ${active}" data-episode-index="${idx}" aria-label="Выпуск ${idx + 1}" aria-selected="${idx === currentIndex ? 'true' : 'false'}"></button>`;
    }).join('');
  }

  function loadPodcastEpisode(index, options = {}) {
    const episodes = getEpisodes();
    if (episodes.length === 0) {
      const stage = document.querySelector('.podcast-stage');
      if (stage) {
        stage.innerHTML = '<div class="container"><div class="empty-state">Выпуски подкаста ещё не добавлены в js/data.js.</div></div>';
      }
      return;
    }

    const safeIndex = Math.max(0, Math.min(episodes.length - 1, index));
    const ep = episodes[safeIndex];
    state.podcastIndex = safeIndex;
    state.podcastMediaLoaded = false;
    state.podcastMediaBroken = false;

    // Останавливаем и сбрасываем оба плеера (не вешаем src сразу, чтобы не было 404 в консоли до клика Play)
    const videoEl = document.getElementById('podcast-video');
    const audioEl = document.getElementById('podcast-audio');
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
      videoEl.hidden = true;
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.removeAttribute('src');
      audioEl.load();
    }

    updatePlayButtonUI(false);
    showPodcastNotice('');

    // Обложка 16:9 с откатом на fallbackCover или обложку курса
    const coverEl = document.getElementById('podcast-cover');
    const fallbackHero = (DATA.hero && DATA.hero.fallbackImage) || '';
    const primaryCover = ep.type === 'video' ? (ep.poster || ep.cover) : ep.cover;
    setImageWithFallback(coverEl, primaryCover, ep.fallbackCover || fallbackHero);
    if (coverEl) coverEl.alt = ep.title || 'Обложка подкаста';

    // Сбрасываем шкалу времени
    const currentEl = document.getElementById('podcast-time-current');
    const totalEl = document.getElementById('podcast-time-total');
    const seekEl = document.getElementById('podcast-seek');
    if (currentEl) currentEl.textContent = '0:00';
    if (totalEl) totalEl.textContent = ep.durationDisplay || '0:00';
    if (seekEl) {
      seekEl.value = '0';
      seekEl.style.setProperty('--progress', '0%');
    }

    // Мета-блок
    const counterEl = document.getElementById('podcast-counter');
    const speakerEl = document.getElementById('podcast-speaker');
    const durationEl = document.getElementById('podcast-duration-label');
    const titleEl = document.getElementById('podcast-title');
    const descEl = document.getElementById('podcast-desc');

    if (counterEl) counterEl.textContent = `${safeIndex + 1}/${episodes.length}`;
    if (speakerEl) speakerEl.textContent = ep.speaker || '';
    if (durationEl) durationEl.textContent = ep.durationLabel || ep.durationDisplay || '';
    if (titleEl) titleEl.textContent = ep.title || `Выпуск ${safeIndex + 1}`;
    if (descEl) descEl.textContent = ep.description || '';

    // Состояние стрелок навигации
    const prevBtn = document.getElementById('podcast-prev');
    const nextBtn = document.getElementById('podcast-next');
    if (prevBtn) prevBtn.disabled = safeIndex === 0;
    if (nextBtn) nextBtn.disabled = safeIndex === episodes.length - 1;

    renderPodcastDots(episodes.length, safeIndex);
    updateShareLinks(ep, safeIndex);
    renderTranscript(ep);

    if (options.syncHash && state.activeTab === 'podcast') {
      try {
        window.history.replaceState(null, '', `#podcast-${safeIndex + 1}`);
      } catch (_) {
        // Игнорируем
      }
    }
  }

  function bindMediaEvents(mediaEl) {
    if (!mediaEl) return;

    mediaEl.addEventListener('loadedmetadata', () => {
      if (mediaEl !== getActiveMediaElement()) return;
      updateSeekUI(mediaEl.currentTime, mediaEl.duration);
    });

    mediaEl.addEventListener('timeupdate', () => {
      if (mediaEl !== getActiveMediaElement()) return;
      updateSeekUI(mediaEl.currentTime, mediaEl.duration);
    });

    mediaEl.addEventListener('ended', () => {
      if (mediaEl !== getActiveMediaElement()) return;
      updatePlayButtonUI(false);
    });

    mediaEl.addEventListener('error', () => {
      if (!state.podcastMediaLoaded || mediaEl !== getActiveMediaElement()) return;
      const ep = getEpisodes()[state.podcastIndex];
      state.podcastMediaBroken = true;
      updatePlayButtonUI(false);
      if (mediaEl.tagName === 'VIDEO') mediaEl.hidden = true;
      if (ep) {
        showPodcastNotice(
          `Файл «${ep.mediaSrc}» пока не найден. Поместите аудио или видео в папку assets/media/.`
        );
      }
    });
  }

  function initPodcastTab() {
    const videoEl = document.getElementById('podcast-video');
    const audioEl = document.getElementById('podcast-audio');
    bindMediaEvents(videoEl);
    bindMediaEvents(audioEl);

    document.getElementById('podcast-play-btn')?.addEventListener('click', togglePodcastPlayback);

    document.getElementById('podcast-prev')?.addEventListener('click', () => {
      loadPodcastEpisode(state.podcastIndex - 1, { syncHash: true });
    });

    document.getElementById('podcast-next')?.addEventListener('click', () => {
      loadPodcastEpisode(state.podcastIndex + 1, { syncHash: true });
    });

    document.getElementById('podcast-dots')?.addEventListener('click', (event) => {
      const dot = event.target.closest('.podcast-dot[data-episode-index]');
      if (!dot) return;
      const idx = parseInt(dot.getAttribute('data-episode-index'), 10);
      if (!Number.isNaN(idx)) loadPodcastEpisode(idx, { syncHash: true });
    });

    // Перемотка ползунком
    const seekEl = document.getElementById('podcast-seek');
    if (seekEl) {
      seekEl.addEventListener('input', () => {
        const pct = parseFloat(seekEl.value) || 0;
        seekEl.style.setProperty('--progress', `${pct}%`);
        const mediaEl = getActiveMediaElement();
        if (mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
          mediaEl.currentTime = (pct / 100) * mediaEl.duration;
          const currentEl = document.getElementById('podcast-time-current');
          if (currentEl) currentEl.textContent = formatTime(mediaEl.currentTime);
        }
      });
    }

    // Клик по таймкоду в расшифровке перематывает плеер
    document.getElementById('podcast-transcript')?.addEventListener('click', (event) => {
      const tcBtn = event.target.closest('.transcript-timecode[data-timecode]');
      if (!tcBtn) return;
      const targetSec = parseTimecodeToSeconds(tcBtn.getAttribute('data-timecode'));
      const ep = getEpisodes()[state.podcastIndex];
      if (!ep || !ep.mediaSrc) return;

      const mediaEl = ensureEpisodeMediaAttached(ep);
      if (!mediaEl) return;

      const jump = () => {
        if (Number.isFinite(mediaEl.duration) && targetSec <= mediaEl.duration) {
          mediaEl.currentTime = targetSec;
        }
        mediaEl.play().then(() => {
          updatePlayButtonUI(true);
          showPodcastNotice('');
        }).catch(() => {
          showPodcastNotice(`Файл «${ep.mediaSrc}» пока не загружен в папку assets/media/.`);
        });
      };

      if (mediaEl.readyState >= 1) {
        jump();
      } else {
        mediaEl.addEventListener('loadedmetadata', jump, { once: true });
        mediaEl.load();
      }
    });

    // Копирование ссылки на выпуск
    document.getElementById('share-copy-btn')?.addEventListener('click', () => {
      const url = buildShareUrl(state.podcastIndex);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(url)
          .then(() => showToast('Ссылка скопирована'))
          .catch(() => fallbackCopy(url));
      } else {
        fallbackCopy(url);
      }
    });

    // Навигация стрелками клавиатуры во вкладке «Подкаст»
    document.addEventListener('keydown', (event) => {
      if (state.activeTab !== 'podcast') return;
      if (document.body.classList.contains('is-locked')) return;
      const tag = (event.target && event.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (event.key === 'ArrowLeft' && state.podcastIndex > 0) {
        loadPodcastEpisode(state.podcastIndex - 1, { syncHash: true });
      } else if (event.key === 'ArrowRight' && state.podcastIndex < getEpisodes().length - 1) {
        loadPodcastEpisode(state.podcastIndex + 1, { syncHash: true });
      }
    });

    loadPodcastEpisode(state.podcastIndex, { syncHash: false });
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      showToast('Ссылка скопирована');
    } catch (_) {
      showToast('Не удалось скопировать ссылку');
    }
    document.body.removeChild(area);
  }

  /* ==========================================================================
     3. ВКЛАДКА «ИНТЕРАКТИВ» (КВИЗ)
     ========================================================================== */


    
function initQuizTab() {
  const quiz = DATA.quiz || {};
  const introEl = document.getElementById('quiz-intro');

  if (introEl) {
    introEl.innerHTML = `
      ${quiz.kicker ? `<span class="section-kicker">${escapeHtml(quiz.kicker)}</span>` : ''}
      <h2 class="section-intro__title">${escapeHtml(quiz.title || 'Интерактивный тест')}</h2>
      ${quiz.lead ? `<p class="section-intro__lead">${escapeHtml(quiz.lead)}</p>` : ''}
    `;
  }

  state.quizIndex = 0;
  state.quizRoleCounts = {};

  function renderQuizStep() {
    const container = document.getElementById('quiz-container');
    if (!container) return;

    const questions = Array.isArray(quiz.questions) ? quiz.questions : [];

    if (state.quizIndex >= questions.length) {
      renderQuizResult(container);
      return;
    }

    const q = questions[state.quizIndex];
    const letters = ['А', 'Б', 'В', 'Г', 'Д', 'Е'];
    const progress = Math.round(((state.quizIndex + 1) / questions.length) * 100);

    container.innerHTML = `
      <div class="quiz-progress">
        <div class="quiz-progress__top">
          <span>Вопрос ${state.quizIndex + 1} из ${questions.length}</span>
        </div>
        <div class="quiz-progress__bar">
          <div class="quiz-progress__fill" style="width:${progress}%"></div>
        </div>
      </div>
      <h3 class="quiz-question">${escapeHtml(q.question)}</h3>
      <div class="quiz-options" id="quiz-options">
        ${(q.options || []).map((option, index) => `
          <button type="button" class="quiz-option" data-option-index="${index}">
            <span class="quiz-option__letter">${letters[index] || index + 1}</span>
            <span>${escapeHtml(option)}</span>
          </button>
        `).join('')}
      </div>
      <div id="quiz-feedback-slot"></div>
      <div class="quiz-actions" id="quiz-actions" hidden>
        <button type="button" class="btn btn--primary" id="quiz-next-btn">
          ${state.quizIndex === questions.length - 1 ? 'Узнать результат' : 'Дальше'}
        </button>
      </div>
    `;

    state.quizAnswered = false;

    const optionsWrap = document.getElementById('quiz-options');

    optionsWrap?.addEventListener('click', (event) => {
      if (state.quizAnswered) return;

      const button = event.target.closest('.quiz-option[data-option-index]');
      if (!button) return;

      state.quizAnswered = true;

      const chosen = Number(button.dataset.optionIndex);
      const role = q.optionRoles && q.optionRoles[chosen];

      if (role) {
        state.quizRoleCounts[role] = (state.quizRoleCounts[role] || 0) + 1;
      }

      optionsWrap.querySelectorAll('.quiz-option').forEach((option) => {
        option.disabled = true;
        if (option === button) option.classList.add('is-selected');
      });

      const feedback = document.getElementById('quiz-feedback-slot');
      if (feedback) {
        feedback.innerHTML = `
          <div class="quiz-feedback">
            <p class="quiz-feedback__status">Ваш выбор принят!</p>
            <p class="quiz-feedback__text">${escapeHtml(q.explanation || '')}</p>
          </div>
        `;
      }

      const actions = document.getElementById('quiz-actions');
      if (actions) actions.hidden = false;
    });

    document.getElementById('quiz-next-btn')?.addEventListener('click', () => {
      state.quizIndex += 1;
      renderQuizStep();
    });
  }

  function renderQuizResult(container) {
    const results = Array.isArray(quiz.results) ? quiz.results : [];
    const counts = state.quizRoleCounts || {};

    const highestScore = Math.max(0, ...results.map((result) => counts[result.id] || 0));
    const winners = results.filter((result) => (counts[result.id] || 0) === highestScore);
    const matched = winners.length
      ? winners[Math.floor(Math.random() * winners.length)]
      : null;

    if (!matched) {
      container.innerHTML = '<p>Не удалось определить результат. Проверьте список званий в data.js.</p>';
      return;
    }

    container.innerHTML = `
      <div class="quiz-result">
        <p class="section-kicker">Ваш результат</p>
        <h3 class="quiz-result__title">${escapeHtml(matched.title)}</h3>
        <p class="quiz-result__desc">${escapeHtml(matched.description)}</p>
        <button type="button" class="btn btn--dark" id="quiz-restart-btn">
          Пройти ещё раз
        </button>
      </div>
    `;

    document.getElementById('quiz-restart-btn')?.addEventListener('click', () => {
      state.quizIndex = 0;
      state.quizRoleCounts = {};
      state.quizAnswered = false;
      renderQuizStep();
    });
  }

  renderQuizStep();
}

  /* ==========================================================================
     4. ВКЛАДКА «ДОП. МАТЕРИАЛЫ»
     ========================================================================== */

  function initMaterialsTab() {
    const materials = DATA.materials || {};
    const introEl = document.getElementById('materials-intro');
    const filtersEl = document.getElementById('materials-filters');
    const items = Array.isArray(materials.items) ? materials.items : [];

    if (introEl) {
      introEl.innerHTML = `
        ${materials.kicker ? `<span class="section-kicker">${escapeHtml(materials.kicker)}</span>` : ''}
        <h2 class="section-intro__title">${escapeHtml(materials.title || 'Дополнительные материалы')}</h2>
        ${materials.lead ? `<p class="section-intro__lead">${escapeHtml(materials.lead)}</p>` : ''}
      `;
    }

    // Собираем уникальные теги для фильтрации
    const types = Array.from(new Set(items.map((item) => item.type).filter(Boolean)));
    if (filtersEl && types.length > 1) {
      filtersEl.hidden = false;
      const allTags = ['Все', ...types];
      filtersEl.innerHTML = allTags
        .map(
          (tag) => `
            <button type="button" class="filter-chip ${tag === state.materialFilter ? 'is-active' : ''}" data-filter="${escapeHtml(tag)}">
              ${escapeHtml(tag)}
            </button>
          `
        )
        .join('');

      filtersEl.addEventListener('click', (event) => {
        const chip = event.target.closest('.filter-chip[data-filter]');
        if (!chip) return;
        state.materialFilter = chip.getAttribute('data-filter');
        filtersEl.querySelectorAll('.filter-chip').forEach((c) => {
          c.classList.toggle('is-active', c.getAttribute('data-filter') === state.materialFilter);
        });
        renderMaterialsGrid();
      });
    }

    renderMaterialsGrid();
  }

  function renderMaterialsGrid() {
    const grid = document.getElementById('materials-grid');
    if (!grid) return;

    const items = (DATA.materials && Array.isArray(DATA.materials.items)) ? DATA.materials.items : [];
    const filtered = state.materialFilter === 'Все'
      ? items
      : items.filter((item) => item.type === state.materialFilter);

    if (filtered.length === 0) {
      grid.innerHTML = '<div class="empty-state">Материалы ещё не добавлены в js/data.js.</div>';
      return;
    }

  grid.innerHTML = filtered
      .map(
        (item) => `
          <div class="material-card">
            <div class="material-card__top">
              <span class="material-card__tag">${escapeHtml(item.type || 'Материал')}</span>
              <span class="material-card__source">${escapeHtml(item.source || '')}</span>
            </div>
            <h3 class="material-card__title">${escapeHtml(item.title || 'Без названия')}</h3>
            <p class="material-card__desc">${escapeHtml(item.description || '')}</p>
            ${
              item.type === 'Книга' || !item.url
                ? ''
                : `
                  <a class="material-card__link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
                    Открыть материал
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <line x1="7" y1="17" x2="17" y2="7"></line>
                      <polyline points="7 7 17 7 17 17"></polyline>
                    </svg>
                  </a>
                `
            }
          </div>
        `
      )
      .join('');
  }
  /* ==========================================================================
     5. ВКЛАДКА «БИБЛИОГРАФИЯ»
     ========================================================================== */

  function renderBibliographyTab() {
    const bib = DATA.bibliography || {};
    const introEl = document.getElementById('bibliography-intro');
    const container = document.getElementById('bibliography-container');

    if (introEl) {
      introEl.innerHTML = `
        ${bib.kicker ? `<span class="section-kicker">${escapeHtml(bib.kicker)}</span>` : ''}
        <h2 class="section-intro__title">${escapeHtml(bib.title || 'Библиография')}</h2>
        ${bib.lead ? `<p class="section-intro__lead">${escapeHtml(bib.lead)}</p>` : ''}
      `;
    }

    if (!container) return;

    const categories = Array.isArray(bib.categories) ? bib.categories : [];
    if (categories.length === 0) {
      container.innerHTML = '<div class="empty-state">Список литературы пока не заполнен.</div>';
      return;
    }

    container.innerHTML = categories
      .map((cat) => {
        const itemsHtml = (Array.isArray(cat.items) ? cat.items : [])
          .map(
            (entry) => `
              <li class="bib-item">
                <p class="bib-item__citation">
                  ${entry.author ? `<span class="bib-item__author">${escapeHtml(entry.author)}</span> ` : ''}${escapeHtml(entry.citation || '')}
                </p>
                ${entry.note ? `<p class="bib-item__note">${escapeHtml(entry.note)}</p>` : ''}
                ${entry.url ? `<a class="bib-item__link" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer">Открыть источник ↗</a>` : ''}
              </li>
            `
          )
          .join('');

        return `
          <div class="bib-category">
            <h3 class="bib-category__title">${escapeHtml(cat.title || 'Источники')}</h3>
            <ol class="bib-items">${itemsHtml}</ol>
          </div>
        `;
      })
      .join('');
  }

  /* ==========================================================================
     ЗАПУСК ПРИЛОЖЕНИЯ
     ========================================================================== */

  document.addEventListener('DOMContentLoaded', () => {
    renderHeroAndMeta();
    renderPerformanceTab();
    initPodcastTab();
    initQuizTab();
    initMaterialsTab();
    renderBibliographyTab();
    initTabs();
    initAgeGate();
  });
})();
