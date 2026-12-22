import { encode, getToken } from '@auth/core/jwt';
import { authAccountExists } from '@/app/api/utils/getUserId';
import sql from '@/app/api/utils/sql';

// Each renewed token lasts the Auth.js default of 30 days.
const TOKEN_MAX_AGE = 30 * 24 * 60 * 60;
// Renewal stops this long after the golfer last typed their password.
const SIGN_IN_MAX_AGE = 180 * 24 * 60 * 60;

const reply = (body, status = 200) =>
	Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * Swaps a still-valid mobile Bearer token for a fresh one, so a golfer who keeps
 * using the app is not signed out when the first token reaches 30 days.
 */
export async function POST(request) {
	const isSecure = process.env.AUTH_URL?.startsWith('https') ?? request.url?.startsWith('https') ?? false;
	// Bearer only. getToken() would prefer a cookie, which could belong to a
	// different account left in the phone's cookie jar.
	const authorization = request.headers.get('authorization');
	const jwt = authorization
		? await getToken({
				req: { headers: new Headers({ authorization }) },
				secret: process.env.AUTH_SECRET,
				secureCookie: isSecure,
			}).catch(() => null)
		: null;

	if (!jwt?.email || !(await authAccountExists(jwt.email))) {
		return reply({ error: 'UNAUTHENTICATED' }, 401);
	}

	const users = await sql(`SELECT is_suspended FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [
		jwt.email,
	]);
	if (users[0]?.is_suspended) return reply({ error: 'ACCOUNT_SUSPENDED' }, 403);

	const now = Math.floor(Date.now() / 1000);
	const authTime = jwt.authTime ?? jwt.iat ?? now;
	const remaining = authTime + SIGN_IN_MAX_AGE - now;
	if (remaining <= 0) return reply({ error: 'RENEWAL_NOT_ALLOWED' }, 403);

	const { iat, exp, jti, ...claims } = jwt;
	const token = await encode({
		token: { ...claims, authTime },
		secret: process.env.AUTH_SECRET,
		// Same salt getToken() derives from the session cookie name.
		salt: isSecure ? '__Secure-authjs.session-token' : 'authjs.session-token',
		maxAge: Math.min(TOKEN_MAX_AGE, remaining),
	});
	return reply({ jwt: token });
}
