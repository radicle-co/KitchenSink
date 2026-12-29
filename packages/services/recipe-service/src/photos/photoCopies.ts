/**
 * The two clean copies of a recipe photo, made with sharp (libvips) from the uploaded bytes: a large one, and a small
 * one made from the large. Both are upright, flat on white, one frame, JPEG, and hold no data but the picture (sharp
 * writes no metadata unless asked).
 *
 * The limits are read from the file's header, before anything is decoded: a small file can open into far more memory
 * than the task has.
 */
import sharp from 'sharp';

/** The content type both copies are written and served as; it matches their `.jpg` names. */
export const PHOTO_COPY_CONTENT_TYPE = 'image/jpeg';

/** The longest edge of the large copy, in points. */
const LARGE_MAX_PX = 2048;

/** JPEG quality of the large copy. */
const LARGE_QUALITY = 80;

/** A picture with more points than this is refused. */
const MAX_POINTS = 64_000_000;

/** A picture whose opened size is over this is refused. */
const MAX_OPENED_BYTES = 256_000_000;

/** Bytes per channel of each depth a picture may have. Any other depth is refused. */
const BYTES_PER_CHANNEL: Partial<Record<string, number>> = { uchar: 1, ushort: 2 };

/** What a file's header says about the picture in it. */
interface PictureHeader {
    readonly width: number;
    readonly height: number;
    readonly channels: number;
    /** The number type of one channel, in libvips' word: `uchar`, `ushort`, or another. */
    readonly depth: string;
}

/** How the small copy is bounded and compressed. */
interface SmallCopyOptions {
    /** The longest edge, in points. */
    readonly maxPx: number;
    /** JPEG quality, 1 to 100. */
    readonly quality: number;
}

/** A recipe photo's two copies. */
export interface PhotoCopies {
    readonly large: Uint8Array;
    readonly small: Uint8Array;
}

/** Why a file can never be read as a picture. */
export class PhotoCopyError extends Error {
    public constructor(
        public readonly reason: 'tooLarge' | 'unreadable',
        options?: ErrorOptions,
    ) {
        super(`The picture cannot be read (${reason}).`, options);
        this.name = 'PhotoCopyError';
        Object.setPrototypeOf(this, PhotoCopyError.prototype);
    }
}

/** Whether an error is a {@link PhotoCopyError}. Pure. */
export function isPhotoCopyError(error: unknown): error is PhotoCopyError {
    return error instanceof PhotoCopyError;
}

/** Whether a picture with this header is small enough to open. Pure. */
export function isWithinDecodeLimits(header: PictureHeader): boolean {
    const bytesPerChannel = BYTES_PER_CHANNEL[header.depth];

    if (bytesPerChannel === undefined) {
        return false;
    }

    const points = header.width * header.height;

    return points <= MAX_POINTS && points * header.channels * bytesPerChannel <= MAX_OPENED_BYTES;
}

/**
 * Make a photo's large and small copy.
 *
 * @param bytes - The uploaded file.
 * @param small - The bounds of the small copy.
 * @returns Both copies as JPEG bytes.
 * @throws {PhotoCopyError} when the file cannot be read as a picture or is over a limit.
 */
export async function makePhotoCopies(bytes: Uint8Array, small: SmallCopyOptions): Promise<PhotoCopies> {
    try {
        // Reads the header only.
        const header = await sharp(bytes, { failOn: 'truncated', limitInputPixels: false }).metadata();

        if (!isWithinDecodeLimits(header)) {
            throw new PhotoCopyError('tooLarge');
        }

        const large = await sharp(bytes, { failOn: 'truncated', limitInputPixels: MAX_POINTS })
            .rotate()
            .flatten({ background: '#ffffff' })
            .resize({ width: LARGE_MAX_PX, height: LARGE_MAX_PX, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: LARGE_QUALITY })
            .toBuffer();
        const smallCopy = await sharp(large)
            .resize({ width: small.maxPx, height: small.maxPx, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: small.quality })
            .toBuffer();

        return { large, small: smallCopy };
    } catch (error) {
        if (isPhotoCopyError(error)) {
            throw error;
        }

        throw new PhotoCopyError('unreadable', { cause: error });
    }
}
