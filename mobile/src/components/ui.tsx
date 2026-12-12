import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type PressableProps, type ViewStyle } from 'react-native';

export const colors = { ink: '#141414', paper: '#f4f3ee', card: '#ffffff', muted: '#64625c', line: '#e2e0d7', lime: '#d4ff3a', limeDeep: '#5f7a00', bad: '#c2361b' };

export function Button({ title, variant = 'primary', busy, style, ...rest }: PressableProps & { title: string; variant?: 'primary' | 'accent' | 'secondary' | 'ghost'; busy?: boolean; style?: ViewStyle }) {
  const v = variant === 'primary' ? s.primary : variant === 'accent' ? s.accent : variant === 'secondary' ? s.secondary : s.ghost;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!rest.disabled || busy, busy }} {...rest} style={({ pressed }) => [s.button, v, (rest.disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.8 }, style]}>
      {busy ? <ActivityIndicator color={variant === 'primary' ? '#fff' : colors.ink} /> : <Text style={[s.buttonText, variant === 'primary' && { color: '#fff' }]}>{title}</Text>}
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <Text style={s.eyebrow}>{children}</Text>;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 20, gap: 16 },
  h1: { fontSize: 30, fontWeight: '700', letterSpacing: -0.6, color: colors.ink },
  h2: { fontSize: 20, fontWeight: '650' as never, color: colors.ink },
  body: { fontSize: 16, lineHeight: 23, color: colors.ink },
  muted: { fontSize: 14, lineHeight: 20, color: colors.muted },
  error: { fontSize: 14, color: colors.bad },
  eyebrow: { fontSize: 12, fontWeight: '600', letterSpacing: 0.8, textTransform: 'uppercase', color: colors.muted },
  button: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  primary: { backgroundColor: colors.ink },
  accent: { backgroundColor: colors.lime },
  secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  ghost: { backgroundColor: 'transparent' },
  buttonText: { fontSize: 16, fontWeight: '600', color: colors.ink },
  card: { backgroundColor: colors.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, padding: 18, gap: 8 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, paddingHorizontal: 14, fontSize: 16, color: colors.ink },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 },
});
