"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { ArrowUpRight, MessageSquare, UsersRound } from "lucide-react";
import { AuthLegalLinks } from "@/components/auth/auth-legal-links";
import { LogoMark } from "@/components/brand/logo";

// `useSearchParams` opts the component out of static prerendering
// unless it sits under a Suspense boundary. We split the form into
// a child component so the outer page can prerender the chrome
// (background, card frame) while the form hydrates with the query
// string on the client.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const searchParams = useSearchParams();
  // Forwarded from `/join/<token>` when the visitor already has an
  // account. After a successful sign-in we send them to the join
  // page to accept rather than to /dashboard.
  const inviteToken = searchParams.get("invite");
  const t = useTranslations("LoginPage");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    // Full-page navigation (not router.push) so the browser issues a
    // fresh top-level request that carries the just-written Supabase
    // auth cookies to the middleware gating /dashboard. A soft
    // client-side navigation can reach the protected route before the
    // server observes the new session, so the middleware bounces it
    // back to /login — which looks like the page "just refreshing"
    // instead of signing in (issue #365). Mirrors the deliberate full
    // reload the invite-accept flow already uses in join/[token].
    const destination = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : "/dashboard";
    window.location.href = destination;
  };

  return <main className="min-h-screen bg-[#f7faf8] text-[#102b40] lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(420px,.95fr)]">
    <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-[#0d3a2d] p-10 text-white lg:flex xl:p-16" aria-label="ReplyFlow preview">
      <div className="absolute -right-32 -top-40 h-[500px] w-[500px] rounded-full border border-white/10 bg-[#14563f]" aria-hidden="true" />
      <Link href="/" className="relative flex w-fit items-center gap-3 text-xl font-bold"><LogoMark size={40} className="rounded-xl" />ReplyFlow</Link>
      <div className="relative mx-auto w-full max-w-xl py-10">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-emerald-200">One place for every conversation</p>
        <h2 className="mt-5 max-w-lg text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">Pick up where your team left off.</h2>
        <p className="mt-4 max-w-md text-base leading-7 text-emerald-50/80">{t('tagline')}</p>
        <div className="mt-10 overflow-hidden rounded-2xl border border-white/20 bg-white text-[#123047] shadow-2xl shadow-black/20">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div className="flex items-center gap-2 font-semibold"><MessageSquare size={19} className="text-emerald-600" /> Inbox</div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Sample preview</span></div>
          <div className="grid min-h-56 grid-cols-[.9fr_1.1fr] text-sm">
            <div className="border-r border-slate-100"><div className="border-b border-slate-100 bg-emerald-50/70 px-4 py-4"><strong className="block">Priya Mehta</strong><span className="text-xs text-slate-500">Can you share the order update?</span></div><div className="border-b border-slate-100 px-4 py-4"><strong className="block">Aarav Patel</strong><span className="text-xs text-slate-500">Thanks, that works!</span></div><div className="px-4 py-4"><strong className="block">Neha Rao</strong><span className="text-xs text-slate-500">I have a question about delivery.</span></div></div>
            <div className="flex flex-col justify-between bg-[#fbfdfc] p-4"><div><div className="font-semibold">Priya Mehta <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] text-emerald-800">Assigned to Maya</span></div><div className="mt-5 max-w-52 rounded-xl rounded-tl-sm bg-white p-3 text-xs shadow-sm">Hi! Can you share the order update?</div><div className="ml-auto mt-3 max-w-52 rounded-xl rounded-tr-sm bg-[#ddf6e7] p-3 text-xs">Of course. Your order is on its way and arrives tomorrow.</div></div><div className="mt-5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-400">Write a reply...</div></div>
          </div>
        </div>
        <p className="mt-3 text-xs text-emerald-100/70">Illustrative preview with sample conversations.</p>
      </div>
      <p className="relative text-sm text-emerald-100/70">ReplyFlow · Conversations, together.</p>
    </aside>

    <section className="flex min-h-screen flex-col px-5 py-7 sm:px-10 lg:px-12 xl:px-20">
      <div className="flex items-center justify-between lg:justify-end"><Link href="/" className="flex items-center gap-2 font-bold lg:hidden"><LogoMark size={34} className="rounded-lg" />ReplyFlow</Link><Link href="/" className="inline-flex items-center gap-1 text-sm font-medium text-[#087c4c] hover:underline">Back to website <ArrowUpRight size={15} /></Link></div>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-12">
        <div className="mb-9">{inviteToken && <span className="mb-5 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800"><UsersRound size={16} /> Workspace invitation</span>}<h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{inviteToken ? t('titleAccept') : t('titleWelcome')}</h1><p className="mt-3 text-base text-slate-500">{inviteToken ? t('descAccept') : t('descWelcome')}</p></div>
        <form onSubmit={handleLogin} className="flex flex-col gap-5">
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          <div className="flex flex-col gap-2"><Label htmlFor="email">{t('emailLabel')}</Label><Input id="email" type="email" autoComplete="username" placeholder={t('emailPlaceholder')} value={email} onChange={e => setEmail(e.target.value)} required className="h-12 rounded-xl border-slate-200 bg-white px-4" /></div>
          <div className="flex flex-col gap-2"><div className="flex items-center justify-between"><Label htmlFor="password">{t('passwordLabel')}</Label><Link href="/forgot-password" className="text-sm font-medium text-[#087c4c] hover:underline">{t('forgotPassword')}</Link></div><PasswordInput id="password" autoComplete="current-password" placeholder={t('passwordPlaceholder')} value={password} onChange={e => setPassword(e.target.value)} required className="h-12 rounded-xl border-slate-200 bg-white px-4" /></div>
          <Button type="submit" disabled={loading} className="mt-1 h-12 w-full rounded-xl bg-[#08bd68] text-base font-semibold text-[#063c29] hover:bg-[#06a95c] disabled:opacity-50">{loading ? t('signingIn') : t('signIn')}</Button>
        </form>
        <p className="mt-7 text-center text-sm text-slate-500">{t('noAccount')} <Link href={inviteToken ? `/signup?invite=${encodeURIComponent(inviteToken)}` : '/signup'} className="font-semibold text-[#087c4c] hover:underline">{t('createAccount')}</Link></p>
        <div className="mt-10 text-center"><AuthLegalLinks /></div>
      </div>
    </section>
  </main>;
}
