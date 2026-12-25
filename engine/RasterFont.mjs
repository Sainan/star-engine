/* This file was created by Claude. I only added the comment you're reading now. */ 

// Port of u64_dyn_bp decoding (calamity-inc/u64-dyn, Unlicense).
// Returns [value as BigInt, next offset].
function unpackU64DynBp(buf, offset = 0) {
	if (offset >= buf.length) throw new RangeError("Insufficient data");
	const first = buf[offset];
	const length = 1 + Math.clz32(~first & 0xff) - 24; // leading 1 bits + 1
	if (offset + length > buf.length) throw new RangeError("Insufficient data");
	const valueBits = length < 8 ? 8 - length : 0;

	let v = 0n;
	for (let i = 1; i < length; ++i) {
		v |= BigInt(buf[offset + i]) << BigInt((i - 1) * 8);
	}
	v = (v << BigInt(valueBits)) | BigInt(first & ((1 << valueBits) - 1));

	let bias = 0n;
	for (let i = 1; i < length; ++i) {
		bias = (bias + 1n) << 7n;
	}
	v += bias;
	if (v > 0xffffffffffffffffn) throw new RangeError("Invalid data");
	return [v, offset + length];
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
	for (let k = 0; k < 8; ++k) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
	return n >>> 0;
});

function crc32(bytes) {
	let c = 0xffffffff;
	for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	for (let i = 0; i < 4; ++i) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
	return out;
}

// raw = scanlines of 8-bit RGBA, each preceded by a filter byte
async function encodePng(width, height, raw) {
	const header = new Uint8Array(13);
	const view = new DataView(header.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	header.set([8, 6, 0, 0, 0], 8); // bit depth 8, RGBA, no interlace

	const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"));
	const compressed = new Uint8Array(await new Response(stream).arrayBuffer());

	const parts = [
		Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
		pngChunk("IHDR", header),
		pngChunk("IDAT", compressed),
		pngChunk("IEND", new Uint8Array(0)),
	];
	return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export class RasterFont {
	/** @param {Uint8Array} bin */
	constructor(bin) {
		if (bin.length < 2) throw new RangeError("Insufficient data");
		const version = bin[0];
		if (version !== 0) throw new Error(`Unsupported font version: ${version}`);
		this.baselineGlyphHeight = bin[1];
		this.glyphs = new Map();

		let i = 2;
		while (i < bin.length - 1) { // same bound as the 1-based `i < #bin`
			let codepoint;
			[codepoint, i] = unpackU64DynBp(bin, i);

			if (i + 3 > bin.length) throw new RangeError("Insufficient data");
			const width = bin[i];
			const height = bin[i + 1];
			const yOffset = (bin[i + 2] << 24) >> 24; // signed 8-bit
			i += 3;

			const numPixelBytes = (width * height + 7) >> 3;
			if (i + numPixelBytes > bin.length) throw new RangeError("Insufficient data");
			const pixels = bin.subarray(i, i + numPixelBytes); // view, not a copy
			i += numPixelBytes;

			this.glyphs.set(Number(codepoint), { width, height, yOffset, pixels });
		}
	}

	getGlyph(codepoint) {
		return this.glyphs.get(codepoint)
			?? this.glyphs.get(0x2B1A)
			?? this.glyphs.get(63); // '?'
	}

	/** @param {string} str */
	measure(str) {
		let width = 0;
		let height = 0;
		let first = true;
		for (const char of str) { // iterates code points, not UTF-16 units
			if (!first) width += 1;
			first = false;

			const g = this.getGlyph(char.codePointAt(0));
			width += g.width;
			height = Math.max(height, g.height + g.yOffset);
		}
		return { width, height };
	}

	/**
	 * Renders a single line of text.
	 * @param {string} str
	 * @param {object} [options]
	 * @param {number} [options.scale] integer size of each font pixel
	 * @param {number} [options.padding] border, in font pixels
	 * @param {number[]} [options.color] RGBA of the text
	 * @param {number[]} [options.background] RGBA behind the text
	 * @returns {Promise<Uint8Array>} PNG file contents
	 */
	async renderPNG(str, { scale = 1, padding = 0, color = [0, 0, 0, 255], background = [0, 0, 0, 0] } = {}) {
		const glyphs = Array.from(str, char => this.getGlyph(char.codePointAt(0)));

		// A negative yOffset reaches above the origin, so make room for it
		const top = glyphs.reduce((min, g) => Math.min(min, g.yOffset), 0);
		const size = this.measure(str);

		// PNG does not allow a width or height of zero
		const width = Math.max(1, (size.width + padding * 2) * scale);
		const height = Math.max(1, (size.height - top + padding * 2) * scale);

		const stride = 1 + width * 4;
		const raw = new Uint8Array(stride * height); // filter bytes stay 0
		const fill = (x, y, rgba) => raw.set(rgba, y * stride + 1 + x * 4);

		for (let y = 0; y < height; ++y) {
			for (let x = 0; x < width; ++x) fill(x, y, background);
		}

		let penX = padding;
		for (const g of glyphs) {
			for (let i = 0; i < g.width * g.height; ++i) {
				if (!((g.pixels[i >> 3] >> (i & 7)) & 1)) continue; // row-major, LSB first
				const x = (penX + (i % g.width)) * scale;
				const y = (padding - top + g.yOffset + Math.floor(i / g.width)) * scale;
				for (let dy = 0; dy < scale; ++dy) {
					for (let dx = 0; dx < scale; ++dx) fill(x + dx, y + dy, color);
				}
			}
			penX += g.width + 1;
		}

		return encodePng(width, height, raw);
	}
}
