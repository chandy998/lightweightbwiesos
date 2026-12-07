(function () {
  'use strict';

  // Match version.json and the asset versions in index.html for each release.
  var currentVersion = '4.0.0';
  var storageKey = 'lightweight-bweis.v4';
  var dayLength = 86400000;
  var refreshInterval = 900000;
  var countdownTypes = ['Off', 'Spring break', 'Birthday', 'Weekend', 'Vacation', 'Custom event'];
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var stage = byId('stage');
  var storageAvailable = true;
  var settings = loadSettings();
  var memories;
  var weather;
  var activePanel = null;
  var panelHistory = [];
  var returnFocus = 'open-settings';
  var expanded = false;
  var countdownDraft = settings.countdown.type;
  var lastDate = '';
  var lastMinute = '';
  var lastShift = -1;
  var welcomeTimer;
  var awaySince = null;
  var lastWelcome = -Infinity;
  var audioContext;
  var chimePlayed = false;
  var firstGesture = true;
  var pendingVersion = null;
  var versionInFlight = false;
  var lastVersionCheck = -Infinity;

  function byId(id) { return document.getElementById(id); }

  function write(id, value) {
    var node = byId(id);
    if (node.textContent !== value) node.textContent = value;
  }

  function read(key) {
    try {
      return JSON.parse(window.localStorage.getItem(key));
    } catch (error) {
      if (!(error instanceof SyntaxError)) storageAvailable = false;
      return null;
    }
  }

  function store(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadSettings() {
    var saved = read(storageKey) || read('lightweight-bweis.v3') || read('lightweight-bweis.v1') || {};
    var countdown = saved.countdown || {};
    var type = typeof countdown.type === 'number' && countdownTypes[countdown.type] ? countdown.type : 0;
    var date = typeof countdown.date === 'string' ? countdown.date : '';
    var label = typeof countdown.label === 'string' ? countdown.label.trim().slice(0, 42) : '';
    if (type !== 3 && !parseDate(date)) type = 0;
    return {
      sound: saved.sound !== false, motion: saved.motion !== false, clock24: saved.clock24 === true,
      background: saved.background === 1 ? 1 : 0, reducedMotion: saved.reducedMotion === true,
      autoTheme: saved.autoTheme !== false, resumeWelcome: saved.resumeWelcome === true,
      layoutShift: saved.layoutShift === true, photoPaused: saved.photoPaused === true,
      photoShuffle: saved.photoShuffle === true, photoManifest: saved.photoManifest === true,
      countdown: { type: type, date: date, label: label }
    };
  }

  function save() {
    storageAvailable = store(storageKey, settings);
    write('storage-status', storageAvailable ? '' : 'Changes are available for this session only.');
    return storageAvailable;
  }

  function fitStage() {
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
  }

  function pad(value) { return value < 10 ? '0' + value : String(value); }

  // Current U.S. Central Time rule. Use UTC arithmetic so device timezone and
  // older Intl implementations do not shift the Platteville clock or dates.
  function centralDate(stamp) {
    var year = new Date(stamp).getUTCFullYear();
    var march = new Date(Date.UTC(year, 2, 1)).getUTCDay();
    var november = new Date(Date.UTC(year, 10, 1)).getUTCDay();
    var start = Date.UTC(year, 2, 8 + (7 - march) % 7, 8);
    var end = Date.UTC(year, 10, 1 + (7 - november) % 7, 7);
    var daylight = stamp >= start && stamp < end;
    return new Date(stamp - (daylight ? 5 : 6) * 3600000);
  }

  function dateKey(date) {
    return date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
  }

  function parseDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    var parts = value.split('-');
    var date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    return dateKey(date) === value ? date : null;
  }

  function centralTime(stamp) {
    var date = centralDate(stamp);
    var hours = date.getUTCHours();
    return (hours % 12 || 12) + ':' + pad(date.getUTCMinutes()) + (hours < 12 ? ' AM' : ' PM');
  }

  function renderCountdown() {
    var event = settings.countdown;
    var widget = byId('countdown-widget');
    var target = parseDate(event.date);
    widget.hidden = !event.type || (event.type !== 3 && !target);
    if (widget.hidden) return;
    var today = parseDate(lastDate || dateKey(centralDate(Date.now())));
    var weekday = today.getUTCDay();
    var remaining = event.type === 3 ? ((weekday === 0 || weekday === 6) ? 0 : 6 - weekday) : Math.round((target - today) / dayLength);
    write('countdown-name', event.label || countdownTypes[event.type]);
    write('countdown-value', remaining < 0 ? 'Date passed' : remaining === 0 ?
      (event.type === 3 ? 'This weekend' : 'Today') : remaining + (remaining === 1 ? ' day' : ' days'));
  }

  function phaseFor(hour) {
    if (hour >= 5 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 18) return 'afternoon';
    if (hour >= 18 && hour < 23) return 'evening';
    return 'night';
  }

  function setValue(id, value, pressed) {
    byId(id).querySelector('.value').textContent = value;
    if (typeof pressed === 'boolean') byId(id).setAttribute('aria-pressed', String(pressed));
  }

  function renderAppearance(phase) {
    var theme = settings.autoTheme ? (phase === 'morning' ? 1 : phase === 'afternoon' ? settings.background : 0) : settings.background;
    stage.className = 'stage' + (theme === 1 ? ' theme-graphite' : '') +
      ' phase-' + (settings.autoTheme ? phase : 'manual') + (settings.motion ? '' : ' no-ambient') +
      (settings.reducedMotion ? ' reduce-motion' : '') + (expanded ? ' expanded' : '');
    setValue('theme-select', theme === 1 ? 'Graphite' : 'Midnight');
  }

  function applyShift() {
    var motionAllowed = !settings.reducedMotion && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var mode = settings.layoutShift && motionAllowed && !activePanel ? Math.floor(Date.now() / 600000) % 4 : -1;
    if (mode === lastShift) return;
    lastShift = mode;
    var offsets = [[-6, -4], [5, -2], [6, 5], [-4, 4]];
    byId('composition').style.transform = mode < 0 ? '' : 'translate(' + offsets[mode][0] + 'px, ' + offsets[mode][1] + 'px)';
  }

  function updateClock() {
    var now = centralDate(Date.now());
    var hour = now.getUTCHours();
    var minutes = pad(now.getUTCMinutes());
    var time = (settings.clock24 ? pad(hour) : hour % 12 || 12) + ':' + minutes;
    var period = settings.clock24 ? '' : (hour < 12 ? 'AM' : 'PM');
    if (time + period !== lastMinute) {
      lastMinute = time + period;
      write('clock', time);
      write('period', period);
      byId('clock').setAttribute('datetime', pad(hour) + ':' + minutes);
      write('salutation', hour < 12 ? 'Good morning,' : hour < 18 ? 'Good afternoon,' : 'Good evening,');
      renderAppearance(phaseFor(hour));
    }
    var today = dateKey(now);
    if (today !== lastDate) {
      lastDate = today;
      write('full-date', days[now.getUTCDay()] + ', ' + months[now.getUTCMonth()] + ' ' + now.getUTCDate() + ', ' + now.getUTCFullYear());
      renderCountdown();
      if (weather) weather.display();
    }
    applyShift();
  }

  function renderPreferences() {
    setValue('sound', settings.sound ? 'On' : 'Off', settings.sound);
    setValue('clock-format', settings.clock24 ? '24-hour' : '12-hour');
    setValue('resume-welcome', settings.resumeWelcome ? 'On' : 'Off', settings.resumeWelcome);
    setValue('auto-theme', settings.autoTheme ? 'On' : 'Off', settings.autoTheme);
    setValue('motion', settings.motion ? 'On' : 'Off', settings.motion);
    setValue('reduced-motion', settings.reducedMotion ? 'On' : 'Off', settings.reducedMotion);
    setValue('layout-shift', settings.layoutShift ? 'On' : 'Off', settings.layoutShift);
    setValue('shuffle', settings.photoShuffle ? 'On' : 'Off', settings.photoShuffle);
    setValue('manifest', settings.photoManifest ? 'On' : 'Off', settings.photoManifest);
    write('storage-status', storageAvailable ? '' : 'Changes are available for this session only.');
    updateClock();
    renderAppearance(phaseFor(centralDate(Date.now()).getUTCHours()));
  }

  function requestJSON(url, complete) {
    var finished = false;
    var timer = window.setTimeout(function () { done(null); }, 10000);
    function done(data) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      complete(data);
    }

    if (typeof window.fetch === 'function') {
      try {
        window.fetch(url).then(function (response) {
          if (!response.ok) return null;
          return response.json();
        }).then(done, function () { done(null); });
        return;
      } catch (error) { /* An incomplete implementation can still use XHR. */ }
    }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.timeout = 9500;
      xhr.onload = function () {
        var parsed = null;
        if (xhr.status === 200) {
          try { parsed = JSON.parse(xhr.responseText); } catch (error) { /* Invalid response. */ }
        }
        done(parsed);
      };
      xhr.onerror = xhr.ontimeout = function () { done(null); };
      xhr.send();
    } catch (error) { done(null); }
  }

  function versionParts(version) {
    return typeof version === 'string' && /^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(version) ? version.split('.').map(Number) : null;
  }

  function newer(version, base) {
    var left = versionParts(version);
    var right = versionParts(base);
    if (!left || !right) return false;
    for (var index = 0; index < 3; index += 1) {
      if (left[index] !== right[index]) return left[index] > right[index];
    }
    return false;
  }

  function installPendingVersion() {
    if (!pendingVersion || activePanel || expanded || document.hidden || (memories && memories.busy())) return;
    var currentQuery = window.location.search.slice(1).split('&').filter(Boolean);
    var marker = currentQuery.filter(function (part) { return part.indexOf('displayVersion=') === 0; })[0];
    if (marker && !newer(pendingVersion, marker.slice('displayVersion='.length))) return;
    currentQuery = currentQuery.filter(function (part) { return part.indexOf('displayVersion=') !== 0; });
    currentQuery.push('displayVersion=' + pendingVersion);
    var base = window.location.href.split(/[?#]/)[0];
    window.location.replace(base + '?' + currentQuery.join('&') + window.location.hash);
  }

  function checkVersion(force) {
    if (versionInFlight || navigator.onLine === false || (!force && Date.now() - lastVersionCheck < refreshInterval)) return;
    versionInFlight = true;
    lastVersionCheck = Date.now();
    requestJSON('version.json?check=' + lastVersionCheck, function (data) {
      versionInFlight = false;
      if (data && newer(data.version, currentVersion) && (!pendingVersion || newer(data.version, pendingVersion))) {
        pendingVersion = data.version;
      }
      installPendingVersion();
    });
  }
  function playNotes() {
    var context = audioContext;
    if (!settings.sound || chimePlayed || !context || context.state === 'suspended' || context.state === 'closed') return;
    var start = context.currentTime;
    [523.25, 659.25, 783.99].forEach(function (frequency, index) {
      var time = start + index * 0.115;
      var oscillator = context.createOscillator();
      var gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(0.065, time + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.42);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(time);
      oscillator.stop(time + 0.44);
    });
    chimePlayed = true;
  }

  function tryChime(userGesture) {
    if (!settings.sound || chimePlayed) return;
    try {
      var Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!audioContext) audioContext = new Audio();
      if (userGesture && audioContext.state === 'suspended' && audioContext.resume) {
        var attemptTime = Date.now();
        var result = audioContext.resume();
        if (result && result.then) {
          result.then(function () {
            if (Date.now() - attemptTime < 1500) {
              try { playNotes(); } catch (error) { /* Audio is optional. */ }
            }
          }, function () {});
        }
      }
      playNotes();
    } catch (error) {
      // Browser policy and device audio support can vary.
    }
  }



  function finishWelcome() {
    window.clearTimeout(welcomeTimer);
    byId('welcome').hidden = true;
  }

  function showWelcome(resume) {
    if (settings.reducedMotion || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    finishWelcome();
    var welcome = byId('welcome');
    welcome.className = resume ? 'welcome resume' : 'welcome';
    welcome.hidden = false;
    lastWelcome = Date.now();
    welcomeTimer = window.setTimeout(finishWelcome, resume ? 1650 : 3200);
  }

  function rememberAway() {
    if (awaySince === null) awaySince = Date.now();
  }

  function refreshOnReturn() {
    if (document.hidden) return;
    updateClock();
    if (awaySince === null) return;
    var awayTime = Date.now() - awaySince;
    awaySince = null;
    weather.refresh(true);
    checkVersion(true);
    if (settings.resumeWelcome && !activePanel && !expanded && awayTime >= 30000 && Date.now() - lastWelcome >= 30000) {
      showWelcome(true);
    }
  }

  function controls(container) {
    return Array.prototype.filter.call(container.querySelectorAll('button, input[type="text"]'), function (item) {
      return !item.disabled && item.getClientRects().length > 0;
    });
  }

  function dashboardControls() {
    return controls(byId('dashboard')).concat(controls(byId('footer')));
  }

  function adjustControls() {
    var buttons = Array.prototype.slice.call(byId('dashboard').querySelectorAll('button')).concat(
      Array.prototype.slice.call(byId('footer').querySelectorAll('button')));
    buttons.forEach(function (button) {
      button.tabIndex = activePanel ? -1 : 0;
    });
    if (!activePanel && document.activeElement && buttons.indexOf(document.activeElement) !== -1 &&
        dashboardControls().indexOf(document.activeElement) === -1) {
      if (expanded) setExpanded(false);
      var visible = dashboardControls();
      if (visible.length) visible[0].focus();
    }
    installPendingVersion();
  }

  function setupCountdown() {
    countdownDraft = settings.countdown.type;
    byId('countdown-label').value = settings.countdown.label;
    byId('countdown-date').value = settings.countdown.date;
    write('countdown-status', '');
    renderCountdownEditor();
  }

  function renderCountdownEditor() {
    setValue('countdown-type', countdownTypes[countdownDraft]);
    byId('countdown-label-field').hidden = countdownDraft === 0;
    byId('countdown-date-field').hidden = countdownDraft === 0 || countdownDraft === 3;
  }

  var panelFocus = {
    settings: 'photos-link', photos: 'import-photos', appearance: 'theme-select', countdown: 'countdown-type'
  };

  function setExpanded(value) {
    expanded = value;
    var button = byId('photo-expand');
    button.setAttribute('aria-label', expanded ? 'Exit expanded slideshow' : 'Expand slideshow');
    button.setAttribute('aria-pressed', String(expanded));
    renderAppearance(phaseFor(centralDate(Date.now()).getUTCHours()));
    if (!expanded) installPendingVersion();
  }

  function enterPanel(name, source) {
    finishWelcome();
    if (expanded) setExpanded(false);
    if (activePanel) {
      panelHistory.push({ name: activePanel, source: source });
      byId(activePanel + '-panel').hidden = true;
    } else returnFocus = source;
    activePanel = name;
    if (name === 'photos') memories.openPicker();
    if (name === 'countdown') setupCountdown();
    byId('dialog-layer').hidden = false;
    byId(name + '-panel').hidden = false;
    byId(panelFocus[name]).focus();
    byId('dashboard').setAttribute('aria-hidden', 'true');
    byId('footer').setAttribute('aria-hidden', 'true');
    adjustControls();
    applyShift();
  }

  function closePanel() {
    if (!activePanel) return;
    byId(activePanel + '-panel').hidden = true;
    var previous = panelHistory.pop();
    activePanel = previous ? previous.name : null;
    if (previous) {
      byId(activePanel + '-panel').hidden = false;
      byId(previous.source).focus();
      return;
    }
    byId('dialog-layer').hidden = true;
    byId('dashboard').removeAttribute('aria-hidden');
    byId('footer').removeAttribute('aria-hidden');
    adjustControls();
    var target = byId(returnFocus);
    if (!target.getClientRects().length) target = byId('open-settings');
    target.focus();
    applyShift();
    installPendingVersion();
  }

  function step(items, active, direction, wrap) {
    var position = items.indexOf(active);
    var next = position < 0 ? 0 : position + direction;
    if (wrap && items.length) next = (next + items.length) % items.length;
    if (items[next]) items[next].focus();
  }

  function navigateDashboard(key, active) {
    var upper = controls(byId('dashboard'));
    var lower = controls(byId('footer'));
    if (key === 'up' && lower.indexOf(active) !== -1 && upper.length) upper[upper.length - 1].focus();
    else if (key === 'down' && upper.indexOf(active) !== -1 && lower.length) lower[lower.length - 1].focus();
    else if (key === 'left' || key === 'right') step(upper.concat(lower), active, key === 'left' ? -1 : 1, false);
    else if (upper.indexOf(active) < 0 && lower.indexOf(active) < 0) step(upper.concat(lower), active, 1, false);
  }

  var namedKeys = {
    ArrowLeft: 'left', Left: 'left', ArrowUp: 'up', Up: 'up',
    ArrowRight: 'right', Right: 'right', ArrowDown: 'down', Down: 'down',
    Enter: 'ok', Accept: 'ok', Select: 'ok', Escape: 'back', Esc: 'back',
    GoBack: 'back', BrowserBack: 'back', Back: 'back'
  };
  var keyCodes = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 27: 'back', 461: 'back', 10009: 'back' };

  function retryChime() {
    if (!firstGesture) return;
    firstGesture = false;
    tryChime(true);
  }

  document.addEventListener('click', retryChime);
  document.addEventListener('keydown', function (event) {
    if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return;
    var active = document.activeElement;
    var code = event.keyCode || event.which;
    if (activePanel && (event.key === 'Tab' || code === 9)) {
      event.preventDefault();
      step(controls(byId(activePanel + '-panel')), active, event.shiftKey ? -1 : 1, true);
      return;
    }
    var key = namedKeys[event.key] || keyCodes[code];
    if (!key) return;
    if (key === 'back') {
      if (!activePanel && !expanded) return;
      event.preventDefault();
      if (!event.repeat) {
        if (activePanel) closePanel();
        else setExpanded(false);
      }
      return;
    }
    var tag = active.tagName;
    if (tag === 'INPUT' && (key === 'ok' || key === 'left' || key === 'right')) return;
    event.preventDefault();
    if (key === 'ok') {
      if (event.repeat) return;
      retryChime();
      if (tag === 'BUTTON') active.click();
      else if (!activePanel && !expanded) byId('open-settings').click();
    } else if (activePanel) {
      if (key === 'up' || key === 'down') step(controls(byId(activePanel + '-panel')), active, key === 'up' ? -1 : 1, false);
      else if (active.id === 'save-caption' || active.id === 'remove-photo') byId(key === 'right' ? 'remove-photo' : 'save-caption').focus();
    } else navigateDashboard(key, active);
  });

  function bindPanel(source, name) {
    byId(source).onclick = function () { enterPanel(name, source); };
  }

  function bindToggle(id, setting) {
    byId(id).onclick = function () {
      settings[setting] = !settings[setting];
      save();
      renderPreferences();
      if (setting === 'sound' && settings.sound) {
        chimePlayed = false;
        tryChime(true);
      }
      if (setting === 'photoManifest') memories.syncManifest();
    };
  }

  bindPanel('open-settings', 'settings');
  bindPanel('photo-add', 'photos');
  bindPanel('photos-link', 'photos');
  bindPanel('appearance-link', 'appearance');
  bindPanel('countdown-link', 'countdown');
  bindPanel('countdown-widget', 'countdown');
  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (button) { button.onclick = closePanel; });

  bindToggle('sound', 'sound');
  bindToggle('clock-format', 'clock24');
  bindToggle('resume-welcome', 'resumeWelcome');
  bindToggle('auto-theme', 'autoTheme');
  bindToggle('motion', 'motion');
  bindToggle('reduced-motion', 'reducedMotion');
  bindToggle('layout-shift', 'layoutShift');
  bindToggle('shuffle', 'photoShuffle');
  bindToggle('manifest', 'photoManifest');

  byId('theme-select').onclick = function () {
    settings.background = stage.className.indexOf('theme-graphite') !== -1 ? 0 : 1;
    settings.autoTheme = false;
    save();
    renderPreferences();
  };
  byId('photo-expand').onclick = function () { setExpanded(!expanded); };
  byId('countdown-type').onclick = function () {
    countdownDraft = (countdownDraft + 1) % countdownTypes.length;
    renderCountdownEditor();
    write('countdown-status', '');
  };
  byId('save-countdown').onclick = function () {
    var date = byId('countdown-date').value.trim();
    if (countdownDraft !== 0 && countdownDraft !== 3 && !parseDate(date)) {
      write('countdown-status', 'Enter a valid date in YYYY-MM-DD format.');
      byId('countdown-date').focus();
      return;
    }
    settings.countdown = {
      type: countdownDraft,
      date: parseDate(date) ? date : '',
      label: byId('countdown-label').value.trim().slice(0, 42)
    };
    write('countdown-status', save() ? 'Countdown saved.' : 'Countdown saved for this session only.');
    renderCountdown();
  };

  fitStage();
  renderPreferences();
  weather = window.createDisplayWeather({
    read: read, store: store, request: requestJSON, timeLabel: centralTime,
    today: function () { return lastDate; }
  });
  memories = window.createDisplayMemories({
    settings: settings, request: requestJSON, save: save, controlsChanged: adjustControls,
    isManaging: function () { return activePanel === 'photos'; }
  });

  window.addEventListener('resize', fitStage);
  window.addEventListener('focus', refreshOnReturn);
  window.addEventListener('pageshow', refreshOnReturn);
  window.addEventListener('pagehide', rememberAway);
  document.addEventListener('freeze', rememberAway);
  document.addEventListener('resume', refreshOnReturn);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) rememberAway();
    else refreshOnReturn();
  });
  window.addEventListener('online', function () { weather.refresh(true); checkVersion(true); });
  window.addEventListener('offline', function () { weather.refresh(true); });

  weather.refresh(true);
  checkVersion(true);
  if (!document.hidden) showWelcome(false);
  else rememberAway();
  window.setTimeout(function () { if (!document.hidden) tryChime(false); }, 920);
  window.setInterval(function () {
    if (document.hidden) return;
    updateClock();
    if (!activePanel) memories.tick();
  }, 1000);
  window.setInterval(function () {
    if (document.hidden) return;
    weather.refresh(false);
    checkVersion(false);
  }, 60000);
}());
