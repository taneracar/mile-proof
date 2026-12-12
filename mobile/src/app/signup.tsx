import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';
import { api, ApiError } from '@/lib/api';
import { useAnalytics } from '@/lib/analytics';
import { session } from '@/lib/session';
import { Button, colors, s } from '@/components/ui';

const MARKETS = ['Los Angeles', 'Orange County', 'San Diego', 'Austin'];

export default function Signup() {
  const { track } = useAnalytics();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', market: 'Los Angeles', vehicleMake: '', vehicleModel: '', vehicleYear: '' });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const d = await api.signup({ ...form, vehicleYear: Number(form.vehicleYear) });
      await session.setDriverId(d.id);
      track('signup_submitted', { market: form.market });
      router.replace('/status');
    } catch (e) {
      const err = e as ApiError;
      setErrors(err.fields ?? {});
      setMessage(err.message);
      track('signup_failed', { status: err.status ?? 0 });
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof typeof form, label: string, props: TextInputProps = {}) => (
    <View>
      <Text style={s.label} nativeID={`${k}-label`}>
        {label}
      </Text>
      <TextInput
        testID={`signup-${k}`}
        accessibilityLabelledBy={`${k}-label`}
        value={form[k]}
        onChangeText={set(k)}
        style={[s.input, errors[k] && { borderColor: colors.bad }]}
        placeholderTextColor={colors.muted}
        {...props}
      />
      {errors[k] && (
        <Text style={[s.error, { marginTop: 4 }]} accessibilityLiveRegion="polite">
          {errors[k]!.join(', ')}
        </Text>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        {field('fullName', 'Full name', { autoComplete: 'name', textContentType: 'name' })}
        {field('email', 'Email', { autoComplete: 'email', keyboardType: 'email-address', autoCapitalize: 'none', textContentType: 'emailAddress' })}
        {field('phone', 'Mobile number', { autoComplete: 'tel', keyboardType: 'phone-pad', textContentType: 'telephoneNumber', placeholder: '(310) 555-0100' })}
        <View>
          <Text style={s.label}>Where do you drive?</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
            {MARKETS.map((m) => (
              <Pressable
                key={m}
                accessibilityRole="radio"
                accessibilityState={{ checked: form.market === m }}
                onPress={() => set('market')(m)}
                style={{ paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: form.market === m ? colors.ink : colors.line, backgroundColor: form.market === m ? colors.ink : colors.card }}
              >
                <Text style={{ color: form.market === m ? '#fff' : colors.ink, fontWeight: '500' }}>{m}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>{field('vehicleMake', 'Make', { placeholder: 'Toyota' })}</View>
          <View style={{ flex: 1 }}>{field('vehicleModel', 'Model', { placeholder: 'Prius' })}</View>
        </View>
        {field('vehicleYear', 'Year', { keyboardType: 'number-pad', placeholder: '2021', maxLength: 4 })}
        <Text style={s.muted}>Cars from the last 12 years only: wraps don't stick well to older paint.</Text>
        {message && (
          <Text testID="signup-error" style={s.error} accessibilityRole="alert">
            {message}
          </Text>
        )}
        <Button testID="signup-submit" title="Send application" onPress={submit} busy={busy} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
