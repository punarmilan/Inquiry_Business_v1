import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Polygon,
  Polyline,
  RadialGradient as SvgRadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { sanitizeSvg, svgAttrsToRNProps, type SafeSvgNode } from '../../utils/uiSvg';
import type { StudioShapeKind } from '../../types/uiStudio';

function renderNode(node: SafeSvgNode, key: string): React.ReactNode {
  const props = svgAttrsToRNProps(node.attrs);
  const children = node.children.map((child, idx) => renderNode(child, `${key}-${idx}`));
  switch (node.tag) {
    case 'path': return <Path key={key} {...(props as any)} />;
    case 'circle': return <Circle key={key} {...(props as any)} />;
    case 'ellipse': return <Ellipse key={key} {...(props as any)} />;
    case 'rect': return <Rect key={key} {...(props as any)} />;
    case 'line': return <Line key={key} {...(props as any)} />;
    case 'polygon': return <Polygon key={key} {...(props as any)} />;
    case 'polyline': return <Polyline key={key} {...(props as any)} />;
    case 'g': return <G key={key} {...(props as any)}>{children}</G>;
    case 'defs': return <Defs key={key}>{children}</Defs>;
    case 'linearGradient': return <SvgLinearGradient key={key} {...(props as any)}>{children}</SvgLinearGradient>;
    case 'radialGradient': return <SvgRadialGradient key={key} {...(props as any)}>{children}</SvgRadialGradient>;
    case 'stop': return <Stop key={key} {...(props as any)} />;
    default: return null;
  }
}

export const StudioSvgView: React.FC<{ svg: string; width?: number | `${number}%`; height?: number | `${number}%`; style?: any }> = ({
  svg, width = '100%', height = '100%', style,
}) => {
  const doc = useMemo(() => sanitizeSvg(svg), [svg]);
  if (!doc) return null;
  return (
    <View pointerEvents="none" style={[{ width, height }, style]}>
      <Svg width="100%" height="100%" viewBox={doc.viewBox} preserveAspectRatio="xMidYMid meet">
        {doc.nodes.map((node, idx) => renderNode(node, `n-${idx}`))}
      </Svg>
    </View>
  );
};

export const StudioShapeView: React.FC<{
  shape: StudioShapeKind;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
}> = ({ shape, fill = '#FFD166', stroke, strokeWidth = 0, borderRadius = 8 }) => {
  const strokeProps = stroke && strokeWidth > 0 ? { stroke, strokeWidth } : {};
  switch (shape) {
    case 'circle':
      return <Svg width="100%" height="100%" viewBox="0 0 100 100"><Circle cx="50" cy="50" r="46" fill={fill} {...strokeProps} /></Svg>;
    case 'ring':
      return <Svg width="100%" height="100%" viewBox="0 0 100 100"><Circle cx="50" cy="50" r="40" fill="none" stroke={stroke || fill} strokeWidth={Math.max(4, strokeWidth || 8)} /></Svg>;
    case 'ellipse':
      return <Svg width="100%" height="100%" viewBox="0 0 100 60"><Ellipse cx="50" cy="30" rx="46" ry="26" fill={fill} {...strokeProps} /></Svg>;
    case 'triangle':
      return <Svg width="100%" height="100%" viewBox="0 0 100 100"><Polygon points="50,6 94,92 6,92" fill={fill} {...strokeProps} /></Svg>;
    case 'diamond':
      return <Svg width="100%" height="100%" viewBox="0 0 100 100"><Polygon points="50,4 96,50 50,96 4,50" fill={fill} {...strokeProps} /></Svg>;
    case 'star':
      return <Svg width="100%" height="100%" viewBox="0 0 100 100"><Polygon points="50,4 62,36 96,38 70,60 78,94 50,76 22,94 30,60 4,38 38,36" fill={fill} {...strokeProps} /></Svg>;
    case 'heart':
      return <Svg width="100%" height="100%" viewBox="0 0 100 90"><Path d="M50 82 C16 58,4 34,22 16 C34 4,48 16,50 24 C52 16,66 4,78 16 C96 34,84 58,50 82 Z" fill={fill} {...strokeProps} /></Svg>;
    case 'burst':
      return <Svg width="100%" height="100%" viewBox="0 0 100 100"><Polygon points="50,2 60,22 82,12 76,34 98,42 80,56 92,76 70,74 64,96 50,78 36,96 30,74 8,76 20,56 2,42 24,34 18,12 40,22" fill={fill} {...strokeProps} /></Svg>;
    case 'ribbon':
      return <Svg width="100%" height="100%" viewBox="0 0 120 40" preserveAspectRatio="none"><Polygon points="0,0 120,0 108,20 120,40 0,40 12,20" fill={fill} {...strokeProps} /></Svg>;
    case 'line':
      return <Svg width="100%" height="100%" viewBox="0 0 100 10"><Line x1="2" y1="5" x2="98" y2="5" stroke={stroke || fill} strokeWidth={Math.max(2, strokeWidth || 3)} strokeLinecap="round" /></Svg>;
    case 'pill':
      return <View style={{ flex: 1, backgroundColor: fill, borderRadius: 999, borderColor: stroke, borderWidth: strokeWidth }} />;
    case 'rect':
      return <View style={{ flex: 1, backgroundColor: fill, borderColor: stroke, borderWidth: strokeWidth }} />;
    case 'roundedRect':
    default:
      return <View style={{ flex: 1, backgroundColor: fill, borderRadius, borderColor: stroke, borderWidth: strokeWidth }} />;
  }
};
