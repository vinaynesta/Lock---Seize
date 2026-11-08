import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/lock';
import { MemoryCard } from '@/components/MemoryCard';
import {
  Body,
  Button,
  Card,
  Empty,
  ErrorText,
  Group,
  Hero,
  LockMark,
  Loading,
  Monogram,
  Row,
  Screen,
  Section,
  TextLink,
  useReducedMotion,
} from '@/components/ui';
import { radius, serif, space, useTheme } from '@/theme';

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function today(): string {
  return new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function Home() {
  const t = useTheme();
  const still = useReducedMotion();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const vaults = useQuery({ queryKey: ['vaults'], queryFn: api.vaults });
  const invitations = useQuery({ queryKey: ['invitations'], queryFn: api.invitations });
  const onThisDay = useQuery({ queryKey: ['on-this-day'], queryFn: api.onThisDay });

  // Roadmap 9.1: until the address is confirmed, the member can't be invited or reset their password.
  const resend = useMutation({ mutationFn: api.resendVerification });
  const unconfirmed = me.data ? me.data.emailVerified === false : false;

  const respond = useMutation({
    mutationFn: ({ vaultId, accept }: { vaultId: string; accept: boolean }) => api.respondToInvitation(vaultId, accept),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invitations'] });
      queryClient.invalidateQueries({ queryKey: ['vaults'] });
    },
  });

  const firstName = me.data?.displayName.split(' ')[0];
  const personal = vaults.data?.find((v) => v.type === 'PERSONAL' && v.state === 'ACTIVE');

  return (
    <Screen>
      <Stack.Screen options={{ title: '', headerRight: () => <TextLink title="Settings" onPress={() => router.push('/settings')} /> }} />

      <Hero>
        <View style={styles.heroTop}>
          <LockMark size={48} />
          <Text style={[styles.eyebrow, { color: t.accent }]}>{today()}</Text>
        </View>
        <View style={{ gap: space.sm }}>
          <Text accessibilityRole="header" style={[styles.greeting, { color: t.text }]}>
            {greeting()}
            {firstName ? `,\n${firstName}` : ''}
          </Text>
          <Text style={[styles.tagline, { color: t.textMuted }]}>Some memories deserve to be permanent.</Text>
        </View>
        <View style={{ gap: space.sm }}>
          {personal ? (
            <Button
              title="Capture a memory"
              onPress={() => router.push({ pathname: '/vault/[id]/compose', params: { id: personal.id } })}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Map of all memories"
            onPress={() => router.push('/map')}
            style={({ pressed }) => [
              styles.mapPill,
              { backgroundColor: t.surface, borderColor: t.border },
              pressed && { opacity: 0.8 },
              pressed && !still && { transform: [{ scale: 0.99 }] },
            ]}>
            <View style={[styles.pinDot, { backgroundColor: t.accentSoft }]}>
              <Text importantForAccessibility="no" style={{ fontSize: 15 }}>
                📍
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>Map of all memories</Text>
              <Text style={{ color: t.textMuted, fontSize: 13 }}>Every pinned moment, across your vaults</Text>
            </View>
            <Text importantForAccessibility="no" style={{ color: t.textFaint, fontSize: 22 }}>
              ›
            </Text>
          </Pressable>
        </View>
      </Hero>

      {unconfirmed ? (
        <Card style={{ gap: space.md, borderColor: t.accent }}>
          <Text style={{ color: t.text, fontFamily: serif, fontSize: 19, fontWeight: '600' }}>Confirm your email</Text>
          <Body muted>
            We sent a link to {me.data?.email}. Until you open it, nobody can invite you to a shared vault and we
            can&apos;t send you a password reset.
          </Body>
          <ErrorText error={resend.error} />
          {resend.isSuccess ? (
            <Body style={{ color: t.locked, fontWeight: '600' }}>New link sent. Check your inbox and spam folder.</Body>
          ) : (
            <Button title="Send the link again" variant="secondary" onPress={() => resend.mutate()} loading={resend.isPending} />
          )}
        </Card>
      ) : null}

      {onThisDay.data && onThisDay.data.length > 0 ? (
        <Section title="On this day">
          {onThisDay.data.map((m) => (
            <MemoryCard key={m.id} memory={m} />
          ))}
        </Section>
      ) : null}

      {invitations.data && invitations.data.length > 0 ? (
        <Section title="Invitations">
          {invitations.data.map((inv) => (
            <Card key={inv.vaultId} style={{ gap: space.lg }}>
              <Text style={{ color: t.text, fontFamily: serif, fontSize: 19, fontWeight: '600' }}>
                You&apos;re invited to a shared vault
              </Text>
              <Body muted>
                {inv.role === 'VIEWER' ? 'As a viewer: you can read its memories and reflect on them.' : 'Add memories together and keep them forever.'}
              </Body>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Button title="Accept" onPress={() => respond.mutate({ vaultId: inv.vaultId, accept: true })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Decline"
                    variant="secondary"
                    onPress={() => respond.mutate({ vaultId: inv.vaultId, accept: false })}
                  />
                </View>
              </View>
            </Card>
          ))}
          <ErrorText error={respond.error} />
        </Section>
      ) : null}

      <Section title="Your vaults" action={<TextLink title="+ New" onPress={() => router.push('/vault/new')} />}>
        {vaults.isPending ? <Loading /> : null}
        <ErrorText error={vaults.error} />
        {vaults.data && vaults.data.length === 0 ? <Empty title="No vaults yet" /> : null}
        {vaults.data && vaults.data.length > 0 ? (
          <Group>
            {vaults.data.map((v) => (
              <Row
                key={v.id}
                title={v.name}
                subtitle={[
                  v.type === 'PERSONAL' ? 'Private' : 'Shared',
                  v.encryption === 'SEALED' ? 'End-to-end encrypted' : null,
                  v.state === 'DORMANT' ? 'Dormant' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                leading={<Monogram text={v.name} size={46} tint={v.type === 'PERSONAL'} />}
                onPress={() => router.push({ pathname: '/vault/[id]', params: { id: v.id } })}
              />
            ))}
          </Group>
        ) : null}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase' },
  greeting: { fontFamily: serif, fontSize: 40, fontWeight: '600', letterSpacing: -0.8, lineHeight: 46 },
  tagline: { fontSize: 17, lineHeight: 24 },
  mapPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 64,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pinDot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
