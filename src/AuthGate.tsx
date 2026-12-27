import { useEffect, useState, type ReactNode } from 'react';

const MESSAGES: Record<string, string> = {
  denied: 'This GitHub account is not on the access list. Ask the owner to add it.',
  failed: 'Sign-in did not finish. Please try again.',
};

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ loading: boolean; login?: string; authEnabled?: boolean }>({ loading: true });

  useEffect(() => {
    fetch('/api/me')
      .then(async (res) => setState({ loading: false, ...(res.ok ? await res.json() : {}) }))
      .catch(() => setState({ loading: false }));
  }, []);

  const signOut = async () => {
    await fetch('/auth/logout', { method: 'POST' });
    localStorage.removeItem('repolens_history_v1');
    window.location.assign('/');
  };

  if (state.loading) return <p className="p-8 text-slate-600">Loading…</p>;

  if (!state.login) {
    const error = MESSAGES[new URLSearchParams(window.location.search).get('auth') ?? ''];
    return (
      <main className="min-h-screen grid place-items-center bg-slate-900 text-white px-6">
        <div className="max-w-md">
          <h1 className="font-display text-4xl font-bold tracking-tight">RepoLens</h1>
          <p className="mt-3 text-slate-300">
            Paste a GitHub repository and see how it is built, with a preview you can click through.
          </p>
          {error && <p role="alert" className="mt-4 text-amber-300">{error}</p>}
          <a href="/auth/login" className="mt-6 inline-block rounded-lg bg-white px-5 py-3 font-medium text-slate-900">
            Sign in with GitHub
          </a>
        </div>
      </main>
    );
  }

  return (
    <>
      {state.authEnabled && (
        <div className="flex justify-end gap-3 bg-slate-900 px-5 py-1.5 text-[13px] text-slate-300">
          <span>{state.login}</span>
          <button type="button" onClick={signOut} className="underline cursor-pointer">Sign out</button>
        </div>
      )}
      {children}
    </>
  );
}
