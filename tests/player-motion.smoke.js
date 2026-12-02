'use strict';
// Dependency-free lifecycle/interaction mocks. These assert DOM API calls and
// owned-state cleanup; they cannot validate actual browser painting/compositing.
const assert = require('node:assert/strict');
const createPlayerMotion = require('../src/sidebar.js').createPlayerMotion;

class Style {
  constructor() { this.values = Object.create(null); this.priorities = Object.create(null); }
  setProperty(name, value, priority = '') { this.values[name] = String(value); this.priorities[name] = priority; }
  getPropertyValue(name) { return this.values[name] || ''; }
  getPropertyPriority(name) { return this.priorities[name] || ''; }
  removeProperty(name) { delete this.values[name]; delete this.priorities[name]; }
}
function selectorGroups(selector) { return selector.split(',').map(s => s.trim()).filter(Boolean); }
function simpleMatch(el, selector) {
  selector = selector.trim(); if (!selector || !el || el.nodeType !== 1) return false;
  const tag = selector.match(/^[a-zA-Z][\w-]*|^\*/);
  if (tag && tag[0] !== '*' && el.tagName.toLowerCase() !== tag[0].toLowerCase()) return false;
  for (const m of selector.matchAll(/\.([\w-]+)/g)) if (!el.className.split(/\s+/).includes(m[1])) return false;
  for (const m of selector.matchAll(/#([\w-]+)/g)) if (el.id !== m[1]) return false;
  for (const m of selector.matchAll(/\[([^\]=]+)(?:\s*=\s*(?:["']([^"']*)["']|([^\]]+)))?\]/g)) {
    const value = el.getAttribute(m[1].trim()), expected = m[2] !== undefined ? m[2] : m[3] && m[3].trim();
    if (value === null || (expected !== undefined && value !== expected)) return false;
  }
  return !!(tag || selector.includes('.') || selector.includes('#') || selector.includes('['));
}
function matchesSelector(el, selector) {
  return selectorGroups(selector).some(group => {
    const parts = group.split(/\s+/).filter(Boolean); let current = el;
    if (!simpleMatch(current, parts.pop())) return false;
    while (parts.length) {
      const wanted = parts.pop(); let ancestor = current.parentElement;
      while (ancestor && !simpleMatch(ancestor, wanted)) ancestor = ancestor.parentElement;
      if (!ancestor) return false; current = ancestor;
    }
    return true;
  });
}
class MockEvent {
  constructor(type, options = {}) { Object.assign(this, options); this.type = type; this.bubbles = !!options.bubbles; this.cancelable = !!options.cancelable; this.defaultPrevented = false; this._stopped = false; this._immediate = false; }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this._stopped = true; }
  stopImmediatePropagation() { this._stopped = true; this._immediate = true; }
}
class Element {
  constructor(doc, tag, attrs = {}, box = {}) {
    this.nodeType = 1; this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.parentElement = null; this.parentNode = null;
    this.children = []; this.attributes = Object.create(null); this.style = new Style(); this._listeners = Object.create(null); this._animations = [];
    this._box = Object.assign({ left: 0, top: 0, width: 80, height: 24 }, box); this.isContentEditable = false;
    for (const [key, value] of Object.entries(attrs)) this.setAttribute(key, value, false);
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get classList() { const self = this; return { contains(name) { return self.className.split(/\s+/).includes(name); } }; }
  get isConnected() { return this.ownerDocument.documentElement.contains(this); }
  getBoundingClientRect() { this._rectCalls = (this._rectCalls || 0) + 1; return { ...this._box, right: this._box.left + this._box.width, bottom: this._box.top + this._box.height, x: this._box.left, y: this._box.top }; }
  setAttribute(name, value, notify = true) { const old = this.getAttribute(name); this.attributes[name] = String(value); if (notify && old !== String(value)) this.ownerDocument._notify({ type: 'attributes', target: this, attributeName: name }); }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
  removeAttribute(name) { if (!Object.hasOwn(this.attributes, name)) return; delete this.attributes[name]; this.ownerDocument._notify({ type: 'attributes', target: this, attributeName: name }); }
  appendChild(child) { child.parentElement = this; child.parentNode = this; child.ownerDocument = this.ownerDocument; this.children.push(child); this.ownerDocument._notify({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] }); return child; }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) { this.children.splice(i, 1); child.parentElement = null; child.parentNode = null; this.ownerDocument._notify({ type: 'childList', target: this, addedNodes: [], removedNodes: [child] }); } return child; }
  contains(node) { for (let n = node; n; n = n.parentElement || n.parentNode) if (n === this) return true; return false; }
  matches(selector) { return matchesSelector(this, selector); }
  closest(selector) { for (let n = this; n && n.nodeType === 1; n = n.parentElement) if (n.matches(selector)) return n; return null; }
  querySelectorAll(selector) { return descendants(this).filter(el => matchesSelector(el, selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  addEventListener(type, fn, options = {}) { (this._listeners[type] ||= []).push({ fn, capture: options === true || !!options.capture, once: !!options.once }); }
  removeEventListener(type, fn, options = {}) { const cap = options === true || !!options.capture; this._listeners[type] = (this._listeners[type] || []).filter(x => x.fn !== fn || x.capture !== cap); }
  dispatchEvent(event) { return dispatch(this, event); }
  animate(frames, options) {
    const animation = { frames, options, canceled: false, cancel() { this.canceled = true; }, finish() { if (!this.canceled && this.onfinish) this.onfinish(); } };
    this._animations.push(animation); return animation;
  }
  focus() { this.ownerDocument.activeElement = this; this.dispatchEvent(new MockEvent('focusin', { bubbles: true })); }
  click() { this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true })); }
}
function descendants(root) { return root.children.flatMap(child => [child, ...descendants(child)]); }
function dispatch(target, event) {
  if (typeof event === 'string') event = new MockEvent(event, { bubbles: true, cancelable: true });
  event.target = target;
  const path = []; for (let n = target; n; n = n.parentElement || (n.nodeType === 9 ? null : n.parentNode)) path.push(n);
  for (let i = path.length - 1; i >= 0 && !event._stopped; i--) run(path[i], event, true);
  if (!event._stopped) run(target, event, false);
  if (event.bubbles) for (let i = 1; i < path.length && !event._stopped; i++) run(path[i], event, false);
  return !event.defaultPrevented;
}
function run(node, event, capture) {
  event.currentTarget = node; event._immediate = false;
  const list = (node._listeners && node._listeners[event.type] || []).slice();
  for (const entry of list) {
    if (entry.capture !== capture || event._immediate) continue;
    entry.fn.call(node, event);
    if (entry.once) node.removeEventListener(event.type, entry.fn, { capture });
  }
}
class Document {
  constructor() {
    this.nodeType = 9; this._listeners = Object.create(null); this._observers = []; this._queued = [];
    this.documentElement = new Element(this, 'html'); this.head = new Element(this, 'head'); this.body = new Element(this, 'body');
    this.documentElement.appendChild(this.head); this.documentElement.appendChild(this.body); this.documentElement.parentNode = this; this.activeElement = this.body;
  }
  createElement(tag) { return new Element(this, tag); }
  addEventListener(type, fn, options = {}) { (this._listeners[type] ||= []).push({ fn, capture: options === true || !!options.capture, once: !!options.once }); }
  removeEventListener(type, fn, options = {}) { const cap = options === true || !!options.capture; this._listeners[type] = (this._listeners[type] || []).filter(x => x.fn !== fn || x.capture !== cap); }
  dispatchEvent(event) { return dispatch(this, event); }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getElementById(id) { return this.querySelector('#' + id); }
  _notify(record) { this._queued.push(record); }
  flushMutations() {
    const records = this._queued.splice(0);
    for (const observer of this._observers) {
      if (!observer.target) continue;
      const selected = records.filter(r => {
        const inScope = r.target === observer.target || observer.options.subtree && observer.target.contains(r.target);
        if (!inScope) return false;
        if (r.type === 'attributes') return observer.options.attributes && (!observer.options.attributeFilter || observer.options.attributeFilter.includes(r.attributeName));
        return r.type === 'childList' && observer.options.childList;
      });
      if (selected.length) observer.callback(selected, observer);
    }
  }
}
class Observer {
  constructor(callback, doc) { this.callback = callback; this.doc = doc; this.target = null; this.options = null; doc._observers.push(this); }
  observe(target, options) { this.target = target; this.options = options; }
  disconnect() { this.target = null; this.options = null; }
}
function fixture({ reduced = false } = {}) {
  const doc = new Document(); let now = 0, id = 0; const timers = new Map(); const mediaListeners = [];
  const media = { matches: reduced, addEventListener(_type, fn) { mediaListeners.push(fn); }, removeEventListener(_type, fn) { const i = mediaListeners.indexOf(fn); if (i >= 0) mediaListeners.splice(i, 1); } };
  const win = {
    document: doc, MouseEvent: MockEvent, MutationObserver: class extends Observer { constructor(cb) { super(cb, doc); } },
    performance: { now: () => now }, matchMedia: () => media,
    setTimeout(fn, delay = 0) { const key = ++id; timers.set(key, { at: now + delay, fn }); return key; }, clearTimeout(key) { timers.delete(key); },
    addEventListener() {}, removeEventListener() {},
    getComputedStyle(node) { return { display: node.style.getPropertyValue('display') || 'block', visibility: node.style.getPropertyValue('visibility') || 'visible', opacity: node.style.getPropertyValue('opacity') || '1', transform: node.style.getPropertyValue('transform') || 'none' }; }
  };
  function advance(ms) {
    const end = now + ms; let guard = 0;
    while (true) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break; assert(guard++ < 1000, 'timer loop bounded'); timers.delete(due[0]); now = due[1].at; due[1].fn(); doc.flushMutations();
    }
    now = end; doc.flushMutations();
  }
  function el(parent, tag, attrs, box) { const n = new Element(doc, tag, attrs, box); if (parent) parent.appendChild(n); return n; }
  const feed = el(doc.body, 'div', { 'data-e2e': 'feed-active-video' }, { left: 0, top: 0, width: 1000, height: 900 });
  const pc = el(feed, 'div', { class: 'playerContainer' }, { left: 0, top: 0, width: 1000, height: 900 });
  const xg = el(pc, 'div', { class: 'xgplayer' }, { left: 0, top: 0, width: 1000, height: 900 });
  const controls = el(xg, 'xg-controls', {}, { left: 0, top: 852, width: 1000, height: 48 });
  controls.style.setProperty('opacity', '0.8', 'important'); controls.style.setProperty('transform', 'translateX(0px)');
  const nativeLike = el(xg, 'button', { 'data-e2e': 'video-like' }, { left: 900, top: 400, width: 32, height: 32 });
  const commentTrigger = el(feed, 'button', { 'data-e2e': 'feed-comment-icon' }, { left: 900, top: 800, width: 32, height: 32 });
  const preview = el(doc.body, 'div', { class: 'waterfall-preview' }, { left: 0, top: 0, width: 120, height: 90 });
  const previewControls = el(preview, 'xg-controls', {}, { left: 0, top: 0, width: 120, height: 20 }); previewControls.style.setProperty('display', 'none');
  const input = el(doc.body, 'input', { type: 'text' }, { left: 0, top: 0, width: 100, height: 24 });
  const tabComment = el(doc.body, 'div', { id: 'semiTabcomment' }, {}), tabAuthor = el(doc.body, 'div', { id: 'semiTabauthor_card' }, {});
  function panel(owner, initiallyClosed = true) {
    const root = el(owner, 'div', { id: 'relatedVideoCard', class: initiallyClosed ? 'VnOQo6MN OzVg4vgu' : 'VnOQo6MN' }, { left: initiallyClosed ? 1000 : 700, top: 0, width: initiallyClosed ? 0 : 300, height: 900 });
    const comment = el(root, 'div', { 'data-e2e': 'comment-list', class: 'comment-mainContent' }, { left: 0, top: 100, width: initiallyClosed ? 0 : 300, height: initiallyClosed ? 0 : 700 });
    const author = el(root, 'div', { 'data-e2e': 'author-card-list' }, { left: 0, top: 100, width: 0, height: 0 });
    const closeWrap = el(root, 'div', { class: 'QcL0CUzR' }, {});
    const close = el(closeWrap, 'svg', { class: 'vuTeHwH2' }, {});
    return { root, comment, author, close, owner };
  }
  const mainPanel = panel(feed, true);
  const motion = createPlayerMotion(win, doc);
  function pointer(type, target, x = 20, y = 870) { const e = new MockEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse' }); dispatch(target || doc.body, e); return e; }
  return { doc, win, media, mediaListeners, timers, advance, el, feed, pc, controls, nativeLike, commentTrigger, previewControls, input, tabComment, tabAuthor, mainPanel, panel, motion, pointer };
}
function test(name, fn) { fn(); console.log('PASS ' + name); }

