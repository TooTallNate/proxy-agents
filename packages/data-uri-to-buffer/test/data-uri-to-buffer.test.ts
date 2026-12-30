import assert from 'assert';
import { dataUriToBuffer as baseline } from '../src/index';
import { dataUriToBuffer as node } from '../src/node';

describe('node', () => doTest(node));
describe('baseline', () => doTest(baseline));

function doTest(dataUriToBuffer: typeof baseline) {
	const fetchBytes = async (uri: string | URL) =>
		Buffer.from(await (await fetch(uri)).arrayBuffer());

	it('should drop the fragment of a `URL` object, like fetch()', async function () {
		for (const input of [
			'data:text/plain,hi#top',
			'data:text/plain,hi#',
			'data:text/plain;base64,aGk=#a#b',
			'data:image/svg+xml,<svg fill="%23fff"/>#frag',
		]) {
			const uri = new URL(input);
			const parsed = dataUriToBuffer(uri);
			assert.deepEqual(Buffer.from(parsed.buffer), await fetchBytes(uri));
		}
		assert.equal(
			Buffer.from(
				dataUriToBuffer(new URL('data:text/plain,hi#top')).buffer
			).toString(),
			'hi'
		);
	});

	it('should keep a literal "#" in a string URI', function () {
		const parsed = dataUriToBuffer("data:image/svg+xml,<svg fill='#fff'/>");
		assert.equal(
			Buffer.from(parsed.buffer).toString(),
			"<svg fill='#fff'/>"
		);
	});

	it('should ignore whitespace and missing padding in base64 data, like fetch()', async function () {
		for (const input of [
			'data:;base64,aGVs bG8=',
			'data:;base64,aGVs%20bG8=',
			'data:;base64,aGVs%09bG8=',
			'data:;base64,aGVsbG8=%0A',
			'data:;base64,aG%0CVs%0DbG8=',
			'data:;base64,aGVsbG8',
			'data:;base64,aGVsbA',
			'data:;base64,aGVs bA',
		]) {
			for (const uri of [input, new URL(input)]) {
				const parsed = dataUriToBuffer(uri);
				assert.deepEqual(
					Buffer.from(parsed.buffer),
					await fetchBytes(uri),
					String(uri)
				);
			}
		}
	});

	it('should recognize base64 markers with ASCII case and spaces', function () {
		for (const marker of [
			'BASE64',
			'BaSe64',
			' base64',
			'   BASE64',
			'base64   ',
		]) {
			for (const uri of [
				`data:text/plain;charset=UTF-8;${marker},aGVsbG8=`,
				new URL(`data:text/plain;charset=UTF-8;${marker},aGVsbG8=`),
			]) {
				const parsed = dataUriToBuffer(uri);
				assert.equal(Buffer.from(parsed.buffer).toString(), 'hello');
				assert.equal(parsed.type, 'text/plain');
				assert.equal(parsed.typeFull, 'text/plain;charset=UTF-8');
				assert.equal(parsed.charset, 'UTF-8');
			}
		}
	});

	it('should recognize the charset parameter name case-insensitively', function () {
		for (const parameter of [
			'CHARSET=utf-8',
			'Charset=UTF-8',
			' charset=utf-8',
			'charset="utf-8"',
		]) {
			const parsed = dataUriToBuffer(`data:text/plain;${parameter},hi`);
			assert.equal(parsed.charset.toLowerCase(), 'utf-8', parameter);
		}
		// The same results as the MIME type parser used by `fetch()`
		for (const [parameter, expected] of [
			['\tcharset=utf-8', 'utf-8'],
			['charset=utf-8;charset=latin1', 'utf-8'],
			['charset=a b', 'a b'],
			['charset=utf-8 ', 'utf-8'],
			['charset="utf-8', 'utf-8'],
			['charset="a\\"b"', 'a"b'],
		]) {
			const parsed = dataUriToBuffer(`data:text/plain;${parameter},hi`);
			assert.equal(parsed.charset, expected, parameter);
		}
		// A charset that is present must not gain the US-ASCII default.
		const parsed = dataUriToBuffer('data:;CHARSET=utf-8,hi');
		assert.equal(parsed.charset, 'utf-8');
		assert.equal(parsed.typeFull, 'text/plain;CHARSET=utf-8');
	});

	it('should keep base64 markers distinct from named parameters', function () {
		const parsed = dataUriToBuffer(
			'data:text/plain; BASE64;charset=UTF-8,YQ=='
		);
		assert.equal(Buffer.from(parsed.buffer).toString(), 'a');
		assert.equal(parsed.typeFull, 'text/plain;charset=UTF-8');
		for (const parameter of ['base64=1', 'x=BASE64', 'x-base64']) {
			const plain = dataUriToBuffer(`data:text/plain;${parameter},YQ==`);
			assert.equal(Buffer.from(plain.buffer).toString(), 'YQ==');
			assert.equal(plain.typeFull, `text/plain;${parameter}`);
		}
	});

	it('should UTF-8 encode unescaped data without transcoding percent bytes', function () {
		for (const text of ['héllo', '你好', '€5', '😀', '\ud800']) {
			for (const uri of [
				`data:text/plain;charset=utf-8,${text}`,
				new URL(`data:text/plain;charset=utf-8,${text}`),
			]) {
				assert.deepEqual(
					Buffer.from(dataUriToBuffer(uri).buffer),
					Buffer.from(text, 'utf8')
				);
			}
		}
		assert.deepEqual(
			Buffer.from(dataUriToBuffer('data:,é%FF%00%C3%A9😀').buffer),
			Buffer.concat([
				Buffer.from('é'),
				Buffer.from([0xff, 0, 0xc3, 0xa9]),
				Buffer.from('😀'),
			])
		);
	});

	it('should decode only percent-encoded bytes, once', function () {
		for (const text of [
			'100%u2026',
			'%u0041',
			'%U0041',
			'%',
			'%1',
			'%GG',
		]) {
			assert.equal(
				Buffer.from(dataUriToBuffer(`data:,${text}`).buffer).toString(),
				text
			);
		}
		assert.equal(
			Buffer.from(
				dataUriToBuffer('data:,%25u0041%2520').buffer
			).toString(),
			'%u0041%20'
		);
		const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
		const escaped = Array.from(
			bytes,
			(b) => `%${b.toString(16).padStart(2, '0')}`
		).join('');
		assert.deepEqual(
			Buffer.from(dataUriToBuffer(`data:,${escaped}`).buffer),
			bytes
		);
	});

	it('should decode large mixed payloads', function () {
		const data = 'é😀%FF%u0041'.repeat(16384);
		const expected = Buffer.concat([
			Buffer.from('é😀'),
			Buffer.from([0xff]),
			Buffer.from('%u0041'),
		]);
		const buffer = Buffer.from(dataUriToBuffer(`data:,${data}`).buffer);
		assert.equal(buffer.length, expected.length * 16384);
		for (
			let offset = 0;
			offset < buffer.length;
			offset += expected.length
		) {
			assert(
				buffer
					.subarray(offset, offset + expected.length)
					.equals(expected)
			);
		}
	});

	it('should decode bare-bones Data URIs', function () {
		const uri = 'data:,Hello%2C%20World!';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('text/plain;charset=US-ASCII', parsed.typeFull);
		assert.equal('US-ASCII', parsed.charset);
		assert.equal('Hello, World!', Buffer.from(parsed.buffer).toString());
	});

	it('should decode bare-bones "base64" Data URIs', function () {
		const uri = 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ%3D%3D';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('Hello, World!', Buffer.from(parsed.buffer).toString());
	});

	it('should decode plain-text Data URIs', function () {
		const html =
			'<!DOCTYPE html>' +
			'<html lang="en">' +
			'<head><title>Embedded Window</title></head>' +
			'<body><h1>42</h1></body>' +
			'</html>';

		// Escape the HTML for URL formatting
		const uri = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/html', parsed.type);
		assert.equal('utf-8', parsed.charset);
		assert.equal(html, Buffer.from(parsed.buffer).toString());
	});

	// the next 4 tests are from:
	// https://bug161965.bugzilla.mozilla.org/attachment.cgi?id=94670&action=view

	it('should decode "ISO-8859-8 in Base64" URIs', function () {
		const uri = 'data:text/plain;charset=iso-8859-8-i;base64,+ezl7Q==';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('iso-8859-8-i', parsed.charset);
		const buf = new Uint8Array(parsed.buffer);
		assert.equal(4, buf.length);
		assert.equal(0xf9, buf[0]);
		assert.equal(0xec, buf[1]);
		assert.equal(0xe5, buf[2]);
		assert.equal(0xed, buf[3]);
	});

	it('should decode "ISO-8859-8 in URL-encoding" URIs', function () {
		const uri = 'data:text/plain;charset=iso-8859-8-i,%f9%ec%e5%ed';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('iso-8859-8-i', parsed.charset);
		const buf = new Uint8Array(parsed.buffer);
		assert.equal(4, buf.length);
		assert.equal(0xf9, buf[0]);
		assert.equal(0xec, buf[1]);
		assert.equal(0xe5, buf[2]);
		assert.equal(0xed, buf[3]);
	});

	it('should decode "UTF-8 in Base64" URIs', function () {
		const uri = 'data:text/plain;charset=UTF-8;base64,16nXnNeV150=';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('UTF-8', parsed.charset);
		const buf = Buffer.from(parsed.buffer);
		assert.equal(8, buf.length);
		assert.equal('שלום', buf.toString('utf8'));
	});

	it('should decode "UTF-8 in URL-encoding" URIs', function () {
		const uri = 'data:text/plain;charset=UTF-8,%d7%a9%d7%9c%d7%95%d7%9d';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('UTF-8', parsed.charset);
		const buf = Buffer.from(parsed.buffer);
		assert.equal(8, buf.length);
		assert.equal('שלום', buf.toString('utf8'));
	});

	// this next one is from Wikipedia IIRC

	it('should decode "base64" Data URIs with newlines', function () {
		const uri =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA\n' +
			'AAAFCAYAAACNbyblAAAAHElEQVQI12P4//8/w38GIAXDIBKE0DHxgljNBAAO\n' +
			'9TXL0Y4OHwAAAABJRU5ErkJggg==';

		const parsed = dataUriToBuffer(uri);
		assert.equal('image/png', parsed.type);
		const buf = Buffer.from(parsed.buffer);
		assert.equal(
			'iVBORw0KGgoAAAANSUhEUgAAAAUA' +
				'AAAFCAYAAACNbyblAAAAHElEQVQI12P4//8/w38GIAXDIBKE0DHxgljNBAAO' +
				'9TXL0Y4OHwAAAABJRU5ErkJggg==',
			buf.toString('base64')
		);
	});

	it('should decode a plain-text URI with a space character in it', function () {
		const uri = 'data:,foo bar';

		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('foo bar', Buffer.from(parsed.buffer).toString());
	});

	it('should decode data with a "," comma char', function () {
		const uri = 'data:,a,b';
		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('a,b', Buffer.from(parsed.buffer).toString());
	});

	it('should decode data with traditionally reserved characters like ";"', function () {
		const uri = 'data:,;test';
		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal(';test', Buffer.from(parsed.buffer).toString());
	});

	it('should not default to US-ASCII if main type is provided', function () {
		const uri = 'data:text/plain,abc';
		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('text/plain', parsed.typeFull);
		assert.equal('', parsed.charset);
		assert.equal('abc', Buffer.from(parsed.buffer).toString());
	});

	it('should default to text/plain if main type is not provided', function () {
		const uri = 'data:;charset=UTF-8,abc';
		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('text/plain;charset=UTF-8', parsed.typeFull);
		assert.equal('UTF-8', parsed.charset);
		assert.equal('abc', Buffer.from(parsed.buffer).toString());
	});

	it('should not allow charset without a leading ;', function () {
		const uri = 'data:charset=UTF-8,abc';
		const parsed = dataUriToBuffer(uri);
		assert.equal('charset=UTF-8', parsed.type);
		assert.equal('charset=UTF-8', parsed.typeFull);
		assert.equal('', parsed.charset);
		assert.equal('abc', Buffer.from(parsed.buffer).toString());
	});

	it('should allow custom media type parameters', function () {
		const uri = 'data:application/javascript;version=1.8;charset=UTF-8,abc';
		const parsed = dataUriToBuffer(uri);
		assert.equal('application/javascript', parsed.type);
		assert.equal(
			'application/javascript;version=1.8;charset=UTF-8',
			parsed.typeFull
		);
		assert.equal('UTF-8', parsed.charset);
		assert.equal('abc', Buffer.from(parsed.buffer).toString());
	});

	it('should allow base64 annotation anywhere', function () {
		const uri = 'data:text/plain;base64;charset=UTF-8,YWJj';
		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('text/plain;charset=UTF-8', parsed.typeFull);
		assert.equal('UTF-8', parsed.charset);
		assert.equal('abc', Buffer.from(parsed.buffer).toString());
	});

	it('should parse meta with unnecessary semicolons', function () {
		const uri = 'data:text/plain;;charset=UTF-8;;;base64;;;;,YWJj';
		const parsed = dataUriToBuffer(uri);
		assert.equal('text/plain', parsed.type);
		assert.equal('text/plain;charset=UTF-8', parsed.typeFull);
		assert.equal('UTF-8', parsed.charset);
		assert.equal('abc', Buffer.from(parsed.buffer).toString());
	});
}
