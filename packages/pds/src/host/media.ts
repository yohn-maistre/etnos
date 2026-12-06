/**
 * Location metadata out of uploaded images (AGENTS.md: strip EXIF location from uploads by default).
 * ETNOS code (AGPL-3.0-only). The Bluesky apps already re-encode photos, but other clients may not, and the
 * blob's CID is computed after this runs, so what is stored and served is the cleaned file.
 *
 * Removed: in JPEG the APP1 segments holding Exif or XMP and APP13 (Photoshop/IPTC); in PNG the eXIf chunk
 * and text chunks (tEXt, iTXt, zTXt, where XMP lives); in WebP the EXIF and XMP chunks, with the VP8X flags
 * cleared to match. Pixels are never touched. Anything else, or a file this code cannot walk, is left as it is.
 */

const ascii = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));

export function stripImageMetadata(bytes: Uint8Array): Uint8Array {
	try {
		if (bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpeg(bytes);
		if (bytes.length > 8 && ascii(bytes, 1, 3) === "PNG" && bytes[0] === 0x89) return stripPng(bytes);
		if (bytes.length > 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return stripWebp(bytes);
	} catch {
		// A file this code cannot walk is stored unchanged.
	}
	return bytes;
}

function stripJpeg(bytes: Uint8Array): Uint8Array {
	const keep: Uint8Array[] = [bytes.subarray(0, 2)];
	let i = 2;
	while (i + 4 <= bytes.length) {
		if (bytes[i] !== 0xff) return bytes;
		const marker = bytes[i + 1]!;
		if (marker === 0xff) {
			i += 1;
			continue;
		}
		// Start of scan: the rest is image data, copied as it is.
		if (marker === 0xda) {
			keep.push(bytes.subarray(i));
			return concat(keep);
		}
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
			keep.push(bytes.subarray(i, i + 2));
			i += 2;
			continue;
		}
		const length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
		if (length < 2 || i + 2 + length > bytes.length) return bytes;
		const segment = bytes.subarray(i, i + 2 + length);
		const app1 = marker === 0xe1 && (ascii(bytes, i + 4, 6) === "Exif\0\0" || ascii(bytes, i + 4, 28) === "http://ns.adobe.com/xap/1.0/");
		if (!app1 && marker !== 0xed) keep.push(segment);
		i += 2 + length;
	}
	return bytes;
}

function stripPng(bytes: Uint8Array): Uint8Array {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const keep: Uint8Array[] = [bytes.subarray(0, 8)];
	let i = 8;
	while (i + 12 <= bytes.length) {
		const length = view.getUint32(i);
		const type = ascii(bytes, i + 4, 4);
		const end = i + 12 + length;
		if (end > bytes.length) return bytes;
		if (!["eXIf", "tEXt", "iTXt", "zTXt"].includes(type)) keep.push(bytes.subarray(i, end));
		i = end;
		if (type === "IEND") return concat(keep);
	}
	return bytes;
}

function stripWebp(bytes: Uint8Array): Uint8Array {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const chunks: Uint8Array[] = [];
	let i = 12;
	while (i + 8 <= bytes.length) {
		const type = ascii(bytes, i, 4);
		const size = view.getUint32(i + 4, true);
		const end = i + 8 + size + (size % 2);
		if (i + 8 + size > bytes.length) return bytes;
		if (type !== "EXIF" && type !== "XMP ") {
			const chunk = bytes.slice(i, Math.min(end, bytes.length));
			// VP8X flags: bit 3 says EXIF is present, bit 2 XMP.
			if (type === "VP8X" && chunk.length > 8) chunk[8] = chunk[8]! & ~0x0c;
			chunks.push(chunk);
		}
		i = end;
	}
	const body = concat(chunks);
	const out = new Uint8Array(12 + body.length);
	out.set(bytes.subarray(0, 12), 0);
	new DataView(out.buffer).setUint32(4, 4 + body.length, true);
	out.set(body, 12);
	return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}
