import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api/lock';
import type { Memory, Vault } from '@/api/types';
import { space, useTheme } from '@/theme';

import { Body, Button, Card, Chip, ErrorText, Label } from './ui';

/**
 * Who can see a memory (roadmap 7.4). Shared, server-side vaults only: in a sealed vault every member
 * holds the key. A draft can change freely; after that people can be added, or the memory opened to
 * everyone, but nobody is removed (the server and the database both refuse it).
 */
export function AudiencePanel({
  memory,
  vault,
  isCreator,
  onUpdated,
}: {
  memory: Memory;
  vault: Vault | undefined;
  isCreator: boolean;
  onUpdated: (m: Memory) => void;
}) {
  const t = useTheme();
  const shared = vault?.type === 'SHARED';
  const members = useQuery({
    queryKey: ['members', memory.vaultId],
    queryFn: () => api.members(memory.vaultId),
    enabled: shared,
  });
  const audience = memory.audience ?? 'EVERYONE';
  const current = memory.audienceUserIds ?? [];
  const [editing, setEditing] = useState(false);
  const [everyone, setEveryone] = useState(audience === 'EVERYONE');
  const [chosen, setChosen] = useState<string[]>(current);
  const save = useMutation({
    mutationFn: () => api.setAudience(memory.id, everyone ? 'EVERYONE' : 'SELECTED', everyone ? [] : chosen),
    onSuccess: (m) => {
      onUpdated(m);
      setEditing(false);
    },
  });

  if (!shared || !vault) return null;
  const others = (members.data ?? []).filter((m) => m.status === 'ACTIVE' && m.userId !== memory.createdBy);
  const name = (userId: string) => members.data?.find((m) => m.userId === userId)?.displayName ?? 'A member';
  const frozen = memory.state !== 'DRAFT';
  const summary =
    audience === 'EVERYONE'
      ? 'Everyone in this vault'
      : `Only ${[...current.map(name)].join(', ')}${isCreator ? ' and you' : ' and its author'}`;

  if (vault.encryption === 'SEALED') {
    return isCreator ? (
      <Body muted style={{ fontSize: 13 }}>
        Shared with everyone in this vault. In a sealed vault every member holds the key, so a memory can&apos;t be
        limited to some of them.
      </Body>
    ) : null;
  }

  if (!editing) {
    return (
      <Card style={{ gap: space.sm }}>
        <Label>Who can see this</Label>
        <Body>{summary}</Body>
        {isCreator && !(frozen && audience === 'EVERYONE') ? (
          <Button title="Change" variant="ghost" onPress={() => setEditing(true)} />
        ) : null}
      </Card>
    );
  }

  const toggle = (userId: string) => {
    if (frozen && current.includes(userId)) return; // already shown it: can't be taken back
    setChosen((c) => (c.includes(userId) ? c.filter((x) => x !== userId) : [...c, userId]));
  };

  return (
    <Card style={{ gap: space.md }}>
      <Label>Who can see this</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Chip label="Everyone" active={everyone} onPress={() => setEveryone(true)} />
        <Chip label="Only some people" active={!everyone} onPress={() => !(frozen && audience === 'EVERYONE') && setEveryone(false)} />
      </View>
      {!everyone ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {others.map((m) => (
            <Chip key={m.userId} label={m.displayName ?? 'Member'} active={chosen.includes(m.userId)} onPress={() => toggle(m.userId)} />
          ))}
        </View>
      ) : null}
      {frozen ? (
        <Body muted style={{ fontSize: 13, color: t.textMuted }}>
          This memory is already shared, so you can add people or open it to everyone, but not remove anyone.
        </Body>
      ) : null}
      <ErrorText error={save.error} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Button title="Cancel" variant="secondary" onPress={() => setEditing(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title="Save"
            onPress={() => save.mutate()}
            loading={save.isPending}
            disabled={!everyone && chosen.length === 0}
          />
        </View>
      </View>
    </Card>
  );
}
