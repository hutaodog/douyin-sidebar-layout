'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var sidebarSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'sidebar.js'), 'utf8');
var functionStart = sidebarSource.indexOf('    function createSidebarSpring(win, onFrame) {');
var functionEnd = sidebarSource.indexOf('\n    function normalizedText(element) {', functionStart);
assert(functionStart >= 0 && functionEnd > functionStart, 'createSidebarSpring must be present in src/sidebar.js');
var functionSource = sidebarSource.slice(functionStart, functionEnd);
var createSidebarSpring = vm.runInNewContext('(function () {\n' + functionSource + '\nreturn createSidebarSpring;\n})()', { TypeError: TypeError });
var testsPassed = 0;

function near(actual, expected, message) {
  assert(Math.abs(actual - expected) < 1e-9, (message || 'values differ') + ': ' + actual + ' / ' + expected);
}

function fakeWindow(options) {
  options = options || {};
  var time = 0;
  var nextId = 0;
  var pending = {};
  var captured = {};
  var listeners = [];
  var maximumPending = 0;
  var requests = 0;
  var removals = 0;
  var media = { matches: !!options.reduced };

  function addListener(listener) { listeners.push(listener); }
  function removeListener(listener) {
    var index = listeners.indexOf(listener);
    if (index !== -1) listeners.splice(index, 1);
    removals += 1;
  }

  if (options.legacy) {
    media.addListener = addListener;
    media.removeListener = removeListener;
  } else {
    media.addEventListener = function (eventName, listener) {
      assert.strictEqual(eventName, 'change');
      addListener(listener);
    };
    media.removeEventListener = function (eventName, listener) {
      assert.strictEqual(eventName, 'change');
      removeListener(listener);
    };
  }

  var win = {
    matchMedia: function (query) {
      assert.strictEqual(query, '(prefers-reduced-motion: reduce)');
      return media;
    },
    cancelAnimationFrame: function (id) { delete pending[id]; }
  };
  if (!options.noPerformance) win.performance = { now: function () { return time; } };
  if (!options.noRaf) {
    win.requestAnimationFrame = function (callback) {
      var id = nextId++;
      pending[id] = callback;
      captured[id] = callback;
      requests += 1;
      maximumPending = Math.max(maximumPending, Object.keys(pending).length);
      return id;
    };
  }

  return {
    win: win,
    step: function (milliseconds) {
      time += milliseconds;
      var ids = Object.keys(pending);
      ids.forEach(function (id) {
        var callback = pending[id];
        if (callback) {
          delete pending[id];
          callback(time);
        }
      });
    },
    flush: function () {
      var count = 0;
      while (Object.keys(pending).length) {
        assert(count++ < 240, 'spring must settle within 240 frames');
        this.step(16);
      }
    },
    changeMotion: function (matches) {
      media.matches = matches;
      listeners.slice().forEach(function (listener) { listener({ matches: matches }); });
    },
    pendingCount: function () { return Object.keys(pending).length; },
    firstCallback: function () { return pending[Object.keys(pending)[0]]; },
    lastCaptured: function () { return captured[nextId - 1]; },
    listener: function () { return listeners[0]; },
    listenerCount: function () { return listeners.length; },
    removals: function () { return removals; },
    requests: function () { return requests; },
    maximumPending: function () { return maximumPending; }
  };
}

function makeSpring(fixture) {
  var frames = [];
  return {
    frames: frames,
    spring: createSidebarSpring(fixture.win, function (width, settled) {
      assert.strictEqual(typeof width, 'number');
      assert(isFinite(width), 'all emitted widths must be finite');
      frames.push({ width: width, settled: settled });
    })
  };
}

function test(name, body) {
  body();
  testsPassed += 1;
  console.log('PASS ' + name);
}

function analyticStep(width, velocity, target, dt) {
  var distance = width - target;
  var coefficient = velocity + 18 * distance;
  var decay = Math.exp(-18 * dt);
  return {
    width: target + (distance + coefficient * dt) * decay,
    velocity: (velocity - 18 * coefficient * dt) * decay
  };
}

