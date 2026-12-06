import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ApiError } from '@/api/client';
import { Body, Button, ErrorText, Field, Label, Screen } from '@/components/ui';
import { blockSignUp, isSignUpBlocked, toIsoDate } from '@/lib/birthDate';
import { useSession } from '@/lib/session';
import { space } from '@/theme';

const MIN_PASSWORD = 10;

export default function SignUp() {
  const { signUp } = useSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    void isSignUpBlocked().then(setBlocked);
  }, []);

  const birthDate = toIsoDate(day, month, year);

  const submit = async () => {
    if (!birthDate) return;
    setBusy(true);
    setError(null);
    try {
      await signUp(email, password, name, birthDate);
    } catch (e) {
      // Neutral age screening (roadmap 6.5): remember the refusal on this device, and say no more.
      if (e instanceof ApiError && e.code === 'AGE_REQUIREMENT') {
        await blockSignUp();
        setBlocked(true);
      } else {
        setError(e);
      }
    } finally {
      setBusy(false);
    }
  };

  if (blocked) {
    return (
      <Screen>
        <Body>Sorry, you can&apos;t create a Lock account.</Body>
      </Screen>
    );
  }

  return (
    <Screen>
      <Body muted>A private vault is created for you automatically.</Body>
      <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
      />
      <Field
        label={`Password (at least ${MIN_PASSWORD} characters)`}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <View style={{ gap: space.sm }}>
        <Label>Date of birth</Label>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Field label="Day" value={day} onChangeText={setDay} keyboardType="number-pad" maxLength={2} placeholder="DD" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Month" value={month} onChangeText={setMonth} keyboardType="number-pad" maxLength={2} placeholder="MM" />
          </View>
          <View style={{ flex: 1.4 }}>
            <Field label="Year" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} placeholder="YYYY" />
          </View>
        </View>
        <Body muted style={{ fontSize: 13 }}>Only used to check you can have an account. It isn&apos;t saved.</Body>
      </View>
      <ErrorText error={error} />
      <Button
        title="Create account"
        onPress={submit}
        loading={busy}
        disabled={!name.trim() || !email || password.length < MIN_PASSWORD || !birthDate}
      />
    </Screen>
  );
}
