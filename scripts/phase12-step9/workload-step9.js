import http from 'k6/http';
import { check, sleep, fail } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import execution from 'k6/execution';

export const fixture = JSON.parse(open(__ENV.FIXTURE || '../../tmp/phase12-step9/private/load-step9.json'));
export const mobile = __ENV.MOBILE_URL || 'http://127.0.0.1:5140';
export const admin = __ENV.ADMIN_URL || 'http://127.0.0.1:5141';
for (const url of [mobile, admin]) {
  if (!/^http:\/\/127\.0\.0\.1:(5140|5141)$/.test(url)) throw Error('Only dedicated loopback targets accepted');
}

export const unexpected = new Rate('unexpected_failure');
export const legitimateRejection = new Rate('legitimate_rejection');
export const throttled = new Counter('rate_limited');
export const successful = new Counter('successful_requests');
export const latency = new Trend('accepted_latency', true);
export const coreLatency = new Trend('core_latency', true);
export const heavyLatency = new Trend('heavy_latency', true);
export const validations = new Rate('semantic_failure');
export const recoveryLatency = new Trend('recovery_latency', true);
export const spikeLatency = new Trend('spike_latency', true);
export const baselineLatency = new Trend('baseline_latency', true);

const customer = [
  ['home', '/ui/runtime?campaignVersion=1'],
  ['discovery', '/offers/home-showcase?latitude=18&longitude=73&cityId=' + fixture.city],
  ['nearby', '/offers/nearby?latitude=18&longitude=73&cityId=' + fixture.city + '&paginationMode=cursor'],
  ['services', '/services/providers?cityId=' + fixture.city + '&categoryId=' + fixture.category + '&locality=Central'],
  ['business', '/businesses/' + fixture.business],
  ['saved', '/offers/saved'],
  ['notifications', '/notifications'],
  ['profile', '/users/profile'],
  ['bookings', '/services/bookings?paginationMode=cursor'],
];
const business = [
  ['myBusiness', '/businesses/mine'],
  ['myOffers', '/offers/mine'],
  ['businessDashboard', '/subscriptions/mine'],
  ['payments', '/payments/mine'],
];
const administration = [
  ['adminUsers', '/users'],
  ['adminBusinesses', '/hyperlocal/businesses'],
  ['adminOffers', '/hyperlocal/offers'],
  ['dashboard', '/dashboard/stats'],
  ['adminBookings', '/hyperlocal/bookings'],
  ['adminTransactions', '/transactions'],
  ['releases', '/ui/releases'],
];

let etag;
let semanticDiagnostics = 0;
function recordSemantic(valid, name, status, reason) {
  validations.add(!valid, { name, reason: valid ? 'none' : reason });
  if (!valid && semanticDiagnostics++ < 3) console.warn(JSON.stringify({ diagnostic: 'semantic_failure', name, status, reason }));
}

export function request(base, path, token, name, method = 'GET', body = null, extra = {}) {
  const heavy = ['nearby', 'business', 'dashboard', 'discovery'].includes(name);
  const response = http.request(method, base + path, body ? JSON.stringify(body) : null, {
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...extra },
    tags: { name, kind: heavy ? 'heavy' : 'core' },
    timeout: '30s',
    redirects: 0,
    responseCallback: http.expectedStatuses(200, 201, 304, 401, 403, 404, 429, 503),
  });
  const limited = response.status === 429;
  if (limited) throttled.add(1);
  legitimateRejection.add(limited || response.status === 503, { name });
  const ok = [200, 201, 304].includes(response.status);
  unexpected.add(!ok && !limited, { name });
  if (ok) {
    successful.add(1);
    latency.add(response.timings.duration, { name });
    (heavy ? heavyLatency : coreLatency).add(response.timings.duration);
    if (__ENV.TEST_KIND === 'spike') {
      const ms = execution.instance.currentTestRunDuration;
      (ms < 20000 ? baselineLatency : ms < 50000 ? spikeLatency : recoveryLatency).add(response.timings.duration);
    }
  }
  check(response, { 'expected success': () => ok });
  return response;
}

