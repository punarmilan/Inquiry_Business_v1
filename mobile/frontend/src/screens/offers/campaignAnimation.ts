import type { AnimationObject } from '../../utils/uiAnimation';
import type { feedPalette } from '../../utils/feedPalette';

export type Feed = keyof typeof feedPalette;
export const campaigns = {
  all: { title: 'LOCAL FINDS', hi: 'लोकल खोज', accent: '#FF9FEA', art: '🛍️', colors: ['#E91AED', '#B000D6'] },
  popular: { title: 'HOT PICKS', hi: 'लोकप्रिय', accent: '#FFDE77', art: '🔥', colors: ['#E12865', '#9A074B'] },
  offers: { title: 'DEAL DROP', hi: 'खास ऑफ़र', accent: '#FFED87', art: '🎁', colors: ['#CA4B13', '#AB123C'] },
  nearby: { title: 'NEAR ME', hi: 'मेरे पास', accent: '#98FFE0', art: '📍', colors: ['#008577', '#005467'] },
} as const;

// One vector stroke per path, with coordinates encoded as x/y pairs.
const alphabet: Record<string, string> = {
  A:'18305078 1575', C:'702011172878', D:'18105071775818',
  E:'70101878 1464', F:'181070 1464', H:'1018 7078 1474',
  I:'1070 4048 1878', K:'1018 701478', L:'101878', M:'1810447078',
  N:'18107870', O:'206071776828171120', P:'18106071736414',
  R:'18106071736414 4478', S:'70201113246475776818', T:'1070 4048',
};
const fixed = (k: unknown) => ({ a:0, k });
const frame = (t: number, s: number[]) => ({ t, s, i:{ x:0.55,y:1 }, o:{ x:0.22,y:0 } });

export function campaignAnimation(feed: Feed, tint?: string): AnimationObject {
  const { title, accent } = campaigns[feed];
  const rgb = [1,3,5].map(i => parseInt((tint || accent).slice(i,i+2),16)/255).concat(1);
  const layers: object[] = [];
  let x = 0;
  for (const letter of title) {
    if (letter === ' ') { x += 3; continue; }
    const n = layers.length;
    const delay = feed === 'nearby' ? Math.abs(n - 2.5) * 3 : n * 1.5;
    const shapes = alphabet[letter].split(' ').map(path => {
      const v = path.match(/../g)!.map(pair => [Number(pair[0]),Number(pair[1])]);
      const handles = v.map(() => [0,0]);
      return { ty:'sh', ks:fixed({v,i:handles,o:handles,c:false}) };
    });
    const cx = x + 5;
    const startY = feed === 'offers' ? -5 : feed === 'nearby' ? 8 : 12;
    const angle = feed === 'popular' ? (n % 2 ? 18 : -18) : 0;
    layers.push({
      ty:4, ind:n+1, nm:letter+n, ip:0, op:52, st:0, sr:1,
      ks: {
        a:fixed([4,4,0]),
        o:{a:1,k:[frame(delay,[0]),frame(delay+6,[100])]},
        p:{a:1,k:[frame(delay,[feed==='nearby' ? cx+7 : cx,startY,0]),
          frame(delay+10,[cx,feed==='offers' ? 8 : 6,0]),frame(delay+18,[cx,7,0])]},
        r:{a:1,k:[frame(delay,[angle]),frame(delay+15,[0])]},
        s:{a:1,k:[frame(delay,[65,65,100]),frame(delay+10,[108,108,100]),frame(delay+18,[100,100,100])]},
      },
      shapes:[{ ty:'gr', it:[...shapes,
        {ty:'st',c:fixed(x > title.indexOf(' ')*10 ? rgb : [1,1,1,1]),o:fixed(100),w:fixed(2.5),lc:2,lj:2},
        {ty:'tr',p:fixed([0,0]),a:fixed([0,0]),s:fixed([100,100]),r:fixed(0),o:fixed(100)}] }],
    });
    x += 10;
  }
  return {v:'5.7.4',fr:48,ip:0,op:52,w:x,h:14,assets:[],layers};
}

// Small four-point glints behind the headline, independent of the title's script.
export function marketLights(tint: string, effect?: 'sparks' | 'snow' | 'confetti'): AnimationObject {
  const color = [1,3,5].map(i => parseInt(tint.slice(i,i+2),16)/255).concat(1);
  if (effect) {
    const colors = [color, [0.45,1,0.94,1], [1,0.38,0.6,1], [0.76,0.6,1,1]];
    const layers = Array.from({ length: 24 }, (_, index) => {
      const start = index % 12 * 5;
      const x = 6 + (index * 47) % 307;
      const drift = index % 2 ? 9 : -9;
      const rising = effect === 'sparks';
      const confetti = effect === 'confetti';
      const fill = confetti ? colors[index % colors.length] : effect === 'snow' ? [1,1,1,1] : color;
      const size = 2 + index % 3;
      return {
        ty: 4, ind: index + 1, nm: effect + index, ip: start, op: start + 42, st: 0, sr: 1,
        ks: {
          a: fixed([0,0,0]), s: fixed([100,100,100]),
          p: { a: 1, k: [frame(start, [x,rising ? 60 : 0,0]), frame(start + 42, [x + drift,rising ? 0 : 60,0])] },
          r: { a: 1, k: [frame(start, [0]), frame(start + 42, [drift * 30])] },
          o: { a: 1, k: [frame(start, [0]), frame(start + 8, [90]), frame(start + 34, [65]), frame(start + 42, [0])] },
        },
        shapes: [
          confetti ? { ty: 'rc', p: fixed([0,0]), s: fixed([3,7]), r: fixed(0.6) }
            : { ty: 'el', p: fixed([0,0]), s: fixed([size, rising ? size * 2 : size]) },
          { ty: 'fl', c: fixed(fill), o: fixed(100), r: 1 },
        ],
      };
    });
    return { v: '5.7.4', fr: 30, ip: 0, op: 100, w: 320, h: 60, assets: [], layers };
  }
  const v = [[0,-5],[1,-1],[4,0],[1,1],[0,5],[-1,1],[-4,0],[-1,-1]];
  const handles = v.map(() => [0,0]);
  const layers = [[12,36],[32,12],[57,51],[250,9],[294,45],[307,17]].map(([x,y],i) => {
    const delay = i * 7;
    return {ty:4,ind:i+1,nm:'Light '+i,ip:0,op:100,st:0,sr:1,
      ks:{a:fixed([0,0,0]),p:fixed([x,y,0]),r:fixed(12),s:fixed([100,100,100]),
        o:{a:1,k:[frame(0,[12]),frame(delay+15,[100]),frame(delay+50,[12]),frame(100,[12])]}},
      shapes:[{ty:'gr',it:[
        {ty:'sh',ks:fixed({v,i:handles,o:handles,c:true})},
        {ty:'fl',c:fixed(color),o:fixed(100),r:1},
        {ty:'tr',p:fixed([0,0]),a:fixed([0,0]),s:fixed([100,100]),r:fixed(0),o:fixed(100)}
      ]}]};
  });
  return {v:'5.7.4',fr:30,ip:0,op:100,w:320,h:60,assets:[],layers};
}
