import type { FormEvent } from 'react';
import { useState } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/apiError';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const forbidden = router.query.forbidden === '1';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setIsSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'فشل تسجيل الدخول.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-7 p-6 bg-black">
      <div className="text-3xl tracking-wide" dir="ltr">
        <b className="font-black">CTV</b>PLUS
      </div>
      <form
        className="card w-full max-w-[360px] flex flex-col gap-4 p-6 sm:p-8"
        onSubmit={handleSubmit}
      >
        <h1 className="text-xl font-black">تسجيل الدخول</h1>
        <p className="-mt-2 text-sm text-zinc-500">للمسؤولين فقط.</p>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-zinc-400">
          البريد الإلكتروني
          <input
            type="email"
            dir="ltr"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoFocus
            className="field min-h-[46px]"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-zinc-400">
          كلمة المرور
          <input
            type="password"
            dir="ltr"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            className="field min-h-[46px]"
          />
        </label>
        {forbidden && !error && (
          <p className="text-sm text-amber-400">
            هذا الحساب لا يملك صلاحية الوصول إلى لوحة التحكم.
          </p>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={isSubmitting}
          className="btn-primary mt-1 min-h-[46px] text-sm"
        >
          {isSubmitting ? 'جارٍ الدخول...' : 'دخول'}
        </button>
      </form>
    </div>
  );
}
