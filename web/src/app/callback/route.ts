import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { handleSignIn } from '@logto/next/server-actions';
import { logtoConfig } from '@/lib/session';

export async function GET(request: NextRequest) {
  await handleSignIn(logtoConfig(), request.nextUrl.searchParams);
  redirect('/dashboard');
}
