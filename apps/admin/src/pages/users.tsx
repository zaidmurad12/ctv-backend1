import { useEffect, useState } from 'react';
import { AdminLayout } from '../components/Sidebar';
import { Notice, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/adminService';
import { ROLE_LABEL } from '../lib/labels';
import type { PaginationMeta, UserResponseDto, UserRole } from '../lib/types';

const ROLES: UserRole[] = ['ADMIN', 'EDITOR', 'VIEWER'];

export default function UsersPage() {
  const { isLoading, user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserResponseDto[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    adminService
      .listUsers(page)
      .then((result) => {
        setUsers(result.items);
        setMeta(result.meta);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'تعذّر تحميل المستخدمين.'));
  }

  useEffect(() => {
    if (currentUser) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, page]);

  async function changeRole(u: UserResponseDto, role: UserRole) {
    setBusyId(u.id);
    try {
      await adminService.updateUser(u.id, { role });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحديث الصلاحية.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(u: UserResponseDto) {
    setBusyId(u.id);
    try {
      await adminService.updateUser(u.id, { isActive: !u.isActive });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحديث الحالة.');
    } finally {
      setBusyId(null);
    }
  }

  if (isLoading || !currentUser) return null;

  return (
    <AdminLayout>
      <PageHeader
        title="المستخدمون"
        text={meta ? `${meta.total.toLocaleString('en')} حساب. المدير وحده يدخل هذه اللوحة.` : ' '}
      />

      <div className="card overflow-hidden">
        {users.map((u, i) => (
          <div
            key={u.id}
            className={`flex flex-wrap items-center gap-2 px-4 py-3 ${i > 0 ? 'border-t border-zinc-900' : ''}`}
          >
            <div className="flex-1 min-w-[10rem]">
              <div className="font-bold text-sm truncate">{u.username}</div>
              <div className="text-xs text-zinc-500 mt-0.5 truncate" dir="ltr">
                {u.email}
              </div>
            </div>
            <select
              value={u.role}
              disabled={busyId === u.id || u.id === currentUser.id}
              onChange={(event) => void changeRole(u, event.target.value as UserRole)}
              className="field disabled:opacity-50"
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABEL[role]}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busyId === u.id || u.id === currentUser.id}
              onClick={() => void toggleActive(u)}
              className={u.isActive ? 'btn' : 'btn-danger'}
            >
              {u.isActive ? 'إيقاف' : 'موقوف - تفعيل'}
            </button>
          </div>
        ))}
      </div>
      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-5">
          <button
            type="button"
            disabled={!meta.hasPrevious}
            onClick={() => setPage((n) => n - 1)}
            className="btn"
          >
            السابق
          </button>
          <span className="text-xs text-zinc-400">
            صفحة {meta.page} من {meta.totalPages}
          </span>
          <button
            type="button"
            disabled={!meta.hasNext}
            onClick={() => setPage((n) => n + 1)}
            className="btn"
          >
            التالي
          </button>
        </div>
      )}
      <Notice error={error} onClose={() => setError(null)} />
    </AdminLayout>
  );
}
