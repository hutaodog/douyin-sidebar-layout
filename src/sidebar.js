/*
 * Douyin PC sidebar layout
 * This file is appended to Douyin's existing preload.js by install.ps1.
 * All renderer-side UI work is injected through Electron webFrame into the
 * Douyin page's main world so React click handling continues to work.
 */
;(function () {
  'use strict';

  function installInPage(win, doc) {
    'use strict';
    win = win || window;
    doc = doc || document;

    var VERSION = '1.1.1';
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
      { key: 'recharge', label: '充钻石' },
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
    var ownedStyle = null;
    var originalBodyState = null;
    var actionProbeComplete = false;
    var actionDock = null;
    var actionDockSpacer = null;
    var actionDockScrollHandler = null;
    var dockLayout = null;
    var navLayoutParts = null;

    if (!/^(?:www\.)?douyin\.com$/i.test(String(win.location && win.location.hostname || ''))) return null;
    if (!doc) return null;
    if (!doc.body || !doc.documentElement) {
      var retry = function () {
        if (doc.body && doc.documentElement) installInPage(win, doc);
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
      element.style.setProperty(name, value, 'important');
    }

    function restoreProperty(element, name) {
      if (!element || !element.style || !element.__douyinSidebarStyle || !element.__douyinSidebarStyle[name]) return;
      var saved = element.__douyinSidebarStyle[name];
      if (saved.present) element.style.setProperty(name, saved.value, saved.priority);
      else element.style.removeProperty(name);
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
      if (!menu || !visible(menu)) return null;
      var groups = [];
      try { groups = menu.querySelectorAll('.GLoxxgrP'); } catch (_) {}
      for (var i = 0; i < groups.length; i++) {
        var group = groups[i];
        if (!visible(group) || group.closest && group.closest('.semi-portal')) continue;
        var box = rect(group);
        if (box.top < -8 || box.top > 100 || box.left < -4 || box.right > win.innerWidth + 4) continue;
        var mapped = 0;
        ACTIONS.forEach(function (action) {
          if (findActionComponent(group, action.label)) mapped++;
        });
        if (mapped >= 3) return group;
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
      try { return !!(node.closest && node.closest('.semi-portal,[role="menu"],[role="menuitem"],.semi-dropdown')); }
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
        if (box.top < -8 || box.top > 110 || box.left < -4 || box.right > win.innerWidth + 4 || box.width < 1 || box.width > 150 || box.height < 1 || box.height > 90) continue;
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
          if (!avatarMarker || !visible(image) || box.top < -6 || box.top > 72 || box.left < win.innerWidth * 0.80 || box.width < 18 || box.width > 70 || box.height < 18 || box.height > 70) continue;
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

    function ensureActionDock() {
      if (actionDock && actionDock.isConnected && actionDockSpacer && actionDockSpacer.isConnected) return;
      actionDock = doc.createElement('div');
      actionDock.id = 'douyin-sidebar-layout-action-dock';
      actionDock.setAttribute('role', 'region');
      actionDock.setAttribute('aria-label', '侧栏快捷入口，可滚动查看更多');
      actionDock.setAttribute('tabindex', '0');
      actionDock.style.setProperty('position', 'fixed', 'important');
      actionDock.style.setProperty('z-index', '2147482990', 'important');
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

    function syncActionPortals(state, shown) {
      if (!state || !state.root) return;
      var triggerBox = rect(state.triggerRoot || state.root);
      var portals = actionPortalRoots(state);
      (state.portalRoots || []).forEach(function (portal) { if (portals.indexOf(portal) < 0 && portal && portal.isConnected) portals.push(portal); });
      portals.forEach(function (portal) {
        if (!state.portalRoots) state.portalRoots = [];
        if (state.portalRoots.indexOf(portal) < 0) state.portalRoots.push(portal);
        // Keep child animation/translation intact and compensate on its outer
        // portal: Douyin 8.8.0 offsets the upload wrapper by -60% and 50px.
        setActionStyle(state, portal, 'position', 'fixed');
        setActionStyle(state, portal, 'transform', 'none');
        var outerBox = rect(portal);
        var size = popupSize(portal);
        var rowBox = rect(state.root);
        var left = Math.max(triggerBox.right, rowBox.right) + 8;
        if (size.width > 0 && left + size.width > win.innerWidth - 8) left = Math.max(8, rowBox.left - size.width - 8);
        var top = Math.max(8, Math.min(triggerBox.top, win.innerHeight - Math.max(size.height, 24) - 8));
        var offsetLeft = size.width > 0 ? size.left - outerBox.left : 0;
        var offsetTop = size.height > 0 ? size.top - outerBox.top : 0;
        setActionStyle(state, portal, 'left', Math.round(left - offsetLeft) + 'px');
        setActionStyle(state, portal, 'top', Math.round(top - offsetTop) + 'px');
        setActionStyle(state, portal, 'right', 'auto');
        setActionStyle(state, portal, 'bottom', 'auto');
        if (shown) {
          restoreProperty(portal, 'visibility');
          restoreProperty(portal, 'pointer-events');
        } else {
          setActionStyle(state, portal, 'visibility', 'hidden');
          setActionStyle(state, portal, 'pointer-events', 'none');
        }
      });
    }

    function syncActionPositions() {
      if (!actionDock || !dockLayout) return;
      var scrollTop = Number(actionDock.scrollTop) || 0;
      Object.keys(actionStates).forEach(function (key) {
        var state = actionStates[key];
        if (!state || !state.root || !state.root.isConnected) return;
        var index = state.index || 0;
        var rowTop = dockLayout.top + index * dockLayout.stride - scrollTop;
        var shown = index >= Math.floor((scrollTop + 1) / dockLayout.stride) && rowTop + 38 <= dockLayout.top + dockLayout.height + 1;
        setActionStyle(state, state.root, 'top', Math.round(rowTop) + 'px');
        if (shown) {
          restoreProperty(state.root, 'visibility');
          restoreProperty(state.root, 'pointer-events');
        } else {
          setActionStyle(state, state.root, 'visibility', 'hidden');
          setActionStyle(state, state.root, 'pointer-events', 'none');
        }
        syncActionPortals(state, shown);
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
      var avatar = action.key === 'avatar';
      var rowWidth = collapsed ? 40 : Math.max(112, Math.min(160, navBox.width - 16));
      var width = avatar ? 40 : rowWidth;
      var left = Math.round(dockLayout.left + (dockLayout.width - width) / 2);
      var rowHeight = 38;
      setActionStyle(old, root, 'position', 'fixed');
      setActionStyle(old, root, 'top', Math.round(dockLayout.top + index * dockLayout.stride - actionDock.scrollTop) + 'px');
      setActionStyle(old, root, 'left', left + 'px');
      setActionStyle(old, root, 'right', 'auto');
      setActionStyle(old, root, 'bottom', 'auto');
      setActionStyle(old, root, 'z-index', '2147483000');
      setActionStyle(old, root, 'box-sizing', 'border-box');
      setActionStyle(old, root, 'display', avatar ? 'block' : 'flex');
      setActionStyle(old, root, 'flex-direction', 'row');
      setActionStyle(old, root, 'align-items', 'center');
      setActionStyle(old, root, 'justify-content', avatar || collapsed ? 'center' : 'flex-start');
      setActionStyle(old, root, 'gap', collapsed || avatar ? '0' : '8px');
      setActionStyle(old, root, 'width', width + 'px');
      setActionStyle(old, root, 'min-width', width + 'px');
      setActionStyle(old, root, 'max-width', width + 'px');
      setActionStyle(old, root, 'height', rowHeight + 'px');
      setActionStyle(old, root, 'min-height', rowHeight + 'px');
      setActionStyle(old, root, 'padding', collapsed || avatar ? '0' : '0 8px');
      setActionStyle(old, root, 'margin', '0');
      setActionStyle(old, root, 'border', '0');
      setActionStyle(old, root, 'border-radius', '8px');
      setActionStyle(old, root, 'background', 'transparent');
      setActionStyle(old, root, 'box-shadow', 'none');
      setActionStyle(old, root, 'overflow', 'visible');
      setActionStyle(old, root, 'cursor', 'pointer');
      setActionStyle(old, root, 'text-align', 'left');
      if (!avatar && old.triggerRoot && old.triggerRoot !== root) {
        var trigger = old.triggerRoot;
        setActionStyle(old, trigger, 'display', 'flex');
        setActionStyle(old, trigger, 'flex-direction', 'row');
        setActionStyle(old, trigger, 'align-items', 'center');
        setActionStyle(old, trigger, 'justify-content', collapsed ? 'center' : 'flex-start');
        setActionStyle(old, trigger, 'gap', collapsed ? '0' : '8px');
        setActionStyle(old, trigger, 'width', collapsed ? '40px' : '100%');
        setActionStyle(old, trigger, 'min-width', '0');
        setActionStyle(old, trigger, 'max-width', '100%');
        setActionStyle(old, trigger, 'height', rowHeight + 'px');
        setActionStyle(old, trigger, 'box-sizing', 'border-box');
        var wrapper = trigger.parentElement;
        var depth = 0;
        while (wrapper && wrapper !== root && depth++ < 5) {
          if (!inPopupTree(wrapper)) {
            setActionStyle(old, wrapper, 'width', '100%');
            setActionStyle(old, wrapper, 'min-width', '0');
            setActionStyle(old, wrapper, 'box-sizing', 'border-box');
            setActionStyle(old, wrapper, 'display', 'flex');
            setActionStyle(old, wrapper, 'align-items', 'center');
            setActionStyle(old, wrapper, 'flex', '1 1 auto');
          }
          wrapper = wrapper.parentElement;
        }
        if (collapsed && old.labelNode) setActionStyle(old, old.labelNode, 'display', 'none');
        else if (old.labelNode) restoreProperty(old.labelNode, 'display');
      } else if (old.labelNode && collapsed) {
        setActionStyle(old, old.labelNode, 'display', 'none');
      }
      attachActionInteraction(old);
      syncActionPortals(old, true);
    }

    function restoreAction(old) {
      if (!old || !old.root) return;
      var root = old.root;
      if (old.interactionRoot && old.wheelHandler) old.interactionRoot.removeEventListener('wheel', old.wheelHandler, false);
      if (old.interactionRoot && old.focusHandler) old.interactionRoot.removeEventListener('focusin', old.focusHandler, false);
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
        navStyle = { root: root, elements: [], routeItems: [], titleItems: [], shell: null, routeList: null, scrollRoot: null };
      }
      activeNav = root;
      var routeList = findRouteList(root, routeItems);
      var scrollRoot = findRouteScrollRoot(routeList, root);
      navStyle.routeList = routeList;
      navStyle.scrollRoot = scrollRoot;
      var oldLabels = hiddenRouteLabels.slice();
      oldLabels.forEach(function (record) {
        try { record.node.removeAttribute(LABEL_ATTRIBUTE); } catch (_) {}
        restoreProperty(record.node, 'display');
        try { delete record.node.__douyinSidebarStyle; } catch (_) {}
      });
      hiddenRouteLabels = [];
      if (!collapsed) {
        restoreNavigation(navStyle);
        navStyle.routeList = routeList;
        navStyle.scrollRoot = scrollRoot;
        return;
      }

      var shell = null;
      var current = root.parentElement;
      var depth = 0;
      while (current && current !== doc.body && depth++ < 6) {
        var name = String(current.className || '');
        if (/header-ui/.test(name)) { shell = current; break; }
        current = current.parentElement;
      }
      navStyle.shell = shell;
      ['width', 'min-width', 'max-width', 'flex-basis'].forEach(function (property) {
        setNavigationStyle(navStyle, root, property, '72px');
      });
      // Set flex longhands independently. A flex shorthand also rewrites
      // flex-basis before its original inline value can be saved for restore.
      setNavigationStyle(navStyle, root, 'flex-grow', '0');
      setNavigationStyle(navStyle, root, 'flex-shrink', '0');
      if (shell) {
        ['--navigation-width', '--navigation-expend-width'].forEach(function (property) {
          if (shell.style) setNavigationStyle(navStyle, shell, property, '72px');
        });
      }

      // Shrink only the narrow ancestors that actually contain the route list.
      current = routeList;
      depth = 0;
      while (current && depth++ < 12) {
        var box = rect(current);
        if (box.left >= -4 && box.left < 40 && box.width >= 64 && box.width <= 360 && box.height >= Math.max(80, win.innerHeight * 0.20)) {
          ['width', 'min-width', 'max-width', 'flex-basis'].forEach(function (property) {
            setNavigationStyle(navStyle, current, property, '72px');
          });
          setNavigationStyle(navStyle, current, 'flex-grow', '0');
          setNavigationStyle(navStyle, current, 'flex-shrink', '0');
          setNavigationStyle(navStyle, current, 'box-sizing', 'border-box');
          setNavigationStyle(navStyle, current, 'overflow-x', 'hidden');
        }
        if (current === root) break;
        current = current.parentElement;
      }

      routeItems.forEach(function (item) {
        var route = routeForElement(item);
        if (!route) return;
        if (!item.__douyinSidebarTitleAdded && !item.getAttribute('title')) {
          try { item.setAttribute('title', route.label); item.__douyinSidebarTitleAdded = true; navStyle.titleItems.push(item); } catch (_) {}
        }
        var itemBox = rect(item);
        var row = item;
        var rowDepth = 0;
        while (row && row !== routeList && rowDepth++ < 7) {
          var rowBox = rect(row);
          if (rowBox.width >= 60 && rowBox.height >= 20 && rowBox.height <= 60 && Math.abs(rowBox.top - itemBox.top) < 2 && Math.abs(rowBox.bottom - itemBox.bottom) < 2) {
            ['width', 'min-width', 'max-width'].forEach(function (property) { setNavigationStyle(navStyle, row, property, '48px'); });
            setNavigationStyle(navStyle, row, 'height', '40px');
            setNavigationStyle(navStyle, row, 'min-height', '40px');
            setNavigationStyle(navStyle, row, 'box-sizing', 'border-box');
            setNavigationStyle(navStyle, row, 'display', 'flex');
            setNavigationStyle(navStyle, row, 'align-items', 'center');
            setNavigationStyle(navStyle, row, 'justify-content', 'center');
            setNavigationStyle(navStyle, row, 'margin-left', 'auto');
            setNavigationStyle(navStyle, row, 'margin-right', 'auto');
            setNavigationStyle(navStyle, row, 'padding-left', '0');
            setNavigationStyle(navStyle, row, 'padding-right', '0');
            setNavigationStyle(navStyle, row, 'flex-shrink', '0');
          }
          row = row.parentElement;
        }
      });

      var all = [];
      try { all = root.querySelectorAll('span, div, p'); } catch (_) {}
      for (var i = 0; i < all.length; i++) {
        var node = all[i];
        if (ROUTE_LABELS.indexOf(normalizedText(node)) < 0 || (node.children && node.children.length > 0)) continue;
        if (routeForElement(node) || (node.getAttribute && node.getAttribute(LABEL_ATTRIBUTE))) continue;
        if (hasNonTextVisual(node)) continue;
        var labelBox = rect(node);
        if (labelBox.width > 120 || labelBox.height > 32) continue;
        try { node.setAttribute(LABEL_ATTRIBUTE, 'navigation'); } catch (_) {}
        saveProperty(node, 'display');
        node.style.setProperty('display', 'none', 'important');
        hiddenRouteLabels.push({ node: node });
      }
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
      Object.keys(actionStates).forEach(function (key) { restoreAction(actionStates[key]); });
      actionStates = Object.create(null);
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

    function ensureToggle() {
      if (toggle && toggle.isConnected) return toggle;
      toggle = doc.getElementById(TOGGLE_ID);
      if (toggle) return toggle;
      toggle = doc.createElement('button');
      toggle.id = TOGGLE_ID;
      toggle.type = 'button';
      toggle.setAttribute('title', '收起导航栏');
      toggle.setAttribute('aria-label', '收起导航栏');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.textContent = '‹';
      toggle.style.setProperty('position', 'fixed', 'important');
      toggle.style.setProperty('top', '10px', 'important');
      toggle.style.setProperty('width', '32px', 'important');
      toggle.style.setProperty('height', '32px', 'important');
      toggle.style.setProperty('padding', '0', 'important');
      toggle.style.setProperty('display', 'grid', 'important');
      toggle.style.setProperty('place-items', 'center', 'important');
      toggle.style.setProperty('border', '1px solid rgba(255,255,255,.10)', 'important');
      toggle.style.setProperty('border-radius', '8px', 'important');
      toggle.style.setProperty('background', 'rgba(38,39,51,.96)', 'important');
      toggle.style.setProperty('color', '#f4f4f5', 'important');
      toggle.style.setProperty('font', '26px/1 Arial, sans-serif', 'important');
      toggle.style.setProperty('cursor', 'pointer', 'important');
      toggle.style.setProperty('z-index', '2147483640', 'important');
      toggle.addEventListener('click', function (event) {
        if (event && event.preventDefault) event.preventDefault();
        if (event && event.stopPropagation) event.stopPropagation();
        var collapsed = doc.body.getAttribute(BODY_STATE) === 'collapsed';
        doc.body.setAttribute(BODY_STATE, collapsed ? 'expanded' : 'collapsed');
        toggle.textContent = collapsed ? '‹' : '›';
        var nextTitle = collapsed ? '收起导航栏' : '展开导航栏';
        toggle.setAttribute('title', nextTitle);
        toggle.setAttribute('aria-label', nextTitle);
        toggle.setAttribute('aria-expanded', collapsed ? 'true' : 'false');
        refresh();
      }, true);
      doc.body.appendChild(toggle);
      if (api) api.toggle = toggle;
      return toggle;
    }

    function installStyles() {
      if (doc.getElementById(STYLE_ID)) return;
      var style = doc.createElement('style');
      ownedStyle = style;
      style.id = STYLE_ID;
      style.textContent =
        '[' + ROW_ATTRIBUTE + '="recharge"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="wallpaper"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="notifications"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="messages"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="upload"]:hover,' +
        '[' + ROW_ATTRIBUTE + '="avatar"]:hover{' +
          'background-color:rgba(255,255,255,.09)!important;' +
        '}' +
        '#' + TOGGLE_ID + ':hover{background:rgba(66,67,82,.98)!important;}' +
        'body[' + BODY_STATE + '="collapsed"] [' + LABEL_ATTRIBUTE + ']{display:none!important;}';
      (doc.head || doc.documentElement).appendChild(style);
    }

    function refresh() {
      if (destroyed || !doc.body || !doc.documentElement) return null;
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
      actionProbeComplete = ACTIONS.every(function (action) { return !!findActionComponent(toolbarGroup, action.label); });
      headerObserverRoots = [];
      foundActions.forEach(function (item) {
        var root = item.found.observerRoot;
        if (root && root.isConnected && headerObserverRoots.indexOf(root) < 0) headerObserverRoots.push(root);
      });

      ensureActionDock();
      var bottom = Math.max(8, win.innerHeight - 12);
      var minRows = Math.min(3, Math.max(1, foundActions.length));
      var dockTop = Math.max(navBox.top + 96, Math.min(Math.max(navBottom + 14, navBox.top + 96), bottom - minRows * 42));
      dockTop = Math.max(8, Math.min(dockTop, bottom - 42));
      var visibleRows = Math.max(1, Math.min(foundActions.length || 1, Math.floor((bottom - dockTop) / 42)));
      var dockHeight = Math.max(38, visibleRows * 42);
      var dockWidth = Math.max(48, Math.min(160, navBox.width));
      var dockLeft = Math.round(navBox.left);
      dockLayout = { top: Math.round(dockTop), left: dockLeft, width: Math.round(dockWidth), height: Math.round(dockHeight), visibleRows: visibleRows, stride: 42 };
      actionDock.style.setProperty('left', dockLayout.left + 'px', 'important');
      actionDock.style.setProperty('top', dockLayout.top + 'px', 'important');
      actionDock.style.setProperty('width', dockLayout.width + 'px', 'important');
      actionDock.style.setProperty('height', dockLayout.height + 'px', 'important');
      actionDockSpacer.style.setProperty('height', Math.max(1, foundActions.length) * dockLayout.stride + 'px', 'important');
      if (actionDock.scrollTop > actionDock.scrollHeight - actionDock.clientHeight) actionDock.scrollTop = Math.max(0, actionDock.scrollHeight - actionDock.clientHeight);
      limitNavigationHeight(nav, dockLayout.top);
      foundActions.forEach(function (item, index) {
        moveAction(item.action, item.found, index, navBox, collapsed);
      });

      var activeKeys = foundActions.map(function (item) { return item.action.key; });
      Object.keys(actionStates).forEach(function (key) {
        if (activeKeys.indexOf(key) < 0) { restoreAction(actionStates[key]); delete actionStates[key]; }
      });

      var button = ensureToggle();
      var nextTitle = collapsed ? '展开导航栏' : '收起导航栏';
      button.textContent = collapsed ? '›' : '‹';
      button.setAttribute('title', nextTitle);
      button.setAttribute('aria-label', nextTitle);
      button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      var buttonWidth = 32;
      var buttonX = collapsed ? navBox.left + (72 - buttonWidth) / 2 : navBox.left + Math.max(8, navBox.width - buttonWidth - 10);
      button.style.setProperty('left', Math.round(buttonX) + 'px', 'important');
      button.style.setProperty('right', 'auto', 'important');
      button.style.setProperty('display', 'grid', 'important');
      installStyles();
      if (api) api.toggle = toggle;
      rebindObserver();
      return { version: VERSION, collapsed: collapsed, routes: routeItems.length, actions: activeKeys, navigationWidth: Math.round(navBox.width) };
    }

    function scheduleRefresh() {
      if (destroyed || refreshTimer !== null) return;
      refreshTimer = win.setTimeout(function () {
        refreshTimer = null;
        refresh();
      }, 180);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (observer) observer.disconnect();
      observer = null;
      observedRoots = [];
      if (refreshTimer !== null) { win.clearTimeout(refreshTimer); refreshTimer = null; }
      if (navProbeTimer !== null) { win.clearInterval(navProbeTimer); navProbeTimer = null; }
      if (resizeHandler) win.removeEventListener('resize', resizeHandler, false);
      resizeHandler = null;
      suspendLayout();
      if (ownedStyle && ownedStyle.parentElement) ownedStyle.parentElement.removeChild(ownedStyle);
      ownedStyle = null;
      if (originalBodyState === null) doc.body.removeAttribute(BODY_STATE);
      else doc.body.setAttribute(BODY_STATE, originalBodyState);
      if (api) { api.destroyed = true; api.toggle = null; }
      try { if (win.__DOUYIN_SIDEBAR_LAYOUT__ === api) win.__DOUYIN_SIDEBAR_LAYOUT__ = null; } catch (_) {}
    }

    var Observer = win.MutationObserver;
    if (Observer) {
      observer = new Observer(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var target = mutations[i].target;
          if (toggle && (target === toggle || toggle.contains(target))) continue;
          scheduleRefresh();
          break;
        }
      });
    }
    resizeHandler = scheduleRefresh;
    win.addEventListener('resize', resizeHandler, { passive: true });
    api = { version: VERSION, destroyed: false, refresh: refresh, destroy: destroy, toggle: toggle, getNavigation: function () { return activeNav; } };
    win.__DOUYIN_SIDEBAR_LAYOUT__ = api;
    installStyles();
    ensureToggle();
    refresh();
    rebindObserver();
    ensureNavProbe();
    return api;
  }

  if (typeof module === 'object' && module.exports && typeof window === 'undefined') {
    module.exports = installInPage;
    return;
  }
  try {
    var electron = require('electron');
    electron.webFrame.executeJavaScript('(' + installInPage.toString() + ')();').catch(function (error) {
      try { console.warn('[Douyin Sidebar Layout] renderer injection failed:', error && error.message); } catch (_) {}
    });
  } catch (error) {
    try { console.warn('[Douyin Sidebar Layout] Electron webFrame is unavailable:', error && error.message); } catch (_) {}
  }
})();
