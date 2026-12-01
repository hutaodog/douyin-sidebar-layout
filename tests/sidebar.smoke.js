'use strict';
/*
 * Dependency-free renderer smoke tests. This is a deliberately small DOM model:
 * it checks lifecycle and reversible DOM/style ownership, not pixel-perfect layout.
 * Run: node tests/sidebar.smoke.js
 */
const assert = require('node:assert/strict');
const install = require('../src/sidebar.js');

class Style {
  constructor() { this.values = Object.create(null); this.priorities = Object.create(null); }
  setProperty(name, value, priority = '') { this.values[name] = String(value); this.priorities[name] = priority; }
  getPropertyValue(name) { return this.values[name] || ''; }
  getPropertyPriority(name) { return this.priorities[name] || ''; }
  removeProperty(name) { delete this.values[name]; delete this.priorities[name]; }
}

class Element {
  constructor(doc, tag, attrs = {}, box = {}) {
    this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.children = [];
    this.parentElement = null; this.attributes = Object.create(null); this.style = new Style();
    this._text = ''; this._listeners = Object.create(null);
    this._box = Object.assign({ left: 0, top: 0, width: 80, height: 32 }, box);
    Object.keys(attrs).forEach((key) => this.setAttribute(key, attrs[key]));
  }
  get isConnected() {
    let current = this;
    while (current) { if (current === this.ownerDocument.documentElement) return true; current = current.parentElement; }
    return false;
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  get innerText() { return this.textContent; }
  appendChild(child) { child.parentElement = this; child.ownerDocument = this.ownerDocument; this.children.push(child); return child; }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) { this.children.splice(i, 1); child.parentElement = null; } return child; }
  contains(node) { let current = node; while (current) { if (current === this) return true; current = current.parentElement; } return false; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  removeAttribute(name) { delete this.attributes[name]; }
  matches(selector) { return matches(this, selector); }
  querySelectorAll(selector) { return descendants(this).filter((node) => selector.split(',').some((part) => matches(node, part.trim()))); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getBoundingClientRect() { const b = this._box; return { left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height, width: b.width, height: b.height }; }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  dispatchEvent(event) { for (const fn of this._listeners[event.type] || []) fn.call(this, event); }
}

function descendants(node) { return node.children.flatMap((child) => [child, ...descendants(child)]); }
function matches(node, selector) {
  selector = selector.trim();
  if (selector.startsWith('.')) return node.className.split(/\s+/).includes(selector.slice(1));
  if (selector.startsWith('#')) return node.id === selector.slice(1);
  const attr = selector.match(/^\[([^=\]]+)(?:=["']?([^\]"']+)["']?)?\]$/);
  if (attr) return node.getAttribute(attr[1]) !== null && (attr[2] === undefined || node.getAttribute(attr[1]) === attr[2]);
  return node.tagName.toLowerCase() === selector.toLowerCase();
}

class Document {
  constructor() {
    this.documentElement = new Element(this, 'html'); this.head = new Element(this, 'head'); this.body = new Element(this, 'body');
    this.documentElement.appendChild(this.head); this.documentElement.appendChild(this.body); this.readyState = 'complete';
  }
  createElement(tag) { return new Element(this, tag); }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
  querySelector(selector) { return this.documentElement.querySelector(selector); }
  getElementById(id) { return this.querySelector('#' + id); }
  addEventListener() {}
}

function makeWindow(doc) {
  let timer = 0;
  return {
    document: doc, location: { hostname: 'www.douyin.com' }, innerWidth: 1440, innerHeight: 900,
    getComputedStyle(node) { return { display: node.style.getPropertyValue('display'), visibility: 'visible', opacity: '1' }; },
    setTimeout(fn) { fn(); return ++timer; }, clearTimeout() {},
    setInterval() { return ++timer; }, clearInterval() {}, addEventListener() {}, removeEventListener() {},
    MutationObserver: class { observe() {} disconnect() {} }
  };
}

function buildFixture() {
  const doc = new Document(); const win = makeWindow(doc);
  const root = new Element(doc, 'main', { id: 'root' }, { left: 0, top: 0, width: 1440, height: 900 });
  const nav = new Element(doc, 'aside', {}, { left: 0, top: 0, width: 220, height: 900 }); root.appendChild(nav);
  const routes = [
    ['tab-discover', '精选'], ['tab-recommend', '推荐'], ['tab-aisearch', 'AI抖音'], ['tab-follow', '关注'],
    ['tab-friend', '朋友'], ['tab-user_self', '我的'], ['tab-live', '直播'], ['tab-vs', '放映厅'],
    ['tab-series', '短剧'], ['tab-microgame', '小游戏']
  ];
  routes.forEach(([klass, text], i) => {
    const item = new Element(doc, 'a', { class: klass }, { left: 8, top: 50 + i * 48, width: 180, height: 36 });
    const label = new Element(doc, 'span', {}, { left: 44, top: 58 + i * 48, width: 60, height: 20 }); label.textContent = text;
    item.appendChild(label); nav.appendChild(item);
  });
  const header = new Element(doc, 'header', {}, { left: 950, top: 0, width: 450, height: 110 }); root.appendChild(header);
  ['充钻石', '壁纸', '通知', '消息', '投稿'].forEach((label, i) => {
    const button = new Element(doc, 'button', { 'aria-label': label }, { left: 1000 + i * 70, top: 20, width: 56, height: 32 });
    button.appendChild(new Element(doc, 'span', {}, { left: 0, top: 0, width: 40, height: 20 })); button.children[0].textContent = label; header.appendChild(button);
  });
  const avatar = new Element(doc, 'button', {}, { left: 1360, top: 20, width: 42, height: 42 });
  avatar.appendChild(new Element(doc, 'img', {}, { left: 1364, top: 24, width: 32, height: 32 })); header.appendChild(avatar);
  doc.body.appendChild(root);
  return { doc, win, nav, header };
}

(function run() {
  const fixture = buildFixture();
  const api = install(fixture.win, fixture.doc);
  assert.equal(typeof api.refresh, 'function');
  assert.equal(fixture.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length, 6);
  const toggle = api.toggle;
  assert.ok(toggle && toggle.isConnected);

  toggle.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  assert.equal(fixture.doc.body.getAttribute('data-douyin-sidebar-layout'), 'collapsed');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(fixture.doc.querySelectorAll('[data-douyin-sidebar-layout-label]').length >= 10, true);
  api.refresh();
  assert.equal(fixture.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length, 6);

  // A text-only accessible action root must remain clickable when collapsed.
  const notify = fixture.doc.querySelector('[data-douyin-sidebar-layout-action="notifications"]');
  assert.notEqual(notify.style.getPropertyValue('display'), 'none');

  // Replacing React's internal label is repaired on the next refresh.
  const oldLabel = notify.querySelector('span'); notify.removeChild(oldLabel);
  const newLabel = new Element(fixture.doc, 'span', {}, { left: 0, top: 0, width: 40, height: 20 }); newLabel.textContent = '通知'; notify.appendChild(newLabel);
  api.refresh();
  assert.equal(newLabel.getAttribute('data-douyin-sidebar-layout-label'), 'notifications');
  api.destroy();
  assert.equal(fixture.doc.querySelector('[data-douyin-sidebar-layout-toggle]'), null);
  assert.equal(fixture.doc.querySelectorAll('[data-douyin-sidebar-layout-action]').length, 0);
  assert.equal(newLabel.style.getPropertyValue('display'), '');
  console.log('sidebar smoke tests: PASS');
})();
