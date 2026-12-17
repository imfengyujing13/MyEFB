import type { LocaleCode } from '../i18n/types';
import type { EfbSnapshot } from '../types/efb';
import { supabase } from './supabaseClient';

export interface CloudSnapshotRecord {
  snapshot: EfbSnapshot;
  updatedAt: string;
}

export function formatSupabaseError(err: unknown, locale: LocaleCode): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err);

  const lower = raw.toLowerCase();
  const isZh = locale === 'zh-CN';

  if (lower.includes('efb_snapshots') && (lower.includes('does not exist') || lower.includes('42p01') || lower.includes('could not find'))) {
    return isZh
      ? '云端数据表 public.efb_snapshots 尚未创建，请先在 Supabase SQL Editor 执行 docs/supabase_schema.sql。'
      : 'Table public.efb_snapshots does not exist yet. Please run docs/supabase_schema.sql in Supabase SQL Editor.';
  }

  if (lower.includes('invalid login credentials')) {
    return isZh ? '邮箱或密码错误，请检查后重试。' : 'Invalid email or password.';
  }

  if (lower.includes('email not confirmed')) {
    return isZh
      ? '该邮箱尚未完成验证，请前往邮箱点击验证链接（或在 Supabase 关闭 Confirm email）。'
      : 'Email not confirmed yet. Please check your inbox or disable email confirmation in Supabase.';
  }

  if (lower.includes('user already registered')) {
    return isZh
      ? '该邮箱已注册，请直接切换到“登录”模式。'
      : 'This email is already registered. Please sign in instead.';
  }

  if (lower.includes('password should be at least')) {
    return isZh ? '密码长度至少需要 6 位字符。' : 'Password must be at least 6 characters.';
  }

  if (lower.includes('invalid api key') || lower.includes('apikey')) {
    return isZh
      ? 'Supabase API Key 无效，请检查 .env.local 配置。'
      : 'Invalid Supabase API key. Please check your .env.local configuration.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('fetch')
  ) {
    return isZh
      ? '网络连接超时或无法连接 Supabase，已保留本地数据安全。'
      : 'Network timeout or unable to reach Supabase. Local data remains safe.';
  }

  return raw;
}

export async function fetchCloudSnapshot(
  userId: string
): Promise<CloudSnapshotRecord | null> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const { data, error } = await supabase
    .from('efb_snapshots')
    .select('payload, updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    snapshot: data.payload as EfbSnapshot,
    updatedAt: data.updated_at as string,
  };
}

export async function upsertCloudSnapshot(
  userId: string,
  snapshot: EfbSnapshot
): Promise<{ updatedAt: string }> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const payloadToStore: EfbSnapshot = {
    ...snapshot,
    source: 'supabase',
    exportedAtUtc: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('efb_snapshots')
    .upsert(
      {
        user_id: userId,
        schema_version: snapshot.schemaVersion,
        payload: payloadToStore,
      },
      { onConflict: 'user_id' }
    )
    .select('updated_at')
    .single();

  if (error) throw error;

  return {
    updatedAt: (data?.updated_at as string) || new Date().toISOString(),
  };
}
