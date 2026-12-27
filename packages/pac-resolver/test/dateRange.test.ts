import dateRange from '../src/dateRange';

const vanillaGetDate = Date.prototype.getDate;
const vanillaGetMonth = Date.prototype.getMonth;
const vanillaGetFullYear = Date.prototype.getFullYear;
const vanillaGetUTCDate = Date.prototype.getUTCDate;
const vanillaGetUTCMonth = Date.prototype.getUTCMonth;
const vanillaGetUTCFullYear = Date.prototype.getUTCFullYear;

describe('dateRange()', () => {
	beforeAll(() => {
		// Local date is December 27th, 2026
		Date.prototype.getDate = () => 27;
		Date.prototype.getMonth = () => 11;
		Date.prototype.getFullYear = () => 2026;

		// UTC date is January 1st, 2027
		Date.prototype.getUTCDate = () => 1;
		Date.prototype.getUTCMonth = () => 0;
		Date.prototype.getUTCFullYear = () => 2027;
	});

	afterAll(() => {
		Date.prototype.getDate = vanillaGetDate;
		Date.prototype.getMonth = vanillaGetMonth;
		Date.prototype.getFullYear = vanillaGetFullYear;
		Date.prototype.getUTCDate = vanillaGetUTCDate;
		Date.prototype.getUTCMonth = vanillaGetUTCMonth;
		Date.prototype.getUTCFullYear = vanillaGetUTCFullYear;
	});

	test.each([
		{ inputs: [27], expected: true },
		{ inputs: [26], expected: false },
		{ inputs: [1, 27], expected: true },
		{ inputs: [1, 15], expected: false },
		{ inputs: [25, 5], expected: true },
		{ inputs: ['DEC'], expected: true },
		{ inputs: ['JAN', 'MAR'], expected: false },
		{ inputs: ['NOV', 'FEB'], expected: true },
		{ inputs: [2026], expected: true },
		{ inputs: [2025], expected: false },
		{ inputs: [2025, 2027], expected: true },
		{ inputs: [2027, 2025], expected: false },
		{ inputs: [27, 'DEC'], expected: true },
		{ inputs: [27, 'NOV'], expected: false },
		{ inputs: [27, 'DEC', 2026], expected: true },
		{ inputs: [27, 'DEC', 2025], expected: false },
		{ inputs: [1, 'JUN', 15, 'AUG'], expected: false },
		{ inputs: [15, 'DEC', 15, 'JAN'], expected: true },
		{ inputs: ['OCT', 2026, 'MAR', 2027], expected: true },
		{ inputs: ['JAN', 2027, 'MAR', 2027], expected: false },
		{ inputs: [1, 'DEC', 2026, 31, 'DEC', 2026], expected: true },
		{ inputs: [1, 'JAN', 2027, 31, 'DEC', 2027], expected: false },
		{ inputs: [], expected: false },
		{ inputs: ['FOO'], expected: false },
		{ inputs: [1, 'JAN'], expected: false },
		{ inputs: [1, 'DEC', 'JAN'], expected: false },
		{ inputs: [1, 'JAN', 2027], expected: false },
		{ inputs: [1, 'JAN', 2027, 'GMT'], expected: true },
		{ inputs: [27, 'DEC', 'GMT'], expected: false },
		{ inputs: [2027, 'GMT'], expected: true },
	])('should return `$expected` for `$inputs`', ({ inputs, expected }) => {
		expect(dateRange(...inputs)).toEqual(expected);
	});
});