// Native bottom controls: idle hides after the specified delay; pointer/focus/drag hold it.
test('controls auto-hide, lower-pointer reveal, focus/keyboard and drag hold; preview stays untouched', () => {
  const f = fixture();
  let likeCount = 0; f.nativeLike.addEventListener('click', () => likeCount++); f.nativeLike.click();
  assert.equal(likeCount, 1, 'native like click is not intercepted');
  assert.equal(f.controls._animations.length, 0);
  f.advance(2599); assert.equal(f.controls._animations.length, 0);
  f.advance(1); assert.equal(f.controls._animations.length, 1, 'idle fade begins at 2.6s');
  assert.equal(f.controls.style.getPropertyValue('pointer-events'), 'none');
  const beforePreview = f.previewControls.style.getPropertyValue('opacity');
  f.pointer('pointermove', f.feed, 80, 850);
  assert.equal(f.controls._animations.length, 2, 'bottom-80px pointer reveals controls');
  assert.equal(f.previewControls.style.getPropertyValue('opacity'), beforePreview);
  f.pointer('pointermove', f.controls, 80, 860); f.advance(4000);
  assert.equal(f.controls._animations.length, 2, 'continuously hovering controls keeps them visible');
  f.pointer('pointermove', f.feed, 80, 850);
  f.input.focus(); f.advance(3000); assert.equal(f.controls._animations.length, 2, 'focused input prevents hide');
  f.doc.activeElement = f.doc.body; f.doc.dispatchEvent(new MockEvent('focusout', { bubbles: true })); f.advance(0);
  f.doc.dispatchEvent(new MockEvent('keydown', { key: 'ArrowRight', bubbles: true })); f.advance(3000);
  assert.equal(f.controls._animations.length, 2, 'keyboard mode holds controls');
  f.pointer('pointermove', f.doc.body, 5, 5); f.advance(2600);
  assert.equal(f.controls._animations.length, 3, 'pointer activity exits keyboard mode and idle resumes');
  f.pointer('pointermove', f.feed, 80, 850); assert.equal(f.controls._animations.length, 4);
  f.pointer('pointerdown', f.controls); f.advance(3000); assert.equal(f.controls._animations.length, 4, 'drag holds controls');
  f.pointer('pointerup', f.controls); f.advance(2600); assert.equal(f.controls._animations.length, 5);
  f.motion.destroy();
  assert.equal(f.controls.style.getPropertyValue('opacity'), '0.8');
  assert.equal(f.controls.style.getPropertyPriority('opacity'), 'important');
  assert.equal(f.controls.style.getPropertyValue('transform'), 'translateX(0px)');
  assert.equal(f.controls.style.getPropertyValue('pointer-events'), '');
  assert.equal(f.timers.size, 0, 'destroy clears idle and refresh timers');
  assert(Object.values(f.doc._listeners).every(list => list.length === 0), 'destroy removes all document listeners');
  assert(f.controls._animations.every(animation => animation.canceled), 'destroy cancels owned animations');
});

