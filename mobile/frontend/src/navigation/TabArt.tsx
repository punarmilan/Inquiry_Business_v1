import React, { useContext, useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import LottieView, { type AnimationObject } from 'lottie-react-native';
import { Motion } from '../components/HomeMotion';

// Original single-line glyphs on a 7 x 10 grid. Each pair is one x/y point.
const letters: Record<string, string> = {
  H:'1019 7079 1474', M:'1910447079', P:'19106071736414', N:'19107970',
  O:'206071776928171120', S:'712011132576786919', T:'1070 4049',
  E:'70101979 1464', X:'1079 7019', L:'101979', R:'19106071736414 4479',
  C:'712011172978', D:'19105071775919',
  o:'236374786929181423', e:'167674632314182969',
  m:'1913 14234349 44537379', r:'1913 253363', f:'292160 0454',
  i:'1319 1011', l:'1019', s:'732314152667786919', v:'134973',
  c:'732314182979', a:'797363231418296978',
  t:'202849 0353', u:'131829697873 7379', y:'1349 7329',
  '&':'79671612214142161829697874', ' ':'',
};
const fixed = (k: unknown) => ({ a: 0, k });
const frame = (t: number, s: number[]) => ({ t, s, i: { x: 0.65, y: 1 }, o: { x: 0.35, y: 0 } });

function composition(label: string, icon: boolean, color: string): AnimationObject {
  const jump = label === 'POST';
  const typing = label === 'services';
  const end = typing ? 54 : jump ? 40 : 32;
  const layers: object[] = [];
  const ink = [1,3,5].map(i => parseInt(color.slice(i,i+2),16)/255).concat(1);
  const add = (points: number[][][], x: number, delay: number, width: number) => {
    const y = icon ? 12 : 7;
    const shapes = points.map(v => {
      const handles = v.map(() => [0,0]);
      return { ty:'sh', ks:fixed({ v, i:handles, o:handles, c:false }) };
    });
    // Each Services glyph enters on its own frame. POST shares one jump arc.
    const start = typing ? layers.length * 6 : 0;
    const arc = [[0,0,100],[4,0.6,86],[13,-7,108],[21,0.6,84],[27,-2.5,104],[33,0.3,94],[37,0,100]];
    const position = jump ? arc.map(([t,dy]) => frame(t,[x,15+dy,0]))
      : [frame(delay,[x,y,0]),frame(delay+6,[x,y-1.4,0]),frame(delay+15,[x,y,0])];
    const scale = jump ? arc.map(([t,,sy]) => frame(t,[100,sy,100]))
      : [frame(delay,[91,91,100]),frame(delay+7,[104,104,100]),frame(delay+17,[100,100,100])];
    layers.push({ ty:4, ind:layers.length+1, nm:label, ip:start, op:end, st:0, sr:1,
      ks:{ a:fixed([icon ? 12 : 4, icon ? 12 : 5, 0]), o:fixed(100), r:fixed(0),
        p:typing ? fixed([x,y,0]) : {a:1,k:position},
        s:typing ? fixed([100,100,100]) : {a:1,k:scale} },
      shapes:[{ty:'gr',it:[...shapes,
        {ty:'st', c:fixed(ink), o:fixed(100), w:fixed(width), lc:2, lj:2},
        {ty:'tr', p:fixed([0,0]), a:fixed([0,0]), s:fixed([100,100]), r:fixed(0), o:fixed(100)}]}] });
  };
  let w = 24;
  if (icon) {
    if (label === 'Home') add([[[3,11],[12,4],[21,11]],[[5,10],[5,20],[10,20],[10,14],[14,14],[14,20],[19,20],[19,10]]],12,0,2);
    else if (label === 'Profile') {
      add([Array.from({length:25},(_,i)=>[12+4*Math.cos(i*Math.PI/12),8+4*Math.sin(i*Math.PI/12)])],12,0,2);
      add([[[4,20],[5,17],[8,15],[12,14],[16,15],[19,17],[20,20],[4,20]]],12,4,2);
    } else {
      for (let i=0;i<4;i++) {
        const y = i<2 ? 5 : 14;
        add([[[9,y],[15,y],[15,y+6],[9,y+6],[9,y]]],i%2 ? 16.5 : 7.5,i*3,2);
      }
    }
  } else {
    w = 0;
    [...label].forEach((letter,index) => {
      const narrow = 'il'.includes(letter);
      const strokes = letters[letter];
      if (strokes) add(strokes.split(' ').map(path => path.match(/../g)!.map(pair =>
        [Number(pair[0]), Number(pair[1])])), w+5, index*1.2, 1.65);
      w += narrow ? 4 : letter === ' ' ? 5 : 9;
    });
  }
  return {v:'5.7.4',fr:60,ip:0,op:end,w,h:icon ? 24 : jump ? 22 : 14,assets:[],layers};
}

type Props = { active: boolean; label: string; color: string; icon?: boolean; children: React.ReactNode };

function Playback({ label, color, icon = false, children }: Props) {
  const [done, setDone] = useState(false);
  const [ready, setReady] = useState(false);
  const source = useMemo(() => composition(label, icon, color), [label, icon, color]);
  if (done) return <>{children}</>;
  return <View pointerEvents="none">
    <View style={{ opacity:ready || label === 'services' ? 0 : 1 }}>{children}</View>
    <LottieView source={source} autoPlay loop={false} resizeMode="contain"
      onAnimationLoaded={() => setReady(true)} onAnimationFailure={() => setDone(true)}
      onAnimationFinish={() => setDone(true)} style={[StyleSheet.absoluteFill, label === 'POST' && { top: -9 }]} />
  </View>;
}

export function TabArt(props: Props) {
  const enabled = useContext(Motion);
  const { fontScale } = useWindowDimensions();
  return enabled && props.active && fontScale <= 1.2 ? <Playback {...props} /> : <>{props.children}</>;
}
