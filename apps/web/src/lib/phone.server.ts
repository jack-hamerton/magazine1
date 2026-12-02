export function normalizePhone(value: unknown) {
	if (typeof value !== 'string') return null;
	const normalized = value.replace(/[\s().-]/g, '');
	return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}
