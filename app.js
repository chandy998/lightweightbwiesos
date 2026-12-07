(function () {
  'use strict';

  var storageKey = 'lightweight-bweis.v3';
  var legacyKey = 'lightweight-bweis.v1';
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var defaultMessages = [
    'Leave a little room for the unexpected.',
    'A quiet moment can change the pace of a day.',
    'Give something ordinary your full attention.',
    'There is time to begin with one small thing.',
    'Make room for what you want to remember.'
  ];
  var stage = byId('stage');
  var storageAvailable = true;
  var settings = loadSettings();
  var activeTheme = -1;
  var lastDate = '';
  var lastDisplayTime = '';
  var activePanel = null;
  var panelHistory = [];
  var returnFocus = 'open-settings';
  var locationMatches = [];
  var locationIndex = 0;
  var locationSearch = 0;
  var eventIndex = 0;
  var weatherRequest = 0;
  var weatherAttempt = -Infinity;
  var welcomeTimer;
  var awaySince = null;
  var lastWelcome = -Infinity;
  var audioContext;
  var chimePlayed = false;
  var firstGesture = true;

  function byId(id) {
    return document.getElementById(id);
  }

  function write(id, value) {
    var node = byId(id);
    if (node.textContent !== value) node.textContent = value;
  }

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function dateKey(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    var parts = value.split('-');
    var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12);
    return dateKey(date) === value ? date : null;
  }

  function cleanMessage(value) {
    return typeof value === 'string' ? value.trim().slice(0, 100) : '';
  }

  function validNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function validLocation(place) {
    return place && typeof place.label === 'string' && place.label.trim() &&
      validNumber(place.latitude) && Math.abs(place.latitude) <= 90 &&
      validNumber(place.longitude) && Math.abs(place.longitude) <= 180;
  }

  function readStorage(key) {
    var raw;
    try {
      raw = window.localStorage.getItem(key);
    } catch (error) {
      storageAvailable = false;
      return null;
    }
    try { return JSON.parse(raw); } catch (error) { return null; }
  }

  function loadSettings() {
    var saved = readStorage(storageKey) || readStorage(legacyKey) || {};
    return {
      sound: saved.sound !== false,
      motion: saved.motion !== false,
      clock24: saved.clock24 === true,
      background: saved.background === 1 ? 1 : 0,
      reducedMotion: saved.reducedMotion === true,
      autoTheme: saved.autoTheme === true,
      resumeWelcome: saved.resumeWelcome === true,
      celsius: saved.celsius === true,
      location: validLocation(saved.location) ? saved.location : null,
      events: Array.isArray(saved.events) ? saved.events.filter(function (event) {
        return event && typeof event.title === 'string' && event.title.trim() && parseDate(event.date);
      }).slice(0, 50).map(function (event) {
        return { title: event.title.trim().slice(0, 55), date: event.date };
      }) : [],
      messages: Array.isArray(saved.messages) ? saved.messages.map(cleanMessage).filter(Boolean).slice(0, 12) : []
    };
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(settings));
      storageAvailable = true;
    } catch (error) {
      storageAvailable = false;
    }
    write('storage-status', storageAvailable ? '' : 'Changes are available for this session only.');
    return storageAvailable;
  }

  function saveNotice(id, text) {
    write(id, saveSettings() ? text : text + ' This session only.');
  }

  function fitStage() {
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
  }

  function updateClock() {
    var now = new Date();
    var hour = now.getHours();
    var formatted = (settings.clock24 ? pad(hour) : (hour % 12 || 12)) + ':' + pad(now.getMinutes());
    var period = settings.clock24 ? '' : (hour < 12 ? 'AM' : 'PM');
    if (formatted + period !== lastDisplayTime) {
      lastDisplayTime = formatted + period;
      write('clock', formatted);
      write('period', period);
      byId('clock').setAttribute('datetime', pad(hour) + ':' + pad(now.getMinutes()));
      write('salutation', hour < 12 ? 'Good morning,' : (hour < 18 ? 'Good afternoon,' : 'Good evening,'));
    }
    var today = dateKey(now);
    if (today !== lastDate) {
      lastDate = today;
      write('full-date', days[now.getDay()] + ', ' + months[now.getMonth()] + ' ' + now.getDate() + ', ' + now.getFullYear());
      write('month-day', String(now.getDate()));
      write('weekday', days[now.getDay()]);
      write('month-year', months[now.getMonth()] + ' ' + now.getFullYear());
      renderEvents();
      renderMessage(now);
    }
    var theme = settings.autoTheme ? (hour >= 6 && hour < 18 ? 1 : 0) : settings.background;
    if (theme !== activeTheme) {
      activeTheme = theme;
      renderAppearance();
    }
  }

  function renderMessage(now) {
    var messages = settings.messages.length ? settings.messages : defaultMessages;
    var day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
    write('daily-message', messages[day % messages.length]);
  }

  function sortEvents() {
    settings.events.sort(function (first, second) {
      return first.date.localeCompare(second.date) || first.title.localeCompare(second.title);
    });
  }

  function append(parent, tag, className, label) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (label) node.textContent = label;
    parent.appendChild(node);
    return node;
  }

  function renderEvents() {
    var upcoming = byId('upcoming');
    var visible = settings.events.filter(function (event) { return event.date >= lastDate; }).slice(0, 3);
    upcoming.textContent = visible.length ? '' : 'No upcoming events';
    visible.forEach(function (event) {
      var date = parseDate(event.date);
      var row = append(upcoming, 'span', 'event-line');
      append(row, 'span', 'event-day', event.date === lastDate ? 'Today' : months[date.getMonth()].slice(0, 3) + ' ' + date.getDate());
      append(row, 'span', 'event-label', event.title);
    });
  }

  function setValue(id, value, pressed) {
    byId(id).querySelector('.value').textContent = value;
    if (typeof pressed === 'boolean') byId(id).setAttribute('aria-pressed', String(pressed));
  }

  function renderAppearance() {
    stage.className = 'stage' + (activeTheme === 1 ? ' theme-graphite' : '') +
      (settings.motion ? '' : ' no-ambient') + (settings.reducedMotion ? ' reduce-motion' : '');
    write('theme-name', activeTheme === 1 ? 'Graphite' : 'Midnight');
    write('theme-mode', settings.autoTheme ? 'Automatic' : 'Manual');
    setValue('theme-select', activeTheme === 1 ? 'Graphite' : 'Midnight');
    setValue('auto-theme', settings.autoTheme ? 'On' : 'Off', settings.autoTheme);
    setValue('motion', settings.motion ? 'On' : 'Off', settings.motion);
    setValue('reduced-motion', settings.reducedMotion ? 'On' : 'Off', settings.reducedMotion);
  }

  function renderPreferences() {
    setValue('sound', settings.sound ? 'On' : 'Off', settings.sound);
    setValue('clock-format', settings.clock24 ? '24-hour' : '12-hour');
    setValue('resume-welcome', settings.resumeWelcome ? 'On' : 'Off', settings.resumeWelcome);
    setValue('weather-units', settings.celsius ? 'Celsius' : 'Fahrenheit');
    write('storage-status', storageAvailable ? '' : 'Changes are available for this session only.');
    byId('clear-location').hidden = !settings.location;
    byId('retry-weather').hidden = !settings.location;
    updateClock();
    renderAppearance();
  }

  // XHR keeps HTTPS requests available on older browsers without fetch or promises.
  function getJson(url, done) {
    try {
      var request = new XMLHttpRequest();
      request.open('GET', url, true);
      request.timeout = 9000;
      request.onload = function () {
        var data = null;
        if (request.status === 200) {
          try { data = JSON.parse(request.responseText); } catch (error) { /* Invalid response. */ }
        }
        done(data);
      };
      request.onerror = request.ontimeout = function () { done(null); };
      request.send();
    } catch (error) {
      done(null);
    }
  }

  function conditionName(code) {
    if (code === 0) return 'Clear';
    if (code === 1) return 'Mostly clear';
    if (code === 2) return 'Partly cloudy';
    if (code === 3) return 'Overcast';
    if (code === 45 || code === 48) return 'Fog';
    if ([51, 53, 55].indexOf(code) !== -1) return 'Drizzle';
    if ([56, 57, 66, 67].indexOf(code) !== -1) return 'Freezing rain';
    if ([61, 63, 65].indexOf(code) !== -1) return 'Rain';
    if ([71, 73, 75, 77, 85, 86].indexOf(code) !== -1) return 'Snow';
    if ([80, 81, 82].indexOf(code) !== -1) return 'Rain showers';
    if ([95, 96, 99].indexOf(code) !== -1) return 'Thunderstorms';
    return 'Conditions unavailable';
  }

  function weatherEmpty(text) {
    write('weather-empty', text);
    byId('weather-empty').hidden = false;
    byId('weather-reading').hidden = true;
    byId('weather-widget').setAttribute('aria-describedby', 'weather-empty');
  }

  function renderWeather(data) {
    var current = data && data.current;
    if (!current || !validNumber(current.temperature_2m)) {
      weatherEmpty('Weather unavailable. Open Weather to retry or change location.');
      return;
    }
    var unit = settings.celsius ? '°C' : '°F';
    write('temperature', Math.round(current.temperature_2m) + unit);
    write('conditions', conditionName(current.weather_code));
    write('high-low', '');
    write('weather-source', 'Open-Meteo · Model estimate');
    var forecast = byId('forecast');
    forecast.textContent = '';
    var daily = data.daily;
    if (daily && Array.isArray(daily.time) && Array.isArray(daily.temperature_2m_max) && Array.isArray(daily.temperature_2m_min)) {
      daily.time.slice(0, 3).forEach(function (value, index) {
        var date = parseDate(value);
        var high = daily.temperature_2m_max[index];
        var low = daily.temperature_2m_min[index];
        if (!date || !validNumber(high) || !validNumber(low)) return;
        var range = Math.round(high) + '° / ' + Math.round(low) + '°';
        if (index === 0) {
          write('high-low', 'High ' + Math.round(high) + '° · Low ' + Math.round(low) + '°');
        } else {
          var item = append(forecast, 'span', 'forecast-day', days[date.getDay()]);
          append(item, 'strong', '', range);
        }
      });
    }
    forecast.hidden = !forecast.children.length;
    byId('weather-empty').hidden = true;
    byId('weather-reading').hidden = false;
    byId('weather-widget').setAttribute('aria-describedby', 'temperature conditions high-low' + (forecast.hidden ? '' : ' forecast'));
  }

  function refreshWeather(force) {
    var place = settings.location;
    write('weather-place', place ? place.label : 'Set a location');
    if (!place || navigator.onLine === false) {
      weatherRequest += 1;
      weatherEmpty(place ? 'Weather unavailable while offline.' : 'Weather stays off until you choose a location.');
      return;
    }
    if (!force && Date.now() - weatherAttempt < 900000) return;
    weatherAttempt = Date.now();
    var sequence = ++weatherRequest;
    if (force || byId('weather-reading').hidden) weatherEmpty('Updating weather…');
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(place.latitude) +
      '&longitude=' + encodeURIComponent(place.longitude) + '&timezone=auto&forecast_days=3' +
      '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&temperature_unit=' +
      (settings.celsius ? 'celsius' : 'fahrenheit');
    getJson(url, function (data) {
      if (sequence === weatherRequest) renderWeather(data);
    });
  }

  function showMatches() {
    var match = locationMatches[locationIndex];
    byId('save-location').hidden = !match;
    byId('cycle-location').hidden = locationMatches.length < 2;
    if (match) {
      write('match-count', (locationIndex + 1) + ' / ' + locationMatches.length);
      write('match-name', match.label);
    }
  }

  function resetMatches() {
    locationSearch += 1;
    locationMatches = [];
    locationIndex = 0;
    showMatches();
  }

  function searchCity() {
    resetMatches();
    var city = byId('city').value.trim();
    if (city.length < 2) {
      write('location-status', 'Enter at least two characters.');
      byId('city').focus();
      return;
    }
    var sequence = locationSearch;
    write('location-status', 'Searching for ' + city + '…');
    getJson('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=' + encodeURIComponent(city), function (data) {
      if (sequence !== locationSearch) return;
      if (!data) {
        write('location-status', 'Search unavailable. Check your connection and try again.');
        return;
      }
      var results = Array.isArray(data.results) ? data.results : [];
      locationMatches = results.map(function (item) {
        if (!item || typeof item.name !== 'string') return null;
        var label = [item.name, item.admin1, item.country].filter(function (part, index, parts) {
          return typeof part === 'string' && part && parts.indexOf(part) === index;
        }).join(', ');
        return { label: label, latitude: item.latitude, longitude: item.longitude };
      }).filter(validLocation);
      showMatches();
      write('location-status', locationMatches.length ? '' : 'No matching cities. Try a nearby city.');
    });
  }

  function renderEventPicker() {
    var event = settings.events[eventIndex];
    byId('cycle-event').hidden = settings.events.length < 2;
    byId('remove-event').hidden = !event;
    if (event) {
      write('event-count', (eventIndex + 1) + ' / ' + settings.events.length);
      write('event-selection', event.date + ' · ' + event.title);
    }
  }

  function addEvent() {
    var title = byId('event-name').value.trim().slice(0, 55);
    var date = byId('event-date').value.trim();
    if (!title || !parseDate(date)) {
      write('event-status', title ? 'Enter a valid date in YYYY-MM-DD format.' : 'Enter an event name.');
      byId(title ? 'event-date' : 'event-name').focus();
      return;
    }
    if (settings.events.length >= 50) {
      write('event-status', 'Remove an event before adding another.');
      return;
    }
    var event = { title: title, date: date };
    settings.events.push(event);
    sortEvents();
    eventIndex = settings.events.indexOf(event);
    byId('event-name').value = '';
    saveNotice('event-status', 'Event added.');
    renderEvents();
    renderEventPicker();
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
    refreshWeather(false);
    if (awaySince === null) return;
    var now = Date.now();
    var awayTime = now - awaySince;
    awaySince = null;
    if (settings.resumeWelcome && !activePanel && awayTime >= 30000 && now - lastWelcome >= 30000) {
      showWelcome(true);
    }
  }

  function setupPanel(name) {
    if (name === 'weather') {
      resetMatches();
      byId('city').value = '';
      write('location-status', settings.location ? 'Current location · ' + settings.location.label : '');
      if (settings.location && byId('weather-reading').hidden) refreshWeather(true);
    } else if (name === 'calendar') {
      eventIndex = 0;
      byId('event-name').value = '';
      byId('event-date').value = lastDate;
      write('event-status', '');
      renderEventPicker();
    } else if (name === 'messages') {
      byId('message-input').value = (settings.messages.length ? settings.messages : defaultMessages).join('\n');
      write('message-status', '');
    }
  }

  var panelFocus = {
    settings: 'appearance-link', appearance: 'theme-select', weather: 'city',
    calendar: 'event-name', messages: 'message-input'
  };

  function enterPanel(name, source) {
    finishWelcome();
    if (activePanel) {
      panelHistory.push({ name: activePanel, source: source });
      byId(activePanel + '-panel').hidden = true;
    } else {
      returnFocus = source;
    }
    activePanel = name;
    setupPanel(name);
    byId('dialog-layer').hidden = false;
    byId(name + '-panel').hidden = false;
    byId(panelFocus[name]).focus();
    byId('dashboard').setAttribute('aria-hidden', 'true');
    Array.prototype.forEach.call(byId('dashboard').querySelectorAll('button'), function (button) { button.tabIndex = -1; });
  }

  function closePanel() {
    if (!activePanel) return;
    if (activePanel === 'weather') resetMatches();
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
    Array.prototype.forEach.call(byId('dashboard').querySelectorAll('button'), function (button) { button.tabIndex = 0; });
    byId(returnFocus).focus();
  }

  // The graph excludes passive widgets and is independent of animated positions.
  var neighbors = {
    'weather-widget': { right: 'calendar-widget', down: 'message-widget' },
    'calendar-widget': { left: 'weather-widget', right: 'ambience-widget', down: 'message-widget' },
    'ambience-widget': { left: 'calendar-widget', down: 'message-widget' },
    'message-widget': { up: 'calendar-widget', down: 'open-settings' },
    'open-settings': { up: 'message-widget' }
  };
  var namedKeys = {
    ArrowLeft: 'left', Left: 'left', ArrowUp: 'up', Up: 'up',
    ArrowRight: 'right', Right: 'right', ArrowDown: 'down', Down: 'down',
    Enter: 'ok', Accept: 'ok', Select: 'ok', Escape: 'back', Esc: 'back',
    GoBack: 'back', BrowserBack: 'back', Back: 'back'
  };
  var keyCodes = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 27: 'back', 461: 'back', 10009: 'back' };

  function stepPanel(active, direction, wrap) {
    var nodes = byId(activePanel + '-panel').querySelectorAll('button:not([hidden]), input, textarea');
    var index = Array.prototype.indexOf.call(nodes, active);
    var next = index < 0 ? 0 : index + direction;
    if (wrap) next = (next + nodes.length) % nodes.length;
    if (nodes[next]) nodes[next].focus();
  }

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
      stepPanel(active, event.shiftKey ? -1 : 1, true);
      return;
    }
    var key = namedKeys[event.key] || keyCodes[code];
    if (!key) return;
    if (key === 'back') {
      if (!activePanel) return;
      event.preventDefault();
      if (!event.repeat) closePanel();
      return;
    }
    var tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (key === 'ok' || key === 'left' || key === 'right') return;
      if (tag === 'TEXTAREA' && typeof active.selectionStart === 'number') {
        var cursor = active.selectionStart;
        if (key === 'up' && active.value.slice(0, cursor).indexOf('\n') !== -1) return;
        if (key === 'down' && active.value.slice(cursor).indexOf('\n') !== -1) return;
      }
    }
    event.preventDefault();
    if (key === 'ok') {
      if (event.repeat) return;
      retryChime();
      if (tag === 'BUTTON') active.click();
      else if (!activePanel) byId('open-settings').click();
    } else if (activePanel) {
      if (key === 'up' || key === 'down') stepPanel(active, key === 'up' ? -1 : 1, false);
    } else {
      var edges = neighbors[active.id];
      if (!edges) byId('weather-widget').focus();
      else if (edges[key]) byId(edges[key]).focus();
    }
  });

  function bindPanel(source, name) {
    byId(source).onclick = function () { enterPanel(name, source); };
  }

  function bindToggle(id, setting) {
    byId(id).onclick = function () {
      settings[setting] = !settings[setting];
      saveSettings();
      renderPreferences();
      if (setting === 'sound' && settings.sound) {
        chimePlayed = false;
        tryChime(true);
      }
    };
  }

  bindPanel('open-settings', 'settings');
  bindPanel('ambience-widget', 'appearance');
  bindPanel('weather-widget', 'weather');
  bindPanel('calendar-widget', 'calendar');
  bindPanel('message-widget', 'messages');
  bindPanel('appearance-link', 'appearance');
  bindPanel('weather-link', 'weather');
  bindPanel('calendar-link', 'calendar');
  bindPanel('messages-link', 'messages');
  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (button) {
    button.onclick = closePanel;
  });

  bindToggle('sound', 'sound');
  bindToggle('clock-format', 'clock24');
  bindToggle('resume-welcome', 'resumeWelcome');
  bindToggle('auto-theme', 'autoTheme');
  bindToggle('motion', 'motion');
  bindToggle('reduced-motion', 'reducedMotion');
  byId('theme-select').onclick = function () {
    settings.background = activeTheme === 1 ? 0 : 1;
    settings.autoTheme = false;
    saveSettings();
    renderPreferences();
  };

  byId('city').oninput = function () {
    resetMatches();
    write('location-status', '');
  };
  byId('search-city').onclick = searchCity;
  byId('cycle-location').onclick = function () {
    locationIndex = (locationIndex + 1) % locationMatches.length;
    showMatches();
  };
  byId('save-location').onclick = function () {
    settings.location = locationMatches[locationIndex];
    resetMatches();
    saveNotice('location-status', 'Location set to ' + settings.location.label + '.');
    renderPreferences();
    byId('weather-units').focus();
    refreshWeather(true);
  };
  byId('weather-units').onclick = function () {
    settings.celsius = !settings.celsius;
    saveSettings();
    renderPreferences();
    refreshWeather(true);
  };
  byId('retry-weather').onclick = function () {
    write('location-status', 'Checking weather for ' + settings.location.label + '.');
    refreshWeather(true);
  };
  byId('clear-location').onclick = function () {
    settings.location = null;
    saveNotice('location-status', 'Location removed.');
    renderPreferences();
    byId('city').focus();
    refreshWeather(true);
  };

  byId('add-event').onclick = addEvent;
  byId('cycle-event').onclick = function () {
    eventIndex = (eventIndex + 1) % settings.events.length;
    renderEventPicker();
  };
  byId('remove-event').onclick = function () {
    settings.events.splice(eventIndex, 1);
    eventIndex = Math.max(0, Math.min(eventIndex, settings.events.length - 1));
    saveNotice('event-status', 'Event removed.');
    renderEvents();
    renderEventPicker();
    if (!settings.events.length) byId('add-event').focus();
  };

  byId('save-messages').onclick = function () {
    var lines = byId('message-input').value.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
    if (!lines.length || lines.length > 12 || lines.some(function (line) { return line.length > 100; })) {
      write('message-status', 'Enter 1 to 12 messages with no more than 100 characters each.');
      return;
    }
    settings.messages = lines;
    saveNotice('message-status', 'Messages saved.');
    renderMessage(new Date());
  };
  byId('reset-messages').onclick = function () {
    settings.messages = [];
    byId('message-input').value = defaultMessages.join('\n');
    saveNotice('message-status', 'Default messages restored.');
    renderMessage(new Date());
  };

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
  window.addEventListener('online', function () { refreshWeather(true); });
  window.addEventListener('offline', function () { refreshWeather(true); });
  fitStage();
  sortEvents();
  renderPreferences();
  refreshWeather(true);
  if (!document.hidden) showWelcome(false);
  else rememberAway();
  window.setTimeout(function () { if (!document.hidden) tryChime(false); }, 920);
  window.setInterval(function () {
    if (!document.hidden) updateClock();
  }, 1000);
  window.setInterval(function () {
    if (!document.hidden && settings.location) refreshWeather(false);
  }, 60000);
}());
