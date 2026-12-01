import { useQuery } from '@tanstack/react-query';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { api } from '@/api/lock';
import type { MemoryTimestamp } from '@/api/types';
import { formatDate } from '@/lib/format';
import { space, useTheme } from '@/theme';

import { Body, TextLink } from './ui';

const STATUS: Record<MemoryTimestamp['status'], string> = {
  PENDING: 'requested',
  STAMPED: 'stamped, waiting for Bitcoin to confirm',
  COMPLETE: 'confirmed',
  FAILED: 'could not be stamped',
};

/**
 * Independent timestamps of the proof of preservation (roadmap 6.2). Each proof file verifies with
 * standard tools, without Lock: `ots verify` (OpenTimestamps) or `openssl ts -verify` (RFC 3161).
 */
export function TimestampProofs({ memoryId, sealedHash }: { memoryId: string; sealedHash: string }) {
  const t = useTheme();
  const list = useQuery({ queryKey: ['timestamps', memoryId], queryFn: () => api.timestamps(memoryId) });
  const [error, setError] = useState<string | null>(null);
  if (!list.data || list.data.length === 0) return null;

  const share = async (ts: MemoryTimestamp) => {
    setError(null);
    try {
      const bytes = await api.timestampProof(memoryId, ts.id);
      const name = `lock-${memoryId}${ts.kind === 'OTS' ? '.ots' : '.tsr'}`;
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer]));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      const file = new File(Paths.cache, name);
      if (file.exists) file.delete();
      file.create();
      file.writeSync(bytes);
      await Sharing.shareAsync(file.uri, { dialogTitle: 'Timestamp proof' });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      <Body style={{ fontWeight: '600', fontSize: 15 }}>Independently timestamped</Body>
      <Body muted style={{ fontSize: 13 }}>
        Outside services recorded this memory’s fingerprint (SHA-256 {sealedHash.slice(0, 12)}…). The proofs check out
        with standard tools, even without Lock.
      </Body>
      {list.data.map((ts) => (
        <View key={ts.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
          <Body style={{ flex: 1, fontSize: 14 }} accessibilityLabel={`${ts.kind === 'OTS' ? 'Bitcoin timestamp' : 'Signed timestamp'}: ${STATUS[ts.status]}`}>
            {ts.kind === 'OTS' ? 'Bitcoin (OpenTimestamps)' : 'Time-stamp authority'} · {STATUS[ts.status]}
            {ts.status === 'COMPLETE' ? ` · ${formatDate(ts.updatedAt)}` : ''}
          </Body>
          {ts.status === 'STAMPED' || ts.status === 'COMPLETE' ? (
            <TextLink title="Share proof" onPress={() => void share(ts)} />
          ) : null}
        </View>
      ))}
      {error ? <Body style={{ fontSize: 13, color: t.danger }}>{error}</Body> : null}
    </View>
  );
}
