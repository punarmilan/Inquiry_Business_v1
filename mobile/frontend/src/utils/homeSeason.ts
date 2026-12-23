// The trending card owns the palette and headline for its published Home release.
export const homeSeasons = [
  { name: 'Emerald lights', sky: '#031E1D', base: '#06463C', end: '#052F2D', tile: '#13735C', accent: '#FFD984' },
  { name: 'Berry festival', sky: '#270D26', base: '#661F48', end: '#410E33', tile: '#A43163', accent: '#FFD49E' },
  { name: 'Midnight market', sky: '#09132D', base: '#173A77', end: '#0C234C', tile: '#25569B', accent: '#90E9FF' },
  { name: 'Violet glow', sky: '#170C31', base: '#43237E', end: '#2B155B', tile: '#7539B8', accent: '#FFBADA' },
  { name: 'Diwali lights', sky: '#210C36', base: '#501453', end: '#301033', tile: '#893765', accent: '#FFD16B', effect: 'sparks', art: '🪔' },
  { name: 'Christmas snow', sky: '#06262F', base: '#074F4D', end: '#072D37', tile: '#13746A', accent: '#FFF0CA', effect: 'snow', art: '🎄' },
  { name: 'New Year confetti', sky: '#080D24', base: '#202457', end: '#101335', tile: '#413C88', accent: '#FFE291', effect: 'confetti', art: '🎉' },
  { name: 'Holi colours', sky: '#321039', base: '#86164E', end: '#49154B', tile: '#AF3163', accent: '#FFDB82', effect: 'confetti', art: '🎨' },
] as const;

function parseHex(color?: string): [number, number, number] | null {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  return [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5, 7), 16),
  ];
}

function mixHex(rgb: [number, number, number], target: [number, number, number], amount: number): string {
  const ch = (i: number) => Math.max(0, Math.min(255, Math.round(rgb[i] + (target[i] - rgb[i]) * amount)))
    .toString(16)
    .padStart(2, '0');
  return `#${ch(0)}${ch(1)}${ch(2)}`.toUpperCase();
}

export function homeSeason(color?: string) {
  const normalized = color?.trim().toUpperCase();
  const preset = homeSeasons.find(item => item.base === normalized);
  if (preset) return preset;
  const rgb = parseHex(normalized);
  if (!rgb) return homeSeasons[0];
  // Derive a matching palette for any custom studio hex color instead of falling back to Emerald.
  return {
    name: 'Custom theme',
    sky: mixHex(rgb, [0, 0, 0], 0.45),
    base: normalized!,
    end: mixHex(rgb, [0, 0, 0], 0.3),
    tile: mixHex(rgb, [255, 255, 255], 0.18),
    accent: '#FFD984',
  };
}
