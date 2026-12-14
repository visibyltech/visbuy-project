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
