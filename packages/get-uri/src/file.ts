import { Readable } from 'stream';
import createDebug from 'debug';
import { Stats, createReadStream, promises as fsPromises } from 'fs';
import { GetUriProtocol } from './index.js';
import NotFoundError from './notfound.js';
import NotModifiedError from './notmodified.js';
import { fileURLToPath } from 'url';

const debug = createDebug('get-uri:file');

type ReadStreamOptions = NonNullable<
	Exclude<Parameters<typeof createReadStream>[1], string>
>;

interface FileReadable extends Readable {
	stat?: Stats;
}

export interface FileOptions extends ReadStreamOptions {
	cache?: FileReadable;
}

/**
 * Returns a `fs.ReadStream` instance from a "file:" URI.
 */

export const file: GetUriProtocol<FileOptions> = async (
	{ href: uri },
	opts = {}
) => {
	const {
		cache,
		flags = 'r',
		mode = 438, // =0666
	} = opts;

	try {
		// Convert URI → Path
		const filepath = fileURLToPath(uri);
		debug('Normalized pathname: %o', filepath);

		// `open()` first to get a file descriptor and ensure that the file
		// exists.
		const fdHandle = await fsPromises.open(filepath, flags, mode);

		// store the stat object for the cache.
		const stat = await fdHandle.stat();

		// if a `cache` was provided, check if the file has not been modified
		if (cache && cache.stat && stat && isNotModified(cache.stat, stat)) {
			await fdHandle.close();
			throw new NotModifiedError();
		}

		// `fs.ReadStream` takes care of closing the file handle
		// after it's done reading
		const rs = createReadStream(filepath, {
			autoClose: true,
			...opts,
			fd: fdHandle,
		}) as FileReadable;
		rs.stat = stat;
		return rs;
	} catch (err: unknown) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
			throw new NotFoundError();
		}
		throw err;
	}
};

// A preserved mtime alone is not enough: a deployment can replace or resize
// the file while keeping its timestamp. Compare the metadata of the opened
// file, not just its path (which may have been replaced in the meantime).
function isNotModified(prev: Stats, curr: Stats): boolean {
	return (
		prev.dev === curr.dev &&
		prev.ino === curr.ino &&
		prev.size === curr.size &&
		prev.mtimeMs === curr.mtimeMs &&
		prev.ctimeMs === curr.ctimeMs
	);
}
