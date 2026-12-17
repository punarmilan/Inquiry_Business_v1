import { mixed, optionsFor, summary } from '../phase12-step4/workload.js';
const base = optionsFor('normal');
const target = Number(__ENV.VUS || 250);
const mid = Math.max(25, Math.round(target * 0.4));
export const options = {
  ...base,
  vus: undefined,
  duration: undefined,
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
export default mixed;
export { mixed } from '../phase12-step4/workload.js';
export const handleSummary = summary;
