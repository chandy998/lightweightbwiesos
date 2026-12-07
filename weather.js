(function () {
  'use strict';

  // GeoNames 5267332, Platteville, Grant County, Wisconsin.
  var endpoint = 'https://api.open-meteo.com/v1/forecast?latitude=42.73416&longitude=-90.47846' +
    '&timezone=America%2FChicago&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=4' +
    '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset';
  var cacheKey = 'lightweight-bweis.platteville-weather.v4';
  var interval = 900000;
  var cacheLifetime = 86400000;

  function node(id) { return document.getElementById(id); }
  function write(id, value) { node(id).textContent = value; }
  function number(value) { return typeof value === 'number' && isFinite(value); }

  function condition(code) {
    if (code === 0) return ['Clear', 'clear'];
    if (code === 1) return ['Mostly clear', 'partly'];
    if (code === 2) return ['Partly cloudy', 'partly'];
    if (code === 3) return ['Overcast', 'overcast'];
    if ([45, 48].indexOf(code) >= 0) return ['Fog', 'foggy'];
    if ([51, 53, 55].indexOf(code) >= 0) return ['Drizzle', 'rainy'];
    if ([56, 57, 66, 67].indexOf(code) >= 0) return ['Freezing rain', 'rainy'];
    if ([61, 63, 65].indexOf(code) >= 0) return ['Rain', 'rainy'];
    if ([71, 73, 75, 77, 85, 86].indexOf(code) >= 0) return ['Snow', 'snowy'];
    if ([80, 81, 82].indexOf(code) >= 0) return ['Rain showers', 'rainy'];
    if ([95, 96, 99].indexOf(code) >= 0) return ['Thunderstorms', 'stormy'];
    return ['Conditions unavailable', 'unknown'];
  }

  function clockLabel(stamp) {
    var match = typeof stamp === 'string' && /T(\d\d):(\d\d)/.exec(stamp);
    if (!match) return '';
    var hours = Number(match[1]);
    return (hours % 12 || 12) + ':' + match[2] + (hours < 12 ? ' AM' : ' PM');
  }

  function field(daily, key, index) {
    return Array.isArray(daily[key]) ? daily[key][index] : null;
  }

  function element(parent, tag, className, text) {
    var item = document.createElement(tag);
    if (className) item.className = className;
    if (text) item.textContent = text;
    parent.appendChild(item);
    return item;
  }

  function renderForecast(daily, start) {
    var forecast = node('forecast');
    forecast.textContent = '';
    if (start < 0) {
      forecast.hidden = true;
      return;
    }
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    daily.time.slice(start + 1, start + 4).forEach(function (day, offset) {
      var index = start + offset + 1;
      var high = field(daily, 'temperature_2m_max', index);
      var low = field(daily, 'temperature_2m_min', index);
      var parsed = typeof day === 'string' ? Date.parse(day + 'T12:00:00Z') : NaN;
      if (!number(high) || !number(low) || !number(parsed)) return;
      var item = element(forecast, 'div', 'forecast-day');
      element(item, 'span', '', days[new Date(parsed).getUTCDay()]);
      element(item, 'strong', '', Math.round(high) + '° / ' + Math.round(low) + '°');
      element(item, 'span', '', condition(field(daily, 'weather_code', index))[0]);
    });
    forecast.hidden = !forecast.children.length;
  }

  function metric(id, value) {
    node(id + '-block').hidden = !value;
    write(id, value);
  }

  function usable(data) {
    return data && data.current && number(data.current.temperature_2m);
  }

  function render(data, today, staleLabel) {
    var current = data.current;
    var daily = data.daily || {};
    var day = Array.isArray(daily.time) ? daily.time.indexOf(today) : -1;
    var high = field(daily, 'temperature_2m_max', day);
    var low = field(daily, 'temperature_2m_min', day);
    var rain = field(daily, 'precipitation_probability_max', day);
    var sunrise = clockLabel(field(daily, 'sunrise', day));
    var sunset = clockLabel(field(daily, 'sunset', day));
    var report = condition(current.weather_code);
    var summary = [];

    write('temperature', Math.round(current.temperature_2m) + '°F');
    write('conditions', report[0]);
    node('weather-icon').className = 'weather-icon ' + report[1] + (current.is_day === 0 ? ' night' : '');
    if (number(current.apparent_temperature)) summary.push('Feels like ' + Math.round(current.apparent_temperature) + '°');
    if (number(high) && number(low)) summary.push('H ' + Math.round(high) + '°  L ' + Math.round(low) + '°');
    write('weather-summary', summary.join(' · '));
    node('weather-summary').hidden = !summary.length;
    metric('wind', number(current.wind_speed_10m) ? Math.round(current.wind_speed_10m) + ' mph' : '');
    metric('rain', number(rain) ? Math.round(rain) + '% today' : '');
    metric('sun', sunrise && sunset ? sunrise + ' / ' + sunset : '');
    renderForecast(daily, day);
    node('weather-status').className = 'weather-status';
    write('weather-status', staleLabel || '');
    node('weather-content').hidden = false;
  }

  window.createDisplayWeather = function (helpers) {
    var cached = helpers.read(cacheKey);
    var lastAttempt = -Infinity;
    var inFlight = false;
    var unavailable = false;
    if (!cached || !number(cached.at) || !usable(cached.data)) cached = null;

    function display() {
      var age = cached ? Math.max(0, Date.now() - cached.at) : Infinity;
      if (cached && age < cacheLifetime) {
        var old = unavailable || age > interval + 300000;
        var label = old ? 'Last updated ' + helpers.timeLabel(cached.at) + ' CT · May be stale' : '';
        render(cached.data, helpers.today(), label);
      } else {
        node('weather-content').hidden = true;
        node('weather-status').className = 'weather-status weather-empty';
        write('weather-status', unavailable ? 'Weather currently unavailable' : 'Getting the latest weather…');
      }
    }

    function refresh(force) {
      if (navigator.onLine === false) {
        unavailable = true;
        display();
        return;
      }
      if (inFlight || (!force && Date.now() - lastAttempt < interval)) return;
      lastAttempt = Date.now();
      inFlight = true;
      helpers.request(endpoint, function (data) {
        inFlight = false;
        unavailable = !usable(data) || navigator.onLine === false;
        if (usable(data)) {
          cached = { at: Date.now(), data: data };
          helpers.store(cacheKey, cached);
        }
        display();
        if (!unavailable) {
          var content = node('weather-content');
          content.className = '';
          window.setTimeout(function () { content.className = 'weather-fresh'; }, 20);
        }
      });
    }

    display();
    return { refresh: refresh, display: display };
  };
}());
