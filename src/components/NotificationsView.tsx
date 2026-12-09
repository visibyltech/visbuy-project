import React, { useMemo, useState } from 'react';
import { ArrowLeft, Bell, CheckCheck, ChevronRight, Clock, MailOpen } from 'lucide-react';
import { useVisbuy } from '../context/VisbuyContext';

export const NotificationsView: React.FC = () => {
  const { notifications, markNotificationAsRead, setActiveView } = useVisbuy();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = useMemo(() => notifications.find((item) => item.id === selectedId) || null, [notifications, selectedId]);
  const unread = notifications.filter((item) => !item.read).length;
  const formatTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
  };

  if (selected) {
    return (
      <section className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 pb-24">
        <button onClick={() => setSelectedId(null)} className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-blue-700"><ArrowLeft className="h-4 w-4" />All notifications</button>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700"><Bell className="h-6 w-6" /></div>
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">{selected.type.replace('-', ' ')} notification</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">{selected.title}</h1>
          <p className="mt-2 flex items-center gap-2 text-xs text-slate-500"><Clock className="h-4 w-4" />{formatTime(selected.timestamp)}</p>
          <div className="mt-6 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-base leading-7 text-slate-700">{selected.message}</div>
          {!selected.read && <button onClick={() => markNotificationAsRead(selected.id)} className="mt-5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white">Mark as read</button>}
        </article>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 pb-24">
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <button onClick={() => setActiveView('marketplace')} className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-blue-700"><ArrowLeft className="h-4 w-4" />Back to shop</button>
          <h1 className="text-2xl font-bold text-slate-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-500">{unread} unread {unread === 1 ? 'notification' : 'notifications'}</p>
        </div>
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700"><MailOpen className="h-6 w-6" /></div>
      </div>
      {notifications.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-14 text-center">
          <Bell className="mx-auto h-9 w-9 text-slate-300" />
          <h2 className="mt-3 font-semibold text-slate-800">You're all caught up</h2>
          <p className="mt-1 text-sm text-slate-500">Your VISBUY updates will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((item) => (
            <button key={item.id} onClick={() => { setSelectedId(item.id); if (!item.read) markNotificationAsRead(item.id); }} className={'flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition-colors ' + (item.read ? 'border-slate-200 bg-white' : 'border-blue-100 bg-blue-50')}>
              <span className={'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ' + (item.read ? 'bg-slate-100 text-slate-500' : 'bg-white text-blue-700')}><Bell className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="font-semibold text-slate-900">{item.title}</span>{!item.read && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" />}</span>
                <span className="mt-1 block line-clamp-2 text-sm text-slate-600">{item.message}</span>
                <span className="mt-2 block text-xs text-slate-400">{formatTime(item.timestamp)}</span>
              </span>
              <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-slate-400" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
