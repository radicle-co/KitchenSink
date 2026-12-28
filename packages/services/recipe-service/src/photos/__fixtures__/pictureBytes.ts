/**
 * Picture files built byte by byte or with sharp, for the tests of the photo copies and of the upload that makes them.
 */
import { crc32, createDeflate, deflateSync } from 'node:zlib';
import { buffer } from 'node:stream/consumers';
import { Readable } from 'node:stream';

import sharp from 'sharp';

/** A real, complete 1 by 1 PNG: every chunk CRC matches and the picture data inflates. */
export const ONE_PIXEL_PNG: Uint8Array = new Uint8Array(
    Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
    ),
);

/** Text that each kind of hidden data of {@link makePhoneJpeg} holds, so a test can look for it in a copy. */
export const HIDDEN = {
    camera: 'HIDDENCAMERA',
    date: '2026:01:02 03:04:05',
    xmp: 'HIDDENXMP',
    iptc: 'HIDDENIPTC',
    trailer: 'HIDDENTRAILER',
} as const;

/** A latitude of 51/1, 30/1, 7777777/1000000, as its bytes stand in the file. */
export const HIDDEN_PLACE = Buffer.from(Uint32Array.from([51, 1, 30, 1, 7_777_777, 1_000_000]).buffer);

/** One marker segment of a JPEG. */
function segment(marker: number, body: Buffer): Buffer {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);

    return Buffer.concat([head, body]);
}

/** The EXIF segment: camera, turn mark (6), date, place, and an embedded preview picture. */
function exifSegment(preview: Buffer): Buffer {
    const make = Buffer.from(`${HIDDEN.camera}\0`);
    const date = Buffer.from(`${HIDDEN.date}\0`);

    const entry = (tag: number, type: number, count: number, value: number): Buffer => {
        const out = Buffer.alloc(12);
        out.writeUInt16LE(tag, 0);
        out.writeUInt16LE(type, 2);
        out.writeUInt32LE(count, 4);

        if (type === 3) {
            out.writeUInt16LE(value, 8);
        } else {
            out.writeUInt32LE(value, 8);
        }

        return out;
    };

    const directory = (entries: readonly Buffer[], next: number): Buffer => {
        const head = Buffer.alloc(2);
        head.writeUInt16LE(entries.length);
        const tail = Buffer.alloc(4);
        tail.writeUInt32LE(next);

        return Buffer.concat([head, ...entries, tail]);
    };

    // Offsets count from the start of the TIFF header: header, IFD0 (4 entries), GPS IFD (2), IFD1 (2), then values.
    const ifd0At = 8;
    const gpsAt = ifd0At + 2 + 4 * 12 + 4;
    const ifd1At = gpsAt + 2 + 2 * 12 + 4;
    const valuesAt = ifd1At + 2 + 2 * 12 + 4;
    const dateAt = valuesAt + make.length;
    const placeAt = dateAt + date.length;
    const previewAt = placeAt + HIDDEN_PLACE.length;

    const tiff = Buffer.concat([
        Buffer.from([0x49, 0x49, 42, 0, ifd0At, 0, 0, 0]),
        directory(
            [
                entry(0x010f, 2, make.length, valuesAt),
                entry(0x0112, 3, 1, 6),
                entry(0x0132, 2, date.length, dateAt),
                entry(0x8825, 4, 1, gpsAt),
            ],
            ifd1At,
        ),
        directory([entry(0x0001, 2, 2, 'N'.charCodeAt(0)), entry(0x0002, 5, 3, placeAt)], 0),
        directory([entry(0x0201, 4, 1, previewAt), entry(0x0202, 4, 1, preview.length)], 0),
        make,
        date,
        HIDDEN_PLACE,
        preview,
    ]);

    return segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff]));
}

/** A solid picture as raw input to sharp. */
function solid(width: number, height: number, background: { r: number; g: number; b: number; alpha?: number }) {
    return sharp({ create: { width, height, channels: background.alpha === undefined ? 3 : 4, background } });
}

/**
 * A phone's photo as it arrives: 4,000 by 3,000 as stored, with the "turn me a quarter right" mark, a red block in the
 * stored top left corner, and a place, date, camera, embedded preview, XMP, IPTC and bytes after the picture's end.
 *
 * @returns The JPEG bytes and the embedded preview's bytes.
 */
export async function makePhoneJpeg(): Promise<{ readonly bytes: Buffer; readonly preview: Buffer }> {
    const preview = await solid(32, 24, { r: 9, g: 200, b: 90 }).jpeg().toBuffer();
    const picture = await solid(4000, 3000, { r: 20, g: 40, b: 200 })
        .composite([{ input: await solid(800, 800, { r: 230, g: 20, b: 20 }).png().toBuffer(), left: 0, top: 0 }])
        .withIccProfile('p3')
        .jpeg({ quality: 90 })
        .toBuffer();
    const bytes = Buffer.concat([
        picture.subarray(0, 2),
        exifSegment(preview),
        segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>${HIDDEN.xmp}</x:xmpmeta>`)),
        segment(
            0xed,
            Buffer.from(`Photoshop 3.0\x008BIM\x04\x04\x00\x00\x00\x00\x00\x10\x1c\x02x\x00\x0b${HIDDEN.iptc}\x00`),
        ),
        picture.subarray(2),
        Buffer.from(HIDDEN.trailer),
    ]);

    return { bytes, preview };
}

/** One chunk of a PNG. */
function chunk(type: string, body: Buffer): Buffer {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);

    return out;
}

/** The Adam7 passes: first column, first row, column step, row step. */
const ADAM7 = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
] as const;

/**
 * A true interlaced, see-through, 16-bit PNG whose picture is all zero: under 1 MB as a file and 8 bytes a point once
 * opened. Built by hand, so making it never holds the opened picture.
 *
 * @param width - Width in points.
 * @param height - Height in points.
 * @param options - `cutData` leaves the picture data out after its first bytes, so only the header can be read.
 */
export async function makeDeepPng(
    width: number,
    height: number,
    { cutData = false }: { readonly cutData?: boolean } = {},
): Promise<Buffer> {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([16, 6, 0, 0, 1], 8);
    const length = ADAM7.reduce((total, [x, y, dx, dy]) => {
        const columns = Math.ceil((width - x) / dx);
        const rows = Math.ceil((height - y) / dy);

        return columns > 0 && rows > 0 ? total + rows * (1 + columns * 8) : total;
    }, 0);
    const data = cutData ? deflateSync(Buffer.alloc(64)).subarray(0, 8) : await deflatedZeros(length);

    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', data),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** `length` zero bytes, deflated a block at a time. */
async function deflatedZeros(length: number): Promise<Buffer> {
    const block = Buffer.alloc(1 << 20);

    const zeros = function* (): Generator<Buffer> {
        for (let left = length; left > 0; left -= block.length) {
            yield block.subarray(0, Math.min(left, block.length));
        }
    };

    return buffer(Readable.from(zeros()).pipe(createDeflate()));
}
