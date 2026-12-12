import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Button, colors, s } from '@/components/ui';

export default function Welcome() {
  return (
    <SafeAreaView style={[s.screen, { backgroundColor: colors.ink }]}>
      <StatusBar style="light" />
      <View style={{ flex: 1, padding: 24, justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.lime }} />
          </View>
          <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600' }}>Mile Proof</Text>
        </View>
        <View style={{ gap: 14 }}>
          <Text accessibilityRole="header" style={{ color: '#fff', fontSize: 42, fontWeight: '700', letterSpacing: -1.2, lineHeight: 46 }}>
            Get paid for the miles you already drive.
          </Text>
          <Text style={{ color: '#c9c7bf', fontSize: 17, lineHeight: 24 }}>We wrap your car with a brand's ad and pay you by the mile. No extra driving, no schedule.</Text>
        </View>
        <View style={{ gap: 10 }}>
          <Button testID="apply" title="Apply to drive" variant="accent" onPress={() => router.push('/signup')} />
          <Text style={{ color: '#8f8d86', fontSize: 13, textAlign: 'center' }}>Takes about two minutes.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}
