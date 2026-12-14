import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useVisbuy } from '../context/VisbuyContext';
type Toast = { id:string; title:string; message:string };
export const PaymentSuccessToast:React.FC=()=>{
 const {notifications,setActiveView}=useVisbuy();
 const seen=useRef<Set<string>|null>(null);
 const [toast,setToast]=useState<Toast|null>(null);
 useEffect(()=>{
  const paymentItems=notifications.filter(n=>n.id.startsWith('payment-')||n.id.startsWith('merchant-payment-'));
  if(!seen.current){seen.current=new Set(paymentItems.map(n=>n.id));return;}
  const fresh=paymentItems.find(n=>!seen.current!.has(n.id));
  paymentItems.forEach(n=>seen.current!.add(n.id));
  if(!fresh)return;
  setToast({id:fresh.id,title:fresh.title,message:fresh.message});
  const handle=window.setTimeout(()=>setToast(current=>current?.id===fresh.id?null:current),7000);
  return ()=>window.clearTimeout(handle);
 },[notifications]);
 if(!toast)return null;
 return <div role="status" aria-live="polite" className="fixed z-[100] top-3 left-3 right-3 sm:left-auto sm:right-5 sm:w-[390px] rounded-2xl border border-emerald-200 bg-white shadow-2xl p-4">
  <div className="flex gap-3 items-start"><div className="rounded-full bg-emerald-50 p-2"><CheckCircle2 className="w-5 h-5 text-emerald-600"/></div><div className="min-w-0 flex-1"><p className="font-bold text-sm text-slate-900">{toast.title}</p><p className="mt-1 text-xs text-slate-600">{toast.message}</p><button onClick={()=>{setActiveView('notifications');setToast(null);}} className="mt-2 text-xs font-bold text-blue-700">View notification</button></div><button onClick={()=>setToast(null)} aria-label="Dismiss notification"><X className="w-4 h-4 text-slate-400"/></button></div>
 </div>;
};
