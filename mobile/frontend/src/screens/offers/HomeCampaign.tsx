import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import LottieView from 'lottie-react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Reveal, useLiveMotion } from '../../components/HomeMotion';
import { UIHomeMedia } from '../../components/UIHomeMedia';
import type { Offer } from '../../types/hyperlocal';
import type { UIHomeCard, UILocale } from '../../types/dynamicUI';
import { defaultHomeCards, homeCopy } from '../../utils/uiHome';
import { campaigns, campaignAnimation, type Feed } from './campaignAnimation';

const actions = {
  offers: ['Explore deals','ऑफ़र देखें','🏷️'],
  services: ['Book a pro','एक्सपर्ट खोजें','🧰'],
  post: ['Create post','पोस्ट बनाएँ','📣'],
  saved: ['Saved offers','सेव किए ऑफ़र','💝'],
  filter: ['Refine results','फ़िल्टर चुनें','🎯'],
  city: ['Change area','इलाका बदलें','🗺️'],
  wallet: ['My wallet','मेरा वॉलेट','👛'],
} as const;
type Action = keyof typeof actions;
const order: Record<Feed, Action[]> = {
  all:['offers','services','post','saved'],
  popular:['saved','offers','services','filter'],
  offers:['offers','wallet','saved','filter'],
  nearby:['city','filter','services','offers'],
};
const defaults = defaultHomeCards();
type Tile = { id:string; label:string; art:string; run:()=>void; media?:UIHomeCard };
type Props = {
  feed: Feed; locale:UILocale; offers:Offer[]; cards:UIHomeCard[];
  onSelect:(key:Action)=>void; onOffer:(id:string)=>void; onCardPress:(card:UIHomeCard)=>void;
};

function Headline({ feed, locale }: Pick<Props,'feed'|'locale'>) {
  const live = useLiveMotion();
  const [failed,setFailed] = useState(false);
  const source = useMemo(() => campaignAnimation(feed),[feed]);
  const { title, hi, accent, art } = campaigns[feed];
  const label = locale === 'hi' ? hi : title;
  return <View accessible accessibilityRole="header" accessibilityLabel={label} style={styles.heading}>
    <View style={{width:source.w*2.95, flexShrink:1}}>
      {live && !failed && locale === 'en'
        ? <LottieView autoPlay loop={false} source={source} onAnimationFailure={() => setFailed(true)}
            style={{width:'100%',aspectRatio:source.w/source.h}} />
        : <Text adjustsFontSizeToFit numberOfLines={1} style={styles.title}>{label.split(' ')[0]} <Text style={{color:accent}}>{label.split(' ').slice(1).join(' ')}</Text></Text>}
    </View>
    <Text allowFontScaling={false} style={styles.art}>{art}</Text>
    <MaterialCommunityIcons name="creation" size={21} color={accent} style={{marginTop:-21}} />
  </View>;
}

export function HomeCampaign({feed,locale,cards,offers,onSelect,onOffer,onCardPress}:Props) {
  const live = useLiveMotion();
  const {colors,accent} = campaigns[feed];
  const tiles:Tile[] = [];
  if (feed === 'all') {
    for (const card of cards) {
      if (card.hidden) continue;
      const original = defaults.find(item => item.id === card.id);
      if (original && card.props.media === 'bundled' && original.props.bundled === card.props.bundled
        && original.props.homeAction === card.props.homeAction
        && homeCopy(original.props.title,locale) === homeCopy(card.props.title,locale)) continue;
      tiles.push({id:card.id,label:homeCopy(card.props.title,locale),art:'🎉',media:card,run:()=>onCardPress(card)});
    }
  }
  for (const offer of offers.slice(0,2)) {
    tiles.push({id:offer._id,label:offer.title,art:campaigns[feed].art,run:()=>onOffer(offer._id)});
  }
  for (const key of order[feed]) {
    const [en,hi,art] = actions[key];
    tiles.push({id:key,label:locale==='hi'?hi:en,art,run:()=>onSelect(key)});
  }
  return <View key={feed}>
    <Headline feed={feed} locale={locale} />
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled">
      {tiles.map((tile,i) => <Reveal key={tile.id} delay={Math.min(i,3)*45}>
        <Pressable accessibilityRole="button" accessibilityLabel={tile.label} onPress={tile.run}
          style={({pressed})=>pressed && {opacity:0.75}}>
          <LinearGradient colors={colors} start={{x:0,y:0}} end={{x:1,y:1}} style={styles.tile}>
            <View style={styles.halo} />
            <Text numberOfLines={2} style={styles.label}>{tile.label}</Text>
            <MaterialCommunityIcons name="arrow-top-right" size={21} color={accent} style={styles.arrow} />
            {tile.media && tile.media.props.media !== 'none'
              ? <UIHomeMedia card={tile.media} active={live && i === 0} style={styles.media} />
              : <Text allowFontScaling={false} style={styles.emoji}>{tile.art}</Text>}
          </LinearGradient>
        </Pressable>
      </Reveal>)}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  heading:{flexDirection:'row', alignItems:'center',justifyContent:'center',minHeight:88,gap:4,paddingHorizontal:14},
  title:{fontSize:32,fontWeight:'900',color:'#FFF',textAlign:'center'},
  art:{fontSize:44,transform:[{rotate:'10deg'}]},
  row:{paddingHorizontal:14,gap:12,paddingBottom:8},
  tile:{width:144,minHeight:136,padding:12,paddingBottom:78,borderRadius:20,overflow:'hidden',
    borderWidth:1,borderColor:'rgba(255,255,255,0.24)'},
  label:{fontSize:17,lineHeight:21,fontWeight:'800',color:'#FFF',letterSpacing:-0.25},
  halo:{position:'absolute',bottom:-46,right:-22,width:126,height:126,borderRadius:63,backgroundColor:'rgba(255,255,255,0.13)'},
  emoji:{position:'absolute',right:8,bottom:3,fontSize:56,transform:[{rotate:'-10deg'}]},
  media:{position:'absolute',bottom:5,right:6,width:98,height:70,overflow:'hidden',borderRadius:12},
  arrow:{position:'absolute',left:11,bottom:12},
});