test('critical damping follows omega 18 and settles monotonically in both directions', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  assert.strictEqual(model.spring.current(), null);
  model.spring.setTarget(72, 160);
  assert.strictEqual(model.spring.current(), 160);
  assert.strictEqual(model.frames.length, 0, 'animated application is deferred to rAF');
  assert.strictEqual(fixture.pendingCount(), 1, 'rAF id zero is a valid pending frame');
  fixture.step(16);
  near(model.spring.current(), 72 + (88 + 18 * 88 * 0.016) * Math.exp(-18 * 0.016));
  fixture.flush();
  var previous = 160;
  model.frames.forEach(function (frame) {
    assert(frame.width <= previous && frame.width >= 72, 'collapse is monotonic without overshoot');
    previous = frame.width;
  });
  assert.strictEqual(previous, 72);
  assert.strictEqual(model.frames[model.frames.length - 1].settled, true);
  assert(model.frames.slice(0, -1).every(function (frame) { return !frame.settled; }));
  var oldLength = model.frames.length;
  model.spring.setTarget(160, 999);
  fixture.flush();
  previous = 72;
  model.frames.slice(oldLength).forEach(function (frame) {
    assert(frame.width >= previous && frame.width <= 160, 'expansion is monotonic without overshoot');
    previous = frame.width;
  });
  assert.strictEqual(previous, 160);
  assert.strictEqual(fixture.maximumPending(), 1);
});

test('retargeting is position-continuous and preserves reversal velocity', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  var expected = { width: 160, velocity: 0 };
  model.spring.setTarget(72, 160);
  for (var index = 0; index < 5; index += 1) {
    fixture.step(16);
    expected = analyticStep(expected.width, expected.velocity, 72, 0.016);
  }
  var before = model.spring.current();
  model.spring.setTarget(160, 999);
  assert.strictEqual(model.spring.current(), before, 'retarget must not reset position to an endpoint or seed');
  expected = analyticStep(expected.width, expected.velocity, 160, 0.016);
  fixture.step(16);
  near(model.spring.current(), expected.width, 'reversal must keep pre-existing momentum');
  assert(model.spring.current() < before, 'velocity is not discarded when the target reverses');
  fixture.flush();
  assert.strictEqual(model.spring.current(), 160);
  assert.strictEqual(fixture.maximumPending(), 1);
});

test('rapid reversals and duplicate targets keep one rAF chain', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  var expected = { width: 160, velocity: 0 };
  var target = 72;
  model.spring.setTarget(target, 160);
  for (var index = 0; index < 50; index += 1) {
    expected = analyticStep(expected.width, expected.velocity, target, 0.016);
    fixture.step(16);
    near(model.spring.current(), expected.width);
    target = target === 72 ? 160 : 72;
    model.spring.setTarget(target, 999);
    model.spring.setTarget(target);
    model.spring.setTarget(target);
    assert.strictEqual(fixture.pendingCount(), 1);
  }
  fixture.flush();
  assert.strictEqual(model.spring.current(), 72);
  assert.strictEqual(fixture.maximumPending(), 1);
});

test('initial reduced motion settles synchronously without scheduling', function () {
  var fixture = fakeWindow({ reduced: true });
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  assert.deepStrictEqual(model.frames, [{ width: 72, settled: true }]);
  assert.strictEqual(fixture.requests(), 0);
  model.spring.setTarget(160);
  assert.deepStrictEqual(model.frames[1], { width: 160, settled: true });
  model.spring.setTarget(160);
  assert.deepStrictEqual(model.frames[2], { width: 160, settled: true }, 'same-target refresh reapplies the settled width');
  assert.strictEqual(model.frames.length, 3);
  model.spring.destroy();
  assert.strictEqual(fixture.listenerCount(), 0);
});

test('motion preference changes settle immediately and invalidate stale frames', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  fixture.step(16);
  var stale = fixture.firstCallback();
  fixture.changeMotion(true);
  assert.strictEqual(model.spring.current(), 72);
  assert.deepStrictEqual(model.frames[model.frames.length - 1], { width: 72, settled: true });
  assert.strictEqual(fixture.pendingCount(), 0);
  var count = model.frames.length;
  stale(5000);
  assert.strictEqual(model.frames.length, count);
  assert.strictEqual(fixture.pendingCount(), 0);
  fixture.changeMotion(false);
  assert.strictEqual(fixture.pendingCount(), 0, 'leaving reduced motion does not restart a settled spring');
  model.spring.setTarget(160);
  assert.strictEqual(fixture.pendingCount(), 1);
  fixture.flush();
  assert.strictEqual(model.spring.current(), 160);
});

test('legacy media listeners are supported and detached', function () {
  var fixture = fakeWindow({ legacy: true });
  var model = makeSpring(fixture);
  assert.strictEqual(fixture.listenerCount(), 1);
  model.spring.setTarget(72, 160);
  fixture.changeMotion(true);
  assert.strictEqual(model.spring.current(), 72);
  model.spring.destroy();
  model.spring.destroy();
  assert.strictEqual(fixture.listenerCount(), 0);
  assert.strictEqual(fixture.removals(), 1);
});

