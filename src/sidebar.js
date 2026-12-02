/*
 * Douyin PC sidebar layout
 * This file is appended to Douyin's existing preload.js by install.ps1.
 * All renderer-side UI work is injected through Electron webFrame into the
 * Douyin page's main world so React click handling continues to work.
 */
;(function () {
  'use strict';

  function createPlayerMotion(win, doc) {
    if (!win || !doc) throw new TypeError('createPlayerMotion requires win and doc');

    var destroyed = false;
    var timers = Object.create(null);
    var animations = [];
    var styleOwners = [];
    var media = null;
    var mediaListener = null;
    var globalObserver = null;
    var panelRecords = [];
    var panelScanInitialized = false;
    var controlsObserver = null;
    var observedControls = null;
    var selectedFeed = null;
    var refreshQueued = false;
    var panelRefreshQueued = false;
    var replayingClose = false;
    var pendingClose = null;
    var pendingFlip = null;
    var controls = null;
    var player = null;
    var controlsVisible = true;
    var pointerHeld = false;
    var bottomHovered = false;
    var keyboardMode = false;
    var idleDeadline = 2600;
    var reduced = false;

    function now() {
      return win.performance && typeof win.performance.now === 'function' ? win.performance.now() : 0;
    }
    function setTimer(name, callback, delay) {
      clearTimer(name);
      timers[name] = win.setTimeout(function () {
        timers[name] = null;
        if (!destroyed) callback();
      }, delay);
    }
    function clearTimer(name) {
      if (timers[name] !== null && timers[name] !== undefined) {
        win.clearTimeout(timers[name]);
        timers[name] = null;
      }
    }
    function computed(node) {
      try { return win.getComputedStyle ? win.getComputedStyle(node) : node.style; }
      catch (_) { return node.style; }
    }
    function rect(node) {
      try { return node && node.getBoundingClientRect ? node.getBoundingClientRect() : null; }
      catch (_) { return null; }
    }
    function hasClass(node, name) {
      var value = node && (typeof node.className === 'string' ? node.className : node.getAttribute && node.getAttribute('class')) || '';
      return (' ' + String(value).replace(/\s+/g, ' ') + ' ').indexOf(' ' + name + ' ') !== -1;
    }
    function closest(node, selector) {
      if (!node) return null;
      if (typeof node.closest === 'function') {
        try { return node.closest(selector); } catch (_) {}
      }
      for (var current = node; current; current = current.parentElement || current.parentNode) {
        if (current.matches && current.matches(selector)) return current;
      }
      return null;
    }
    function connected(node) {
      if (!node) return false;
      if (typeof node.isConnected === 'boolean') return node.isConnected;
      return !!(doc.documentElement && doc.documentElement.contains(node));
    }
    function visible(node) {
      if (!node || !connected(node)) return false;
      var style = computed(node);
      var bounds = rect(node);
      return !!bounds && style.display !== 'none' && style.visibility !== 'hidden' &&
        node.getAttribute('aria-hidden') !== 'true' && bounds.width > 0 && bounds.height > 0;
    }
    function query(root, selector) {
      if (!root || !root.querySelector) return null;
      try { return root.querySelector(selector); } catch (_) { return null; }
    }
    function cancelAnimation(node) {
      for (var i = animations.length - 1; i >= 0; i -= 1) {
        if (animations[i].node === node) {
          try { animations[i].animation.cancel(); } catch (_) {}
          animations.splice(i, 1);
        }
      }
    }
    function cancelAnimationsWithin(root) {
      for (var i = animations.length - 1; i >= 0; i -= 1) {
        var node = animations[i].node;
        if (node === root || root && root.contains && root.contains(node)) {
          try { animations[i].animation.cancel(); } catch (_) {}
          animations.splice(i, 1);
        }
      }
    }
    function animate(node, from, to, duration, easing) {
      if (!node || reduced || typeof node.animate !== 'function') return null;
      cancelAnimation(node);
      try {
        var animation = node.animate([from, to], {
          duration: duration,
          easing: easing || 'ease-out',
          fill: 'forwards'
        });
        animations.push({ node: node, animation: animation });
        return animation;
      } catch (_) { return null; }
    }
    function styleRecord(node, name) {
      for (var i = 0; i < styleOwners.length; i += 1) {
        if (styleOwners[i].node === node && styleOwners[i].name === name) return styleOwners[i];
      }
      var record = {
        node: node,
        name: name,
        oldValue: node.style.getPropertyValue(name),
        oldPriority: node.style.getPropertyPriority(name),
        lastValue: null,
        lastPriority: null
      };
      styleOwners.push(record);
      return record;
    }
    function writeStyle(node, name, value, priority) {
      var record = styleRecord(node, name);
      priority = priority || '';
      node.style.setProperty(name, String(value), priority);
      record.lastValue = String(value);
      record.lastPriority = priority;
    }
    function restoreStyle(node, name) {
      for (var i = styleOwners.length - 1; i >= 0; i -= 1) {
        var record = styleOwners[i];
        if (record.node !== node || record.name !== name) continue;
        if (node.style.getPropertyValue(name) === record.lastValue && node.style.getPropertyPriority(name) === record.lastPriority) {
          if (record.oldValue) node.style.setProperty(name, record.oldValue, record.oldPriority);
          else node.style.removeProperty(name);
        }
        styleOwners.splice(i, 1);
        return;
      }
    }
    function restoreAllStyles() {
      for (var i = styleOwners.length - 1; i >= 0; i -= 1) {
        var record = styleOwners[i];
        if (record.node.style.getPropertyValue(record.name) === record.lastValue &&
            record.node.style.getPropertyPriority(record.name) === record.lastPriority) {
          if (record.oldValue) record.node.style.setProperty(record.name, record.oldValue, record.oldPriority);
          else record.node.style.removeProperty(record.name);
        }
      }
      styleOwners.length = 0;
    }
    function setControlsVisible(show, immediate, force) {
      if (!controls) return;
      var node = controls;
      var wasVisible = controlsVisible;
      controlsVisible = !!show;
      var style = computed(node);
      var currentOpacity = style.opacity || '1';
      var currentTransform = style.transform || 'none';
      if (show) restoreStyle(node, 'pointer-events');
      else writeStyle(node, 'pointer-events', 'none', '');

      if (immediate || reduced || typeof node.animate !== 'function') {
        cancelAnimation(node);
        writeStyle(node, 'opacity', show ? '1' : '0', '');
        writeStyle(node, 'transform', show ? controlsBaseTransform : controlsHiddenTransform, '');
        return;
      }
      if (wasVisible === !!show && !force) return;
      var animation = animate(node, {
        opacity: currentOpacity,
        transform: currentTransform
      }, {
        opacity: show ? '1' : '0',
        transform: show ? controlsBaseTransform : controlsHiddenTransform
      }, 180, 'ease-out');
      if (!animation) {
        writeStyle(node, 'opacity', show ? '1' : '0', '');
        writeStyle(node, 'transform', show ? controlsBaseTransform : controlsHiddenTransform, '');
      }
    }
    var controlsBaseTransform = 'none';
    var controlsHiddenTransform = 'translateY(8px)';

    function activeFeed() {
      if (selectedFeed && connected(selectedFeed)) return selectedFeed;
      return findActiveControls().feed;
    }
    function findActiveControls() {
      var feeds = all(doc, '[data-e2e="feed-active-video"]');
      var regular = [];
      var upper = [];
      for (var i = 0; i < feeds.length; i += 1) {
        var feed = feeds[i];
        if (!visible(feed)) continue;
        var playerNodes = all(feed, '.xgplayer');
        var found = null;
        for (var p = playerNodes.length - 1; p >= 0 && !found; p -= 1) {
          var controlNodes = all(playerNodes[p], 'xg-controls');
          for (var c = controlNodes.length - 1; c >= 0; c -= 1) {
            if (visible(controlNodes[c])) { found = { feed: feed, player: playerNodes[p], controls: controlNodes[c] }; break; }
          }
        }
        if (!found) continue;
        if (closest(feed, '.upperFeedClass') || closest(feed, '#upperFeedContainer')) upper.push(found);
        else regular.push(found);
      }
      return upper.length ? upper[upper.length - 1] : (regular[regular.length - 1] || { feed: null, player: null, controls: null });
    }
    function activeControls() {
      return findActiveControls();
    }
    function popupOpen(playerNode) {
      if (!playerNode || !playerNode.querySelectorAll) return false;
      var candidates;
      try {
        candidates = playerNode.querySelectorAll('[role="menu"], [role="listbox"], [aria-expanded="true"], .xgplayer-panel, .xgplayer-setting-panel, .xgplayer-playbackrate');
      } catch (_) { return false; }
      for (var i = 0; i < candidates.length; i += 1) if (visible(candidates[i])) return true;
      return false;
    }
    function inputFocused() {
      var active = doc.activeElement;
      if (!active) return false;
      var tag = String(active.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' ||
        active.isContentEditable === true || active.getAttribute && active.getAttribute('contenteditable') === 'true';
    }
    function interactionHeld() {
      return pointerHeld || bottomHovered || keyboardMode || inputFocused() || !!(player && doc.activeElement && player.contains && player.contains(doc.activeElement)) || popupOpen(player);
    }
    function syncControlIdle() {
      if (!controls) return;
      if (interactionHeld()) {
        clearTimer('idle');
        if (!controlsVisible) setControlsVisible(true, false);
      } else resetIdle();
    }
    function resetIdle() {
      clearTimer('idle');
      if (!controls || !controlsVisible || interactionHeld()) return;
      setTimer('idle', function () {
        if (!interactionHeld()) setControlsVisible(false, false);
        else resetIdle();
      }, idleDeadline);
    }
    function showControls() {
      if (!controls) return;
      if (!controlsVisible) setControlsVisible(true, false);
      resetIdle();
    }
    function setControlsObserver(node) {
      if (node === observedControls) return;
      if (controlsObserver) controlsObserver.disconnect();
      controlsObserver = null;
      observedControls = node;
      if (!node || typeof win.MutationObserver !== 'function') return;
      controlsObserver = new win.MutationObserver(function () {
        // Native playback counters keep mutating; they must not extend idle time.
        if (interactionHeld() || timers.idle === null || timers.idle === undefined) syncControlIdle();
      });
      controlsObserver.observe(node, {
        attributes: true,
        attributeFilter: ['class', 'aria-expanded', 'aria-haspopup', 'aria-hidden', 'hidden', 'role'],
        childList: true,
        subtree: true
      });
    }
    function releaseControls() {
      clearTimer('idle');
      if (controlsObserver) controlsObserver.disconnect();
      controlsObserver = null;
      observedControls = null;
      if (controls) {
        cancelAnimation(controls);
        restoreStyle(controls, 'pointer-events');
        restoreStyle(controls, 'opacity');
        restoreStyle(controls, 'transform');
      }
      controls = null;
      player = null;
      selectedFeed = null;
      controlsVisible = true;
    }
    function refreshControls() {
      var found = activeControls();
      var next = found.controls;
      if (!next || !visible(next)) {
        if (controls) releaseControls();
        else selectedFeed = null;
        return;
      }
      selectedFeed = found.feed;
      if (next !== controls) {
        releaseControls();
        controls = next;
        player = found.player;
        selectedFeed = found.feed;
        setControlsObserver(controls);
        var style = computed(controls);
        controlsBaseTransform = style.transform || 'none';
        controlsHiddenTransform = 'translateY(8px)' + (controlsBaseTransform && controlsBaseTransform !== 'none' ? ' ' + controlsBaseTransform : '');
        controlsVisible = true;
        if (reduced) setControlsVisible(true, true);
        resetIdle();
      } else {
        player = found.player;
        if (interactionHeld()) {
          clearTimer('idle');
          if (!controlsVisible) setControlsVisible(true, false);
        }
      }
    }
    function all(root, selector) {
      if (!root || !root.querySelectorAll) return [];
      try { return Array.prototype.slice.call(root.querySelectorAll(selector)); } catch (_) { return []; }
    }
    function activePlayerContainer(owner) {
      return query(owner || activeFeed(), '.playerContainer') || query(activeFeed(), '.playerContainer') || query(doc, '.playerContainer');
    }
    function saveFlipSnapshot(owner) {
      var playerNode = activePlayerContainer(owner);
      var oldRect = rect(playerNode);
      if (!playerNode || !oldRect || oldRect.width <= 0 || oldRect.height <= 0) return null;
      clearTimer('flipExpiry');
      pendingFlip = {
        player: playerNode,
        owner: owner || null,
        rect: { left: oldRect.left, top: oldRect.top, width: oldRect.width, height: oldRect.height }
      };
      setTimer('flipExpiry', function () { pendingFlip = null; }, 900);
      return pendingFlip;
    }
    function consumeFlip(record) {
      var saved = pendingFlip;
      if (!saved) return;
      if (record && saved.owner && record.owner && saved.owner !== record.owner &&
          !(saved.owner.contains && saved.owner.contains(record.owner)) &&
          !(record.owner.contains && record.owner.contains(saved.owner))) return;
      pendingFlip = null;
      clearTimer('flipExpiry');
      if (!connected(saved.player) || reduced) return;
      var next = rect(saved.player);
      if (!next || next.width <= 0 || next.height <= 0) return;
      var dx = saved.rect.left - next.left;
      var dy = saved.rect.top - next.top;
      var sx = saved.rect.width / next.width;
      var sy = saved.rect.height / next.height;
      if (!isFinite(dx) || !isFinite(dy) || !isFinite(sx) || !isFinite(sy) || Math.abs(dx) + Math.abs(dy) + Math.abs(sx - 1) + Math.abs(sy - 1) < 0.001) return;
      var base = computed(saved.player).transform || 'none';
      animate(saved.player, {
        transformOrigin: '0 0',
        transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + sx + ', ' + sy + ')'
      }, {
        transformOrigin: '0 0',
        transform: base
      }, 260, 'cubic-bezier(0.2, 0.7, 0.2, 1)');
    }
    function currentPanelType(root) {
      var comment = query(root, '[data-e2e="comment-list"]');
      var author = query(root, '[data-e2e="author-card-list"]');
      if (comment && visible(comment)) return { type: 'comment', marker: comment };
      if (author && visible(author)) return { type: 'author', marker: author };
      return { type: null, marker: null };
    }
    function panelOpen(root) {
      return !!root && !hasClass(root, 'OzVg4vgu');
    }
    function panelLayer(active) {
      if (!active || !active.marker) return null;
      if (active.type === 'comment') return closest(active.marker, '.comment-mainContent') || active.marker;
      return active.marker;
    }
    function enterPanel(root) {
      if (reduced || !root) return;
      var style = computed(root);
      animate(root, { transform: 'translateX(28px)', opacity: '0' }, {
        transform: style.transform || 'none', opacity: style.opacity || '1'
      }, 260, 'cubic-bezier(0.2, 0.7, 0.2, 1)');
    }
    function switchPanelContent(active) {
      var layer = panelLayer(active);
      if (!layer || reduced) return;
      var style = computed(layer);
      animate(layer, { transform: 'translateY(4px)', opacity: '0' }, {
        transform: style.transform || 'none', opacity: style.opacity || '1'
      }, 160, 'ease-out');
    }
    function setPanelObserver(record) {
      if (!record || !record.root || typeof win.MutationObserver !== 'function') return;
      record.observer = new win.MutationObserver(function () { queuePanelRefresh(); });
      record.observer.observe(record.root, {
        attributes: true,
        attributeFilter: ['class', 'hidden', 'aria-hidden'],
        childList: true,
        subtree: true
      });
    }
    function collectPanels() {
      var result = [];
      function add(root, owner) {
        if (!root || result.some(function (item) { return item.root === root; })) return;
        result.push({ root: root, owner: owner || closest(root.parentElement, '.upperFeedClass') || closest(root.parentElement, '[data-e2e="feed-active-video"]') || root.parentElement });
      }
      var uppers = all(doc, '.upperFeedClass, #upperFeedContainer');
      uppers.forEach(function (upper) { all(upper, '#relatedVideoCard').forEach(function (root) { add(root, closest(root.parentElement, '.upperFeedClass') || upper); }); });
      var feeds = all(doc, '[data-e2e="feed-active-video"]');
      feeds.forEach(function (feed) { all(feed, '#relatedVideoCard').forEach(function (root) { add(root, closest(root.parentElement, '.upperFeedClass') || feed); }); });
      all(doc, '#relatedVideoCard').forEach(function (root) {
        add(root, closest(root.parentElement, '.upperFeedClass') || closest(root.parentElement, '[data-e2e="feed-active-video"]') || root.parentElement);
      });
      return result;
    }
    function refreshPanel() {
      var found = collectPanels();
      for (var i = panelRecords.length - 1; i >= 0; i -= 1) {
        if (!found.some(function (item) { return item.root === panelRecords[i].root; })) {
          if (panelRecords[i].observer) panelRecords[i].observer.disconnect();
          cancelAnimationsWithin(panelRecords[i].root);
          panelRecords.splice(i, 1);
        }
      }
      found.forEach(function (item) {
        var record = panelRecords.find(function (candidate) { return candidate.root === item.root; });
        if (!record) {
          record = { root: item.root, owner: item.owner, observer: null, open: false, type: null, initialized: panelScanInitialized };
          panelRecords.push(record);
          setPanelObserver(record);
        } else record.owner = item.owner || record.owner;
        var open = panelOpen(record.root);
        var active = open ? currentPanelType(record.root) : { type: null, marker: null };
        if (!record.initialized) {
          record.open = open;
          record.type = active.type;
          record.initialized = true;
          return;
        }
        if (open && !record.open) {
          enterPanel(record.root);
          consumeFlip(record);
        } else if (!open && record.open) {
          cancelAnimationsWithin(record.root);
          consumeFlip(record);
        } else if (open && record.open && active.type && active.type !== record.type) {
          switchPanelContent(active);
        }
        record.open = open;
        record.type = active.type;
      });
      panelScanInitialized = true;
    }
    function queueRefresh() {
      if (destroyed || refreshQueued) return;
      refreshQueued = true;
      setTimer('refresh', function () {
        refreshQueued = false;
        refresh();
      }, 0);
    }
    function queuePanelRefresh() {
      if (destroyed || panelRefreshQueued) return;
      panelRefreshQueued = true;
      setTimer('panelRefresh', function () {
        panelRefreshQueued = false;
        refreshPanel();
      }, 0);
    }
    function nodeAffectsTrackedPlayer(node) {
      if (!node) return false;
      if (node === selectedFeed || node === controls || node === player) return true;
      if (node.contains) {
        if (selectedFeed && node.contains(selectedFeed) || controls && node.contains(controls) || player && node.contains(player)) return true;
        for (var i = 0; i < panelRecords.length; i += 1) if (node.contains(panelRecords[i].root)) return true;
      }
      return false;
    }
    function relevantChildListMutation(records) {
      var selector = '[data-e2e="feed-active-video"], .upperFeedClass, #upperFeedContainer, #relatedVideoCard, .playerContainer, .xgplayer, xg-controls';
      for (var i = 0; i < records.length; i += 1) {
        var record = records[i];
        if (record.type !== 'childList') continue;
        var nodes = [];
        for (var a = 0; record.addedNodes && a < record.addedNodes.length; a += 1) nodes.push(record.addedNodes[a]);
        for (var r = 0; record.removedNodes && r < record.removedNodes.length; r += 1) nodes.push(record.removedNodes[r]);
        for (var n = 0; n < nodes.length; n += 1) {
          var node = nodes[n];
          if (nodeAffectsTrackedPlayer(node)) return true;
          if (node.nodeType !== 1 && node.nodeType !== 11) continue;
          try { if (node.matches && node.matches(selector) || node.querySelector && node.querySelector(selector)) return true; } catch (_) {}
        }
      }
      return false;
    }
    function triggerKind(target) {
      if (!target) return null;
      if (closest(target, '[data-e2e="feed-comment-icon"]')) return 'comment';
      if (closest(target, 'a[data-e2e="video-avatar"]')) return 'author';
      if (closest(target, '#semiTabcomment')) return 'comment-tab';
      if (closest(target, '#semiTabauthor_card')) return 'author-tab';
      if (closest(target, '.xgplayer')) return 'player';
      return null;
    }
    function closeSvgFor(target) {
      var svg = closest(target, 'svg.vuTeHwH2');
      if (!svg || !closest(svg, '#relatedVideoCard .QcL0CUzR svg.vuTeHwH2')) return null;
      return svg;
    }
    function replayNativeClose(close) {
      if (!close || destroyed || !connected(close.svg) || closest(close.svg, '#relatedVideoCard') !== close.root || !panelOpen(close.root)) return;
      if (close.flip) {
        clearTimer('flipExpiry');
        pendingFlip = close.flip;
        setTimer('flipExpiry', function () { pendingFlip = null; }, 900);
      }
      replayingClose = true;
      try {
        var event;
        if (typeof win.MouseEvent === 'function') event = new win.MouseEvent('click', { bubbles: true, cancelable: true, view: win });
        else if (typeof doc.createEvent === 'function') {
          event = doc.createEvent('MouseEvent');
          event.initMouseEvent('click', true, true, win, 1, 0, 0, 0, 0, false, false, false, false, 0, null);
        }
        if (event && close.svg.dispatchEvent) close.svg.dispatchEvent(event);
        else if (typeof close.svg.click === 'function') close.svg.click();
      } catch (_) {
        try { if (typeof close.svg.click === 'function') close.svg.click(); } catch (__) {}
      }
      replayingClose = false;
      queuePanelRefresh();
    }
    function handleCloseCapture(event, svg) {
      var root = closest(svg, '#relatedVideoCard');
      if (!root || !panelOpen(root)) return;
      if (event.preventDefault) event.preventDefault();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      else if (event.stopPropagation) event.stopPropagation();
      if (pendingClose) return;
      var record = panelRecords.find(function (item) { return item.root === root; });
      var flip = saveFlipSnapshot(record && record.owner);
      pendingClose = { svg: svg, root: root, owner: record && record.owner, flip: flip };
      if (!reduced) {
        var style = computed(root);
        animate(root, {
          transform: style.transform || 'none',
          opacity: style.opacity || '1'
        }, {
          transform: 'translateX(28px)',
          opacity: '0'
        }, 240, 'cubic-bezier(0.2, 0.7, 0.2, 1)');
      }
      setTimer('close', function () {
        var close = pendingClose;
        pendingClose = null;
        if (!close || destroyed) return;
        replayNativeClose(close);
      }, reduced ? 0 : 240);
    }
    function onClickCapture(event) {
      if (destroyed) return;
      var target = event.target;
      if (replayingClose) return;
      var closeSvg = closeSvgFor(target);
      if (closeSvg) {
        handleCloseCapture(event, closeSvg);
        return;
      }
      var kind = triggerKind(target);
      if (kind === 'comment' || kind === 'author') {
        var owner = closest(target, '.upperFeedClass') || closest(target, '#upperFeedContainer') || closest(target, '[data-e2e="feed-active-video"]') || activeFeed();
        saveFlipSnapshot(owner);
      }
    }
    function onClick(event) {
      if (destroyed) return;
      var kind = triggerKind(event.target);
      if (kind === 'comment' || kind === 'author' || kind === 'comment-tab' || kind === 'author-tab') queuePanelRefresh();
      else if (kind === 'player') syncControlIdle();
    }
    function onPointerMove(event) {
      if (destroyed) return;
      keyboardMode = false;
      var feed = activeFeed();
      var box = rect(feed);
      var type = event.pointerType;
      var isMouse = !type || type === 'mouse' || type === 'pen';
      var overControls = !!(controls && (controls === event.target || controls.contains && controls.contains(event.target)));
      var controlBox = controls && rect(controls);
      if (isMouse && controlBox && event.clientX >= controlBox.left && event.clientX <= controlBox.right && event.clientY >= controlBox.top && event.clientY <= controlBox.bottom) overControls = true;
      bottomHovered = isMouse && overControls;
      var inRevealZone = isMouse && box && event.clientY >= box.bottom - 80 && event.clientY <= box.bottom && event.clientX >= box.left && event.clientX <= box.right;
      if (inRevealZone) showControls();
      else if (controls && controlsVisible) syncControlIdle();
    }
    function onPointerDown(event) {
      if (!controls || !player) return;
      if (player.contains && player.contains(event.target)) {
        pointerHeld = true;
        showControls();
      }
    }
    function onPointerUp() {
      if (!pointerHeld) return;
      pointerHeld = false;
      syncControlIdle();
    }
    function onKeyDown(event) {
      if (event && (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta')) return;
      keyboardMode = true;
      if (controls) showControls();
    }
    function onFocusIn(event) {
      if (!controls) return;
      var target = event.target;
      if (inputFocused() || player && player.contains && player.contains(target)) {
        showControls();
        clearTimer('idle');
      }
    }
    function onFocusOut() {
      if (!controls) return;
      setTimer('focus', function () { syncControlIdle(); }, 0);
    }
    function onWindowBlur() {
      keyboardMode = false;
      pointerHeld = false;
      bottomHovered = false;
      syncControlIdle();
    }
    function onMotionChange(event) {
      reduced = !!(event && event.matches);
      if (reduced) {
        for (var i = 0; i < animations.length; i += 1) {
          try { animations[i].animation.cancel(); } catch (_) {}
        }
        animations.length = 0;
        if (controls) setControlsVisible(controlsVisible, true);
        if (pendingClose) {
          clearTimer('close');
          var close = pendingClose;
          pendingClose = null;
          replayNativeClose(close);
        }
      } else if (controls) {
        restoreStyle(controls, 'opacity');
        restoreStyle(controls, 'transform');
        setControlsVisible(controlsVisible, false, true);
      }
    }
    function refresh() {
      if (destroyed) return;
      refreshControls();
      refreshPanel();
    }

    if (typeof win.matchMedia === 'function') {
      try {
        media = win.matchMedia('(prefers-reduced-motion: reduce)');
        reduced = !!media.matches;
        mediaListener = onMotionChange;
        if (media.addEventListener) media.addEventListener('change', mediaListener);
        else if (media.addListener) media.addListener(mediaListener);
      } catch (_) { media = null; }
    }
    doc.addEventListener('click', onClickCapture, true);
    doc.addEventListener('click', onClick, false);
    doc.addEventListener('pointermove', onPointerMove, { passive: true });
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('pointerup', onPointerUp, true);
    doc.addEventListener('pointercancel', onPointerUp, true);
    doc.addEventListener('keydown', onKeyDown, true);
    doc.addEventListener('focusin', onFocusIn, true);
    doc.addEventListener('focusout', onFocusOut, true);
    if (win.addEventListener) win.addEventListener('blur', onWindowBlur);

    var Observer = win.MutationObserver;
    if (typeof Observer === 'function' && doc.body) {
      globalObserver = new Observer(function (records) {
        if (relevantChildListMutation(records)) queueRefresh();
      });
      globalObserver.observe(doc.body, { childList: true, subtree: true });
    }
    refresh();

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      for (var name in timers) clearTimer(name);
      if (globalObserver) globalObserver.disconnect();
      for (var panelIndex = 0; panelIndex < panelRecords.length; panelIndex += 1) {
        if (panelRecords[panelIndex].observer) panelRecords[panelIndex].observer.disconnect();
        cancelAnimation(panelRecords[panelIndex].root);
      }
      panelRecords.length = 0;
      doc.removeEventListener('click', onClickCapture, true);
      doc.removeEventListener('click', onClick, false);
      doc.removeEventListener('pointermove', onPointerMove, { passive: true });
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('pointerup', onPointerUp, true);
      doc.removeEventListener('pointercancel', onPointerUp, true);
      doc.removeEventListener('keydown', onKeyDown, true);
      doc.removeEventListener('focusin', onFocusIn, true);
      doc.removeEventListener('focusout', onFocusOut, true);
      if (win.removeEventListener) win.removeEventListener('blur', onWindowBlur);
      if (media && mediaListener) {
        if (media.removeEventListener) media.removeEventListener('change', mediaListener);
        else if (media.removeListener) media.removeListener(mediaListener);
      }
      for (var i = 0; i < animations.length; i += 1) {
        try { animations[i].animation.cancel(); } catch (_) {}
      }
      animations.length = 0;
      pendingClose = null;
      pendingFlip = null;
      releaseControls();
      restoreAllStyles();
    }

    return { refresh: refresh, destroy: destroy };
  }

  function installInPage(win, doc, playerMotionFactory) {
    'use strict';
    win = win || window;
    doc = doc || document;
    if (!playerMotionFactory && typeof createPlayerMotion === 'function') playerMotionFactory = createPlayerMotion;

    var VERSION = '1.4.0';
    var TOGGLE_ID = 'douyin-sidebar-layout-toggle';
    var STYLE_ID = 'douyin-sidebar-layout-style';
    var BODY_STATE = 'data-douyin-sidebar-layout';
    var ROW_ATTRIBUTE = 'data-douyin-sidebar-layout-action';
    var LABEL_ATTRIBUTE = 'data-douyin-sidebar-layout-label';
    var ROUTES = [
      { selector: '.tab-discover', label: '精选' },
      { selector: '.tab-recommend', label: '推荐' },
      { selector: '.tab-aisearch', label: 'AI抖音' },
      { selector: '.tab-follow', label: '关注' },
      { selector: '.tab-friend', label: '朋友' },
      { selector: '.tab-user_self', label: '我的' },
      { selector: '.tab-live', label: '直播' },
      { selector: '.tab-vs, .tab-playback', label: '放映厅' },
      { selector: '.tab-series, .tab-short_drama', label: '短剧' },
      { selector: '.tab-microgame, .tab-game', label: '小游戏' }
    ];
    var ACTIONS = [
      { key: 'wallpaper', label: '壁纸' },
      { key: 'notifications', label: '通知' },
      { key: 'messages', label: '消息' },
      { key: 'upload', label: '投稿' }
    ];
    var ROUTE_LABELS = ROUTES.map(function (item) { return item.label; });
    var navStyle = null;
    var hiddenRouteLabels = [];
    var actionStates = Object.create(null);
    var activeNav = null;
    var headerObserverRoots = [];
    var resizeHandler = null;
    var toggle = null;
    var observer = null;
    var observedRoots = [];
    var navProbeTimer = null;
    var refreshTimer = null;
    var destroyed = false;
    var api = null;
    var playerMotion = null;
    var ownedStyle = null;
    var originalBodyState = null;
    var actionProbeComplete = false;
    var actionDock = null;
    var actionDockSpacer = null;
    var actionDockScrollHandler = null;
    var dockLayout = null;
    var navLayoutParts = null;
    var expandedWidth = 160;
    var layoutWidth = null;
    var spring = null;
    var dockScrollTop = 0;
    var hiddenEntries = [];
    var extraLayoutState = { styleElements: [] };
    var animationActive = false;
    var deferredRefresh = false;
    var windowControls = [
      { key: 'pin', label: '窗口置顶', selector: '[data-e2e="header-on-top"]', control: true },
      { key: 'minimize', label: '最小化', selector: '[data-e2e="header-minimize"]', control: true },
      { key: 'maximize', label: '最大化或还原', selector: '[data-e2e="header-maximize"]', control: true },
      { key: 'close', label: '关闭窗口', selector: '[data-e2e="header-close"]', control: true }
    ];

    if (!/^(?:www\.)?douyin\.com$/i.test(String(win.location && win.location.hostname || ''))) return null;
    if (!doc) return null;
    if (!doc.body || !doc.documentElement) {
      var retry = function () {
        if (doc.body && doc.documentElement) installInPage(win, doc, playerMotionFactory);
        else win.setTimeout(retry, 40);
      };
      if (doc.readyState === 'loading' && doc.addEventListener) doc.addEventListener('DOMContentLoaded', retry, { once: true });
      else win.setTimeout(retry, 0);
      return null;
    }
    var previousApi = win.__DOUYIN_SIDEBAR_LAYOUT__;
    if (previousApi && previousApi.version === VERSION && !previousApi.destroyed) return previousApi;
    if (previousApi && previousApi.version !== VERSION && typeof previousApi.destroy === 'function') {
      try { previousApi.destroy(); } catch (_) {}
    }
    originalBodyState = doc.body.getAttribute(BODY_STATE);

    function createSidebarSpring(win, onFrame) {
      if (typeof onFrame !== 'function') {
        throw new TypeError('createSidebarSpring requires an onFrame function');
      }

      win = win || {};
      var OMEGA = 18;
      var POSITION_EPSILON = 0.05;
      var VELOCITY_EPSILON = 0.5;
      var MAX_STEP_SECONDS = 0.064;
      var hasRaf = typeof win.requestAnimationFrame === 'function';
      var width = null;
      var target = null;
      var velocity = 0;
      var initialized = false;
      var running = false;
      var destroyed = false;
      var rafId = null;
      var lastTime = null;
      var generation = 0;
      var frameSerial = 0;
      var pendingSerial = 0;
      var media = null;
      var mediaListenerMode = null;
      var reducedMotion = false;

      function finiteNumber(value) {
        return typeof value === 'number' && isFinite(value);
      }

      function clock() {
        if (win.performance && typeof win.performance.now === 'function') {
          var time = win.performance.now();
          if (finiteNumber(time)) return time;
        }
        return null;
      }

      function cancelFrame() {
        generation += 1;
        pendingSerial = 0;
        if (rafId !== null && typeof win.cancelAnimationFrame === 'function') {
          win.cancelAnimationFrame(rafId);
        }
        rafId = null;
        lastTime = null;
      }

      function settle() {
        cancelFrame();
        width = target;
        velocity = 0;
        running = false;
        onFrame(width, true);
      }

      function queueFrame() {
        if (destroyed || !running || rafId !== null) return;
        var queuedGeneration = generation;
        var serial = ++frameSerial;
        pendingSerial = serial;
        rafId = win.requestAnimationFrame(function (timestamp) {
          if (destroyed || queuedGeneration !== generation || serial !== pendingSerial) return;
          rafId = null;
          pendingSerial = 0;
          step(timestamp);
        });
      }

      function step(timestamp) {
        if (destroyed || !running) return;
        var time = finiteNumber(timestamp) ? timestamp : clock();
        var dt = 0;
        if (time !== null && lastTime !== null) {
          dt = Math.max(0, Math.min(MAX_STEP_SECONDS, (time - lastTime) / 1000));
        }
        if (time !== null) lastTime = time;

        // Exact critically damped solution; velocity is in pixels per second.
        var distance = width - target;
        var coefficient = velocity + OMEGA * distance;
        var decay = Math.exp(-OMEGA * dt);
        width = target + (distance + coefficient * dt) * decay;
        velocity = (velocity - OMEGA * coefficient * dt) * decay;

        var settled = Math.abs(width - target) < POSITION_EPSILON &&
          Math.abs(velocity) < VELOCITY_EPSILON;
        if (settled) {
          width = target;
          velocity = 0;
          running = false;
          lastTime = null;
        }

        // Mutate state before calling user code: callbacks may retarget or destroy.
        // queueFrame's single-pending guard also handles a reentrant setTarget.
        try {
          onFrame(width, settled);
        } finally {
          queueFrame();
        }
      }

      function setTarget(nextTarget, widthInitial) {
        if (destroyed) return width;
        if (!finiteNumber(nextTarget) ||
            (typeof widthInitial !== 'undefined' && !finiteNumber(widthInitial))) {
          throw new TypeError('Spring target and initial width must be finite numbers');
        }
        if (initialized && nextTarget === target) {
          // Refresh may have attached new layout nodes even when the target is
          // unchanged. Re-apply the current scalar without touching its momentum.
          onFrame(width, !running);
          return width;
        }

        if (!initialized) {
          width = typeof widthInitial === 'undefined' ? nextTarget : widthInitial;
          velocity = 0;
          initialized = true;
        }
        target = nextTarget;

        if (reducedMotion || !hasRaf ||
            (Math.abs(width - target) < POSITION_EPSILON && Math.abs(velocity) < VELOCITY_EPSILON)) {
          settle();
          return width;
        }

        if (!running) {
          running = true;
          lastTime = clock();
        }
        queueFrame();
        return width;
      }

      function stop() {
        cancelFrame();
        running = false;
        velocity = 0;
        // Holding the current position also prevents a later media change from
        // reviving the old target after the caller has restored its own layout.
        target = width;
        return width;
      }

      function onMotionChange(event) {
        if (destroyed) return;
        var nextReduced = event && typeof event.matches === 'boolean' ? event.matches : !!media.matches;
        if (nextReduced === reducedMotion) return;
        reducedMotion = nextReduced;
        if (reducedMotion && initialized && (running || width !== target)) settle();
      }

      if (typeof win.matchMedia === 'function') {
        try {
          media = win.matchMedia('(prefers-reduced-motion: reduce)');
        } catch (error) {
          media = null;
        }
        if (media) {
          reducedMotion = !!media.matches;
          if (typeof media.addEventListener === 'function') {
            media.addEventListener('change', onMotionChange);
            mediaListenerMode = 'event';
          } else if (typeof media.addListener === 'function') {
            media.addListener(onMotionChange);
            mediaListenerMode = 'legacy';
          }
        }
      }

      return {
        setTarget: setTarget,
        stop: stop,
        destroy: function () {
          if (destroyed) return width;
          destroyed = true;
          stop();
          if (mediaListenerMode === 'event' && typeof media.removeEventListener === 'function') {
            media.removeEventListener('change', onMotionChange);
          } else if (mediaListenerMode === 'legacy' && typeof media.removeListener === 'function') {
            media.removeListener(onMotionChange);
          }
          mediaListenerMode = null;
          return width;
        },
        current: function () { return width; }
      };
    }


    function normalizedText(element) {
      var value = '';
      try { value = typeof element.innerText === 'string' ? element.innerText : element.textContent; } catch (_) {}
      return String(value || '').replace(/\s+/g, ' ').trim();
    }

    function rect(element) {
      try {
        var box = element.getBoundingClientRect();
        return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
      } catch (_) { return { left: 99999, top: 99999, right: 99999, bottom: 99999, width: 0, height: 0 }; }
    }

    function visible(element) {
      if (!element || !element.isConnected) return false;
      var box = rect(element);
      if (box.width < 1 || box.height < 1 || box.right <= 0 || box.bottom <= 0 || box.top >= win.innerHeight) return false;
      try {
        var style = win.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      } catch (_) {}
      return true;
    }

    function getRouteItems() {
      var items = [];
      ROUTES.forEach(function (route) {
        var found;
        try { found = doc.querySelectorAll(route.selector); } catch (_) { return; }
        for (var i = 0; i < found.length; i++) {
          if (items.indexOf(found[i]) < 0 && visible(found[i])) items.push(found[i]);
        }
      });
      return items;
    }

    function findNavigation(routeItems) {
      var reference = routeItems && routeItems.length ? routeItems[0] : null;
      if (!reference) return null;
      // Douyin 8.8.0 exposes the real flex rail with this id. Prefer the rail,
      // not its 1199px scrolling content descendant.
      var explicit = null;
      try { explicit = doc.getElementById('douyin-navigation'); } catch (_) {}
      if (explicit && explicit.contains(reference)) {
        var explicitCount = 0;
        for (var i = 0; i < routeItems.length; i++) if (explicit.contains(routeItems[i])) explicitCount++;
        if (explicitCount >= 3 && visible(explicit)) return explicit;
      }
      var candidate = null;
      var candidateArea = Infinity;
      var current = reference;
      var steps = 0;
      while (current && current !== doc.body && steps++ < 14) {
        var box = rect(current);
        var style = null;
        try { style = win.getComputedStyle(current); } catch (_) {}
        var isScrollingContent = style && (style.overflowY === 'auto' || style.overflowY === 'scroll');
        var parentStyle = null;
        try { if (current.parentElement) parentStyle = win.getComputedStyle(current.parentElement); } catch (_) {}
        var isRail = !parentStyle || !parentStyle.display || parentStyle.display === 'flex' || parentStyle.display === 'grid';
        if (!isScrollingContent && isRail && box.left >= -4 && box.left < 40 && box.width >= 64 && box.width <= 360 && box.height >= win.innerHeight * 0.80) {
          var contained = 0;
          for (var j = 0; j < routeItems.length; j++) if (current.contains(routeItems[j])) contained++;
          var area = box.width * box.height;
          if (contained >= 3 && area < candidateArea) { candidate = current; candidateArea = area; }
        }
        current = current.parentElement;
      }
      return candidate;
    }

    function routeForElement(element) {
      for (var i = 0; i < ROUTES.length; i++) {
        try { if (element.matches(ROUTES[i].selector)) return ROUTES[i]; } catch (_) {}
      }
      return null;
    }

    function saveProperty(element, name) {
      var saved = element.__douyinSidebarStyle;
      if (!saved) saved = element.__douyinSidebarStyle = Object.create(null);
      if (!Object.prototype.hasOwnProperty.call(saved, name)) {
        saved[name] = {
          value: element.style.getPropertyValue(name),
          priority: element.style.getPropertyPriority(name),
          present: element.style.getPropertyValue(name) !== ''
        };
      }
    }

    function setImportant(element, name, value) {
      if (!element || !element.style) return;
      saveProperty(element, name);
      if (element.style.getPropertyValue(name) === value && element.style.getPropertyPriority(name) === 'important') return;
      element.style.setProperty(name, value, 'important');
    }

    function restoreProperty(element, name) {
      if (!element || !element.style || !element.__douyinSidebarStyle || !element.__douyinSidebarStyle[name]) return;
      var saved = element.__douyinSidebarStyle[name];
      if (saved.present) {
        if (element.style.getPropertyValue(name) !== saved.value || element.style.getPropertyPriority(name) !== saved.priority) element.style.setProperty(name, saved.value, saved.priority);
      } else if (element.style.getPropertyValue(name) !== '') element.style.removeProperty(name);
    }

    function getNodeCandidates(selector) {
      try { return doc.querySelectorAll(selector); } catch (_) { return []; }
    }

    function findHeaderObservationRoot(node) {
      var candidate = node;
      var current = node && node.parentElement;
      var depth = 0;
      while (current && current !== doc.body && depth++ < 7) {
        var box = rect(current);
        if (box.top >= -6 && box.top < 115 && box.left >= win.innerWidth * 0.55 && box.width >= 120 && box.width <= 800 && box.height <= 160) candidate = current;
        else if (candidate !== node) break;
        current = current.parentElement;
      }
      return candidate;
    }

    function findToolbarGroup() {
      var menu = null;
      try { menu = doc.getElementById('douyin-header-menuCt'); } catch (_) {}
      if (!menu || !menu.isConnected) return null;
      var groups = [];
      try { groups = menu.querySelectorAll('.GLoxxgrP'); } catch (_) {}
      for (var i = 0; i < groups.length; i++) {
        var group = groups[i];
        if (!group.isConnected || group.closest && group.closest('.semi-portal')) continue;
        var box = rect(group);
        var compressed = extraLayoutState.header && extraLayoutState.header.contains(group);
        if (box.top < (compressed ? -64 : -8) || box.top > 100 || box.left < -4 || box.right > win.innerWidth + 4) continue;
        var mapped = 0;
        ACTIONS.forEach(function (action) {
          if (findActionComponent(group, action.label)) mapped++;
        });
        if (mapped >= 1 || group.querySelector && group.querySelector('[data-e2e="header-close"]')) return group;
      }
      // Small test/compatibility fallback: some builds omit the hash-class group.
      var headers = [];
      try { headers = menu.querySelectorAll('header, [role="banner"], div'); } catch (_) {}
      for (var j = 0; j < headers.length; j++) {
        var fallback = headers[j];
        if (!visible(fallback) || !fallback.children || fallback.children.length < 3) continue;
        var fallbackBox = rect(fallback);
        if (fallbackBox.top < -8 || fallbackBox.top > 115 || fallbackBox.left < -4 || fallbackBox.right > win.innerWidth + 4) continue;
        var fallbackMapped = 0;
        ACTIONS.forEach(function (action) { if (findActionComponent(fallback, action.label)) fallbackMapped++; });
        if (fallbackMapped >= 3) return fallback;
      }
      return null;
    }

    function inPopupTree(node) {
      try { return !!(node.closest && node.closest('.semi-portal,[role="menu"],[role="menuitem"],.semi-dropdown,.FYnN9uYV,.h4SyTldT,.mahkhHpk,.sYw1LTOe.TZk3NEdv')); }
      catch (_) { return false; }
    }

    function findTextLeaf(root, label) {
      if (!root) return null;
      var nodes = [];
      try { nodes = root.querySelectorAll('span, div, p, a, li, button'); } catch (_) {}
      var best = null;
      var bestArea = Infinity;
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (inPopupTree(node) || normalizedText(node) !== label) continue;
        var box = rect(node);
        var relocated = root.getAttribute && root.getAttribute(ROW_ATTRIBUTE);
        if ((!relocated && (box.top < -8 || box.top > 110)) || box.left < -4 || box.right > win.innerWidth + 4 || box.width < 1 || box.width > 150 || box.height < 1 || box.height > 90) continue;
        var area = box.width * box.height;
        if (area < bestArea) { best = node; bestArea = area; }
      }
      return best;
    }

    function findActionComponent(group, label) {
      if (!group || !group.children) return null;
      var match = null;
      for (var i = 0; i < group.children.length; i++) {
        var component = group.children[i];
        if (inPopupTree(component)) continue;
        var leaf = findTextLeaf(component, label);
        if (!leaf) continue;
        if (match) return null;
        var trigger = leaf;
        var current = leaf;
        var depth = 0;
        while (current && current !== component && depth++ < 8) {
          var box = rect(current);
          var text = normalizedText(current);
          var accessible = String(current.getAttribute && (current.getAttribute('aria-label') || current.getAttribute('title')) || '').trim();
          if ((text === label || accessible === label || accessible.indexOf(label + ' ') === 0) && box.top >= -8 && box.top < 110 && box.left >= -4 && box.right <= win.innerWidth + 4 && box.width >= 20 && box.width <= 150 && box.height >= 28 && box.height <= 90) {
            trigger = current;
            break;
          }
          current = current.parentElement;
        }
        match = { root: component, triggerRoot: trigger, labelNode: leaf, observerRoot: findHeaderObservationRoot(component), box: rect(component) };
      }
      return match;
    }

    function findVisibleAction(label, group) {
      return findActionComponent(group || findToolbarGroup(), label);
    }

    function findAvatarAction(group) {
      if (!group || !group.children) return null;
      var match = null;
      for (var i = 0; i < group.children.length; i++) {
        var component = group.children[i];
        if (inPopupTree(component)) continue;
        var images = [];
        try { images = component.querySelectorAll('img'); } catch (_) {}
        var trigger = null;
        for (var j = 0; j < images.length; j++) {
          var image = images[j];
          var box = rect(image);
          var avatarMarker = null;
          try { avatarMarker = image.closest('[data-e2e="live-avatar"]'); } catch (_) {}
          var compressed = extraLayoutState.header && extraLayoutState.header.contains(image);
          if (!avatarMarker || !visible(image) || box.top < (compressed ? -64 : -6) || box.top > 72 || box.left < win.innerWidth * 0.80 || box.width < 18 || box.width > 70 || box.height < 18 || box.height > 70) continue;
          var current = image;
          var depth = 0;
          while (current && current !== component && depth++ < 6) {
            if (current.tagName === 'A' || current.tagName === 'BUTTON') { trigger = current; break; }
            current = current.parentElement;
          }
          if (trigger) break;
        }
        if (!trigger) continue;
        if (match) return null;
        match = { root: component, triggerRoot: trigger, labelNode: null, observerRoot: findHeaderObservationRoot(component), box: rect(component) };
      }
      return match;
    }

    function findLabelNode(actionRoot, label) {
      return findTextLeaf(actionRoot, label);
    }

    function hideEntry(node) {
      if (!node || hiddenEntries.some(function (record) { return record.node === node; })) return;
      hiddenEntries.push({ node: node, value: node.getAttribute('data-douyin-sidebar-layout-hidden') });
      node.setAttribute('data-douyin-sidebar-layout-hidden', 'true');
    }

    function updateHiddenEntries() {
      var routes = [];
      try { routes = doc.querySelectorAll('.tab-series, .tab-short_drama, .tab-microgame, .tab-game'); } catch (_) {}
      Array.prototype.forEach.call(routes, hideEntry);
      var recharge = findVisibleAction('充钻石', findToolbarGroup());
      if (recharge) hideEntry(recharge.root);
    }

    function restoreExtraLayout() {
      restoreOwnedStyles(extraLayoutState);
      extraLayoutState.header = null;
      hiddenEntries.forEach(function (record) {
        if (record.value === null) record.node.removeAttribute('data-douyin-sidebar-layout-hidden');
        else record.node.setAttribute('data-douyin-sidebar-layout-hidden', record.value);
      });
      hiddenEntries = [];
    }

    // Layout v14 helpers: native search panels, icon slots and presentation guard.
    var detailDiscoveryObserver = null;
    var detailStateObserver = null;
    var observedDetailRoot = null;
    var presentationFullscreenHandler = null;
    var DETAIL_SELECTOR = '#dy-modal-video-container-waterFall[data-e2e="modal-video-container"].modal-video-container';

    function normalizeActionIconSlots(state) {
      if (!state || state.control || state.key === 'search' || !state.labelNode) return;
      var row = state.labelNode.parentElement;
      if (!row) return;
      var icons = [];
      try { icons = row.querySelectorAll('svg, i, img'); } catch (_) {}
      for (var i = 0; i < icons.length; i++) {
        var icon = icons[i];
        if (inPopupTree(icon)) continue;
        try { if (icon.closest('.semi-badge, .zMTV2bxK, #pushListBoxId')) continue; } catch (_) {}
        var node = icon;
        var depth = 0;
        while (node && node !== row && depth++ < 10) {
          setActionStyle(state, node, 'width', '24px');
          setActionStyle(state, node, 'min-width', '24px');
          setActionStyle(state, node, 'max-width', '24px');
          setActionStyle(state, node, 'height', '24px');
          setActionStyle(state, node, 'min-height', '24px');
          setActionStyle(state, node, 'max-height', '24px');
          setActionStyle(state, node, 'flex', '0 0 24px');
          setActionStyle(state, node, 'box-sizing', 'border-box');
          setActionStyle(state, node, 'padding', '0');
          setActionStyle(state, node, 'margin', '0');
          setActionStyle(state, node, 'border', '0');
          setActionStyle(state, node, 'transform', 'none');
          setActionStyle(state, node, 'display', 'flex');
          setActionStyle(state, node, 'align-items', 'center');
          setActionStyle(state, node, 'justify-content', 'center');
          if (node.tagName === 'I') {
            setActionStyle(state, node, 'font-size', '24px');
            setActionStyle(state, node, 'line-height', '24px');
          }
          node = node.parentElement;
        }
      }
    }

    // Called by the write-only spring frame path; this helper reads no geometry.
    function applySearchRowFrame(state, width) {
      if (!state || !state.search || !state.inputFrame) return;
      var p = collapseProgress(width);
      var bar = state.inputFrame.parentElement;
      if (bar) {
        setActionStyle(state, bar, 'padding', '0 ' + mix(16, 12, p) + 'px');
        setActionStyle(state, bar, 'gap', mix(12, 0, p) + 'px');
        setActionStyle(state, bar, 'justify-content', p > .98 ? 'center' : 'flex-start');
      }
      setActionStyle(state, state.inputFrame, 'display', p > .98 ? 'none' : 'flex');
      setActionStyle(state, state.inputFrame, 'opacity', String(Math.pow(1 - p, 2)));
    }

    function styleSearchPortal(state, portal) {
      var railRight = dockLayout ? dockLayout.left + (layoutWidth || dockLayout.width) : expandedWidth;
      var available = Math.max(1, win.innerWidth - railRight - 16);
      var searchWidth = Math.min(420, available);
      var maxHeight = Math.max(1, win.innerHeight - 16);
      setActionStyle(state, portal, 'width', searchWidth + 'px');
      setActionStyle(state, portal, 'min-width', '0');
      setActionStyle(state, portal, 'max-width', searchWidth + 'px');
      setActionStyle(state, portal, 'box-sizing', 'border-box');
      setActionStyle(state, portal, 'max-height', maxHeight + 'px');
      setActionStyle(state, portal, 'overflow-y', 'auto');
      // This is the actual native history/guess/hot shell, separate from .mahkhHpk.
      var nativePanel = false;
      try { nativePanel = portal.matches('.sYw1LTOe.TZk3NEdv'); } catch (_) {}
      if (!nativePanel) return;
      setActionStyle(state, portal, 'height', 'auto');
      setActionStyle(state, portal, 'min-height', '0');
      setActionStyle(state, portal, 'overflow', 'hidden');
      var inner = null;
      var scroll = null;
      try {
        inner = portal.querySelector('.MhqtMkwi');
        scroll = inner && inner.querySelector('.jCxWc0bl');
      } catch (_) {}
      // Only these two proven sizing ancestors are changed. Native widget layouts
      // and their history/guess/hot item handlers remain entirely untouched.
      [inner, scroll].forEach(function (node) {
        if (!node) return;
        setActionStyle(state, node, 'width', '100%');
        setActionStyle(state, node, 'min-width', '0');
        setActionStyle(state, node, 'max-width', '100%');
        setActionStyle(state, node, 'height', 'auto');
        setActionStyle(state, node, 'min-height', '0');
        setActionStyle(state, node, 'box-sizing', 'border-box');
      });
      if (inner) {
        setActionStyle(state, inner, 'max-height', Math.max(1, maxHeight - 5) + 'px');
        setActionStyle(state, inner, 'overflow', 'hidden');
      }
      if (scroll) {
        setActionStyle(state, scroll, 'max-height', Math.max(1, maxHeight - 21) + 'px');
        setActionStyle(state, scroll, 'overflow-x', 'hidden');
        setActionStyle(state, scroll, 'overflow-y', 'auto');
        setActionStyle(state, scroll, 'overscroll-behavior', 'contain');
      }
    }

    function currentVideoDetail() {
      var node = null;
      try { node = doc.getElementById('dy-modal-video-container-waterFall'); } catch (_) {}
      if (!node || !node.isConnected) return null;
      try { if (!node.matches(DETAIL_SELECTOR)) return null; } catch (_) { return null; }
      return node;
    }

    function syncToggleVisibility() {
      if (!toggle || !toggle.isConnected) return;
      var detail = currentVideoDetail();
      var detailStyle = null;
      try { if (detail) detailStyle = win.getComputedStyle(detail); } catch (_) {}
      var detailShown = !!(detail && detail.getAttribute('hidden') === null && detail.getAttribute('aria-hidden') !== 'true' &&
        (!detailStyle || detailStyle.display !== 'none' && detailStyle.visibility !== 'hidden'));
      var blocked = destroyed || !activeNav || !visible(activeNav) || !!doc.fullscreenElement || detailShown;
      // A retained but CSS-hidden native detail must not keep the :has guard active.
      // With no detail mounted, remove the override so its next mount hides at once.
      if (detail && !detailShown) toggle.setAttribute('data-douyin-sidebar-layout-detail-clear', 'true');
      else toggle.removeAttribute('data-douyin-sidebar-layout-detail-clear');
      toggle.disabled = !!blocked;
      toggle.setAttribute('aria-hidden', blocked ? 'true' : 'false');
      if (blocked) {
        toggle.style.setProperty('visibility', 'hidden', 'important');
        toggle.style.setProperty('pointer-events', 'none', 'important');
      } else {
        // Do not force visible inline: CSS :has must be able to hide a new modal
        // during the interval before its first MutationObserver delivery.
        toggle.style.removeProperty('visibility');
        toggle.style.removeProperty('pointer-events');
      }
    }

    function rebindPresentationDetail() {
      var next = currentVideoDetail();
      if (next === observedDetailRoot) return false;
      observedDetailRoot = next;
      if (detailStateObserver) detailStateObserver.disconnect();
      if (detailStateObserver && next) {
        // Watch exact detail/ancestor visibility, never video-feed attributes.
        for (var node = next; node; node = node.parentElement) {
          detailStateObserver.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] });
          if (node === doc.body) break;
        }
      }
      return true;
    }

    function installPresentationGuard() {
      if (presentationFullscreenHandler) return;
      presentationFullscreenHandler = function () { syncToggleVisibility(); };
      if (doc.addEventListener) doc.addEventListener('fullscreenchange', presentationFullscreenHandler, false);
      var GuardObserver = win.MutationObserver;
      if (GuardObserver) {
        detailStateObserver = new GuardObserver(function () { syncToggleVisibility(); });
        detailDiscoveryObserver = new GuardObserver(function (mutations) {
          // Search only changed subtrees for the exact modal id; ordinary feed
          // mutations never trigger detail geometry or toggle state work.
          var relevant = false;
          for (var i = 0; i < mutations.length && !relevant; i++) {
            var changed = [];
            var mutation = mutations[i];
            Array.prototype.push.apply(changed, mutation.addedNodes || []);
            Array.prototype.push.apply(changed, mutation.removedNodes || []);
            for (var j = 0; j < changed.length; j++) {
              var candidate = changed[j];
              if (!candidate || candidate.nodeType !== 1) continue;
              if (candidate.id === 'dy-modal-video-container-waterFall') { relevant = true; break; }
              try { if (candidate.querySelector('#dy-modal-video-container-waterFall')) { relevant = true; break; } } catch (_) {}
            }
          }
          if (relevant && rebindPresentationDetail()) syncToggleVisibility();
        });
        detailDiscoveryObserver.observe(doc.body, { childList: true, subtree: true });
        rebindPresentationDetail();
      }
      syncToggleVisibility();
    }

    function destroyPresentationGuard() {
      if (detailDiscoveryObserver) detailDiscoveryObserver.disconnect();
      if (detailStateObserver) detailStateObserver.disconnect();
      detailDiscoveryObserver = null;
      detailStateObserver = null;
      observedDetailRoot = null;
      if (presentationFullscreenHandler && doc.removeEventListener) doc.removeEventListener('fullscreenchange', presentationFullscreenHandler, false);
      presentationFullscreenHandler = null;
    }

    function findSearch() {
      var input = null;
      var header = doc.getElementById('douyin-header');
      if (!header) return null;
      try { input = header.querySelector('[data-e2e="searchbar-input"]'); } catch (_) {}
      if (!input) return null;
      var root = null;
      try { root = input.closest('.ov6B8lHR'); } catch (_) {}
      if (!root) return null;
      var button = root.querySelector('[data-e2e="searchbar-button"]');
      if (!button) return null;
      return { root: root, input: input, button: button, triggerRoot: button, observerRoot: root.parentElement };
    }

    function moveSearch(found, index, navBox, collapsed) {
      moveAction({ key: 'search', label: '搜索' }, found, index, navBox, collapsed);
      var state = actionStates.search;
      state.search = found;
      if (!state.searchClickHandler) {
        state.originalPlaceholder = found.input.getAttribute('placeholder');
        found.input.setAttribute('placeholder', '搜索');
        state.searchClickHandler = function (event) {
          if (doc.body.getAttribute(BODY_STATE) !== 'collapsed' || event.target && inPopupTree(event.target)) return;
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          state.pendingFocus = true;
          setCollapsed(false);
        };
        state.root.addEventListener('click', state.searchClickHandler, true);
      }
      if (!state.searchPanelFocusHandler) {
        state.searchPanelFocusHandler = function () { syncActionPortals(state, state.shown !== false); };
        state.root.addEventListener('focusin', state.searchPanelFocusHandler, false);
      }
      var frame = found.input.parentElement;
      var bar = frame && frame.parentElement;
      state.inputFrame = frame;
      [frame, bar, bar && bar.parentElement].forEach(function (node) {
        if (!node) return;
        setActionStyle(state, node, 'min-width', '0');
        setActionStyle(state, node, 'max-width', '100%');
        setActionStyle(state, node, 'height', '40px');
        setActionStyle(state, node, 'box-sizing', 'border-box');
        setActionStyle(state, node, 'transition-property', 'none');
      });
      if (bar) {
        setActionStyle(state, bar, 'display', 'flex');
        setActionStyle(state, bar, 'align-items', 'center');
        setActionStyle(state, bar, 'border', '0');
        setActionStyle(state, bar, 'background', 'transparent');
      }
      if (frame) {
        setActionStyle(state, frame, 'flex', '1 1 0%');
        setActionStyle(state, frame, 'width', '0');
        setActionStyle(state, frame, 'order', '0');
        setActionStyle(state, frame, 'align-items', 'center');
        setActionStyle(state, frame, 'padding', '0');
        setActionStyle(state, frame, 'border', '0');
        setActionStyle(state, frame, 'background', 'transparent');
        setActionStyle(state, frame, 'overflow', 'hidden');
      }
      ['width', 'max-width'].forEach(function (name) { setActionStyle(state, found.input, name, '100%'); });
      setActionStyle(state, found.input, 'min-width', '0');
      setActionStyle(state, found.input, 'font-size', '16px');
      setActionStyle(state, found.input, 'line-height', '24px');
      setActionStyle(state, found.input, 'height', '40px');
      setActionStyle(state, found.input, 'padding', '0');
      setActionStyle(state, found.input, 'border', '0');
      setActionStyle(state, found.input, 'background', 'transparent');
      setActionStyle(state, found.input, 'color', 'rgba(255,255,255,.75)');
      setActionStyle(state, found.input, 'text-overflow', 'ellipsis');
      setActionStyle(state, found.input, 'box-sizing', 'border-box');
      setActionStyle(state, found.button, 'order', '-1');
      setActionStyle(state, found.button, 'flex', '0 0 24px');
      setActionStyle(state, found.button, 'width', '24px');
      setActionStyle(state, found.button, 'min-width', '24px');
      setActionStyle(state, found.button, 'max-width', '24px');
      setActionStyle(state, found.button, 'border', '0');
      setActionStyle(state, found.button, 'background', 'transparent');
      setActionStyle(state, found.button, 'color', 'rgba(255,255,255,.75)');
      setActionStyle(state, found.button, 'box-sizing', 'border-box');
      setActionStyle(state, found.button, 'transform', 'none');
      setActionStyle(state, found.button, 'left', '0');
      setActionStyle(state, found.button, 'height', '40px');
      setActionStyle(state, found.button, 'padding', '0');
      setActionStyle(state, found.button, 'justify-content', 'center');
      var magnifier = found.button.querySelector('svg');
      if (magnifier) {
        setActionStyle(state, magnifier, 'color', 'rgba(255,255,255,.75)');
        setActionStyle(state, magnifier, 'fill', 'currentColor');
        Array.prototype.forEach.call(magnifier.querySelectorAll('path'), function (path) {
          setActionStyle(state, path, 'fill', 'rgba(255,255,255,.75)');
        });
        setActionStyle(state, magnifier, 'width', '24px');
        setActionStyle(state, magnifier, 'height', '24px');
        setActionStyle(state, magnifier, 'flex', '0 0 24px');
        setActionStyle(state, magnifier, 'box-sizing', 'border-box');
        setActionStyle(state, magnifier, 'margin', '0');
        setActionStyle(state, magnifier, 'padding', '0');
      }
      var divider = null;
      try { divider = found.root.querySelector('.S5q6TZQt'); } catch (_) {}
      if (divider) setActionStyle(state, divider, 'display', 'none');
      if (state.labelNode) setActionStyle(state, state.labelNode, 'display', 'none');
      applyActionFrame(state, layoutWidth || navBox.width);
      applySearchRowFrame(state, layoutWidth || navBox.width);
      var header = doc.getElementById('douyin-header');
      var right = doc.getElementById('douyin-right-container');
      if (header && header.contains(found.root) && right) {
        extraLayoutState.header = header;
        setActionStyle(extraLayoutState, right, 'padding-top', '0');
        setActionStyle(extraLayoutState, right, '--header-height', '0px');
        setActionStyle(extraLayoutState, right, '--header-drag-height', '0px');
        var ancestor = found.root.parentElement;
        for (var depth = 0; ancestor && depth < 12; depth++, ancestor = ancestor.parentElement) {
          setActionStyle(extraLayoutState, ancestor, 'height', '0');
          setActionStyle(extraLayoutState, ancestor, 'min-height', '0');
          setActionStyle(extraLayoutState, ancestor, 'padding-top', '0');
          setActionStyle(extraLayoutState, ancestor, 'padding-bottom', '0');
          setActionStyle(extraLayoutState, ancestor, 'margin-top', '0');
          setActionStyle(extraLayoutState, ancestor, 'margin-bottom', '0');
          setActionStyle(extraLayoutState, ancestor, 'background', 'transparent');
          setActionStyle(extraLayoutState, ancestor, 'overflow', 'visible');
          setActionStyle(extraLayoutState, ancestor, 'pointer-events', 'none');
          if (ancestor === header) break;
        }
      }
    }

    function ensureActionDock() {
      if (actionDock && actionDock.isConnected && actionDockSpacer && actionDockSpacer.isConnected) return;
      actionDock = doc.createElement('div');
      actionDock.id = 'douyin-sidebar-layout-action-dock';
      actionDock.setAttribute('role', 'region');
      actionDock.setAttribute('aria-label', '侧栏快捷入口，可滚动查看更多');
      actionDock.setAttribute('tabindex', '0');
      actionDock.style.setProperty('position', 'fixed', 'important');
      actionDock.style.setProperty('z-index', '500', 'important');
      actionDock.style.setProperty('pointer-events', 'none', 'important');
      actionDock.style.setProperty('box-sizing', 'border-box', 'important');
      actionDock.style.setProperty('padding', '0', 'important');
      actionDock.style.setProperty('margin', '0', 'important');
      actionDock.style.setProperty('border', '0', 'important');
      actionDock.style.setProperty('background', 'transparent', 'important');
      actionDock.style.setProperty('overflow-x', 'hidden', 'important');
      actionDock.style.setProperty('overflow-y', 'auto', 'important');
      actionDock.style.setProperty('overscroll-behavior', 'contain', 'important');
      actionDock.style.setProperty('scrollbar-gutter', 'stable', 'important');
      actionDockSpacer = doc.createElement('div');
      actionDockSpacer.setAttribute('aria-hidden', 'true');
      actionDockSpacer.style.setProperty('width', '1px', 'important');
      actionDockSpacer.style.setProperty('min-width', '1px', 'important');
      actionDockSpacer.style.setProperty('pointer-events', 'none', 'important');
      actionDock.appendChild(actionDockSpacer);
      actionDockScrollHandler = function () { syncActionPositions(); };
      actionDock.addEventListener('scroll', actionDockScrollHandler, { passive: true });
      actionDock.addEventListener('keydown', function (event) {
        if (!actionDock || !event) return;
        var step = Math.max(42, (dockLayout && dockLayout.visibleRows || 3) * 42);
        if (event.key === 'PageDown' || event.key === 'ArrowDown') actionDock.scrollTop += event.key === 'ArrowDown' ? 42 : step;
        else if (event.key === 'PageUp' || event.key === 'ArrowUp') actionDock.scrollTop -= event.key === 'ArrowUp' ? 42 : step;
        else if (event.key === 'Home') actionDock.scrollTop = 0;
        else if (event.key === 'End') actionDock.scrollTop = actionDock.scrollHeight;
        else return;
        if (event.preventDefault) event.preventDefault();
      }, false);
      doc.body.appendChild(actionDock);
    }

    function removeActionDock() {
      if (actionDock && actionDockScrollHandler) actionDock.removeEventListener('scroll', actionDockScrollHandler, false);
      actionDockScrollHandler = null;
      if (actionDock && actionDock.parentElement) actionDock.parentElement.removeChild(actionDock);
      actionDock = null;
      actionDockSpacer = null;
      dockLayout = null;
    }

    function trackActionStyle(state, element) {
      if (!state || !element) return;
      if (!state.styleElements) state.styleElements = [];
      if (state.styleElements.indexOf(element) < 0) state.styleElements.push(element);
    }

    function setActionStyle(state, element, name, value) {
      if (!element || !element.style) return;
      trackActionStyle(state, element);
      setImportant(element, name, value);
    }

    function restoreOwnedStyles(state) {
      (state && state.styleElements || []).forEach(function (element) {
        var saved = element.__douyinSidebarStyle || {};
        Object.keys(saved).forEach(function (property) { restoreProperty(element, property); });
        try { delete element.__douyinSidebarStyle; } catch (_) {}
      });
      if (state) state.styleElements = [];
    }

    function actionPortalRoots(state) {
      var roots = [];
      function add(element) { if (element && roots.indexOf(element) < 0) roots.push(element); }
      if (!state || !state.root) return roots;
      var refs = [state.root];
      try { refs = refs.concat(Array.prototype.slice.call(state.root.querySelectorAll('[aria-describedby], [aria-controls], [aria-owns], [data-popupid]'))); } catch (_) {}
      for (var i = 0; i < refs.length; i++) {
        var values = ['aria-describedby', 'aria-controls', 'aria-owns', 'data-popupid'];
        for (var j = 0; j < values.length; j++) {
          var raw = refs[i].getAttribute(values[j]);
          if (!raw) continue;
          var ids = raw.split(/\s+/);
          for (var k = 0; k < ids.length; k++) {
            var target = null;
            try { target = doc.getElementById(ids[k]); } catch (_) {}
            if (!target || state.root.contains(target)) continue;
            var portal = null;
            try { portal = target.closest && target.closest('.semi-portal-inner'); } catch (_) {}
            if (portal) add(portal);
            else if (target.getAttribute('role') === 'menu' || target.getAttribute('role') === 'dialog') add(target);
          }
        }
      }
      if (state.key === 'avatar') {
        try { add(state.root.querySelector('.FYnN9uYV')); } catch (_) {}
      }
      if (state.key === 'notifications') {
        try { add(state.root.querySelector('.h4SyTldT')); } catch (_) {}
      }
      if (state.key === 'search') {
        var searchPanels = [];
        try { searchPanels = state.root.querySelectorAll('.mahkhHpk, .GySDQyGR > .sYw1LTOe.TZk3NEdv'); } catch (_) {}
        Array.prototype.forEach.call(searchPanels, add);
      }
      var fixed = [];
      try { fixed = state.root.querySelectorAll('[id]'); } catch (_) {}
      for (var q = 0; q < fixed.length; q++) {
        var style = null;
        try { style = win.getComputedStyle(fixed[q]); } catch (_) {}
        var box = rect(fixed[q]);
        if (style && style.position === 'fixed' && (box.left > win.innerWidth * 0.65 || fixed[q].id === 'pushListBoxId')) add(fixed[q]);
      }
      return roots;
    }

    function popupSize(element) {
      var best = rect(element);
      var descendants = [];
      try { descendants = element.querySelectorAll('[role="menu"], [role="dialog"], .semi-dropdown-wrapper, .semi-dropdown-menu, .semi-tooltip-content'); } catch (_) {}
      for (var i = 0; i < descendants.length; i++) {
        var box = rect(descendants[i]);
        if (box.width * box.height > best.width * best.height) best = box;
      }
      return best;
    }

    function paintActionPortals(state, shown) {
      if (!state || !state.frame) return;
      (state.portalFrames || []).forEach(function (record) {
        var portal = record.node;
        if (!portal.isConnected) return;
        var row = state.frame;
        var left = state.key === 'search' && dockLayout ? dockLayout.left + (layoutWidth || dockLayout.width) + 8 : row.left + row.width + (state.portalAnchorOverflow || 0) + 8;
        var portalWidth = record.width;
        if (state.key === 'search') {
          // Cached arithmetic keeps a narrow-window popup inside the viewport
          // while the rail changes width; no geometry is read in spring frames.
          portalWidth = Math.min(420, Math.max(1, win.innerWidth - left - 8));
          setActionStyle(state, portal, 'width', portalWidth + 'px');
          setActionStyle(state, portal, 'max-width', portalWidth + 'px');
        }
        if (left + portalWidth > win.innerWidth - 8) left = Math.max(8, row.left - portalWidth - 8);
        var top = Math.max(8, Math.min(row.top, win.innerHeight - Math.max(record.height, 24) - 8));
        setActionStyle(state, portal, 'left', Math.round(left - record.offsetLeft) + 'px');
        setActionStyle(state, portal, 'top', Math.round(top - record.offsetTop) + 'px');
        if (shown) {
          restoreProperty(portal, 'visibility');
          restoreProperty(portal, 'pointer-events');
        } else {
          setActionStyle(state, portal, 'visibility', 'hidden');
          setActionStyle(state, portal, 'pointer-events', 'none');
        }
      });
    }

    function syncActionPortals(state, shown) {
      if (!state || !state.root) return;
      var portals = actionPortalRoots(state);
      (state.portalRoots || []).forEach(function (portal) { if (portals.indexOf(portal) < 0 && portal && portal.isConnected) portals.push(portal); });
      state.portalRoots = portals;
      state.portalAnchorOverflow = portals.length && state.frame ? Math.max(0, rect(state.triggerRoot || state.root).right - state.frame.left - state.frame.width) : 0;
      state.portalFrames = [];
      portals.forEach(function (portal) {
        setActionStyle(state, portal, 'visibility', 'hidden');
        setActionStyle(state, portal, 'position', 'fixed');
        setActionStyle(state, portal, 'z-index', '2147483010');
        setActionStyle(state, portal, 'transform', 'none');
        setActionStyle(state, portal, 'transition-property', 'opacity');
        setActionStyle(state, portal, 'animation', 'none');
        setActionStyle(state, portal, 'right', 'auto');
        setActionStyle(state, portal, 'bottom', 'auto');
        if (state.key === 'search') styleSearchPortal(state, portal);
        if (state.key === 'avatar' || state.key === 'notifications') {
          setActionStyle(state, portal, 'max-height', Math.max(100, win.innerHeight - 16) + 'px');
          setActionStyle(state, portal, 'overflow-y', 'auto');
        }
        if (state.key === 'notifications') {
          var inner = portal.querySelector('.QwcgihzY');
          if (inner) {
            setActionStyle(state, inner, 'transform', 'none');
            setActionStyle(state, inner, 'transition-property', 'opacity');
            setActionStyle(state, inner, 'animation', 'none');
          }
        }
        var animated = [];
        try { animated = portal.querySelectorAll('.semi-dropdown-wrapper, .semi-dropdown-menu, .popShadowAnimation'); } catch (_) {}
        Array.prototype.forEach.call(animated, function (node) {
          setActionStyle(state, node, 'transition-property', 'opacity');
          setActionStyle(state, node, 'animation', 'none');
        });
        var outer = rect(portal);
        var size = popupSize(portal);
        state.portalFrames.push({ node: portal, width: size.width, height: size.height, offsetLeft: size.width > 0 ? size.left - outer.left : 0, offsetTop: size.height > 0 ? size.top - outer.top : 0 });
      });
      paintActionPortals(state, shown);
    }

    function syncActionPositions(readScroll) {
      if (!actionDock || !dockLayout) return;
      if (readScroll !== false) dockScrollTop = Number(actionDock.scrollTop) || 0;
      Object.keys(actionStates).forEach(function (key) {
        var state = actionStates[key];
        if (!state || !state.root || !state.root.isConnected) return;
        applyActionFrame(state, layoutWidth || dockLayout.width);
        var row = state.frame;
        var shown = state.control || row.top >= dockLayout.top - 0.5 && row.top + 40 <= dockLayout.top + dockLayout.height + 0.5;
        state.shown = shown;
        if (shown) {
          restoreProperty(state.root, 'visibility');
          setActionStyle(state, state.root, 'pointer-events', 'auto');
        } else {
          setActionStyle(state, state.root, 'visibility', 'hidden');
          setActionStyle(state, state.root, 'pointer-events', 'none');
        }
        paintActionPortals(state, shown);
      });
    }

    function ensureActionVisible(state) {
      if (!actionDock || !dockLayout || !state) return;
      var top = (state.index || 0) * dockLayout.stride;
      var bottom = top + 38;
      if (top < actionDock.scrollTop) actionDock.scrollTop = Math.floor(top / dockLayout.stride) * dockLayout.stride;
      else if (bottom > actionDock.scrollTop + actionDock.clientHeight) actionDock.scrollTop = Math.max(0, Math.ceil((bottom - actionDock.clientHeight) / dockLayout.stride) * dockLayout.stride);
      syncActionPositions();
    }

    function attachActionInteraction(state) {
      if (!state || state.interactionRoot === state.root) return;
      if (state.interactionRoot && state.wheelHandler) state.interactionRoot.removeEventListener('wheel', state.wheelHandler, false);
      if (state.interactionRoot && state.focusHandler) state.interactionRoot.removeEventListener('focusin', state.focusHandler, false);
      state.interactionRoot = state.root;
      state.wheelHandler = function (event) {
        if (!actionDock || !event || (actionDock.scrollHeight <= actionDock.clientHeight + 1)) return;
        if (event.target && (inPopupTree(event.target) || actionPortalRoots(state).some(function (portal) { return portal === event.target || portal.contains(event.target); }))) return;
        if (event.preventDefault) event.preventDefault();
        actionDock.scrollTop += event.deltaY || 42;
      };
      state.focusHandler = function () { ensureActionVisible(state); };
      state.root.addEventListener('wheel', state.wheelHandler, { passive: false });
      state.root.addEventListener('focusin', state.focusHandler, false);
    }

    function moveAction(action, found, index, navBox, collapsed) {
      var root = found.root;
      var old = actionStates[action.key];
      if (old && old.root !== root) restoreAction(old);
      if (!old || old.root !== root) {
        var labelNode = action.label ? findLabelNode(root, action.label) : null;
        old = actionStates[action.key] = {
          root: root,
          triggerRoot: found.triggerRoot || root,
          labelNode: labelNode,
          label: action.label,
          observerRoot: found.observerRoot || null,
          index: index,
          attributes: {
            row: root.getAttribute(ROW_ATTRIBUTE),
            title: root.getAttribute('title'),
            aria: root.getAttribute('aria-label'),
            label: labelNode && labelNode.getAttribute(LABEL_ATTRIBUTE)
          }
        };
        try { root.setAttribute(ROW_ATTRIBUTE, action.key); } catch (_) {}
        var accessibleName = action.label || '个人主页';
        try { if (!root.getAttribute('title')) root.setAttribute('title', accessibleName); } catch (_) {}
        try { if (!root.getAttribute('aria-label')) root.setAttribute('aria-label', accessibleName); } catch (_) {}
        if (labelNode) {
          try { labelNode.setAttribute(LABEL_ATTRIBUTE, action.key); } catch (_) {}
        }
      } else {
        old.triggerRoot = found.triggerRoot || old.triggerRoot || root;
        old.index = index;
        if (found.observerRoot && found.observerRoot.isConnected) old.observerRoot = found.observerRoot;
      }
      if (old && old.root === root && action.label && (!old.labelNode || !old.labelNode.isConnected || !root.contains(old.labelNode))) {
        if (old.labelNode) {
          restoreProperty(old.labelNode, 'display');
          try { delete old.labelNode.__douyinSidebarStyle; } catch (_) {}
        }
        old.labelNode = findLabelNode(root, action.label);
        old.attributes.label = old.labelNode && old.labelNode.getAttribute(LABEL_ATTRIBUTE);
        if (old.labelNode) {
          try { old.labelNode.setAttribute(LABEL_ATTRIBUTE, action.key); } catch (_) {}
        }
      }
      old.control = !!action.control;
      old.controlIndex = action.controlIndex || 0;
      old.key = action.key;
      // Keep every React-owned node and its original event boundary in place.
      // Normalize the complete path from the label/icon row to its outer root.
      if (!old.labelNode && (action.control || action.key === 'avatar')) {
        var label = doc.createElement('span');
        label.textContent = action.label || '个人主页';
        label.setAttribute(LABEL_ATTRIBUTE, action.key);
        (old.triggerRoot || root).appendChild(label);
        old.labelNode = label;
        old.ownedLabel = label;
      }
      var current = old.labelNode && old.labelNode.parentElement || old.triggerRoot;
      var depth = 0;
      while (current && depth++ < 12) {
        setActionStyle(old, current, 'display', 'flex');
        setActionStyle(old, current, 'flex-direction', 'row');
        setActionStyle(old, current, 'align-items', 'center');
        setActionStyle(old, current, 'justify-content', 'flex-start');
        setActionStyle(old, current, 'box-sizing', 'border-box');
        setActionStyle(old, current, 'min-width', '0');
        setActionStyle(old, current, 'margin', '0');
        if (current !== root) {
          setActionStyle(old, current, 'width', '100%');
          setActionStyle(old, current, 'height', '40px');
          setActionStyle(old, current, 'padding', '0');
        }
        if (current === root) break;
        current = current.parentElement;
      }
      var icons = [];
      try { icons = (old.labelNode && old.labelNode.parentElement || old.triggerRoot || root).querySelectorAll('svg, i, img'); } catch (_) {}
      for (var v = 0; v < icons.length; v++) {
        if (inPopupTree(icons[v])) continue;
        var iconBox = rect(icons[v]);
        if (iconBox.width > 48 || iconBox.height > 48) continue;
        setActionStyle(old, icons[v], 'width', '24px');
        setActionStyle(old, icons[v], 'height', '24px');
        setActionStyle(old, icons[v], 'flex-shrink', '0');
      }
      if (old.labelNode) {
        ['margin', 'padding'].forEach(function (p) { setActionStyle(old, old.labelNode, p, '0'); });
        setActionStyle(old, old.labelNode, 'font-size', '16px');
        setActionStyle(old, old.labelNode, 'color', 'rgba(255,255,255,.75)');
        setActionStyle(old, old.labelNode, 'line-height', '24px');
        setActionStyle(old, old.labelNode, 'white-space', 'nowrap');
        setActionStyle(old, old.labelNode, 'overflow', 'hidden');
        setActionStyle(old, old.labelNode, 'flex-shrink', '0');
        // The icon slot must not stretch with its header-era flex wrappers.
        var siblings = old.labelNode.parentElement && old.labelNode.parentElement.children || [];
        for (var n = 0; n < siblings.length; n++) {
          if (siblings[n] === old.labelNode || !hasNonTextVisual(siblings[n])) continue;
          var siblingBox = rect(siblings[n]);
          if (siblingBox.width > 80 || siblingBox.height > 60) continue;
          setActionStyle(old, siblings[n], 'width', '24px');
          setActionStyle(old, siblings[n], 'height', '24px');
          setActionStyle(old, siblings[n], 'min-width', '24px');
          setActionStyle(old, siblings[n], 'flex', '0 0 24px');
        }
      }
      old.badges = [];
      try {
        if (!old.control && action.key !== 'avatar' && action.key !== 'search') old.badges = Array.prototype.slice.call(root.querySelectorAll('.semi-badge, .zMTV2bxK')).filter(function (node) { return !inPopupTree(node) && !(node.closest && node.closest('#pushListBoxId')); }).map(function (node) { return { node: node, dots: Array.prototype.slice.call(node.children || []) }; });
      } catch (_) {}
      (old.badges || []).forEach(function (record) {
        setActionStyle(old, record.node, 'position', 'fixed');
        setActionStyle(old, record.node, 'right', 'auto');
        setActionStyle(old, record.node, 'bottom', 'auto');
        setActionStyle(old, record.node, 'transform', 'none');
        record.dots.forEach(function (dot) {
          setActionStyle(old, dot, 'left', '0');
          setActionStyle(old, dot, 'right', 'auto');
          setActionStyle(old, dot, 'top', '0');
          setActionStyle(old, dot, 'transform', 'none');
        });
      });
      setActionStyle(old, root, 'min-width', '0');
      setActionStyle(old, root, 'max-width', 'none');
      setActionStyle(old, root, 'min-height', '0');
      setActionStyle(old, root, 'padding', '0');
      if (old.control) setActionStyle(old, root, 'justify-content', 'center');
      else setActionStyle(old, root, 'height', '40px');
      if (old.labelNode && old.key !== 'search') {
        setActionStyle(old, old.labelNode, 'display', old.control ? 'none' : 'block');
        if (!old.control) setActionStyle(old, old.labelNode, 'width', 'auto');
      }
      setActionStyle(old, root, 'pointer-events', 'auto');
      setActionStyle(old, root, '-webkit-app-region', 'no-drag');
      setActionStyle(old, root, 'position', 'fixed');
      setActionStyle(old, root, 'right', 'auto');
      setActionStyle(old, root, 'bottom', 'auto');
      setActionStyle(old, root, 'z-index', '2147483000');
      setActionStyle(old, root, 'border', '0');
      setActionStyle(old, root, 'border-radius', '8px');
      setActionStyle(old, root, 'background', 'transparent');
      setActionStyle(old, root, 'box-shadow', 'none');
      setActionStyle(old, root, 'overflow', 'visible');
      setActionStyle(old, root, 'cursor', 'pointer');
      setActionStyle(old, root, 'text-align', 'left');
      setActionStyle(old, root, 'transition-property', 'none');
      attachActionInteraction(old);
      if (typeof normalizeActionIconSlots === 'function') normalizeActionIconSlots(old);
      applyActionFrame(old, layoutWidth || navBox.width);
    }

    function collapseProgress(width) {
      return Math.max(0, Math.min(1, (expandedWidth - width) / Math.max(1, expandedWidth - 72)));
    }

    function mix(a, b, p) { return a + (b - a) * p; }

    function applyActionFrame(state, width) {
      if (!state || !state.root || !dockLayout) return;
      var p = collapseProgress(width);
      var control = state.control;
      var rowWidth = control ? mix(32, 28, p) : mix(expandedWidth - 32, 48, p);
      var left = dockLayout.left + (width - rowWidth) / 2;
      var top = dockLayout.top + state.index * dockLayout.stride - dockScrollTop;
      if (control) {
        var i = state.controlIndex;
        left = dockLayout.left + mix(16 + i * 32, 6 + (i % 2) * 32, p);
        top = mix(win.innerHeight - 40, win.innerHeight - 68 + Math.floor(i / 2) * 32, p);
      }
      state.frame = { left: left, top: top, width: rowWidth, height: control ? mix(32, 28, p) : 40 };
      var root = state.root;
      setActionStyle(state, root, 'left', left + 'px');
      setActionStyle(state, root, 'top', top + 'px');
      setActionStyle(state, root, 'width', rowWidth + 'px');
      if (control) setActionStyle(state, root, 'height', (mix(32, 28, p)) + 'px');
      if (control) {
      } else if (state.key === 'search') {
        if (state.labelNode) setActionStyle(state, state.labelNode, 'display', 'none');
        if (state.inputFrame) {
          setActionStyle(state, state.inputFrame, 'display', p > .98 ? 'none' : 'flex');
          setActionStyle(state, state.inputFrame, 'opacity', String(Math.pow(1 - p, 2)));
        }
        if (state.search) {
          var searchBar = state.inputFrame && state.inputFrame.parentElement;
          if (searchBar) setActionStyle(state, searchBar, 'justify-content', p > .98 ? 'center' : 'flex-start');
          setActionStyle(state, state.search.button, 'margin-left', '0');
          setActionStyle(state, state.search.button, 'margin-right', '0');
        }
        if (typeof applySearchRowFrame === 'function') applySearchRowFrame(state, width);
      } else if (state.labelNode) {
        var parent = state.labelNode.parentElement;
        setActionStyle(state, parent, 'gap', mix(12, 0, p) + 'px');
        setActionStyle(state, parent, 'padding', '0 ' + mix(16, 12, p) + 'px');
        setActionStyle(state, state.labelNode, 'max-width', (80 * (1 - p)) + 'px');
        setActionStyle(state, state.labelNode, 'opacity', String(Math.pow(1 - p, 2)));
      }
      (state.badges || []).forEach(function (record) {
        setActionStyle(state, record.node, 'left', (left + mix(16, 12, p) + 20) + 'px');
        setActionStyle(state, record.node, 'top', (top + 4) + 'px');
      });
    }

    function restoreAction(old) {
      if (!old || !old.root) return;
      var root = old.root;
      if (old.searchClickHandler) root.removeEventListener('click', old.searchClickHandler, true);
      if (old.searchPanelFocusHandler) root.removeEventListener('focusin', old.searchPanelFocusHandler, false);
      if (old.search && old.search.input) {
        if (old.originalPlaceholder === null) old.search.input.removeAttribute('placeholder');
        else old.search.input.setAttribute('placeholder', old.originalPlaceholder);
      }
      if (old.interactionRoot && old.wheelHandler) old.interactionRoot.removeEventListener('wheel', old.wheelHandler, false);
      if (old.interactionRoot && old.focusHandler) old.interactionRoot.removeEventListener('focusin', old.focusHandler, false);
      if (old.ownedLabel && old.ownedLabel.parentElement) old.ownedLabel.parentElement.removeChild(old.ownedLabel);
      restoreOwnedStyles(old);
      if (old.labelNode) {
        restoreProperty(old.labelNode, 'display');
        try { delete old.labelNode.__douyinSidebarStyle; } catch (_) {}
      }
      try {
        var attrs = old.attributes || {};
        if (attrs.row === null || typeof attrs.row === 'undefined') root.removeAttribute(ROW_ATTRIBUTE); else root.setAttribute(ROW_ATTRIBUTE, attrs.row);
        if (attrs.title === null || typeof attrs.title === 'undefined') root.removeAttribute('title'); else root.setAttribute('title', attrs.title);
        if (attrs.aria === null || typeof attrs.aria === 'undefined') root.removeAttribute('aria-label'); else root.setAttribute('aria-label', attrs.aria);
        if (old.labelNode) {
          if (attrs.label === null || typeof attrs.label === 'undefined') old.labelNode.removeAttribute(LABEL_ATTRIBUTE); else old.labelNode.setAttribute(LABEL_ATTRIBUTE, attrs.label);
        }
      } catch (_) {}
    }

    function trackNavigationElement(state, element) {
      if (!state || !element) return;
      if (!state.elements) state.elements = [];
      if (state.elements.indexOf(element) < 0) state.elements.push(element);
    }

    function setNavigationStyle(state, element, property, value) {
      if (!element || !element.style) return;
      trackNavigationElement(state, element);
      setImportant(element, property, value);
    }

    function findRouteList(root, routeItems) {
      var reference = routeItems && routeItems.length ? routeItems[0] : null;
      if (!reference || !root) return null;
      var best = null;
      var bestArea = Infinity;
      var current = reference.parentElement;
      var steps = 0;
      while (current && current !== root.parentElement && steps++ < 12) {
        var box = rect(current);
        var count = 0;
        for (var i = 0; i < routeItems.length; i++) if (current.contains(routeItems[i])) count++;
        if (count >= Math.min(3, routeItems.length) && box.left >= -4 && box.left < 40 && box.width >= 64 && box.width <= 360 && box.height >= 80) {
          var area = box.width * box.height;
          if (area < bestArea) { best = current; bestArea = area; }
        }
        if (current === root) break;
        current = current.parentElement;
      }
      return best;
    }

    function findRouteScrollRoot(routeList, root) {
      var current = routeList;
      var steps = 0;
      while (current && steps++ < 10) {
        var style = null;
        try { style = win.getComputedStyle(current); } catch (_) {}
        if (style && (style.overflowY === 'auto' || style.overflowY === 'scroll')) return current;
        if (current === root) break;
        current = current.parentElement;
      }
      return routeList;
    }

    function limitNavigationHeight(root, top) {
      if (!navStyle || navStyle.root !== root || !navStyle.scrollRoot) return;
      if (top === null || typeof top === 'undefined') {
        restoreProperty(navStyle.scrollRoot, 'max-height');
        return;
      }
      var box = rect(navStyle.scrollRoot);
      var available = Math.max(0, Math.round(top - box.top - 12));
      setNavigationStyle(navStyle, navStyle.scrollRoot, 'max-height', available + 'px');
      setNavigationStyle(navStyle, navStyle.scrollRoot, 'overflow-y', 'auto');
    }

    function hasNonTextVisual(node) {
      try { if (node.querySelector('svg, img, video, canvas')) return true; } catch (_) {}
      var candidates = [node];
      try { candidates = candidates.concat(Array.prototype.slice.call(node.querySelectorAll('*'))); } catch (_) {}
      for (var i = 0; i < candidates.length; i++) {
        try {
          var style = win.getComputedStyle(candidates[i]);
          if (style && style.backgroundImage && style.backgroundImage !== 'none') return true;
          var before = win.getComputedStyle(candidates[i], ':before');
          var after = win.getComputedStyle(candidates[i], ':after');
          if (before && before.content && before.content !== 'none' && before.content !== 'normal' && before.content !== '""') return true;
          if (after && after.content && after.content !== 'none' && after.content !== 'normal' && after.content !== '""') return true;
        } catch (_) {}
      }
      return false;
    }

    function updateNavigation(root, routeItems, collapsed) {
      if (!navStyle || navStyle.root !== root) {
        if (navStyle) restoreNavigation(navStyle);
        expandedWidth = Math.max(120, Math.min(240, rect(root).width || 160));
        layoutWidth = expandedWidth;
        navStyle = { root: root, elements: [], routeItems: [], titleItems: [], shell: null, routeList: null, scrollRoot: null, widthNodes: [], rows: [], logos: [], footer: null, footerItems: [], needsMotionPrepare: true };
      }
      activeNav = root;
      navStyle.routeList = findRouteList(root, routeItems);
      navStyle.scrollRoot = findRouteScrollRoot(navStyle.routeList, root);
      var previousRowCount = navStyle.rows.length;
      var previousWidthNodeCount = navStyle.widthNodes.length;
      navStyle.rows = navStyle.rows.filter(function (row) { return row.item.isConnected; });
      navStyle.widthNodes = navStyle.widthNodes.filter(function (node) { return node.isConnected; });
      if (navStyle.rows.length !== previousRowCount || navStyle.widthNodes.length !== previousWidthNodeCount) navStyle.needsMotionPrepare = true;
      var previousShell = navStyle.shell;
      var current = root.parentElement;
      var depth = 0;
      while (current && current !== doc.body && depth++ < 6) {
        if (/header-ui/.test(String(current.className || ''))) { navStyle.shell = current; break; }
        current = current.parentElement;
      }
      if (navStyle.shell !== previousShell) navStyle.needsMotionPrepare = true;
      current = navStyle.routeList;
      depth = 0;
      while (current && depth++ < 12) {
        var box = rect(current);
        if (box.left < 40 && box.width >= 64 && box.width <= 360 && navStyle.widthNodes.indexOf(current) < 0) {
          navStyle.widthNodes.push(current);
          navStyle.needsMotionPrepare = true;
        }
        if (current === root) break;
        current = current.parentElement;
      }
      if (navStyle.widthNodes.indexOf(root) < 0) {
        navStyle.widthNodes.push(root);
        navStyle.needsMotionPrepare = true;
      }
      // Include fixed rail shells, including native footer, rather than clipping them.
      var descendants = [];
      try { descendants = root.querySelectorAll('div, a'); } catch (_) {}
      for (var n = 0; n < descendants.length; n++) {
        var element = descendants[n];
        var r = rect(element);
        var css = win.getComputedStyle(element);
        if (css.position === 'fixed' && r.left < 40 && r.width >= 120 && r.width <= 240 && r.height > 100 && navStyle.widthNodes.indexOf(element) < 0) {
          navStyle.widthNodes.push(element);
          navStyle.needsMotionPrepare = true;
        }
        if (css.position === 'fixed' && r.top < 8 && r.height >= 40 && r.height <= 100 && navStyle.logos.indexOf(element) < 0) {
          navStyle.logos.push(element);
          navStyle.needsMotionPrepare = true;
        }
      }
      routeItems.forEach(function (item) {
        var existing = null;
        navStyle.rows.some(function (row) { if (row.item === item) { existing = row; return true; } return false; });
        var anchor = item.tagName === 'A' ? item : item.querySelector('a');
        var children = anchor ? Array.prototype.slice.call(anchor.children) : [];
        if (existing && existing.anchor === anchor && existing.children.length === children.length && existing.children.every(function (child, i) { return child.node === children[i]; })) return;
        navStyle.needsMotionPrepare = true;
        var route = routeForElement(item);
        var row = { item: item, nodes: [], anchor: null, children: [] };
        var itemBox = rect(item);
        current = anchor || item;
        depth = 0;
        while (current && current !== navStyle.routeList && depth++ < 8) {
          var r = rect(current);
          if (r.height >= 20 && r.height <= 60 && Math.abs(r.top - itemBox.top) < 3) row.nodes.push(current);
          current = current.parentElement;
        }
        row.anchor = anchor;
        if (anchor) row.children = children.map(function (child) {
          var prior = existing && existing.children.filter(function (record) { return record.node === child; })[0];
          return { node: child, width: prior ? prior.width : Math.max(Number(child.scrollWidth) || 0, rect(child).width) };
        });
        if (route && !item.getAttribute('title')) { item.setAttribute('title', route.label); item.__douyinSidebarTitleAdded = true; navStyle.titleItems.push(item); }
        if (existing) navStyle.rows[navStyle.rows.indexOf(existing)] = row;
        else navStyle.rows.push(row);
      });
      try {
        var previousFooter = navStyle.footer;
        var previousFooterItems = navStyle.footerItems;
        navStyle.footer = doc.getElementById('panel-menu');
        navStyle.footerItems = navStyle.footer ? Array.prototype.slice.call(navStyle.footer.querySelectorAll('.XXWRlaaY, .FErLRYP4')) : [];
        var footerChanged = previousFooter !== navStyle.footer || previousFooterItems.length !== navStyle.footerItems.length;
        if (!footerChanged) for (var f = 0; f < navStyle.footerItems.length; f++) {
          if (previousFooterItems[f] !== navStyle.footerItems[f]) { footerChanged = true; break; }
        }
        if (footerChanged) navStyle.needsMotionPrepare = true;
      } catch (_) {}
    }

    function prepareNavigationMotionStyles() {
      if (!navStyle || !navStyle.needsMotionPrepare) return;
      navStyle.widthNodes.forEach(function (element) {
        setNavigationStyle(navStyle, element, 'min-width', '0');
        setNavigationStyle(navStyle, element, 'max-width', 'none');
        setNavigationStyle(navStyle, element, 'flex-grow', '0');
        setNavigationStyle(navStyle, element, 'flex-shrink', '0');
        setNavigationStyle(navStyle, element, 'box-sizing', 'border-box');
        setNavigationStyle(navStyle, element, 'transition-property', 'none');
      });
      navStyle.rows.forEach(function (row) {
        row.nodes.forEach(function (element) {
          setNavigationStyle(navStyle, element, 'min-width', '0');
          setNavigationStyle(navStyle, element, 'max-width', 'none');
          setNavigationStyle(navStyle, element, 'margin-left', 'auto');
          setNavigationStyle(navStyle, element, 'margin-right', 'auto');
          setNavigationStyle(navStyle, element, 'box-sizing', 'border-box');
          setNavigationStyle(navStyle, element, 'transition-property', 'none');
        });
        if (row.anchor) {
          setNavigationStyle(navStyle, row.anchor, 'padding-right', '0');
          row.children.forEach(function (child, index) {
            setNavigationStyle(navStyle, child.node, 'min-width', '0');
            setNavigationStyle(navStyle, child.node, 'max-width', 'none');
            setNavigationStyle(navStyle, child.node, 'flex-shrink', '0');
            if (index > 0) {
              setNavigationStyle(navStyle, child.node, 'overflow', 'hidden');
              setNavigationStyle(navStyle, child.node, 'margin-left', '0');
              setNavigationStyle(navStyle, child.node, 'margin-right', '0');
            }
          });
        }
      });
      navStyle.needsMotionPrepare = false;
    }

    function applyNavigationFrame(width) {
      if (!navStyle) return;
      var p = collapseProgress(width);
      if (p > 0) prepareNavigationMotionStyles();
      else navStyle.needsMotionPrepare = true;
      navStyle.widthNodes.forEach(function (element) {
        if (p === 0) {
          ['width', 'min-width', 'max-width', 'flex-basis', 'flex-grow', 'flex-shrink', 'box-sizing', 'transition-property'].forEach(function (property) { restoreProperty(element, property); });
          return;
        }
        setNavigationStyle(navStyle, element, 'width', width + 'px');
        setNavigationStyle(navStyle, element, 'flex-basis', width + 'px');
      });
      if (navStyle.shell) ['--navigation-width', '--navigation-expend-width'].forEach(function (property) {
        if (p === 0) restoreProperty(navStyle.shell, property);
        else setNavigationStyle(navStyle, navStyle.shell, property, width + 'px');
      });
      navStyle.rows.forEach(function (row) {
        if (p === 0) {
          row.nodes.concat(row.anchor ? [row.anchor] : [], row.children.map(function (child) { return child.node; })).forEach(function (element) {
            Object.keys(element.__douyinSidebarStyle || {}).forEach(function (property) { restoreProperty(element, property); });
          });
          return;
        }
        var rowWidth = mix(expandedWidth - 32, 48, p) + 'px';
        row.nodes.forEach(function (element) { setNavigationStyle(navStyle, element, 'width', rowWidth); });
        if (row.anchor) {
          setNavigationStyle(navStyle, row.anchor, 'padding-left', mix(16, 12, p) + 'px');
          row.children.forEach(function (child, index) {
            var childWidth = index === 0 ? mix(child.width || 36, 24, p) : child.width * (1 - p);
            setNavigationStyle(navStyle, child.node, 'width', childWidth + 'px');
            if (index > 0) setNavigationStyle(navStyle, child.node, 'opacity', String(Math.pow(1 - p, 2)));
          });
        }
      });
      navStyle.logos.forEach(function (element) {
        if (p === 0) { restoreProperty(element, 'opacity'); restoreProperty(element, 'visibility'); return; }
        setNavigationStyle(navStyle, element, 'opacity', String(1 - p));
        if (p > .98) setNavigationStyle(navStyle, element, 'visibility', 'hidden');
        else restoreProperty(element, 'visibility');
      });
      if (navStyle.footer && navStyle.footerItems.length) {
        var footer = navStyle.footer;
        setNavigationStyle(navStyle, footer, 'width', width + 'px');
        setNavigationStyle(navStyle, footer, 'height', mix(48, 112, p) + 'px');
        setNavigationStyle(navStyle, footer, 'bottom', mix(44, 76, p) + 'px');
        setNavigationStyle(navStyle, footer, 'padding', '0');
        navStyle.footerItems.forEach(function (element, i) {
          setNavigationStyle(navStyle, element, 'position', 'fixed');
          setNavigationStyle(navStyle, element, 'left', mix(24 + i * 40, 20, p) + 'px');
          setNavigationStyle(navStyle, element, 'top', mix(win.innerHeight - 84, win.innerHeight - 180 + i * 36, p) + 'px');
          setNavigationStyle(navStyle, element, 'margin', '0');
        });
      }
    }

    function renderLayoutFrame(width, settled) {
      if (destroyed || !activeNav || !activeNav.isConnected) return;
      layoutWidth = width;
      animationActive = !settled;
      applyNavigationFrame(width);
      if (dockLayout && actionDock) {
        dockLayout.width = width;
        setImportant(actionDock, 'width', width + 'px');
        syncActionPositions(false);
      }
      if (toggle) setImportant(toggle, 'left', ((dockLayout ? dockLayout.left : 0) + mix(expandedWidth - 42, 20, collapseProgress(width))) + 'px');
      if (settled && actionStates.search && actionStates.search.pendingFocus) {
        var searchState = actionStates.search;
        searchState.pendingFocus = false;
        win.setTimeout(function () {
          if (destroyed || actionStates.search !== searchState || doc.body.getAttribute(BODY_STATE) === 'collapsed') return;
          try { searchState.search.input.focus({ preventScroll: true }); } catch (_) { try { searchState.search.input.focus(); } catch (_) {} }
        }, 0);
      }
      if (settled && deferredRefresh) { deferredRefresh = false; scheduleRefresh(); }
    }

    function restoreNavigation(state) {
      if (!state) return;
      (state.elements || []).forEach(function (element) {
        var saved = element.__douyinSidebarStyle || {};
        Object.keys(saved).forEach(function (property) { restoreProperty(element, property); });
        try { delete element.__douyinSidebarStyle; } catch (_) {}
      });
      (state.titleItems || []).forEach(function (item) {
        try { if (item.__douyinSidebarTitleAdded) item.removeAttribute('title'); delete item.__douyinSidebarTitleAdded; } catch (_) {}
      });
      state.elements = [];
      state.titleItems = [];
      state.routeItems = [];
      state.shell = null;
      state.routeList = null;
      state.scrollRoot = null;
    }

    function suspendLayout() {
      if (spring) spring.destroy();
      spring = null;
      Object.keys(actionStates).forEach(function (key) { restoreAction(actionStates[key]); });
      actionStates = Object.create(null);
      restoreExtraLayout();
      animationActive = false;
      deferredRefresh = false;
      hiddenRouteLabels.forEach(function (record) {
        try { record.node.removeAttribute(LABEL_ATTRIBUTE); } catch (_) {}
        restoreProperty(record.node, 'display');
        try { delete record.node.__douyinSidebarStyle; } catch (_) {}
      });
      hiddenRouteLabels = [];
      if (navStyle) restoreNavigation(navStyle);
      navStyle = null;
      navLayoutParts = null;
      removeActionDock();
      activeNav = null;
      headerObserverRoots = [];
      actionProbeComplete = false;
      if (toggle && toggle.parentElement) toggle.parentElement.removeChild(toggle);
      toggle = null;
      if (api) api.toggle = null;
    }

    function rebindObserver() {
      if (!observer) return;
      var desired = [];
      function add(node, subtree) {
        if (!node || !node.isConnected) return;
        for (var i = 0; i < desired.length; i++) if (desired[i].node === node) {
          desired[i].subtree = desired[i].subtree || subtree;
          return;
        }
        desired.push({ node: node, subtree: !!subtree });
      }
      add(doc.documentElement, false);
      add(doc.body, false);
      try { add(doc.querySelector('#root'), false); } catch (_) {}
      if (activeNav) add(activeNav, true);
      headerObserverRoots.forEach(function (root) {
        add(root, true);
        if (root.parentElement) add(root.parentElement, false);
      });
      Object.keys(actionStates).forEach(function (key) {
        var state = actionStates[key];
        if (state && state.observerRoot && state.observerRoot.isConnected) add(state.observerRoot, true);
        if (state && state.root) add(state.root, true);
        (state && state.portalRoots || []).forEach(function (portal) { add(portal, true); });
      });
      var unchanged = desired.length === observedRoots.length;
      if (unchanged) for (var j = 0; j < desired.length; j++) {
        if (desired[j].node !== observedRoots[j].node || desired[j].subtree !== observedRoots[j].subtree) { unchanged = false; break; }
      }
      if (unchanged) return;
      observer.disconnect();
      observedRoots = desired;
      desired.forEach(function (entry) {
        observer.observe(entry.node, {
          childList: true, subtree: entry.subtree, attributes: true,
          attributeFilter: ['class', 'aria-describedby', 'aria-controls', 'aria-owns', 'data-popupid']
        });
      });
    }

    function ensureNavProbe() {
      if (destroyed || navProbeTimer !== null) return;
      // Poll only while the sidebar is absent or disconnected; this catches a
      // React remount without observing the entire video-feed subtree.
      navProbeTimer = win.setInterval(function () {
        if (destroyed) {
          win.clearInterval(navProbeTimer);
          navProbeTimer = null;
          return;
        }
        var needsRefresh = !activeNav || !activeNav.isConnected || !visible(activeNav) || !actionProbeComplete;
        if (!needsRefresh) {
          Object.keys(actionStates).some(function (key) {
            if (actionStates[key] && actionStates[key].root && !actionStates[key].root.isConnected) needsRefresh = true;
            return needsRefresh;
          });
        }
        if (!needsRefresh) {
          headerObserverRoots.some(function (root) {
            if (!root.isConnected) needsRefresh = true;
            return needsRefresh;
          });
        }
        if (needsRefresh) refresh();
      }, 2200);
    }

    function setCollapsed(collapsed) {
      doc.body.setAttribute(BODY_STATE, collapsed ? 'collapsed' : 'expanded');
      if (toggle) {
        toggle.textContent = '';
        var title = collapsed ? '展开导航栏' : '收起导航栏';
        toggle.setAttribute('title', title);
        toggle.setAttribute('aria-label', title);
        toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      }
      if (spring) spring.setTarget(collapsed ? 72 : expandedWidth, layoutWidth || expandedWidth);
      else renderLayoutFrame(collapsed ? 72 : expandedWidth, true);
    }

    function ensureToggle() {
      if (toggle && toggle.isConnected) { syncToggleVisibility(); return toggle; }
      toggle = doc.getElementById(TOGGLE_ID);
      if (toggle) return toggle;
      toggle = doc.createElement('button');
      toggle.id = TOGGLE_ID;
      toggle.type = 'button';
      toggle.setAttribute('title', '收起导航栏');
      toggle.setAttribute('aria-label', '收起导航栏');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.textContent = '';
      toggle.style.setProperty('position', 'fixed', 'important');
      toggle.style.setProperty('top', '10px', 'important');
      toggle.style.setProperty('width', '32px', 'important');
      toggle.style.setProperty('height', '32px', 'important');
      toggle.style.setProperty('padding', '0', 'important');
      toggle.style.setProperty('display', 'grid', 'important');
      toggle.style.setProperty('place-items', 'center', 'important');
      toggle.style.setProperty('border', '0', 'important');
      toggle.style.setProperty('border-radius', '50%', 'important');
      toggle.style.setProperty('background', 'transparent', 'important');
      toggle.style.setProperty('box-shadow', 'none', 'important');
      toggle.style.setProperty('appearance', 'none', 'important');
      toggle.style.setProperty('-webkit-app-region', 'no-drag', 'important');
      toggle.style.setProperty('color', '#f4f4f5', 'important');
      toggle.style.setProperty('font-size', '0', 'important');
      toggle.style.setProperty('cursor', 'pointer', 'important');
      toggle.style.setProperty('z-index', '501', 'important');
      toggle.addEventListener('click', function (event) {
        if (event && event.preventDefault) event.preventDefault();
        if (event && event.stopPropagation) event.stopPropagation();
        syncToggleVisibility();
        if (toggle.disabled) return;
        setCollapsed(doc.body.getAttribute(BODY_STATE) !== 'collapsed');
      }, true);
      doc.body.appendChild(toggle);
      if (api) api.toggle = toggle;
      syncToggleVisibility();
      return toggle;
    }

    function installStyles() {
      if (doc.getElementById(STYLE_ID)) return;
      var style = doc.createElement('style');
      ownedStyle = style;
      style.id = STYLE_ID;
      style.textContent =
        '[data-douyin-sidebar-layout-hidden="true"]{display:none!important;}' +
        '[' + ROW_ATTRIBUTE + '="recharge"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="wallpaper"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="notifications"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="messages"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="upload"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="avatar"]:hover{' +
          'background-color:rgba(255,255,255,.09)!important;' +
        '}' +
        '#' + TOGGLE_ID + '::before{content:"";display:block;width:8px;height:8px;box-sizing:border-box;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateX(1px) rotate(135deg);pointer-events:none;}' +
        '#' + TOGGLE_ID + '[aria-expanded="false"]::before{transform:translateX(-1px) rotate(-45deg);}' +
        '#' + TOGGLE_ID + ':hover{background:rgba(255,255,255,.09)!important;}' +
        '#' + TOGGLE_ID + ':focus-visible{outline:2px solid rgba(255,255,255,.7);outline-offset:2px;}' +
        'body:has(' + DETAIL_SELECTOR + ':not([hidden]):not([aria-hidden="true"])) #' + TOGGLE_ID + ':not([data-douyin-sidebar-layout-detail-clear="true"]){visibility:hidden!important;pointer-events:none!important;}' +
        '[' + ROW_ATTRIBUTE + '="close"]:hover{background:rgba(220,45,65,.65)!important;}';
      (doc.head || doc.documentElement).appendChild(style);
    }

    function refresh() {
      if (destroyed || !doc.body || !doc.documentElement) return null;
      updateHiddenEntries();
      var routeItems = getRouteItems();
      var nav = findNavigation(routeItems);
      if (!nav) {
        suspendLayout();
        rebindObserver();
        ensureNavProbe();
        return null;
      }
      var collapsed = doc.body.getAttribute(BODY_STATE) === 'collapsed';
      activeNav = nav;
      updateNavigation(nav, routeItems, collapsed);
      var navBox = rect(nav);
      var navBottom = navBox.top;
      routeItems.forEach(function (item) { var box = rect(item); if (box.bottom > navBottom && box.left < 300) navBottom = box.bottom; });

      var toolbarGroup = findToolbarGroup();
      var foundActions = [];
      ACTIONS.forEach(function (action) {
        var saved = actionStates[action.key];
        var found = saved && saved.root && saved.root.isConnected && saved.root.getAttribute(ROW_ATTRIBUTE) === action.key
          ? { root: saved.root, triggerRoot: saved.triggerRoot, labelNode: saved.labelNode, observerRoot: saved.observerRoot, box: rect(saved.root) }
          : findVisibleAction(action.label, toolbarGroup);
        if (found) foundActions.push({ action: action, found: found });
      });
      var savedAvatar = actionStates.avatar;
      var avatar = savedAvatar && savedAvatar.root && savedAvatar.root.isConnected && savedAvatar.root.getAttribute(ROW_ATTRIBUTE) === 'avatar'
        ? { root: savedAvatar.root, triggerRoot: savedAvatar.triggerRoot, labelNode: null, observerRoot: savedAvatar.observerRoot, box: rect(savedAvatar.root) }
        : findAvatarAction(toolbarGroup);
      if (avatar) foundActions.push({ action: { key: 'avatar', label: '' }, found: avatar });
      var search = findSearch();
      if (search) foundActions.push({ action: { key: 'search', label: '搜索' }, found: search });
      actionProbeComplete = ACTIONS.every(function (action) { return foundActions.some(function (item) { return item.action.key === action.key; }); });
      var foundControls = [];
      windowControls.forEach(function (action, controlIndex) {
        var old = actionStates[action.key];
        var marker = null;
        try { marker = doc.querySelector(action.selector); } catch (_) {}
        if (!marker) return;
        var controlRoot = action.key === 'pin' ? marker.parentElement : marker;
        action.controlIndex = controlIndex;
        foundControls.push({ action: action, found: { root: controlRoot, triggerRoot: controlRoot, observerRoot: toolbarGroup } });
      });
      headerObserverRoots = [];
      foundActions.forEach(function (item) {
        var root = item.found.observerRoot;
        if (root && root.isConnected && headerObserverRoots.indexOf(root) < 0) headerObserverRoots.push(root);
      });

      ensureActionDock();
      var bottom = Math.max(8, win.innerHeight - (navStyle.footerItems && navStyle.footerItems.length ? 196 : foundControls.length ? 84 : 12));
      var minRows = Math.min(3, Math.max(1, foundActions.length));
      var dockTop = Math.max(navBox.top + 96, Math.min(Math.max(navBottom + 2, navBox.top + 96), bottom - minRows * 42));
      dockTop = Math.max(8, Math.min(dockTop, bottom - 42));
      var visibleRows = Math.max(1, Math.min(foundActions.length || 1, Math.floor((bottom - dockTop) / 42)));
      var dockHeight = Math.max(38, visibleRows * 42);
      var dockWidth = layoutWidth || navBox.width;
      var dockLeft = Math.round(navBox.left);
      dockLayout = { top: Math.round(dockTop), left: dockLeft, width: Math.round(dockWidth), height: Math.round(dockHeight), visibleRows: visibleRows, stride: 42 };
      actionDock.style.setProperty('left', dockLayout.left + 'px', 'important');
      actionDock.style.setProperty('top', dockLayout.top + 'px', 'important');
      actionDock.style.setProperty('width', dockLayout.width + 'px', 'important');
      actionDock.style.setProperty('height', dockLayout.height + 'px', 'important');
      actionDockSpacer.style.setProperty('height', Math.max(1, foundActions.length) * dockLayout.stride + 'px', 'important');
      if (actionDock.scrollTop > actionDock.scrollHeight - actionDock.clientHeight) actionDock.scrollTop = Math.max(0, actionDock.scrollHeight - actionDock.clientHeight);
      dockScrollTop = Number(actionDock.scrollTop) || 0;
      limitNavigationHeight(nav, dockLayout.top);
      foundActions.forEach(function (item, index) {
        if (item.action.key === 'search') moveSearch(item.found, index, navBox, collapsed);
        else moveAction(item.action, item.found, index, navBox, collapsed);
      });

      foundControls.forEach(function (item, index) { moveAction(item.action, item.found, index, navBox, collapsed); });
      if (foundControls.length) {
        var controlsState = actionStates[foundControls[0].action.key];
        var separator = null;
        try { separator = doc.querySelector('#douyin-header-menuCt .eOTr980Y'); } catch (_) {}
        if (separator) setActionStyle(controlsState, separator, 'display', 'none');
      }
      var activeKeys = foundActions.concat(foundControls).map(function (item) { return item.action.key; });
      Object.keys(actionStates).forEach(function (key) {
        if (activeKeys.indexOf(key) < 0) { restoreAction(actionStates[key]); delete actionStates[key]; }
      });

      syncActionPositions();
      Object.keys(actionStates).forEach(function (key) { syncActionPortals(actionStates[key], actionStates[key].shown !== false); });
      var button = ensureToggle();
      var nextTitle = collapsed ? '展开导航栏' : '收起导航栏';
      button.textContent = '';
      button.setAttribute('title', nextTitle);
      button.setAttribute('aria-label', nextTitle);
      button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      var buttonWidth = 32;
      var buttonX = collapsed ? navBox.left + (72 - buttonWidth) / 2 : navBox.left + Math.max(8, navBox.width - buttonWidth - 10);
      button.style.setProperty('left', Math.round(buttonX) + 'px', 'important');
      button.style.setProperty('right', 'auto', 'important');
      button.style.setProperty('display', 'grid', 'important');
      syncToggleVisibility();
      installStyles();
      if (api) api.toggle = toggle;
      if (!spring) spring = createSidebarSpring(win, renderLayoutFrame);
      spring.setTarget(collapsed ? 72 : expandedWidth, layoutWidth || expandedWidth);
      rebindObserver();
      if (playerMotion) playerMotion.refresh();
      return { version: VERSION, collapsed: collapsed, routes: routeItems.length, actions: activeKeys, navigationWidth: Math.round(navBox.width) };
    }

    function scheduleRefresh() {
      if (destroyed || refreshTimer !== null) return;
      refreshTimer = win.setTimeout(function () {
        refreshTimer = null;
        if (animationActive) { deferredRefresh = true; return; }
        refresh();
      }, 180);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (spring) spring.destroy();
      spring = null;
      if (observer) observer.disconnect();
      observer = null;
      observedRoots = [];
      if (refreshTimer !== null) { win.clearTimeout(refreshTimer); refreshTimer = null; }
      if (navProbeTimer !== null) { win.clearInterval(navProbeTimer); navProbeTimer = null; }
      if (resizeHandler) win.removeEventListener('resize', resizeHandler, false);
      resizeHandler = null;
      if (playerMotion) playerMotion.destroy();
      playerMotion = null;
      destroyPresentationGuard();
      suspendLayout();
      if (ownedStyle && ownedStyle.parentElement) ownedStyle.parentElement.removeChild(ownedStyle);
      ownedStyle = null;
      if (originalBodyState === null) doc.body.removeAttribute(BODY_STATE);
      else doc.body.setAttribute(BODY_STATE, originalBodyState);
      if (api) { api.destroyed = true; api.toggle = null; }
      try { if (win.__DOUYIN_SIDEBAR_LAYOUT__ === api) win.__DOUYIN_SIDEBAR_LAYOUT__ = null; } catch (_) {}
    }

    function popupMutationOwner(mutation) {
      var candidates = [];
      if (mutation && mutation.target) candidates.push(mutation.target);
      var addedNodes = mutation && mutation.addedNodes || [];
      for (var i = 0; i < addedNodes.length; i++) if (addedNodes[i]) candidates.push(addedNodes[i]);
      var popupSignal = candidates.some(function (node) { return inPopupTree(node); });
      var referenceMutation = mutation && (mutation.attributeName === 'aria-describedby' || mutation.attributeName === 'aria-controls' || mutation.attributeName === 'aria-owns' || mutation.attributeName === 'data-popupid');
      if (!popupSignal && !referenceMutation) return null;

      function contains(outer, inner) {
        try { return outer === inner || !!(outer && outer.contains && outer.contains(inner)); } catch (_) { return false; }
      }
      var keys = Object.keys(actionStates);
      for (var k = 0; k < keys.length; k++) {
        var directState = actionStates[keys[k]];
        if (!directState || !directState.root) continue;
        for (var c = 0; c < candidates.length; c++) {
          if (contains(directState.root, candidates[c])) return directState;
          var portals = directState.portalRoots || [];
          for (var q = 0; q < portals.length; q++) {
            if (contains(portals[q], candidates[c]) || contains(candidates[c], portals[q])) return directState;
          }
        }
      }

      if (!popupSignal) return null;
      var popupIds = Object.create(null);
      function collectIds(node) {
        if (!node || (!node.tagName && node.nodeType !== 1)) return;
        var id = node.getAttribute && node.getAttribute('id');
        if (id) popupIds[id] = true;
        var descendants = [];
        try { descendants = node.querySelectorAll('[id]'); } catch (_) {}
        for (var d = 0; d < descendants.length; d++) {
          id = descendants[d].getAttribute('id');
          if (id) popupIds[id] = true;
        }
      }
      candidates.forEach(function (node) { if (inPopupTree(node)) collectIds(node); });
      if (!Object.keys(popupIds).length) return null;

      var owner = null;
      for (var s = 0; s < keys.length; s++) {
        var state = actionStates[keys[s]];
        if (!state || !state.root) continue;
        var refs = [state.root];
        try { refs = refs.concat(Array.prototype.slice.call(state.root.querySelectorAll('[aria-describedby], [aria-controls], [aria-owns], [data-popupid]'))); } catch (_) {}
        var matchesReference = refs.some(function (element) {
          return ['aria-describedby', 'aria-controls', 'aria-owns', 'data-popupid'].some(function (name) {
            var raw = element.getAttribute(name);
            return !!(raw && raw.split(/\s+/).some(function (id) { return popupIds[id]; }));
          });
        });
        if (matchesReference) {
          if (owner) return null;
          owner = state;
        }
      }
      return owner;
    }

    var Observer = win.MutationObserver;
    if (Observer) {
      observer = new Observer(function (mutations) {
        var popupStates = [];
        var refreshNeeded = false;
        for (var i = 0; i < mutations.length; i++) {
          var mutation = mutations[i];
          var owner = popupMutationOwner(mutation);
          if (owner) {
            if (popupStates.indexOf(owner) < 0) popupStates.push(owner);
            continue;
          }
          var candidates = [mutation.target];
          var added = mutation.addedNodes || [];
          for (var n = 0; n < added.length; n++) if (added[n]) candidates.push(added[n]);
          var popupOnlyMutation = candidates.some(function (node) { return inPopupTree(node); });
          if (popupOnlyMutation) continue;
          var target = mutation.target;
          if (toggle && target && (target === toggle || toggle.contains(target))) continue;
          refreshNeeded = true;
        }
        // Only the owning native action is measured and repositioned. Unrelated
        // portal class churn no longer walks every action state before painting.
        popupStates.forEach(function (state) { syncActionPortals(state, state.shown !== false); });
        if (refreshNeeded) scheduleRefresh();
      });
    }
    resizeHandler = scheduleRefresh;
    win.addEventListener('resize', resizeHandler, { passive: true });
    api = { version: VERSION, destroyed: false, refresh: refresh, destroy: destroy, toggle: toggle, getNavigation: function () { return activeNav; } };
    win.__DOUYIN_SIDEBAR_LAYOUT__ = api;
    installPresentationGuard();
    installStyles();
    ensureToggle();
    refresh();
    rebindObserver();
    ensureNavProbe();
    if (typeof playerMotionFactory === 'function' && doc.addEventListener && doc.removeEventListener) playerMotion = playerMotionFactory(win, doc);
    return api;
  }

  if (typeof module === 'object' && module.exports && typeof window === 'undefined') {
    module.exports = installInPage;
    module.exports.createPlayerMotion = createPlayerMotion;
    return;
  }
  try {
    var electron = require('electron');
    electron.webFrame.executeJavaScript('(' + installInPage.toString() + ')(window,document,(' + createPlayerMotion.toString() + '));').catch(function (error) {
      try { console.warn('[Douyin Sidebar Layout] renderer injection failed:', error && error.message); } catch (_) {}
    });
  } catch (error) {
    try { console.warn('[Douyin Sidebar Layout] Electron webFrame is unavailable:', error && error.message); } catch (_) {}
  }
})();
