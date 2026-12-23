const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');

const mobileFrontendRoot = path.resolve(__dirname, '..');

function loadTsModule(relativePath, { mocks = {}, react = React } = {}) {
  const filePath = path.resolve(mobileFrontendRoot, relativePath);
  const source = fs.readFileSync(filePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const req = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier === 'react') return react;
    return require(specifier);
  };
  new Function('require', 'module', 'exports', '__DEV__', outputText)(
    req,
    mod,
    mod.exports,
    false
  );
  return mod.exports;
}

test('hideTabBarOnScroll resets animation once and ignores repeated scroll calls', () => {
  const calls = [];
  class FakeAnimatedValue {
    constructor(initial) {
      this.value = initial;
    }
    stopAnimation() {
      calls.push('stopAnimation');
    }
    setValue(next) {
      calls.push(['setValue', next]);
      this.value = next;
    }
  }

  const mod = loadTsModule('src/navigation/hideTabBarOnScroll.ts', {
    mocks: {
      'react-native': { Animated: { Value: FakeAnimatedValue } },
    },
  });

  mod.showTabBar();
  mod.showTabBar();
  mod.setTabBarHeight(84);
  mod.handleTabBarScroll({});
  mod.handleTabBarScroll({});

  assert.deepEqual(calls, ['stopAnimation', ['setValue', 0]]);
});

test('StitchTabBar syncs tab bar height inside useEffect, never during render', () => {
  const syncCalls = [];
  const queuedEffects = [];

  const fakeReact = {
    ...React,
    useEffect(effect) {
      queuedEffects.push(effect);
    },
  };

  const { StitchTabBar } = loadTsModule('src/navigation/StitchTabBar.tsx', {
    react: fakeReact,
    mocks: {
      './TabArt': { TabArt: 'TabArt' },
      '../components/HomeMotion': { MotionTab: 'MotionTab' },
      'react-native': {
        Animated: { Value: class {}, View: 'AnimatedView' },
        StyleSheet: { create: (styles) => styles },
        Text: 'Text',
        View: 'View',
      },
      'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
      '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' },
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 10, bottom: 20, left: 0, right: 0 }) },
      '../context/AppContext': { useApp: () => ({ themeMode: 'light' }) },
      '../hooks/useUIConfig': { useUIConfig: () => ({ state: null }) },
      '../theme': {
        theme: { colors: { text: '#111', surface: '#fff', border: '#eee', background: '#fff' }, fontFamily: {} },
        createThemedStyles: (fn) => fn({ text: '#111', surface: '#fff', border: '#eee', background: '#fff' }),
      },
      './hideTabBarOnScroll': {
        setTabBarHeight: (height) => syncCalls.push(height),
        tabBarTranslateY: 0,
      },
    },
  });

  const descriptors = { r1: { options: {} }, r2: { options: {} } };
  const navigation = { emit: () => ({ defaultPrevented: false }), navigate: () => {} };
  StitchTabBar({
    state: { index: 0, routes: [{ key: 'r1', name: 'OffersTab' }, { key: 'r2', name: 'PostTab' }] },
    descriptors,
    navigation,
    insets: { top: 10, bottom: 20, left: 0, right: 0 },
  });

  assert.equal(syncCalls.length, 0, 'setTabBarHeight must not run synchronously during render');
  assert.equal(queuedEffects.length, 1);
  queuedEffects[0]();
  assert.deepEqual(syncCalls, [84]);
});

test('refreshStoredLocation reuses preloadedCities without duplicate /cities fetches or unnecessary storage writes', async () => {
  const storedCity = { _id: 'pune-1', name: 'Pune', slug: 'pune', localities: ['Wakad'] };
  const storedLocation = {
    city: storedCity,
    locality: 'Wakad',
    latitude: 18.59,
    longitude: 73.76,
    source: 'manual',
  };

  const kv = new Map([
    ['inquiryexperts_hyperlocal_location', JSON.stringify(storedLocation)],
    ['inquiryexperts_saved_locations', JSON.stringify([storedLocation])],
  ]);
  const setCalls = [];
  let listCitiesCalls = 0;
  const uiCityCalls = [];

  const states = [];
  const refs = [];
  const pendingEffects = [];
  let hookCursor = 0;
  let refCursor = 0;

  const hookReact = {
    ...React,
    useState(initial) {
      const idx = hookCursor++;
      if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
      return [states[idx], (next) => { states[idx] = typeof next === 'function' ? next(states[idx]) : next; }];
    },
    useRef(initial) {
      const idx = refCursor++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
    useCallback: (fn) => fn,
    useEffect(effect) {
      pendingEffects.push(effect);
    },
  };

  const { useHyperlocalLocation } = loadTsModule('src/hooks/useHyperlocalLocation.ts', {
    react: hookReact,
    mocks: {
      'react-native': { Alert: { alert: () => {} } },
      '@react-native-async-storage/async-storage': {
        getItem: async (k) => (kv.has(k) ? kv.get(k) : null),
        setItem: async (k, v) => {
          setCalls.push(k);
          kv.set(k, v);
        },
        removeItem: async (k) => { kv.delete(k); },
      },
      'expo-location': {},
      '../services/api': {
        listSupportedCities: async () => {
          listCitiesCalls += 1;
          return { success: true, data: [storedCity] };
        },
        getCityAvailability: async () => ({ city: storedCity }),
      },
      '../services/uiCampaignLocation': {
        setUICity: (id) => uiCityCalls.push(id),
      },
      '../context/AppContext': {
        useApp: () => ({ accessToken: 'tok-1' }),
      },
      '../services/manualLocation': {
        needsManualLocationRepair: () => false,
        resolveManualCoordinates: async () => null,
      },
    },
  });

  const result = useHyperlocalLocation({ autoDetect: false, promptOnEmpty: false });
  assert.equal(pendingEffects.length, 1);
  await pendingEffects[0]();
  assert.equal(listCitiesCalls, 1);
  assert.equal(setCalls.filter((k) => k === 'inquiryexperts_hyperlocal_location').length, 0);

  await result.refreshStoredLocation([storedCity]);
  assert.equal(listCitiesCalls, 1, 'preloadedCities must skip duplicate listSupportedCities call');
  assert.equal(setCalls.filter((k) => k === 'inquiryexperts_hyperlocal_location').length, 0, 'unchanged city must not rewrite storage');
  assert.deepEqual(uiCityCalls, ['pune-1']);

  const updatedCity = { _id: 'pune-2', name: 'Pune', slug: 'pune', localities: ['Wakad'] };
  await result.refreshStoredLocation([updatedCity]);
  assert.equal(listCitiesCalls, 1);
  assert.equal(setCalls.filter((k) => k === 'inquiryexperts_hyperlocal_location').length, 1, 'changed city must persist update');
  assert.deepEqual(uiCityCalls, ['pune-1', 'pune-2']);
});
