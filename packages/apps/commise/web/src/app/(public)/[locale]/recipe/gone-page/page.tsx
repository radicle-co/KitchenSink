import { connection } from 'next/server';

export default async function TrialGonePage() {
    await connection();

    return <h1>Trial: not available</h1>;
}
