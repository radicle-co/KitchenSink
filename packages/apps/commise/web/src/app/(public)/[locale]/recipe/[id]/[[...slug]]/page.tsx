import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';

import { trialResult } from '@/lib/publicRecipeTrial';

interface Props {
    readonly params: Promise<{ locale: string; id: string }>;
}

// One clock read per visit, so the head and the page agree.
const load = cache(async (id: string) => {
    await connection();
    const now = Date.now();

    return { result: trialResult(id, now), renderedAt: new Date(now).toISOString() };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { id } = await params;
    const { result } = await load(id);

    if (result !== 'open') {
        return { robots: { index: false } };
    }

    return {
        title: 'Trial toast',
        description: 'Invented text for a trial.',
        alternates: { canonical: 'https://example.com/trial-toast' },
        openGraph: { title: 'Trial toast', description: 'Invented text for a trial.' },
        robots: { index: false },
    };
}

export default async function TrialRecipePage({ params }: Props) {
    const { id } = await params;
    const { result, renderedAt } = await load(id);

    if (result === 'notAvailable') {
        notFound();
    }

    return (
        <main>
            <h1>{result === 'open' ? 'Trial toast' : 'Trial: could not load'}</h1>
            {/* The time would spoil a byte comparison, so only the timed variants print it. */}
            {id.includes('until-') ? <p>rendered {renderedAt}</p> : null}
            {result === 'couldNotLoad' ? <a href="">Try again</a> : null}
        </main>
    );
}
