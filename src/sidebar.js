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

    var VERSION = '1.0.0';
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
    if (win.__DOUYIN_SIDEBAR_LAYOUT__ && win.__DOUYIN_SIDEBAR_LAYOUT__.version === VERSION && !win.__DOUYIN_SIDEBAR_LAYOUT__.destroyed) return win.__DOUYIN_SIDEBAR_LAYOUT__;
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
      // getRouteItems is already filtered to connected, visible DOM nodes; prefer it over
      // querySelector so a hidden template copy cannot mask the actual sidebar.
      var reference = routeItems && routeItems.length ? routeItems[0] : null;
      if (!reference) return null;
      var candidate = null;
      var current = reference;
      var steps = 0;
      while (current && current !== doc.body && steps++ < 12) {
        var box = rect(current);
        if (box.left >= -4 && box.left < 40 && box.width >= 64 && box.width <= 360 && box.height >= win.innerHeight * 0.56) {
          candidate = current;
          break;
        }
        current = current.parentElement;
      }
      if (!candidate) return null;
      // A sidebar root should actually contain multiple original navigation links.
      var contained = 0;
      for (var i = 0; i < routeItems.length; i++) if (candidate.contains(routeItems[i])) contained++;
      return contained >= 3 ? candidate : null;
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

    function findVisibleAction(label) {
      var candidates = getNodeCandidates('button, [role="button"], a, [aria-label], [title], div, span');
      var best = null;
      var bestArea = Infinity;
      for (var i = 0; i < candidates.length; i++) {
        var leaf = candidates[i];
        if (!visible(leaf)) continue;
        var leafBox = rect(leaf);
        if (leafBox.top < -4 || leafBox.top > 100 || leafBox.left < win.innerWidth * 0.68) continue;
        var textMatch = normalizedText(leaf) === label;
        var accessible = String((leaf.getAttribute && (leaf.getAttribute('aria-label') || leaf.getAttribute('title'))) || '').trim();
        var accessibleMatch = accessible === label || accessible.indexOf(label + ' ') === 0;
        if (!textMatch && !accessibleMatch) continue;
        var node = leaf;
        var depth = 0;
        while (node && node !== doc.body && depth++ < 7) {
          var box = rect(node);
          var nodeTextMatch = normalizedText(node) === label;
          var nodeAccessible = String((node.getAttribute && (node.getAttribute('aria-label') || node.getAttribute('title'))) || '').trim();
          var nodeAccessibleMatch = nodeAccessible === label || nodeAccessible.indexOf(label + ' ') === 0;
          if (!nodeTextMatch && !nodeAccessibleMatch) break;
          var hasIcon = false;
          try { hasIcon = !!node.querySelector('svg, img'); } catch (_) {}
          if ((hasIcon || nodeAccessibleMatch) && visible(node) && box.top >= -4 && box.top < 105 && box.left >= win.innerWidth * 0.68 && box.width >= 16 && box.width <= 130 && box.height >= 16 && box.height <= 100) {
            var area = box.width * box.height;
            if (area < bestArea) { bestArea = area; best = { root: node, labelNode: textMatch ? leaf : findLabelNode(node, label), observerRoot: findHeaderObservationRoot(node), box: box }; }
            break;
          }
          node = node.parentElement;
        }
      }
      return best;
    }

    function findAvatarAction() {
      var images = getNodeCandidates('img');
      var best = null;
      var bestLeft = -Infinity;
      for (var i = 0; i < images.length; i++) {
        var image = images[i];
        if (!visible(image)) continue;
        var box = rect(image);
        if (box.top < -4 || box.top > 100 || box.left < win.innerWidth * 0.82 || box.width < 18 || box.width > 70 || box.height < 18 || box.height > 70) continue;
        var node = image;
        var root = null;
        var depth = 0;
        while (node && node !== doc.body && depth++ < 6) {
          var nodeBox = rect(node);
          if (nodeBox.left >= win.innerWidth * 0.80 && nodeBox.top >= -6 && nodeBox.top < 105 && nodeBox.width <= 130 && nodeBox.height <= 100) {
            root = node;
            if (node.matches && node.matches('button, a, [role="button"]')) break;
          } else if (root) break;
          node = node.parentElement;
        }
        if (root && visible(root) && box.left > bestLeft) { bestLeft = box.left; best = { root: root, labelNode: null, observerRoot: findHeaderObservationRoot(root), box: rect(root) }; }
      }
      return best;
    }

    function findLabelNode(actionRoot, label) {
      var nodes = getNodeCandidates('span, div, p');
      var best = null;
      var bestArea = Infinity;
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (node === actionRoot || !actionRoot.contains(node) || normalizedText(node) !== label) continue;
        try { if (node.querySelector('svg, img')) continue; } catch (_) {}
        var box = rect(node);
        var area = box.width * box.height;
        if (area < bestArea) { best = node; bestArea = area; }
      }
      return best;
    }

    function moveAction(action, found, startY, index, navBox, collapsed) {
      var root = found.root;
      var old = actionStates[action.key];
      if (old && old.root !== root) restoreAction(old);
      if (!old || old.root !== root) {
        var labelNode = action.label ? findLabelNode(root, action.label) : null;
        old = actionStates[action.key] = {
          root: root,
          labelNode: labelNode,
          label: action.label,
          observerRoot: found.observerRoot || null,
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
      } else if (found.observerRoot && found.observerRoot.isConnected) {
        old.observerRoot = found.observerRoot;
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
      var width = collapsed ? 40 : Math.max(112, Math.min(160, navBox.width - 12));
      var left = collapsed ? Math.round(navBox.left + (navBox.width - width) / 2) : Math.round(navBox.left + 6);
      var top = Math.round(startY + index * 42);
      setImportant(root, 'position', 'fixed');
      setImportant(root, 'top', top + 'px');
      setImportant(root, 'left', left + 'px');
      setImportant(root, 'right', 'auto');
      setImportant(root, 'bottom', 'auto');
      setImportant(root, 'z-index', '2147483000');
      setImportant(root, 'box-sizing', 'border-box');
      setImportant(root, 'display', 'flex');
      setImportant(root, 'flex-direction', collapsed ? 'row' : 'row');
      setImportant(root, 'align-items', 'center');
      setImportant(root, 'justify-content', collapsed ? 'center' : 'flex-start');
      setImportant(root, 'gap', collapsed ? '0' : '8px');
      setImportant(root, 'width', width + 'px');
      setImportant(root, 'min-width', width + 'px');
      setImportant(root, 'max-width', width + 'px');
      setImportant(root, 'height', '38px');
      setImportant(root, 'min-height', '38px');
      setImportant(root, 'padding', collapsed ? '0' : '0 10px');
      setImportant(root, 'margin', '0');
      setImportant(root, 'border', '0');
      setImportant(root, 'border-radius', '8px');
      setImportant(root, 'background', 'transparent');
      setImportant(root, 'box-shadow', 'none');
      setImportant(root, 'overflow', 'visible');
      setImportant(root, 'cursor', 'pointer');
      setImportant(root, 'text-align', 'left');
      if (old.labelNode) {
        if (collapsed) setImportant(old.labelNode, 'display', 'none');
        else restoreProperty(old.labelNode, 'display');
      }
    }

    function restoreAction(old) {
      if (!old || !old.root) return;
      var root = old.root;
      var saved = root.__douyinSidebarStyle || {};
      Object.keys(saved).forEach(function (property) { restoreProperty(root, property); });
      try { delete root.__douyinSidebarStyle; } catch (_) {}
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

    function updateNavigation(root, routeItems, collapsed) {
      if (!navStyle || navStyle.root !== root) {
        if (navStyle) restoreNavigation(navStyle);
        navStyle = { root: root, values: Object.create(null), items: [] };
        activeNav = root;
      }
      var box = rect(root);
      if (collapsed) {
        ['width', 'min-width', 'max-width', 'flex', 'flex-basis', 'overflow-x', 'overflow-y'].forEach(function (property) {
          if (!Object.prototype.hasOwnProperty.call(navStyle.values, property)) {
            navStyle.values[property] = { value: root.style.getPropertyValue(property), priority: root.style.getPropertyPriority(property), present: root.style.getPropertyValue(property) !== '' };
          }
        });
        root.style.setProperty('width', '72px', 'important');
        root.style.setProperty('min-width', '72px', 'important');
        root.style.setProperty('max-width', '72px', 'important');
        root.style.setProperty('flex', '0 0 72px', 'important');
        root.style.setProperty('flex-basis', '72px', 'important');
        root.style.setProperty('overflow-x', 'hidden', 'important');
        root.style.setProperty('overflow-y', 'auto', 'important');
      } else {
        restoreNavigation(navStyle);
      }

      routeItems.forEach(function (item) {
        var route = routeForElement(item);
        if (!route) return;
        if (collapsed) {
          if (!item.__douyinSidebarNavOriginal) item.__douyinSidebarNavOriginal = Object.create(null);
          if (navStyle.items.indexOf(item) < 0) navStyle.items.push(item);
          ['width', 'min-width', 'max-width', 'margin-left', 'margin-right', 'justify-content', 'padding-left', 'padding-right'].forEach(function (property) {
            if (!Object.prototype.hasOwnProperty.call(item.__douyinSidebarNavOriginal, property)) {
              item.__douyinSidebarNavOriginal[property] = { value: item.style.getPropertyValue(property), priority: item.style.getPropertyPriority(property), present: item.style.getPropertyValue(property) !== '' };
            }
          });
          item.style.setProperty('width', '48px', 'important');
          item.style.setProperty('min-width', '48px', 'important');
          item.style.setProperty('max-width', '48px', 'important');
          item.style.setProperty('margin-left', 'auto', 'important');
          item.style.setProperty('margin-right', 'auto', 'important');
          item.style.setProperty('justify-content', 'center', 'important');
          item.style.setProperty('padding-left', '0', 'important');
          item.style.setProperty('padding-right', '0', 'important');
          try {
            if (!item.getAttribute('title')) {
              item.__douyinSidebarTitleAdded = true;
              item.setAttribute('title', route.label);
            }
          } catch (_) {}
        } else if (item.__douyinSidebarNavOriginal) {
          Object.keys(item.__douyinSidebarNavOriginal).forEach(function (property) {
            var saved = item.__douyinSidebarNavOriginal[property];
            if (saved.present) item.style.setProperty(property, saved.value, saved.priority);
            else item.style.removeProperty(property);
          });
        }
      });

      // Hide only the leaf text nodes of navigation entries, never the icons/buttons.
      hiddenRouteLabels.forEach(function (record) {
        try { record.node.removeAttribute(LABEL_ATTRIBUTE); } catch (_) {}
        restoreProperty(record.node, 'display');
        try { delete record.node.__douyinSidebarStyle; } catch (_) {}
      });
      hiddenRouteLabels = [];
      if (collapsed) {
        var all = getNodeCandidates('span, div, p, a');
        for (var i = 0; i < all.length; i++) {
          var node = all[i];
          if (!root.contains(node) || ROUTE_LABELS.indexOf(normalizedText(node)) < 0) continue;
          var hasIcon = false;
          try { hasIcon = !!node.querySelector('svg, img'); } catch (_) {}
          if (hasIcon) continue;
          if (rect(node).width > 100 || rect(node).height > 36) continue;
          if (node.children && node.children.length > 0) continue;
          if (routeForElement(node)) continue;
          if (node.getAttribute && node.getAttribute(LABEL_ATTRIBUTE)) continue;
          node.setAttribute(LABEL_ATTRIBUTE, 'navigation');
          saveProperty(node, 'display');
          node.style.setProperty('display', 'none', 'important');
          hiddenRouteLabels.push({ node: node });
        }
        // The wordmark is optional; hide it if the sidebar logo contains a text leaf.
        var logos = getNodeCandidates('span, div');
        for (var j = 0; j < logos.length; j++) {
          if (!root.contains(logos[j]) || normalizedText(logos[j]) !== '抖音') continue;
          if (rect(logos[j]).top > 76 || rect(logos[j]).width > 100) continue;
          if (logos[j].getAttribute(LABEL_ATTRIBUTE)) continue;
          logos[j].setAttribute(LABEL_ATTRIBUTE, 'navigation-logo');
          saveProperty(logos[j], 'display');
          logos[j].style.setProperty('display', 'none', 'important');
          hiddenRouteLabels.push({ node: logos[j] });
        }
      }
    }

    function restoreNavigation(state) {
      if (!state) return;
      if (state.root) {
        Object.keys(state.values || {}).forEach(function (property) {
          var saved = state.values[property];
          if (saved.present) state.root.style.setProperty(property, saved.value, saved.priority);
          else state.root.style.removeProperty(property);
        });
      }
      (state.items || []).forEach(function (item) {
        var savedItems = item.__douyinSidebarNavOriginal || {};
        Object.keys(savedItems).forEach(function (property) {
          var saved = savedItems[property];
          if (saved.present) item.style.setProperty(property, saved.value, saved.priority);
          else item.style.removeProperty(property);
        });
        try {
          if (item.__douyinSidebarTitleAdded) item.removeAttribute('title');
          delete item.__douyinSidebarTitleAdded;
          delete item.__douyinSidebarNavOriginal;
        } catch (_) {}
      });
      state.items = [];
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
      });
      var unchanged = desired.length === observedRoots.length;
      if (unchanged) for (var j = 0; j < desired.length; j++) {
        if (desired[j].node !== observedRoots[j].node || desired[j].subtree !== observedRoots[j].subtree) { unchanged = false; break; }
      }
      if (unchanged) return;
      observer.disconnect();
      observedRoots = desired;
      desired.forEach(function (entry) { observer.observe(entry.node, { childList: true, subtree: entry.subtree }); });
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

      var foundActions = [];
      ACTIONS.forEach(function (action) {
        var saved = actionStates[action.key];
        var found = saved && saved.root && saved.root.isConnected && saved.root.getAttribute(ROW_ATTRIBUTE) === action.key
          ? { root: saved.root, labelNode: saved.labelNode, observerRoot: saved.observerRoot, box: rect(saved.root) }
          : findVisibleAction(action.label);
        if (found) foundActions.push({ action: action, found: found });
      });
      var savedAvatar = actionStates.avatar;
      var avatar = savedAvatar && savedAvatar.root && savedAvatar.root.isConnected && savedAvatar.root.getAttribute(ROW_ATTRIBUTE) === 'avatar'
        ? { root: savedAvatar.root, labelNode: null, observerRoot: savedAvatar.observerRoot, box: rect(savedAvatar.root) }
        : findAvatarAction();
      if (avatar) foundActions.push({ action: { key: 'avatar', label: '' }, found: avatar });
      actionProbeComplete = foundActions.filter(function (item) { return item.action.key !== 'avatar'; }).length >= ACTIONS.length;
      headerObserverRoots = [];
      foundActions.forEach(function (item) {
        var root = item.found.observerRoot;
        if (root && root.isConnected && headerObserverRoots.indexOf(root) < 0) headerObserverRoots.push(root);
      });
      var start = Math.max(navBottom + 14, Math.round(win.innerHeight * 0.40));
      var groupHeight = foundActions.length * 42;
      var actionsFit = start + groupHeight + 12 <= win.innerHeight;
      if (!actionsFit) {
        // Keep the original top toolbar reachable on short windows instead of
        // placing fixed controls below the viewport or over navigation links.
        Object.keys(actionStates).forEach(function (key) { restoreAction(actionStates[key]); });
        actionStates = Object.create(null);
        foundActions = [];
      } else {
        foundActions.forEach(function (item, index) {
          moveAction(item.action, item.found, start, index, navBox, collapsed);
        });
      }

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
