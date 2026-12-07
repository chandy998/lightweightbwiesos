(function () {
  'use strict';

  var leagueNames = ['NFL', 'NBA', 'NHL', 'CFB', 'CBB'];
  var minute = 60000;

  function byId(id) { return document.getElementById(id); }
  function write(id, value) { byId(id).textContent = value; }
  function age(date) { return Date.now() - Date.parse(date); }
  function recent(date, limit) {
    var elapsed = age(date);
    return elapsed >= -10 * minute && elapsed < limit * minute;
  }

  function localTime(date, withDay) {
    var value = new Date(date);
    var hours = value.getHours();
    var weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][value.getDay()];
    return (withDay ? weekday + ' ' : '') + (hours % 12 || 12) + ':' +
      ('0' + value.getMinutes()).slice(-2) + (hours < 12 ? ' AM' : ' PM');
  }

  function signed(value) { return (value > 0 ? '+' : '') + value.toFixed(2); }

  window.createDisplayWidgets = function (helpers) {
    var cacheKey = 'lightweight-bweis.feeds.v6';
    var feeds = helpers.read(cacheKey) || {};
    var requestFailed = false;
    var unavailableFeeds = {};
    var checking = false;
    var lastCheck = 0;
    var league = 0;
    var headline = 0;
    var sportsAt = Date.now();
    var newsAt = sportsAt;
    var tabs = byId('league-tabs');
    var nextHeadline = byId('next-headline');

    leagueNames.forEach(function (name, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.onclick = function () {
        league = index;
        sportsAt = Date.now();
        renderSports();
      };
      tabs.appendChild(button);
    });

    function renderSports() {
      var data = feeds[leagueNames[league]];
      var results = byId('sports-results');
      Array.prototype.forEach.call(tabs.children, function (button, index) {
        button.setAttribute('aria-pressed', String(index === league));
      });
      results.textContent = '';
      if (!data || !recent(data.checked, 90)) {
        write('sports-source', 'ESPN');
        var unavailable = document.createElement('p');
        unavailable.textContent = 'Scores and schedule unavailable';
        results.appendChild(unavailable);
        return;
      }
      var delayed = requestFailed || unavailableFeeds[leagueNames[league]] || age(data.checked) >= 35 * minute;
      write('sports-source', (delayed ? 'ESPN · Delayed · ' : 'ESPN · ') + localTime(data.checked, false));
      if (!data.games.length) {
        var empty = document.createElement('p');
        empty.textContent = 'No games listed in this window';
        results.appendChild(empty);
      }
      data.games.forEach(function (game) {
        var row = document.createElement('p');
        var name = document.createElement('strong');
        var detail = document.createElement('span');
        row.className = 'score-row';
        name.textContent = game.matchup;
        detail.textContent = game.state === 'pre' ?
          (age(game.date) < 0 ? localTime(game.date, true) : 'Start unconfirmed') :
          game.status;
        row.appendChild(name);
        row.appendChild(detail);
        results.appendChild(row);
      });
    }

    function renderMarket() {
      var market = feeds.market;
      var change = byId('market-change');
      if (!market || !recent(market.date + 'T00:00:00Z', 7 * 1440)) {
        write('market-value', '—');
        write('market-change', 'Market close unavailable');
        write('market-date', '');
        change.className = '';
        return;
      }
      write('market-value', market.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      write('market-change', signed(market.points) + ' pts  ·  ' + signed(market.percent) + '%');
      change.className = market.points > 0 ? 'up' : market.points < 0 ? 'down' : '';
      write('market-date', 'Close ' + market.date + ' ET' +
        (requestFailed || unavailableFeeds.market || !recent(market.checked, 35) ? ' · Delayed' : ''));
    }

    function renderNews() {
      var news = feeds.news;
      var story = news && recent(news.checked, 1440) && news.items[headline % news.items.length];
      nextHeadline.disabled = !story || news.items.length < 2;
      if (!story) {
        write('headline', 'Headlines unavailable');
        write('news-source', '');
        return;
      }
      var article = byId('headline');
      if (article.textContent !== story.title) {
        article.textContent = story.title;
        article.className = '';
        void article.offsetWidth;
        article.className = 'headline-fresh';
      }
      write('news-source', 'BBC News · ' + localTime(story.date, true) +
        (requestFailed || unavailableFeeds.news || !recent(news.checked, 35) ? ' · Delayed' : ''));
    }

    nextHeadline.onclick = function () {
      headline++;
      newsAt = Date.now();
      renderNews();
    };

    function refresh() {
      if (checking || Date.now() - lastCheck < 2 * minute) return;
      lastCheck = Date.now();
      checking = true;
      helpers.request('feeds.json?check=' + lastCheck, function (snapshot) {
        checking = false;
        requestFailed = !snapshot || Object.keys(snapshot).length === 0;
        if (snapshot) {
          leagueNames.concat(['market', 'news']).forEach(function (key) {
            unavailableFeeds[key] = !snapshot[key];
          });
          Object.keys(snapshot).forEach(function (key) {
            var item = snapshot[key];
            if (item && (!feeds[key] || Date.parse(item.checked) >= Date.parse(feeds[key].checked))) {
              feeds[key] = item;
            }
          });
          helpers.store(cacheKey, feeds);
        }
        renderSports();
        renderMarket();
        renderNews();
      });
    }

    function tick() {
      var now = Date.now();
      if (now - sportsAt >= 14000 && !tabs.contains(document.activeElement)) {
        sportsAt = now;
        league = (league + 1) % leagueNames.length;
        renderSports();
      }
      if (now - newsAt >= 20000 && document.activeElement !== nextHeadline) {
        newsAt = now;
        headline++;
        renderNews();
      }
    }

    return { refresh: refresh, tick: tick };
  };
}());