test('native playback-counter mutations do not postpone the idle deadline', () => {
  const f = fixture(); f.doc.flushMutations();
  for (let i = 0; i < 5; i++) {
    f.advance(500);
    f.el(f.controls, 'span', { class: 'native-playback-counter-' + i });
    f.doc.flushMutations();
  }
  assert.equal(f.controls._animations.length, 0, 'controls remain visible until the deadline');
  f.advance(100);
  assert.equal(f.controls._animations.length, 1, 'counter updates cannot reset the 2.6s deadline');
  assert.equal(f.controls.style.getPropertyValue('pointer-events'), 'none');
  f.motion.destroy();
});

test('reduced-motion preference skips control animation and releases listener on destroy', () => {
  const f = fixture({ reduced: true });
  f.advance(2600); assert.equal(f.controls._animations.length, 0);
  assert.equal(f.controls.style.getPropertyValue('opacity'), '0');
  f.media.matches = false; f.mediaListeners.slice().forEach(fn => fn({ matches: false }));
  assert.equal(f.controls._animations.length, 1, 'leaving reduced mode resumes a composited transition');
  f.motion.destroy(); assert.equal(f.mediaListeners.length, 0);
});

test('retained panel class open/closed and visible tab content get entry/switch animations', () => {
  const f = fixture(); const p = f.mainPanel;
  f.commentTrigger.addEventListener('click', () => {
    p.root.className = 'VnOQo6MN'; p.root._box = { left: 700, top: 0, width: 300, height: 900 };
    p.comment._box = { left: 700, top: 100, width: 300, height: 700 };
    f.pc._box.width = 700;
  });
  f.commentTrigger.click(); f.doc.flushMutations(); f.advance(0);
  assert.equal(p.root._animations.length, 1, 'same retained root opens via class transition');
  assert.equal(f.pc._animations.length, 1, 'pre-click player geometry gets one FLIP composite');
  assert.match(f.pc._animations[0].frames[0].transform, /scale\(/);
  p.comment._box.width = 0; p.comment._box.height = 0;
  p.author._box = { left: 700, top: 100, width: 300, height: 700 };
  f.tabAuthor.click(); f.advance(0);
  assert.equal(p.author._animations.length, 1, 'only visible author layer switches');
  p.root.className = 'VnOQo6MN OzVg4vgu'; p.root._box.width = 0; p.root._box.left = 1000;
  f.doc.flushMutations(); f.advance(0);
  assert.equal(p.root._animations.length, 1, 'close class change does not animate layout width');
  p.root.className = 'VnOQo6MN'; p.root._box.width = 300; p.root._box.left = 700;
  p.author._box.width = 300; p.author._box.height = 700;
  f.doc.flushMutations(); f.advance(0);
  assert.equal(p.root._animations.length, 2, 'retained root re-enters on reopen');
  f.motion.destroy();
});

test('duplicate relatedVideoCard IDs in upper-feed owner are independently tracked', () => {
  const f = fixture();
  const upperContainer = f.el(f.doc.body, 'div', { id: 'upperFeedContainer' }, { left: 0, top: 0, width: 1000, height: 900 });
  const upper = f.el(upperContainer, 'div', { class: 'upperFeedClass' }, { left: 0, top: 0, width: 1000, height: 900 });
  const upperPanel = f.panel(upper, true);
  upperPanel.root.className = 'VnOQo6MN'; upperPanel.root._box = { left: 700, top: 0, width: 300, height: 900 };
  upperPanel.comment._box = { left: 700, top: 100, width: 300, height: 700 };
  f.doc.flushMutations(); f.advance(0);
  assert.equal(f.mainPanel.root._animations.length, 0, 'closed background modal remains closed');
  assert.equal(upperPanel.root._animations.length, 1, 'new upper-feed panel receives its own entry');
  let closeCalls = 0; upperPanel.close.addEventListener('click', () => { closeCalls++; }, { once: true });
  upperPanel.close.click(); assert.equal(closeCalls, 0, 'original click is held');
  upperPanel.close.click(); assert.equal(closeCalls, 0, 'rapid repeat does not enqueue duplicate native replay');
  f.advance(239); assert.equal(closeCalls, 0);
  f.advance(1); assert.equal(closeCalls, 1, 'one delayed replay reaches only upper-feed native listener');
  f.motion.destroy();
});

test('close unmount or destroy while delayed suppresses replay; ordinary click remains unaffected', () => {
  const f = fixture();
  const svg = f.mainPanel.close; let closeCalls = 0; svg.addEventListener('click', () => closeCalls++);
  f.mainPanel.root.className = 'VnOQo6MN'; f.mainPanel.root._box.width = 300;
  svg.click(); f.mainPanel.root.parentElement.removeChild(f.mainPanel.root); f.advance(300);
  assert.equal(closeCalls, 0, 'unmounted close target is not replayed');
  const p = f.panel(f.feed, false); p.comment._box = { left: 700, top: 100, width: 300, height: 700 };
  f.motion.refresh(); p.close.addEventListener('click', () => closeCalls++);
  p.close.click(); f.motion.destroy(); f.advance(300);
  assert.equal(closeCalls, 0, 'destroy cancels pending timer and replay');
});

test('visible upper-feed active video outranks background modal/feed; display:none preview remains ignored', () => {
  const f = fixture();
  const upper = f.el(f.doc.body, 'div', { class: 'upperFeedClass' }, { left: 1000, top: 0, width: 1000, height: 900 });
  const feed = f.el(upper, 'div', { 'data-e2e': 'feed-active-video' }, { left: 1000, top: 0, width: 1000, height: 900 });
  const pc = f.el(feed, 'div', { class: 'playerContainer' }, { left: 1000, top: 0, width: 1000, height: 900 });
  const xg = f.el(pc, 'div', { class: 'xgplayer' }, { left: 1000, top: 0, width: 1000, height: 900 });
  const controls = f.el(xg, 'xg-controls', {}, { left: 1000, top: 852, width: 1000, height: 48 });
  f.doc.flushMutations(); f.advance(0); f.motion.refresh();
  f.pointer('pointermove', feed, 1200, 850);
  f.advance(2600);
  assert.equal(controls._animations.length, 1, 'upper-feed controls receive the idle fade');
  assert.equal(f.controls._animations.length, 0, 'background feed controls are not selected');
  assert.equal(f.previewControls.style.getPropertyValue('opacity'), '', 'display:none preview controls remain untouched');
  f.motion.destroy();
});

test('popup open holds controls and popup/focus release restores idle timer', () => {
  const f = fixture();
  const menuTrigger = f.el(f.controls, 'button', { 'aria-expanded': 'true' }, { left: 950, top: 852, width: 32, height: 32 });
  f.doc.flushMutations(); f.advance(0);
  f.advance(4000); assert.equal(f.controls._animations.length, 0, 'visible native popup prevents fade');
  menuTrigger.setAttribute('aria-expanded', 'false'); f.doc.flushMutations();
  f.advance(2599); assert.equal(f.controls._animations.length, 0, 'idle interval restarts after popup closes');
  f.advance(1); assert.equal(f.controls._animations.length, 1, 'released popup resumes auto-hide');
  f.motion.destroy();
});

test('global childList observer filters unrelated churn; panel observer avoids player geometry scans', () => {
  const f = fixture(); f.doc.flushMutations(); f.advance(0);
  const pendingBefore = f.timers.size;
  f.el(f.doc.body, 'span', { class: 'unrelated-counter' }, { left: 0, top: 0, width: 10, height: 10 });
  f.doc.flushMutations(); assert.equal(f.timers.size, pendingBefore, 'unrelated page child is ignored');
  const playerRectReads = f.controls._rectCalls;
  f.el(f.mainPanel.root, 'div', { class: 'new-comment-row' }, { left: 0, top: 0, width: 100, height: 24 });
  f.doc.flushMutations(); f.advance(0);
  assert.equal(f.controls._rectCalls, playerRectReads, 'panel-internal child churn does not scan control geometry');
  f.feed.parentElement.removeChild(f.feed); f.doc.flushMutations(); f.advance(0);
  assert.equal(f.controls.style.getPropertyValue('opacity'), '0.8', 'tracked feed removal releases owned control style');
  f.motion.destroy();
});

console.log('Player motion smoke: 9 tests passed (mock lifecycle only; no claim about rendered pixels).');
