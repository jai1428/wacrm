'use client';

import { useParams } from 'next/navigation';

import { AbTestDetail } from '@/components/broadcasts/ab-tests';

export default function AbTestPage() {
  const params = useParams();
  return <AbTestDetail id={params.id as string} />;
}
