(function () {
  'use strict';

  var storageKey = 'lightweight-bweis.v1';
  var defaults = [
    { label: 'Netflix', icon: 0, url: 'https://www.netflix.com/' },
    { label: 'YouTube', icon: 1, url: 'https://www.youtube.com/' },
    { label: 'Disney+', icon: 2, url: 'https://www.disneyplus.com/' },
    { label: 'Hulu', icon: 3, url: 'https://www.hulu.com/' },
    { label: 'Prime Video', icon: 4, url: 'https://www.primevideo.com/' },
    { label: 'Samsung TV', icon: 5, url: '' }
  ];
  var icons = [
    ['cinema', 'Cinema ribbon'], ['play', 'Play button'], ['starlight', 'Starlight'],
    ['signal', 'Signal bars'], ['stream', 'Stream arrow'], ['tv', 'Television'],
    ['music', 'Music note'], ['orbit', 'Silver orb']
  ];
  var backgrounds = ['Midnight', 'Graphite'];
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var storageAvailable = true;
  var stage = byId('stage');
  var settings = loadSettings();
  var currentView = 'intro';
  var editorSlot = 0;
  var editorIcon = 0;
  var lastTile = 0;
  var audioContext;
  var chimePlayed = false;
  var firstUnlock = true;
  var tiles = byId('tiles');
  var clocks = document.querySelectorAll('[data-clock]');
  var periods = document.querySelectorAll('[data-period]');
  var dates = document.querySelectorAll('[data-date]');

  function byId(id) {
    return document.getElementById(id);
  }

  // Resolve absolute web URLs with the browser's own parser, including on older engines.
  function webUrl(value) {
    if (typeof value !== 'string') return '';
    value = value.trim();
    if (!/^https?:\/\/[^/\s?#]/i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return '';
    var anchor = document.createElement('a');
    anchor.href = value;
    return anchor.hostname && /^(https?:)$/.test(anchor.protocol) ? anchor.href : '';
  }

  function loadSettings() {
    var saved = {};
    try {
      saved = JSON.parse(window.localStorage.getItem(storageKey)) || {};
    } catch (error) {
      if (!(error instanceof SyntaxError)) storageAvailable = false;
    }
    return {
      sound: saved.sound !== false,
      motion: saved.motion !== false,
      clock24: saved.clock24 === true,
      background: saved.background === 1 ? 1 : 0,
      reducedMotion: saved.reducedMotion === true,
      shortcuts: defaults.map(function (fallback, index) {
        var tile = saved.shortcuts && saved.shortcuts[index];
        if (!tile || typeof tile.label !== 'string' || !tile.label.trim()) return fallback;
        return {
          label: tile.label.trim().slice(0, 24),
          icon: typeof tile.icon === 'number' && icons[tile.icon] ? tile.icon : fallback.icon,
          url: webUrl(tile.url)
        };
      })
    };
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(settings));
      storageAvailable = true;
    } catch (error) {
      storageAvailable = false;
    }
    return storageAvailable;
  }

  function fitStage() {
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
  }

  function pad(number) {
    return number < 10 ? '0' + number : String(number);
  }

  function updateClock() {
    var now = new Date();
    var hours = now.getHours();
    var minutes = pad(now.getMinutes());
    var clock = (settings.clock24 ? pad(hours) : (hours % 12 || 12)) + ':' + minutes;
    var period = settings.clock24 ? '' : (hours < 12 ? 'AM' : 'PM');
    var date = days[now.getDay()] + ', ' + months[now.getMonth()] + ' ' + now.getDate();
    for (var index = 0; index < clocks.length; index += 1) {
      if (clocks[index].textContent !== clock) clocks[index].textContent = clock;
      if (periods[index].textContent !== period) periods[index].textContent = period;
      if (dates[index].textContent !== date) dates[index].textContent = date;
    }
  }

  function showView(name, focusId) {
    var fromLock = currentView === 'lock' && name === 'home';
    var previous = byId(currentView);
    previous.hidden = true;
    previous.className = previous.className.replace(' is-active', '').replace(' from-lock', '');
    currentView = name;
    var next = byId(name);
    next.hidden = false;
    next.className += ' is-active' + (fromLock ? ' from-lock' : '');
    if (focusId) byId(focusId).focus();
  }

  function addTileText(button, className, value) {
    var span = document.createElement('span');
    span.className = className;
    span.textContent = value;
    button.appendChild(span);
    return span;
  }

  function renderTiles() {
    tiles.textContent = '';
    settings.shortcuts.forEach(function (shortcut, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.id = 'tile-' + index;
      button.className = 'tile' + (shortcut.url ? '' : ' tile-unavailable');
      var artwork = addTileText(button, 'tile-icon art-' + icons[shortcut.icon][0], '');
      artwork.setAttribute('aria-hidden', 'true');
      addTileText(artwork, 'art-mark', '');
      addTileText(button, 'tile-label', shortcut.label);
      addTileText(button, 'tile-type', shortcut.url ? 'Website' : 'Unavailable');
      button.addEventListener('focus', function () { lastTile = index; });
      button.addEventListener('click', function () {
        if (shortcut.url) window.location.assign(shortcut.url);
        else byId('tile-status').textContent = shortcut.label + ' has no website shortcut. Use Samsung Home for native apps.';
      });
      button.addEventListener('blur', function () {
        byId('tile-status').textContent = '';
      });
      tiles.appendChild(button);
    });
  }

  function setValue(id, value) {
    byId(id).querySelector('.value').textContent = value;
  }

  function renderSettings() {
    setValue('sound', settings.sound ? 'On' : 'Off');
    setValue('motion', settings.motion ? 'On' : 'Off');
    byId('sound').setAttribute('aria-pressed', String(settings.sound));
    byId('motion').setAttribute('aria-pressed', String(settings.motion));
    setValue('background', backgrounds[settings.background]);
    setValue('reduced-motion', settings.reducedMotion ? 'On' : 'Off');
    byId('reduced-motion').setAttribute('aria-pressed', String(settings.reducedMotion));
    setValue('clock-format', settings.clock24 ? '24-hour' : '12-hour');
    stage.className = 'stage' + (settings.background === 1 ? ' theme-graphite' : '') +
      (settings.motion ? '' : ' no-ambient') + (settings.reducedMotion ? ' reduce-motion' : '');
    byId('storage-status').textContent = storageAvailable ? '' : 'Changes are available for this session only.';
    updateClock();
  }

  function loadEditorSlot() {
    var shortcut = settings.shortcuts[editorSlot];
    editorIcon = shortcut.icon;
    setValue('next-shortcut', (editorSlot + 1) + ' / ' + defaults.length + ' · ' + defaults[editorSlot].label);
    setValue('next-icon', icons[editorIcon][1]);
    byId('shortcut-label').value = shortcut.label;
    byId('shortcut-url').value = shortcut.url;
    byId('editor-status').textContent = '';
  }

  function saveShortcut() {
    var label = byId('shortcut-label').value.trim();
    var rawUrl = byId('shortcut-url').value.trim();
    var url = webUrl(rawUrl);
    var status = byId('editor-status');
    if (!label || (rawUrl && !url)) {
      status.textContent = label ? 'Enter a full HTTP or HTTPS address.' : 'Enter a shortcut label.';
      byId(label ? 'shortcut-url' : 'shortcut-label').focus();
      return;
    }
    settings.shortcuts[editorSlot] = { label: label, icon: editorIcon, url: url };
    status.textContent = saveSettings() ? 'Shortcut saved.' : 'Saved for this session only.';
    renderTiles();
    renderSettings();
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

  function goBack() {
    if (currentView === 'editor') showView('settings', 'edit-shortcuts');
    else if (currentView === 'settings') showView('home', 'open-settings');
    else if (currentView === 'home') showView('lock', 'unlock');
  }

  // Home has two rows. Settings and the editor use the visible top-to-bottom order.
  // Explicit neighbors keep navigation independent of focus transforms and browser sizing.
  function moveHomeFocus(key, active) {
    var id = active.id;
    var onTile = id.indexOf('tile-') === 0;
    var groupEnd = Math.ceil(settings.shortcuts.length / 2);
    var target;
    if (onTile) {
      if (key === 'left' && lastTile > 0) target = 'tile-' + (lastTile - 1);
      if (key === 'right' && lastTile < settings.shortcuts.length - 1) target = 'tile-' + (lastTile + 1);
      if (key === 'down') target = lastTile < groupEnd ? 'open-settings' : 'return-lock';
    } else {
      if (key === 'left') target = 'open-settings';
      if (key === 'right') target = 'return-lock';
      if (key === 'up') {
        var left = id === 'open-settings';
        var index = (lastTile < groupEnd) === left ? lastTile : (left ? groupEnd - 1 : groupEnd);
        target = 'tile-' + index;
      }
    }
    if (target) byId(target).focus();
  }

  function moveFocus(key) {
    var view = byId(currentView);
    var active = document.activeElement;
    if (!view.contains(active)) {
      var first = currentView === 'home' ? byId('tile-' + lastTile) : view.querySelector('button');
      if (first) first.focus();
      return;
    }
    if (currentView === 'home') {
      moveHomeFocus(key, active);
      return;
    }
    if (key !== 'up' && key !== 'down') return;
    var controls = view.querySelectorAll('button, input');
    for (var index = 0; index < controls.length; index += 1) {
      if (controls[index] === active) {
        var next = controls[index + (key === 'up' ? -1 : 1)];
        if (next) next.focus();
        return;
      }
    }
  }

  var namedKeys = {
    ArrowLeft: 'left', Left: 'left', ArrowUp: 'up', Up: 'up',
    ArrowRight: 'right', Right: 'right', ArrowDown: 'down', Down: 'down',
    Enter: 'ok', Accept: 'ok', Select: 'ok', Escape: 'back', Esc: 'back',
    GoBack: 'back', BrowserBack: 'back', Back: 'back'
  };
  var keyCodes = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 27: 'back', 461: 'back', 10009: 'back' };

  document.addEventListener('keydown', function (event) {
    if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return;
    var key = namedKeys[event.key] || keyCodes[event.keyCode || event.which];
    if (!key || currentView === 'intro') return;
    var active = document.activeElement;
    // Leave text entry and the on-screen keyboard's confirmation to the browser.
    if (active.tagName === 'INPUT' && (key === 'left' || key === 'right' || key === 'ok')) return;
    if (key === 'back' && currentView === 'lock') return;
    event.preventDefault();
    if (key === 'back') {
      if (!event.repeat) goBack();
    } else if (key === 'ok') {
      if (event.repeat) return;
      if (active.tagName === 'BUTTON' && byId(currentView).contains(active)) active.click();
      else if (currentView === 'lock') byId('unlock').click();
      else if (!byId(currentView).contains(active)) byId(currentView).querySelector('button').focus();
    } else {
      moveFocus(key);
    }
  });

  byId('unlock').onclick = function () {
    if (firstUnlock) tryChime(true);
    firstUnlock = false;
    showView('home', 'tile-0');
  };
  byId('return-lock').onclick = goBack;
  byId('open-settings').onclick = function () { showView('settings', 'sound'); };
  byId('settings-back').onclick = goBack;
  byId('editor-back').onclick = goBack;
  byId('sound').onclick = function () {
    settings.sound = !settings.sound;
    saveSettings();
    renderSettings();
    if (settings.sound) {
      chimePlayed = false;
      tryChime(true);
    }
  };
  byId('motion').onclick = function () {
    settings.motion = !settings.motion;
    saveSettings();
    renderSettings();
  };
  byId('clock-format').onclick = function () {
    settings.clock24 = !settings.clock24;
    saveSettings();
    renderSettings();
  };
  byId('background').onclick = function () {
    settings.background = (settings.background + 1) % backgrounds.length;
    saveSettings();
    renderSettings();
  };
  byId('reduced-motion').onclick = function () {
    settings.reducedMotion = !settings.reducedMotion;
    saveSettings();
    renderSettings();
  };
  byId('edit-shortcuts').onclick = function () {
    loadEditorSlot();
    showView('editor', 'next-shortcut');
  };
  byId('next-shortcut').onclick = function () {
    editorSlot = (editorSlot + 1) % defaults.length;
    loadEditorSlot();
  };
  byId('next-icon').onclick = function () {
    editorIcon = (editorIcon + 1) % icons.length;
    setValue('next-icon', icons[editorIcon][1]);
    byId('editor-status').textContent = '';
  };
  byId('save-shortcut').onclick = saveShortcut;

  window.addEventListener('resize', fitStage);
  document.addEventListener('visibilitychange', updateClock);
  fitStage();
  renderSettings();
  renderTiles();
  window.setTimeout(function () { tryChime(false); }, 1070);
  window.setInterval(updateClock, 1000);
  window.setTimeout(function () { showView('lock', 'unlock'); }, 3600);
}());
