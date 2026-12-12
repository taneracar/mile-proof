import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, TextInput } from 'react-native';
import { useAnalytics } from '@/lib/analytics';
import { session } from '@/lib/session';
import { Button, colors, s } from '@/components/ui';

/** The pairing code is printed on the device's box and lets this phone upload for it. */
export default function Pair() {
  const { track } = useAnalytics();
  const [code, setCode] = useState('');
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={s.h1}>
        Pair your device
      </Text>
      <Text style={s.body}>Enter the pairing code from the card that came with the device in your wrap.</Text>
      <TextInput testID="pair-code" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} placeholder="Pairing code" placeholderTextColor={colors.muted} style={s.input} accessibilityLabel="Pairing code" />
      {__DEV__ && <Text style={s.muted}>Demo devices use demo-secret-&lt;device id&gt;, for example demo-secret-dev-15.</Text>}
      <Button
        testID="pair-submit"
        title="Pair"
        disabled={code.trim().length < 6}
        onPress={async () => {
          await session.setDeviceKey(code.trim());
          track('device_paired');
          if (router.canGoBack()) router.back();
          else router.replace('/drive');
        }}
      />
    </ScrollView>
  );
}
