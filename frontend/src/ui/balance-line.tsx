import Svg, { Polyline } from 'react-native-svg';
import { color } from './theme';

export function BalanceLine({ values, height = 40 }: { values: number[]; height?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const points = values.map((value, i) => {
    const x = 1 + 298 * i / (values.length - 1);
    const y = range ? 2 + (height - 4) * (1 - (value - min) / range) : height / 2;
    return `${x},${y}`;
  }).join(' ');
  return <Svg width="100%" height={height} viewBox={`0 0 300 ${height}`} preserveAspectRatio="none">
    <Polyline points={points} fill="none" stroke={color.blue} strokeWidth={2} />
  </Svg>;
}
