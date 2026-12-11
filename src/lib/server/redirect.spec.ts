import { describe, expect, it } from 'vitest';
import { safeNext } from './redirect';

describe('safeNext', () => {
	it('keeps local paths', () => expect(safeNext('/coach/members')).toBe('/coach/members'));
	it('rejects other hosts', () => {
		for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'coach', null, '']) {
			expect(safeNext(bad)).toBe('/');
		}
	});
});