test('missing rAF falls back to an immediate exact target', function () {
  var fixture = fakeWindow({ noRaf: true });
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  model.spring.setTarget(160);
  assert.deepStrictEqual(model.frames, [{ width: 72, settled: true }, { width: 160, settled: true }]);
  assert.strictEqual(model.spring.current(), 160);
  assert.strictEqual(fixture.pendingCount(), 0);
});

test('missing performance clock uses the first rAF timestamp without a jump', function () {
  var fixture = fakeWindow({ noPerformance: true });
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  fixture.step(4000);
  assert.strictEqual(model.spring.current(), 160);
  fixture.step(16);
  near(model.spring.current(), analyticStep(160, 0, 72, 0.016).width);
  fixture.flush();
  assert.strictEqual(model.spring.current(), 72);
});

test('large time gaps are capped to a finite 64ms physics step', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  fixture.step(1000000);
  near(model.spring.current(), analyticStep(160, 0, 72, 0.064).width);
  fixture.flush();
  assert.strictEqual(model.spring.current(), 72);
});

test('stop holds position without emissions or stale callback resurrection', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  fixture.step(16);
  var stale = fixture.firstCallback();
  var held = model.spring.current();
  var count = model.frames.length;
  assert.strictEqual(model.spring.stop(), held);
  assert.strictEqual(fixture.pendingCount(), 0);
  stale(8000);
  fixture.changeMotion(true);
  assert.strictEqual(model.frames.length, count);
  assert.strictEqual(model.spring.current(), held);
  fixture.changeMotion(false);
  model.spring.setTarget(72, 999);
  fixture.flush();
  assert.strictEqual(model.spring.current(), 72);
});

test('destroy ignores stale rAF and media callbacks and future targets', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  model.spring.setTarget(72, 160);
  fixture.step(16);
  var staleFrame = fixture.firstCallback();
  var staleMedia = fixture.listener();
  var held = model.spring.current();
  var count = model.frames.length;
  model.spring.destroy();
  staleFrame(9000);
  staleMedia({ matches: true });
  model.spring.setTarget(160);
  model.spring.setTarget(NaN);
  model.spring.destroy();
  assert.strictEqual(model.frames.length, count);
  assert.strictEqual(model.spring.current(), held);
  assert.strictEqual(fixture.pendingCount(), 0);
  assert.strictEqual(fixture.listenerCount(), 0);
  assert.strictEqual(fixture.removals(), 1);
});

test('reentrant retargeting cannot create duplicate pending frames', function () {
  var fixture = fakeWindow();
  var frames = [];
  var spring = createSidebarSpring(fixture.win, function (width, settled) {
    frames.push({ width: width, settled: settled });
    if (frames.length === 1) spring.setTarget(160);
  });
  spring.setTarget(72, 160);
  fixture.step(16);
  assert.strictEqual(fixture.pendingCount(), 1);
  fixture.flush();
  assert.strictEqual(spring.current(), 160);
  assert.strictEqual(fixture.maximumPending(), 1);
});

test('reentrant destroy prevents the active callback from scheduling again', function () {
  var fixture = fakeWindow();
  var count = 0;
  var spring = createSidebarSpring(fixture.win, function () {
    count += 1;
    spring.destroy();
  });
  spring.setTarget(72, 160);
  fixture.step(16);
  assert.strictEqual(count, 1);
  assert.strictEqual(fixture.pendingCount(), 0);
  assert.strictEqual(fixture.listenerCount(), 0);
});

test('invalid numeric arguments throw before changing the running spring', function () {
  var fixture = fakeWindow();
  var model = makeSpring(fixture);
  assert.throws(function () { createSidebarSpring(fixture.win, null); }, TypeError);
  [NaN, Infinity, -Infinity, '72', null].forEach(function (invalid) {
    assert.throws(function () { model.spring.setTarget(invalid, 160); }, TypeError);
  });
  assert.strictEqual(model.spring.current(), null);
  model.spring.setTarget(72, 160);
  var before = model.spring.current();
  assert.throws(function () { model.spring.setTarget(160, NaN); }, TypeError);
  assert.strictEqual(model.spring.current(), before);
  assert.strictEqual(fixture.pendingCount(), 1);
  fixture.flush();
  assert.strictEqual(model.spring.current(), 72);
});

console.log('Spring smoke: ' + testsPassed + ' tests passed.');
