import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { api } from '@/api/lock';
import { Body, Button, ErrorText, Loading, Screen } from '@/components/ui';
import { useSession } from '@/lib/session';

/**
 * Opened from the "confirm your email" link (`/verify-email?token=…`, roadmap 9.1). Reachable signed in
 * or not: the link may be opened on any device. The token alone confirms the address.
 */
export default function VerifyEmail() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { signedIn } = useSession();
  const queryClient = useQueryClient();
  const verify = useMutation({
    mutationFn: () => api.verifyEmail(token ?? ''),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });

  useEffect(() => {
    if (token && verify.isIdle) verify.mutate();
  }, [token, verify]);

  const next = () => router.replace(signedIn ? '/' : '/sign-in');

  if (!token) {
    return (
      <Screen>
        <Body>This link is incomplete. Open the link from the email again, or sign in and ask for a new one.</Body>
        <Button title={signedIn ? 'Go to Lock' : 'Sign in'} onPress={next} />
      </Screen>
    );
  }
  if (verify.isPending || verify.isIdle) return <Loading />;
  if (verify.isSuccess) {
    return (
      <Screen>
        <Body>Thanks, your email address is confirmed.</Body>
        <Button title={signedIn ? 'Go to Lock' : 'Sign in'} onPress={next} />
      </Screen>
    );
  }
  return (
    <Screen>
      <ErrorText error={verify.error} />
      <Body muted>Sign in, then use “Send the link again” on the home screen.</Body>
      <Button title={signedIn ? 'Go to Lock' : 'Sign in'} onPress={next} />
    </Screen>
  );
}
