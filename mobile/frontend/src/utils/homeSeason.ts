// The trending card owns the palette and headline for its published Home release.
export const homeSeasons = [
  { name: 'Emerald lights', sky: '#031E1D', base: '#06463C', end: '#052F2D', tile: '#13735C', accent: '#FFD984' },
  { name: 'Berry festival', sky: '#270D26', base: '#661F48', end: '#410E33', tile: '#A43163', accent: '#FFD49E' },
  { name: 'Midnight market', sky: '#09132D', base: '#173A77', end: '#0C234C', tile: '#25569B', accent: '#90E9FF' },
  { name: 'Violet glow', sky: '#170C31', base: '#43237E', end: '#2B155B', tile: '#7539B8', accent: '#FFBADA' },
] as const;

export function homeSeason(color?: string) {
  return homeSeasons.find(item => item.base === color?.toUpperCase()) ?? homeSeasons[0];
}
