import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const env = (k: string) => process.env[k]?.trim() ?? '';

export function setupAuth(app: Express): void {
  const clientId = env('GITHUB_CLIENT_ID');
  const clientSecret = env('GITHUB_CLIENT_SECRET');
  const secret = env('SESSION_SECRET');
  const appUrl = env('APP_URL').replace(/\/+$/, '');
  const allowed = env('ALLOWED_USERS').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const production = process.env.NODE_ENV === 'production';
  const enabled = Boolean(clientId && clientSecret && secret.length >= 32 && appUrl.startsWith('http'));

  // Never run a public server without sign-in
  if (production && !enabled) {
    throw new Error('Set APP_URL, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and SESSION_SECRET (32+ characters).');
  }

  const sign = (value: string) => crypto.createHmac('sha256', secret).update(value).digest('base64url');
  const cookie = (name: string, value: string, maxAgeMs: number) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${production ? '; Secure' : ''}`;
  const readCookie = (req: Request, name: string) =>
    req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  const permitted = (login: string) => allowed.length === 0 || allowed.includes(login.toLowerCase());

  function currentUser(req: Request): string | null {
    if (!enabled) return 'local-dev';
    const [body, mac] = readCookie(req, 'session').split('.');
    if (!body || !mac) return null;
    const expected = Buffer.from(sign(body));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const { login, exp } = JSON.parse(Buffer.from(body, 'base64url').toString());
    return exp > Date.now() && permitted(login) ? login : null;
  }

  app.get('/auth/login', (_req, res) => {
    const state = crypto.randomBytes(16).toString('hex');
    res.setHeader('Set-Cookie', cookie('oauth_state', state, 10 * 60_000));
    const query = new URLSearchParams({ client_id: clientId, redirect_uri: `${appUrl}/auth/callback`, state });
    res.redirect(`https://github.com/login/oauth/authorize?${query}`);
  });

  app.get('/auth/callback', async (req, res) => {
    const state = readCookie(req, 'oauth_state');
    const { code } = req.query;
    if (!enabled || !state || req.query.state !== state || typeof code !== 'string') {
      res.redirect('/?auth=failed');
      return;
    }
    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
        signal: AbortSignal.timeout(10_000),
      });
      const { access_token } = (await tokenRes.json()) as { access_token?: string };
      if (!access_token) throw new Error('No token');
      const userRes = await fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${access_token}`, 'User-Agent': 'RepoLens' },
        signal: AbortSignal.timeout(10_000),
      });
      const { login } = (await userRes.json()) as { login?: string };
      if (!login) throw new Error('No user');
      if (!permitted(login)) {
        res.redirect('/?auth=denied');
        return;
      }
      const body = Buffer.from(JSON.stringify({ login, exp: Date.now() + WEEK_MS })).toString('base64url');
      res.setHeader('Set-Cookie', cookie('session', `${body}.${sign(body)}`, WEEK_MS));
      res.redirect('/');
    } catch {
      res.redirect('/?auth=failed');
    }
  });

  app.post('/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', cookie('session', '', 0));
    res.json({ ok: true });
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health') return next();
    const user = currentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in to continue.' });
      return;
    }
    res.locals.user = user;
    if (req.path === '/me') {
      res.json({ login: user, authEnabled: enabled });
      return;
    }
    next();
  });
}
