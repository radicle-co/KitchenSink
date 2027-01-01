/**
 * The source a stored origin shows. `commise_written` has no triple of its own on the wire, so a reader sees a recipe with no
 * stated source.
 */
import { ORIGIN_STORED_SOURCE, type OriginSource, type StoredSource } from './originCodec.js';

/**
 * The source a reader, an editor or a judgement sees. It is never the value of a write that keeps a source: such a write reads
 * the stored row.
 *
 * @param stored - The stored source.
 * @returns The source in the domain's words. Pure.
 */
export function readSourceOf(stored: StoredSource): OriginSource {
    return stored.sourceType === 'commise_written' ? ORIGIN_STORED_SOURCE.ORIGIN_UNSTATED : stored;
}
