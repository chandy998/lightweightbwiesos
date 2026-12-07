(function () {
  'use strict';

  var maximumPhotos = 80;
  var maximumFileBytes = 16 * 1024 * 1024;

  function node(id) { return document.getElementById(id); }
  function write(id, value) { node(id).textContent = value; }
  function caption(value) { return typeof value === 'string' ? value.trim().slice(0, 90) : ''; }

  function openDatabase(done) {
    var indexed = window.indexedDB || window.webkitIndexedDB;
    if (!indexed) { done(null); return; }
    try {
      var request = indexed.open('lightweight-bweis-memories', 1);
      request.onupgradeneeded = function () {
        var db = request.result;
        db.createObjectStore('photos');
        db.createObjectStore('details', { keyPath: 'id', autoIncrement: true });
      };
      request.onsuccess = function () { done(request.result); };
      request.onerror = request.onblocked = function () { done(null); };
    } catch (error) { done(null); }
  }

  function readDetails(db, done) {
    var items = [];
    var transaction = db.transaction('details', 'readonly');
    var cursor = transaction.objectStore('details').openCursor();
    cursor.onsuccess = function () {
      var item = cursor.result;
      if (!item) return;
      items.push(item.value);
      item.continue();
    };
    transaction.oncomplete = function () { done(items); };
    transaction.onabort = function () { done(null); };
  }

  function modify(db, operation, done) {
    try {
      var tx = db.transaction(['details', 'photos'], 'readwrite');
      tx.oncomplete = function () { done(true); };
      tx.onabort = function () { done(false); };
      operation(tx.objectStore('details'), tx.objectStore('photos'));
    } catch (error) {
      if (tx) tx.abort();
      else done(false);
    }
  }

  // Store a bounded JPEG with metadata stripped. Read one source file at a time.
  function resizeImage(file, done) {
    if (!window.FileReader || file.size > maximumFileBytes) { done(null); return; }
    var reader = new FileReader();
    reader.onerror = reader.onabort = function () { done(null); };
    reader.onload = function () {
      var image = new Image();
      image.onerror = function () { done(null); };
      image.onload = function () {
        var result = null;
        try {
          var width = image.naturalWidth;
          var height = image.naturalHeight;
          if (width && height && width * height <= 32000000) {
            var scale = Math.min(1, 1280 / width, 900 / height);
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            var context = canvas.getContext('2d');
            context.fillStyle = '#101724';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            result = canvas.toDataURL('image/jpeg', .83);
            if (result.indexOf('data:image/jpeg,') !== 0 && result.indexOf('data:image/jpeg;') !== 0) result = null;
            if (result && result.length > 420000) result = canvas.toDataURL('image/jpeg', .65);
            if (result && result.length > 520000) result = null;
            canvas.width = canvas.height = 1;
          }
        } catch (error) { result = null; }
        done(result);
      };
      image.src = reader.result;
    };
    try { reader.readAsDataURL(file); } catch (error) { done(null); }
  }

  function manifestEntries(payload) {
    var entries = payload && payload.photos;
    if (!Array.isArray(entries)) return [];
    return entries.slice(0, maximumPhotos).map(function (entry, index) {
      if (!entry || typeof entry.src !== 'string' ||
          !/^photos\/(?:[a-z0-9_-]+\/)*[a-z0-9_-][a-z0-9_.-]*\.(?:jpe?g|png|webp)$/i.test(entry.src)) return null;
      return { id: 'manifest-' + index, source: entry.src, caption: caption(entry.caption) };
    }).filter(Boolean);
  }

  window.createDisplayMemories = function (helpers) {
    var settings = helpers.settings;
    var privatePhotos = [];
    var sitePhotos = [];
    var photos = [];
    var activeId = null;
    var frame = null;
    var photoSequence = 0;
    var manifestSequence = 0;
    var frameCleanup;
    var selected = 0;
    var db;
    var importing = false;
    var pendingRefresh = false;
    var pendingRemoval = null;
    var lastChange = Date.now();
    var previous = [];
    var future = [];

    function status(message) { write('photo-status', message); }

    function updateButtons() {
      var count = photos.length;
      var active = photos.some(function (photo) { return photo.id === activeId; });
      var playable = count > 1 && active;
      node('photo-prev').hidden = !playable;
      node('photo-next').hidden = !playable;
      node('photo-play').hidden = !playable;
      node('photo-controls').hidden = !active;
      node('photo-empty').hidden = active;
      node('photo-play').setAttribute('aria-label', settings.photoPaused ? 'Play slideshow' : 'Pause slideshow');
      node('photo-play').firstElementChild.textContent = settings.photoPaused ? '▶' : 'Ⅱ';
      helpers.controlsChanged();
    }

    function showEmpty(label) {
      photoSequence += 1;
      activeId = null;
      if (frame) frame.className = 'photo';
      frame = null;
      window.clearTimeout(frameCleanup);
      ['photo-a', 'photo-b'].forEach(function (id) {
        node(id).onload = node(id).onerror = null;
        node(id).removeAttribute('src');
      });
      write('photo-empty-title', label || 'Your photos belong here');
      write('photo-position', '');
      write('photo-caption', '');
      updateButtons();
    }

    function sourceFor(photo, callback) {
      if (photo.source) { callback(photo.source); return; }
      if (!db) { callback(null); return; }
      try {
        var tx = db.transaction('photos', 'readonly');
        var request = tx.objectStore('photos').get(photo.id);
        request.onsuccess = function () { callback(request.result || null); };
        request.onerror = function () { callback(null); };
      } catch (error) { callback(null); }
    }

    function show(photo, attempts) {
      if (!photo) { showEmpty(); return; }
      var sequence = ++photoSequence;
      lastChange = Date.now();
      sourceFor(photo, function (source) {
        if (sequence !== photoSequence) return;
        var next = node(frame === node('photo-a') ? 'photo-b' : 'photo-a');
        function failed() {
          if (sequence !== photoSequence) return;
          next.onload = next.onerror = null;
          var index = photos.indexOf(photo);
          if (attempts < photos.length - 1 && index !== -1) {
            show(photos[(index + 1) % photos.length], attempts + 1);
          } else showEmpty('Photos could not be opened');
        }
        if (!source) { failed(); return; }
        window.clearTimeout(frameCleanup);
        next.className = 'photo';
        next.onload = function () {
          if (sequence !== photoSequence) return;
          var old = frame;
          frame = next;
          activeId = photo.id;
          next.alt = photo.caption || 'Memory photo';
          next.className = 'photo is-visible';
          if (old) {
            old.className = 'photo';
            frameCleanup = window.setTimeout(function () {
              if (old !== frame) old.removeAttribute('src');
            }, 760);
          }
          write('photo-caption', photo.caption);
          write('photo-position', (photos.indexOf(photo) + 1) + ' / ' + photos.length);
          updateButtons();
        };
        next.onerror = failed;
        next.removeAttribute('src');
        next.src = source;
      });
    }

    function rebuild() {
      photos = privatePhotos.concat(sitePhotos);
      previous = [];
      future = [];
      var retained = photos.filter(function (photo) { return photo.id === activeId; })[0];
      if (retained) {
        write('photo-position', (photos.indexOf(retained) + 1) + ' / ' + photos.length);
        write('photo-caption', retained.caption);
        if (frame) frame.alt = retained.caption || 'Memory photo';
        updateButtons();
      } else {
        showEmpty();
        if (photos.length) show(photos[0], 0);
      }
    }

    function advance(direction) {
      if (photos.length < 2) return;
      var position = photos.map(function (photo) { return photo.id; }).indexOf(activeId);
      if (!settings.photoShuffle || position < 0) {
        show(photos[(position + direction + photos.length) % photos.length], 0);
        return;
      }
      var destination;
      if (direction < 0 && previous.length) {
        future.push(position);
        destination = previous.pop();
      } else if (direction > 0 && future.length) {
        previous.push(position);
        destination = future.pop();
      } else {
        var next = Math.floor(Math.random() * (photos.length - 1));
        destination = next >= position ? next + 1 : next;
        previous.push(position);
        if (previous.length > maximumPhotos) previous.shift();
      }
      show(photos[destination], 0);
    }

    function picker() {
      var entry = privatePhotos[selected];
      node('import-photos').disabled = importing;
      node('browse-photo').hidden = !entry;
      node('photo-caption-field').hidden = !entry;
      node('photo-actions').hidden = !entry;
      node('save-caption').disabled = importing || pendingRefresh;
      node('remove-photo').disabled = importing || pendingRefresh;
      node('remove-photo').textContent = pendingRemoval === null ? 'Remove photo' : 'Confirm removal';
      if (entry) {
        write('import-count', (selected + 1) + ' / ' + privatePhotos.length);
        node('caption-input').value = entry.caption || '';
      }
    }

    function reloadPrivate(done) {
      if (!db) { if (done) done(false); return; }
      pendingRefresh = true;
      try {
        readDetails(db, function (items) {
          pendingRefresh = false;
          if (items) {
            privatePhotos = items;
            selected = Math.min(selected, Math.max(0, items.length - 1));
            rebuild();
          }
          picker();
          if (done) done(!!items);
        });
      } catch (error) {
        pendingRefresh = false;
        picker();
        if (done) done(false);
      }
    }

    function importFiles(files) {
      if (!db || importing || !files.length) return;
      var batch = Array.prototype.slice.call(files, 0, Math.max(0, maximumPhotos - privatePhotos.length));
      if (!batch.length) { status('Remove a photo before importing more.'); return; }
      importing = true;
      var stored = 0;
      var index = 0;
      picker();
      status('Preparing photos…');

      function storeNext() {
        if (index >= batch.length) {
          importing = false;
          reloadPrivate(function (loaded) {
            var total = stored + (stored === 1 ? ' photo' : ' photos') + ' saved privately.';
            var skipped = files.length - stored;
            status(loaded ? total + (skipped ? ' ' + skipped + ' skipped.' : '') : 'Could not reload private photos.');
            helpers.controlsChanged();
          });
          return;
        }
        resizeImage(batch[index++], function (data) {
          if (!data) { storeNext(); return; }
          modify(db, function (details, images) {
            var key = details.add({ caption: '' });
            key.onsuccess = function () { images.add(data, key.result); };
          }, function (saved) {
            if (saved) stored += 1;
            storeNext();
          });
        });
      }

      storeNext();
    }

    function syncManifest() {
      var sequence = ++manifestSequence;
      if (!settings.photoManifest) { sitePhotos = []; rebuild(); return; }
      helpers.request('photos.json', function (data) {
        if (sequence !== manifestSequence) return;
        sitePhotos = manifestEntries(data);
        rebuild();
        if (!sitePhotos.length) status('No usable images found in the site photo manifest.');
      });
    }

    node('import-photos').onclick = function () {
      var input = node('photo-file');
      if (!db || !window.FileReader || !('files' in input)) {
        status('Local photo import is unavailable in this browser.');
        return;
      }
      status('Choose image files if the browser opens a picker.');
      try { input.click(); } catch (error) { status('This browser could not open its file picker.'); }
    };
    node('photo-file').onchange = function () {
      importFiles(Array.prototype.slice.call(this.files || []));
      this.value = '';
    };
    node('browse-photo').onclick = function () {
      pendingRemoval = null;
      selected = (selected + 1) % privatePhotos.length;
      picker();
      status('');
    };
    node('save-caption').onclick = function () {
      var entry = privatePhotos[selected];
      if (!entry || importing || pendingRefresh) return;
      pendingRemoval = null;
      var updated = { id: entry.id, caption: caption(node('caption-input').value) };
      modify(db, function (details) { details.put(updated); }, function (saved) {
        if (!saved) { status('Could not save the caption.'); return; }
        reloadPrivate(function () { status('Caption saved.'); });
      });
    };
    node('remove-photo').onclick = function () {
      var entry = privatePhotos[selected];
      if (!entry || importing || pendingRefresh) return;
      if (pendingRemoval !== entry.id) {
        pendingRemoval = entry.id;
        node('remove-photo').textContent = 'Confirm removal';
        status('Select Confirm removal to delete this local copy.');
        return;
      }
      pendingRemoval = null;
      modify(db, function (details, images) {
        details.delete(entry.id);
        images.delete(entry.id);
      }, function (saved) {
        if (!saved) { picker(); status('Could not remove the photo.'); return; }
        reloadPrivate(function () {
          if (node('photo-actions').hidden && helpers.isManaging()) node('import-photos').focus();
          status('Photo removed.');
        });
      });
    };
    node('photo-prev').onclick = function () { advance(-1); };
    node('photo-next').onclick = function () { advance(1); };
    node('photo-play').onclick = function () {
      settings.photoPaused = !settings.photoPaused;
      lastChange = Date.now();
      helpers.save();
      updateButtons();
    };

    showEmpty();
    syncManifest();
    openDatabase(function (database) {
      db = database;
      if (db) reloadPrivate();
    });

    return {
      tick: function () {
        if (!settings.photoPaused && Date.now() - lastChange >= 20000 && photos.length > 1) advance(1);
      },
      openPicker: function () { pendingRemoval = null; picker(); status(''); },
      busy: function () { return importing || pendingRefresh; },
      syncManifest: syncManifest
    };
  };
}());