export function mixed() {
  const choice = Math.random();
  const role = choice < 0.75 ? 'customer' : choice < 0.95 ? 'business' : 'admin';
  const list = role === 'customer' ? customer : role === 'business' ? business : administration;
  const [name, path] = list[Math.floor(Math.random() * list.length)];

  let token;
  let expectedActorId;
  if (role === 'admin') {
    const idx = __VU % fixture.adminTokens.length;
    token = fixture.adminTokens[idx];
    expectedActorId = fixture.adminIds[idx];
  } else if (role === 'business') {
    const idx = __VU % fixture.businessTokens.length;
    token = fixture.businessTokens[idx];
    expectedActorId = fixture.businessActorIds[idx];
  } else {
    const idx = (__VU % fixture.customerTokens.length);
    token = fixture.customerTokens[idx];
    expectedActorId = fixture.customerIds[idx];
  }

  const r = request(role === 'admin' ? admin : mobile, path, token, name);
  if (r.status === 200) {
    let b;
    try { b = r.json(); } catch { recordSemantic(false, name, r.status, 'invalid_json'); return; }
    let valid = b?.success === true;
    if (name === 'profile') valid = valid && Boolean(b.user) && String(b.user._id) === expectedActorId;
    if (name === 'myOffers') valid = valid && Array.isArray(b.data) && b.data.every((x) => String(x.owner) === expectedActorId);
    if (name === 'home') {
      valid = valid && b.enabled === true;
      etag = r.headers.Etag;
    }
    recordSemantic(valid, name, r.status, name === 'profile' ? 'profile_actor_contract' : name === 'myOffers' ? 'offer_owner_contract' : name === 'home' ? 'runtime_enabled_contract' : 'success_contract');
    check(r, { 'response contract and actor isolation': () => valid });
  }
  if (name === 'home' && etag && Math.random() < 0.3) {
    const conditional = request(mobile, path, token, 'runtime304', 'GET', null, { 'If-None-Match': etag });
    recordSemantic([304, 429, 503].includes(conditional.status), 'runtime304', conditional.status, 'conditional_status_contract');
  }
  sleep(Number(__ENV.THINK_MIN || 3) + Math.random() * Number(__ENV.THINK_SPREAD || 4));
}

export function summary(data) {
  return { [__ENV.SUMMARY || 'tmp/phase12-step9/latest-summary.json']: JSON.stringify(data, null, 2) };
}

export function optionsFor() {
  const kind = __ENV.SCENARIO_KIND || 'normal';
  const duration = __ENV.DURATION || '60s';
  const vus = Number(__ENV.VUS || 100);
  const thresholds = {
    unexpected_failure: ['rate<0.01'],
    semantic_failure: ['rate<0.01'],
    legitimate_rejection: ['rate<0.01'],
    core_latency: ['p(95)<500'],
    heavy_latency: ['p(95)<2000'],
  };
  const common = {
    thresholds,
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
    discardResponseBodies: false,
  };
  if (kind === 'ramp') {
    const target = Number(__ENV.VUS || 250);
    const mid = Math.max(25, Math.round(target * 0.4));
    return {
      ...common,
      scenarios: {
        ramp: {
          executor: 'ramping-vus',
          startVUs: 25,
          stages: [
            { duration: '20s', target: mid },
            { duration: '20s', target: target },
            { duration: __ENV.HOLD_DURATION || '40s', target: target },
          ],
        },
      },
    };
  }
  if (kind === 'spike') {
    return {
      ...common,
      scenarios: {
        spike: {
          executor: 'ramping-vus',
          startVUs: vus,
          stages: [
            { duration: '20s', target: vus },
            { duration: '5s', target: Number(__ENV.PEAK_VUS || 250) },
            { duration: '20s', target: Number(__ENV.PEAK_VUS || 250) },
            { duration: '5s', target: vus },
            { duration: '30s', target: vus },
          ],
        },
      },
    };
  }
  if (kind === 'arrival') {
    return {
      ...common,
      scenarios: {
        requests: {
          executor: 'constant-arrival-rate',
          rate: Number(__ENV.RATE || 15),
          timeUnit: '1s',
          duration,
          preAllocatedVUs: vus,
          maxVUs: Number(__ENV.MAX_VUS || 80),
          exec: 'mixed',
        },
      },
    };
  }
  return { ...common, vus, duration };
}

export const options = optionsFor();
export default mixed;
export const handleSummary = summary;
